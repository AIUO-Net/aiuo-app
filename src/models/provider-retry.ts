import { isContextOverflowError, ServiceError } from "./protocol";

/** Maximum retries after the first rate-limited (429) failure — matches PI-Desktop `PROVIDER_RETRY_MAX_RETRIES`. */
export const PROVIDER_RATE_LIMIT_MAX_RETRIES = 10;
export const PROVIDER_RATE_LIMIT_INITIAL_DELAY_MS = 2_000;
export const PROVIDER_RATE_LIMIT_JITTER_FACTOR = 0.25;
export const PROVIDER_RATE_LIMIT_MAX_DELAY_MS = 30_000;

/**
 * Maximum retries after the first non-429 transient failure (network drop, 5xx, 408/409, stalled stream).
 * Backoff doubles 1s -> 2s -> 4s -> 8s and caps at 8s, matching PI-Desktop `provider-retry.ts`.
 */
export const PROVIDER_TRANSIENT_MAX_RETRIES = 10;
export const PROVIDER_TRANSIENT_INITIAL_DELAY_MS = 1_000;
export const PROVIDER_TRANSIENT_MAX_DELAY_MS = 8_000;

/** Default zero-event stream idle watchdog budget (matches PI-Desktop `STREAM_IDLE_TIMEOUT_DEFAULT_MS`). */
export const STREAM_IDLE_TIMEOUT_DEFAULT_MS = 180_000;

/**
 * Billing / credit exhaustion patterns from PI-Desktop `agent-errors.ts`.
 * These are terminal even when a provider returns HTTP 429 or uses the word "quota".
 */
const CREDIT_EXHAUSTION_CODE_PATTERN =
  /\b(?:insufficient_quota|credit_balance_exhausted|(?:organization_(?:spend|usage)|project_spend)_limit_exceeded|(?:FreeUsageLimit|AccountOverdue)Error|Arrearage)\b/i;

const CREDIT_EXHAUSTION_MESSAGE_PATTERN =
  /\b(?:(?:billing|spending|credit|disk)\s+quotas?|(?:organization|project)\s+spend\s+limit\s+(?:reached|exceeded)|quota\b.{0,100}\b(?:plan|billing)|insufficient\s+(?:credits|balance)|balance\s+is\s+insufficient|requires\s+more\s+credits|payment\s+required|credit\s+balance\s+is\s+too\s+low|Arrearage|access\s+denied\b.{0,80}\baccount\s+is\s+in\s+good\s+standing|overdue\s+balance|account\s+has\s+an\s+overdue)\b/i;

const RATE_LIMIT_MESSAGE_PATTERN = /rate.?limit|too many requests|quota.?exceeded|overloaded|throttl/i;

/**
 * Output completion-token ceiling patterns from PI-Desktop `provider-retry.ts`.
 * Lets the phone agent clamp an oversized catalog `maxOutputTokens` on a 400/422 and retry once.
 */
