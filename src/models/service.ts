import { ServiceError, chatRequest, eventData, modelsRequest, readModels, readPiece, serviceError, type Turn } from "./protocol";
import type { Provider } from "./types";

/** The part of `fetch` used here; the platform's must stream response bodies. */
export type StreamFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  ok: boolean; status: number; text(): Promise<string>; body: ReadableStream<Uint8Array> | null;
}>;

async function* chunks(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      if (value) yield value;
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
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

/** Stream one answer. Resolves with how it ended; rejects with a `ServiceError`. */
export async function streamAnswer(
  fetch: StreamFetch, provider: Provider, key: string, model: string, turns: readonly Turn[],
  options: { signal: AbortSignal; onText(text: string): void },
): Promise<"stop" | "length"> {
  const { url, headers, body } = chatRequest(provider, key, model, turns);
  let end: "stop" | "length" = "stop";
  try {
    const response = await fetch(url, { method: "POST", headers, body: body!, signal: options.signal });
    if (!response.ok || !response.body) throw serviceError(response.status, await response.text());
    for await (const data of eventData(chunks(response.body))) {
      const piece = readPiece(provider.protocol, data);
      if (piece.text) options.onText(piece.text);
      if (piece.end === "length") end = "length";
      // Some services keep the connection open after the last event.
      if (piece.end === "stop") break;
    }
    return end;
  } catch (error) {
    throw unreachable(error);
  }
}
