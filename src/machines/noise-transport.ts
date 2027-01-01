import {
  NoiseInitiator,
  RacpError,
  base64urlnopad,
  noisePrologue,
  type ClientTransportFactory,
  type NoiseChannel,
  type NoiseTransportOptions,
} from "@/racp";

const RACP_NOISE_SUBPROTOCOL = "pi-racp.v1.noise";

/**
 * Large `session/attach` snapshots and `session/history` pages with rich tool outputs
 * can exceed the vendored transport's 2 MiB incoming frame ceiling and otherwise trigger
 * a 1002 disconnect/reconnect loop. 32 MiB accommodates large transcripts while keeping
 * memory bounded.
 */
export const MAX_INCOMING_NOISE_FRAME_BYTES = 32 * 1024 * 1024;

/** LAN endpoints connect in milliseconds; public TLS tunnels (e.g. Cloudflare) need headroom for TLS + Noise + auth RTTs. */
export const WS_CONNECT_TIMEOUT_MS = 5_000;
export const WSS_CONNECT_TIMEOUT_MS = 20_000;

export function defaultConnectTimeoutMs(url: string): number {
  return /^wss:\/\//i.test(url) ? WSS_CONNECT_TIMEOUT_MS : WS_CONNECT_TIMEOUT_MS;
}

function toBytes(data: unknown): Uint8Array | null {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

/**
 * Noise_IK WebSocket transport matching `@/racp`'s `noiseTransport`,
 * with configurable incoming frame ceiling (`maxIncomingFrameBytes`, default 32 MiB),
 * scheme-aware connect timeout, and `AbortSignal` cancellation for endpoint racing.
 */
export function createNoiseTransport(
  options: NoiseTransportOptions & { maxIncomingFrameBytes?: number; signal?: AbortSignal },
): ClientTransportFactory {
  const maxFrameBytes = options.maxIncomingFrameBytes ?? MAX_INCOMING_NOISE_FRAME_BYTES;
  const timeoutMs = options.connectTimeoutMs ?? defaultConnectTimeoutMs(options.url);
  return () => new Promise((resolve, reject) => {
    const aborted = () => new RacpError("REMOTE_CONNECTION_FAILED", "connection attempt cancelled", { retriable: true });
    if (options.signal?.aborted) {
      reject(aborted());
      return;
    }

    const WS = options.WebSocket ?? WebSocket;
    const socket = new WS(options.url, [RACP_NOISE_SUBPROTOCOL]);
    socket.binaryType = "arraybuffer";
    const initiator = new NoiseInitiator(base64urlnopad.decode(options.hostPublicKey), {
      prologue: noisePrologue(RACP_NOISE_SUBPROTOCOL, options.hostId),
    });
    let channel: NoiseChannel | null = null;
    let onFrame: ((frame: string) => void) | null = null;
    let onClose: ((info: { code: number; reason: string }) => void) | null = null;
    let settled = false;

    const cleanupSignal = () => {
      options.signal?.removeEventListener("abort", onAbort);
    };

    const fail = (error: RacpError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanupSignal();
      reject(error);
      try { socket.close(); } catch { /* ignore */ }
    };

    const onAbort = () => fail(aborted());
    options.signal?.addEventListener("abort", onAbort, { once: true });

    const unreachable = () => fail(new RacpError("REMOTE_CONNECTION_FAILED", "the connection could not be opened", { retriable: true }));
    const timer = setTimeout(unreachable, timeoutMs);
    timer.unref?.();

    const send = (frame: string) => {
      if (!channel) return;
      for (const record of channel.seal(frame)) socket.send(record);
    };

    socket.onopen = () => {
      if (settled) return;
      socket.send(initiator.start());
    };
    socket.onerror = () => {
      if (!onFrame) unreachable();
    };
    socket.onclose = ({ code, reason }) => {
      if (onFrame) return onClose?.({ code, reason });
      if (code === 1008) return fail(new RacpError("REMOTE_AUTH_FAILED", "the Host refused this device", { retriable: false }));
      unreachable();
    };
    socket.onmessage = (event) => {
      if (settled && !onFrame) return;
      const record = toBytes(event.data);
      if (!record) return socket.close(1003, "binary records only");
      if (!channel) {
        try {
          ({ channel } = initiator.finish(record));
        } catch {
          return fail(new RacpError("HOST_AUTH_FAILED", "the Host identity changed; pair again", { retriable: false }));
        }
        return send(JSON.stringify({ token: options.token }));
      }
      let frame: string | null;
      try {
        frame = channel.open(record, maxFrameBytes);
      } catch {
        return socket.close(1002, "invalid record");
      }
      if (frame === null) return;
      if (onFrame) return onFrame(frame);
      settled = true;
      clearTimeout(timer);
      cleanupSignal();
      onFrame = () => undefined;
      resolve({
        send,
        close: (code, reason) => socket.close(code, reason),
        onMessage: (handler) => {
          onFrame = handler;
        },
        onClose: (handler) => {
          onClose = handler;
        },
        onError: () => undefined,
      });
    };
  });
}
