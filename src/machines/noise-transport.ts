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

function toBytes(data: unknown): Uint8Array | null {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

/**
 * Noise_IK WebSocket transport matching `@/racp`'s `noiseTransport`,
 * with a configurable incoming frame ceiling (`maxIncomingFrameBytes`, default 32 MiB).
 */
export function createNoiseTransport(
  options: NoiseTransportOptions & { maxIncomingFrameBytes?: number },
): ClientTransportFactory {
  const maxFrameBytes = options.maxIncomingFrameBytes ?? MAX_INCOMING_NOISE_FRAME_BYTES;
  return () => new Promise((resolve, reject) => {
    const WS = options.WebSocket ?? WebSocket;
    const socket = new WS(options.url, [RACP_NOISE_SUBPROTOCOL]);
    socket.binaryType = "arraybuffer";
    const initiator = new NoiseInitiator(base64urlnopad.decode(options.hostPublicKey), {
      prologue: noisePrologue(RACP_NOISE_SUBPROTOCOL, options.hostId),
    });
    let channel: NoiseChannel | null = null;
    let onFrame: ((frame: string) => void) | null = null;
    let onClose: ((info: { code: number; reason: string }) => void) | null = null;

    const fail = (error: RacpError) => {
      clearTimeout(timer);
      reject(error);
      socket.close();
    };
    const unreachable = () => fail(new RacpError("REMOTE_CONNECTION_FAILED", "the connection could not be opened", { retriable: true }));
    const timer = setTimeout(unreachable, options.connectTimeoutMs ?? 10_000);
    const send = (frame: string) => {
      if (!channel) return;
      for (const record of channel.seal(frame)) socket.send(record);
    };

    socket.onopen = () => socket.send(initiator.start());
    socket.onerror = () => {
      if (!onFrame) unreachable();
    };
    socket.onclose = ({ code, reason }) => {
      if (onFrame) return onClose?.({ code, reason });
      if (code === 1008) return fail(new RacpError("REMOTE_AUTH_FAILED", "the Host refused this device", { retriable: false }));
      unreachable();
    };
    socket.onmessage = (event) => {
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
      clearTimeout(timer);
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
