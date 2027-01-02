import {
  ServiceError,
  StreamAccumulator,
  chatRequest,
  eventData,
  modelsRequest,
  readModels,
  serviceError,
  type ChatRequestOptions,
  type Turn,
} from "./protocol";
import type { Provider, TokenUsage, ToolCall } from "./types";

/** The part of `fetch` used here; the platform's must stream response bodies. */
export type StreamFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  headers?: { get?(name: string): string | null };
  text(): Promise<string>;
  body: ReadableStream<Uint8Array> | null;
}>;

export async function* streamChunks(
  body: ReadableStream<Uint8Array>,
  options?: { idleTimeoutMs?: number; onIdleTimeout?: () => void },
): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  const idleTimeoutMs = options?.idleTimeoutMs ?? 0;
  try {
    for (;;) {
      let result: ReadableStreamReadResult<Uint8Array>;
      if (idleTimeoutMs > 0) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const idle = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            options?.onIdleTimeout?.();
            reject(new ServiceError("NETWORK", `stream stalled: no provider events for ${idleTimeoutMs}ms`));
          }, idleTimeoutMs);
        });
        try {
          result = await Promise.race([reader.read(), idle]);
        } finally {
          if (timer !== undefined) clearTimeout(timer);
        }
      } else {
        result = await reader.read();
      }
      if (result.done) return;
      if (result.value) yield result.value;
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
}

function captureRetryHeaders(headers?: { get?(name: string): string | null }): Record<string, string> | undefined {
  if (!headers?.get) return undefined;
  const out: Record<string, string> = {};
  for (const name of ["retry-after-ms", "retry-after"]) {
    const val = headers.get(name);
    if (val) out[name] = val;
  }
  return Object.keys(out).length ? out : undefined;
}

const unreachable = (error: unknown) => (error instanceof ServiceError ? error : new ServiceError("NETWORK"));

export async function listModels(fetch: StreamFetch, service: Pick<Provider, "protocol" | "baseUrl">, key: string, signal?: AbortSignal): Promise<string[]> {
  const { url, headers } = modelsRequest(service, key);
  try {
    const response = await fetch(url, { method: "GET", headers, ...(signal ? { signal } : {}) });
    const body = await response.text();
    if (!response.ok) throw serviceError(response.status, body);
    return readModels(JSON.parse(body));
  } catch (error) {
    throw error instanceof SyntaxError ? new ServiceError("NOT_FOUND") : unreachable(error);
  }
}

export type StreamTurnResult = {
  end: "stop" | "length" | "tool_calls";
  text: string;
  thinking: string;
  toolCalls: ToolCall[];
  usage?: TokenUsage;
};

/** Stream one model turn, including text, optional thinking, usage, and any tool calls. */
export async function streamTurn(
  fetch: StreamFetch,
  provider: Provider,
  key: string,
  model: string,
  turns: readonly Turn[],
  options: {
    signal: AbortSignal;
    system?: string;
    tools?: ChatRequestOptions["tools"];
    maxOutputTokens?: number;
    /** Zero-event idle timeout in ms (`0` or omitted disables watchdog). */
    idleTimeoutMs?: number;
    onText?(text: string): void;
    onThinking?(thinking: string): void;
  },
): Promise<StreamTurnResult> {
  const { url, headers, body } = chatRequest(provider, key, model, turns, {
    ...(options.system ? { system: options.system } : {}),
    ...(options.tools?.length ? { tools: options.tools } : {}),
    ...(options.maxOutputTokens ? { maxOutputTokens: options.maxOutputTokens } : {}),
  });
  const acc = new StreamAccumulator();
  let text = "";
  let thinking = "";
  let end: "stop" | "length" | "tool_calls" = "stop";
  const idleTimeoutMs = options.idleTimeoutMs ?? 0;
  const attemptAbort = idleTimeoutMs > 0 ? new AbortController() : null;
  let stalled = false;
  const forwardAbort = attemptAbort ? () => attemptAbort.abort() : null;
  if (attemptAbort && forwardAbort) {
    if (options.signal.aborted) attemptAbort.abort();
    else options.signal.addEventListener("abort", forwardAbort, { once: true });
  }
  try {
    const fetchSignal = attemptAbort ? attemptAbort.signal : options.signal;
    const response = await fetch(url, { method: "POST", headers, body: body!, signal: fetchSignal });
    if (!response.ok || !response.body) {
      throw serviceError(response.status, await response.text(), captureRetryHeaders(response.headers));
    }
    for await (const data of eventData(streamChunks(response.body, {
      idleTimeoutMs,
      onIdleTimeout: () => {
        stalled = true;
        attemptAbort?.abort();
      },
    }))) {
      const delta = acc.push(provider.protocol, data);
      if (delta.text) {
        text += delta.text;
        options.onText?.(delta.text);
      }
      if (delta.thinking) {
        thinking += delta.thinking;
        options.onThinking?.(delta.thinking);
      }
      if (delta.end === "length") end = "length";
      if (delta.end === "stop" || delta.end === "tool_calls") {
        end = delta.end;
        break;
      }
    }
    const toolCalls = acc.toolCalls();
    if (toolCalls.length && end === "stop") end = "tool_calls";
    const usage = acc.usage();
    return { end, text, thinking, toolCalls, ...(usage ? { usage } : {}) };
  } catch (error) {
    if (stalled && !options.signal.aborted) {
      throw new ServiceError("NETWORK", `stream stalled: no provider events for ${idleTimeoutMs}ms`);
    }
    throw unreachable(error);
  } finally {
    if (forwardAbort) options.signal.removeEventListener("abort", forwardAbort);
  }
}

/** Stream one plain text answer. Kept for simple callers; resolves with how it ended. */
export async function streamAnswer(
  fetch: StreamFetch,
  provider: Provider,
  key: string,
  model: string,
  turns: readonly Turn[],
  options: { signal: AbortSignal; onText(text: string): void },
): Promise<"stop" | "length"> {
  const res = await streamTurn(fetch, provider, key, model, turns, options);
  return res.end === "length" ? "length" : "stop";
}
