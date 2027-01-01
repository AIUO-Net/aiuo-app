import { RacpError } from "@/racp";

export const ENDPOINT_STAGGER_MS = 800;

export type RaceResult<T> = { url: string; transport: T };

/**
 * Happy-Eyeballs style staggered parallel dial across a machine's endpoints:
 * - Starts `endpoints[0]` immediately (fast path when LAN or primary tunnel is reachable).
 * - If it has not succeeded within `staggerMs` (or fails sooner), dials the remaining endpoints in parallel.
 * - Resolves with the first endpoint that completes authentication, aborting and closing all losing attempts.
 * - If every endpoint fails, prefers a non-retriable auth/identity refusal over a retriable unreachable error.
 */
export async function raceEndpoints<T extends { close?(code?: number, reason?: string): void }>(
  endpoints: readonly string[],
  dial: (url: string, signal: AbortSignal) => Promise<T>,
  options?: { staggerMs?: number },
): Promise<RaceResult<T>> {
  const unique = [...new Set(endpoints)].filter(Boolean);
  if (unique.length === 0) {
    throw new RacpError("REMOTE_CONNECTION_FAILED", "no address", { retriable: true });
  }
  if (unique.length === 1) {
    const controller = new AbortController();
    const transport = await dial(unique[0]!, controller.signal);
    return { url: unique[0]!, transport };
  }

  const staggerMs = options?.staggerMs ?? ENDPOINT_STAGGER_MS;
  return new Promise<RaceResult<T>>((resolve, reject) => {
    const controllers = new Map<string, AbortController>();
    let settled = false;
    let remaining = unique.length;
    let restStarted = false;
    let staggerTimer: ReturnType<typeof setTimeout> | null = null;
    let failure: unknown = new RacpError("REMOTE_CONNECTION_FAILED", "no address", { retriable: true });

    const cancelAllExcept = (winnerUrl?: string) => {
      if (staggerTimer) {
        clearTimeout(staggerTimer);
        staggerTimer = null;
      }
      for (const [url, controller] of controllers) {
        if (url !== winnerUrl) controller.abort();
      }
    };

    const launch = (url: string) => {
      if (settled || controllers.has(url)) return;
      const controller = new AbortController();
      controllers.set(url, controller);
      dial(url, controller.signal).then(
        (transport) => {
          if (settled) {
            try { transport.close?.(1000, "superseded"); } catch { /* ignore */ }
            return;
          }
          settled = true;
          cancelAllExcept(url);
          resolve({ url, transport });
        },
        (error) => {
          if (settled) return;
          // A refusal (e.g. revoked token or changed host key) says more than an unreachable address.
          if (!(failure instanceof RacpError) || failure.retriable) {
            failure = error;
          }
          remaining -= 1;
          if (!restStarted) startRest();
          if (remaining <= 0) {
            settled = true;
            cancelAllExcept();
            reject(failure);
          }
        },
      );
    };

    const startRest = () => {
      if (restStarted || settled) return;
      restStarted = true;
      if (staggerTimer) {
        clearTimeout(staggerTimer);
        staggerTimer = null;
      }
      for (let i = 1; i < unique.length; i++) launch(unique[i]!);
    };

    launch(unique[0]!);
    if (staggerMs <= 0) {
      startRest();
    } else {
      staggerTimer = setTimeout(startRest, staggerMs);
      staggerTimer.unref?.();
    }
  });
}