const OUTPUT_TOKEN_CEILING_PATTERNS = [
  /max_(?:completion_|output_)?tokens is too large:[\s\S]{0,240}?at most (\d[\d,]*) completion tokens/i,
  /max_tokens:\s*\d[\d,]*\s*>\s*(\d[\d,]*)\s*,\s*which is the maximum allowed number of\s+output tokens/i,
  /max_tokens[\s\S]{0,180}?expected a value <=\s*(\d[\d,]*)/i,
  /range of `?max_(?:completion_|output_)?tokens`?(?: is| should be) \[`?\d+`?,\s*`?(\d[\d,]*)`?\]/i,
  /`?max_(?:completion_|output_)?tokens`? must be less than or equal to `?(\d[\d,]*)`?/i,
  /(?<!plus\s+`?)`?max_(?:completion_|output_)?tokens`? must be at most `?(\d[\d,]*)`?/i,
  /does not support max tokens >\s*(\d[\d,]*)/i,
];

export type LocalRetryKind = "rate_limit" | "transient" | "terminal";

export function isCreditExhaustionError(error: unknown): boolean {
  if (error instanceof ServiceError && error.status === 402) return true;
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (!message) return false;
  return CREDIT_EXHAUSTION_CODE_PATTERN.test(message) || CREDIT_EXHAUSTION_MESSAGE_PATTERN.test(message);
}

/** Classify a provider/network failure into rate-limit retry, transient retry, or terminal stop. */
export function classifyLocalRetry(error: unknown): LocalRetryKind {
  if (isCreditExhaustionError(error)) return "terminal";
  if (isContextOverflowError(error)) return "terminal";

  if (error instanceof ServiceError) {
    if (error.code === "KEY_REJECTED" || error.code === "NOT_FOUND") return "terminal";
    if (error.code === "LIMITED" || error.status === 429) return "rate_limit";
    if (error.code === "NETWORK" || error.code === "SERVICE_DOWN") {
      if (error.message && RATE_LIMIT_MESSAGE_PATTERN.test(error.message)) return "rate_limit";
      return "transient";
    }
    if (error.status === 408 || error.status === 409 || (error.status !== undefined && error.status >= 500)) {
      return "transient";
    }
    return "terminal";
  }

  // Raw fetch/stream transport failures (TypeError, socket abort, EOF) are transient network errors.
  return "transient";
}

/** Extract a provider-stated completion token ceiling from a 400/422 error message. */
export function outputTokenCeiling(message: string): number | undefined {
  for (const pattern of OUTPUT_TOKEN_CEILING_PATTERNS) {
    const match = message.match(pattern);
    const raw = match?.[1];
    if (raw === undefined) continue;
    const value = Number(raw.replace(/,/g, ""));
    if (Number.isSafeInteger(value) && value > 0) return value;
  }
  return undefined;
}

/**
 * Detect a 400/422 rejection where either:
 * - the provider named a concrete `max_tokens` ceiling smaller than what we sent, or
 * - the gateway rejected with an empty body while we sent a catalog-derived `maxOutputTokens`.
 */
export function outputLimitRepairAction(
  error: unknown,
  sentMaxOutputTokens: number | undefined,
): { kind: "clamp"; ceiling: number } | { kind: "strip" } | null {
  if (!(error instanceof ServiceError) || error.code !== "REQUEST_REJECTED") return null;
  if (error.status !== undefined && error.status !== 400 && error.status !== 422) return null;
  const ceiling = outputTokenCeiling(error.message);
  if (ceiling !== undefined && (sentMaxOutputTokens === undefined || sentMaxOutputTokens > ceiling)) {
    return { kind: "clamp", ceiling };
  }
  if (sentMaxOutputTokens !== undefined && !error.message.trim()) {
    return { kind: "strip" };
  }
  return null;
}

function headerValue(headers: Readonly<Record<string, string>> | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return v;
  }
  return undefined;
}

function boundedServerDelay(value: number, maxDelayMs: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(maxDelayMs, Math.max(0, Math.ceil(value)));
}

/** Parse `Retry-After-Ms`, `Retry-After` seconds, or `Retry-After` HTTP-date (matches PI-Desktop precedence). */
export function serverRetryDelayMs(
  headers: Readonly<Record<string, string>> | undefined,
  maxDelayMs: number,
  now = Date.now(),
): number | undefined {
  const retryAfterMs = headerValue(headers, "retry-after-ms")?.trim();
  if (retryAfterMs) {
    const parsed = Number.parseFloat(retryAfterMs);
    if (!Number.isNaN(parsed)) return boundedServerDelay(parsed, maxDelayMs);
  }
  const retryAfter = headerValue(headers, "retry-after")?.trim();
  if (retryAfter) {
    const seconds = Number.parseFloat(retryAfter);
    if (!Number.isNaN(seconds)) return boundedServerDelay(seconds * 1_000, maxDelayMs);
    const dateMs = Date.parse(retryAfter) - now;
    if (!Number.isNaN(dateMs)) return boundedServerDelay(dateMs, maxDelayMs);
  }
  return undefined;
}

/** Rate-limit backoff: server header wins; otherwise 2s * 2^(n-1) + up to 25% jitter, capped at 30s. */
export function providerRateLimitDelayMs(
  attempt: number,
  headers?: Readonly<Record<string, string>>,
  now = Date.now(),
  random = Math.random(),
): number {
  const serverDelay = serverRetryDelayMs(headers, PROVIDER_RATE_LIMIT_MAX_DELAY_MS, now);
  if (serverDelay !== undefined) return serverDelay;
  const safeAttempt = Math.max(1, Math.floor(attempt));
  const base = PROVIDER_RATE_LIMIT_INITIAL_DELAY_MS * 2 ** (safeAttempt - 1);
  const jitter = Math.min(1, Math.max(0, random));
  return Math.min(
    PROVIDER_RATE_LIMIT_MAX_DELAY_MS,
    Math.ceil(base + base * PROVIDER_RATE_LIMIT_JITTER_FACTOR * jitter),
  );
}

/** Transient backoff: server header wins; otherwise plain doubling 1s, 2s, 4s, 8s, capped at 8s. */
export function providerTransientDelayMs(
  attempt: number,
  headers?: Readonly<Record<string, string>>,
  now = Date.now(),
): number {
  const serverDelay = serverRetryDelayMs(headers, PROVIDER_TRANSIENT_MAX_DELAY_MS, now);
  if (serverDelay !== undefined) return serverDelay;
  const safeAttempt = Math.max(1, Math.floor(attempt));
  const base = PROVIDER_TRANSIENT_INITIAL_DELAY_MS * 2 ** (safeAttempt - 1);
  return Math.min(PROVIDER_TRANSIENT_MAX_DELAY_MS, base);
}

/** Abortable delay that rejects immediately if the turn is stopped. */
export function delayWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error("Request aborted"), { name: "AbortError" }));
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => {
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(Object.assign(new Error("Request aborted"), { name: "AbortError" }));
    };
    timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, Math.max(0, ms));
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export type LocalRetryOptions = {
  /** Enable desktop-parity auto-retry for transient and rate-limit failures. */
  enabled?: boolean;
  maxRateLimitRetries?: number;
  maxTransientRetries?: number;
  /** Zero-event stream idle watchdog timeout in ms (`0` disables it). Defaults to 180_000. */
  idleTimeoutMs?: number;
  /** Test hook to override delay timer. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Test hook to control rate-limit jitter. */
  random?: () => number;
  /** Test hook to control current clock for Retry-After HTTP-date parsing. */
  now?: () => number;
};

export type RetryClaim = {
  kind: "rate_limit" | "transient";
  attempt: number;
  maxAttempts: number;
  delayMs: number;
};

/**
 * Per-turn retry budget tracker matching PI-Desktop `runtime.ts`:
 * rate-limit (429) retries and non-429 transient retries each track their own bounded budget,
 * and both reset after any successful model round.
 */
export class LocalRetryTracker {
  private rateLimitAttempt = 0;
  private transientAttempt = 0;
  private readonly maxRateLimit: number;
  private readonly maxTransient: number;
  private readonly random: () => number;
  private readonly now: () => number;

  constructor(options: Pick<LocalRetryOptions, "maxRateLimitRetries" | "maxTransientRetries" | "random" | "now"> = {}) {
    this.maxRateLimit = Math.max(0, options.maxRateLimitRetries ?? PROVIDER_RATE_LIMIT_MAX_RETRIES);
    this.maxTransient = Math.max(0, options.maxTransientRetries ?? PROVIDER_TRANSIENT_MAX_RETRIES);
    this.random = options.random ?? (() => Math.random());
    this.now = options.now ?? (() => Date.now());
  }

  claim(error: unknown): RetryClaim | null {
    const kind = classifyLocalRetry(error);
    if (kind === "terminal") return null;
    const headers = error instanceof ServiceError ? error.headers : undefined;
    if (kind === "rate_limit") {
      if (this.rateLimitAttempt >= this.maxRateLimit) return null;
      this.rateLimitAttempt += 1;
      return {
        kind,
        attempt: this.rateLimitAttempt,
        maxAttempts: this.maxRateLimit,
        delayMs: providerRateLimitDelayMs(this.rateLimitAttempt, headers, this.now(), this.random()),
      };
    }
    if (this.transientAttempt >= this.maxTransient) return null;
    this.transientAttempt += 1;
    return {
      kind,
      attempt: this.transientAttempt,
      maxAttempts: this.maxTransient,
      delayMs: providerTransientDelayMs(this.transientAttempt, headers, this.now()),
    };
  }

  reset(): void {
    this.rateLimitAttempt = 0;
    this.transientAttempt = 0;
  }
}
