import { typedAddress } from "@/lib/address";

import type { ChatRole, Protocol, Provider } from "./types";

const ANTHROPIC_VERSION = "2023-06-01";
const MAX_OUTPUT_TOKENS = 8_192;

export type ServiceErrorCode = "NETWORK" | "KEY_REJECTED" | "NOT_FOUND" | "LIMITED" | "SERVICE_DOWN" | "REQUEST_REJECTED";
export class ServiceError extends Error {
  /** `message` is the service's own explanation, when it gave one. */
  constructor(readonly code: ServiceErrorCode, message = "") {
    super(message);
    this.name = "ServiceError";
  }
}

type Request = { url: string; headers: Record<string, string>; body?: string };
type Service = Pick<Provider, "protocol" | "baseUrl">;
export type Turn = { role: ChatRole; text: string };

/** Whether an address stays on the user's own network, where plain HTTP is common. */
export function isPrivateHost(host: string): boolean {
  if (host === "localhost" || host.endsWith(".local") || !/[.:]/.test(host)) return true;
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return /^\[?(::1|f[cd]|fe80)/i.test(host);
  const [a, b] = parts as [number, number];
  // 100.64/10 is what private VPNs such as Tailscale hand out.
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b < 32) || (a === 100 && b >= 64 && b < 128);
}

/** The address as it is called, or why it cannot be: a key must not cross the internet in the clear. */
export function readBaseUrl(text: string): { url: string } | { problem: "format" | "insecure" } {
  const value = typedAddress(text);
  const match = /^(https?):\/\/((?:\[[0-9a-f:]+\]|[a-z0-9.-]+))(:\d{1,5})?(\/[^?#\s]*)?$/i.exec(value);
  if (!match) return { problem: "format" };
  const [, scheme, host, port = "", path = ""] = match;
  if (scheme!.toLowerCase() === "http" && !isPrivateHost(host!.toLowerCase())) return { problem: "insecure" };
  return { url: `${scheme!.toLowerCase()}://${host!.toLowerCase()}${port}${path}` };
}

function endpoint({ protocol, baseUrl }: Service, path: string): string {
  // Both forms version their paths; people often leave the version out.
  const versioned = /^https?:\/\/[^/]+$/.test(baseUrl) || (protocol === "anthropic" && !/\/v\d+$/.test(baseUrl)) ? `${baseUrl}/v1` : baseUrl;
  return `${versioned}${path}`;
}

function headers(protocol: Protocol, key: string): Record<string, string> {
  if (protocol === "anthropic") return { "anthropic-version": ANTHROPIC_VERSION, ...(key ? { "x-api-key": key } : {}) };
  return key ? { Authorization: `Bearer ${key}` } : {};
}

export function modelsRequest(service: Service, key: string): Request {
  return { url: endpoint(service, service.protocol === "anthropic" ? "/models?limit=1000" : "/models"), headers: headers(service.protocol, key) };
}

export function readModels(body: unknown): string[] {
  const { data } = (body ?? {}) as { data?: unknown };
  const list = Array.isArray(data) ? data : Array.isArray(body) ? body : [];
  const ids = list.map((entry) => (entry as { id?: unknown } | null)?.id).filter((id): id is string => typeof id === "string" && id !== "");
  return [...new Set(ids)];
}

export function chatRequest(service: Service, key: string, model: string, turns: readonly Turn[]): Request {
  const messages = turns.map(({ role, text }) => ({ role, content: text }));
  const anthropic = service.protocol === "anthropic";
  return {
    url: endpoint(service, anthropic ? "/messages" : "/chat/completions"),
    headers: { ...headers(service.protocol, key), "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ model, messages, stream: true, ...(anthropic ? { max_tokens: MAX_OUTPUT_TOKENS } : {}) }),
  };
}

/** What a failed answer means. Bodies differ by vendor; most carry `error.message`. */
export function serviceError(status: number, body: string): ServiceError {
  let message = "";
  try {
    const parsed = JSON.parse(body) as { error?: { message?: unknown } | string; message?: unknown };
    const found = typeof parsed.error === "string" ? parsed.error : parsed.error?.message ?? parsed.message;
    if (typeof found === "string") message = found.slice(0, 300);
  } catch {
    // An HTML error page explains nothing to a reader.
  }
  const code = status === 401 || status === 403 ? "KEY_REJECTED" : status === 404 ? "NOT_FOUND" : status === 402 || status === 429 ? "LIMITED"
    : status >= 500 ? "SERVICE_DOWN" : "REQUEST_REJECTED";
  return new ServiceError(code, message);
}

export type Piece = { text?: string; end?: "stop" | "length" };

/** One event of an answer. Throws when the service reports a failure midway. */
export function readPiece(protocol: Protocol, data: string): Piece {
  if (data === "[DONE]") return { end: "stop" };
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(data) as Record<string, unknown>;
  } catch {
    return {};
  }
  if (event.error) throw serviceError(500, data);
  if (protocol === "anthropic") {
    const delta = event.delta as { type?: string; text?: string; stop_reason?: string } | undefined;
    if (event.type === "content_block_delta" && delta?.type === "text_delta") return { text: delta.text ?? "" };
    if (event.type === "message_delta" && delta?.stop_reason === "max_tokens") return { end: "length" };
    return event.type === "message_stop" ? { end: "stop" } : {};
  }
  const [choice] = (event.choices ?? []) as Array<{ delta?: { content?: unknown }; finish_reason?: string | null }>;
  const text = typeof choice?.delta?.content === "string" ? choice.delta.content : undefined;
  return { ...(text ? { text } : {}), ...(choice?.finish_reason === "length" ? { end: "length" as const } : {}) };
}

/** The `data:` payloads of a server-sent event stream, however its bytes are cut. */
export async function* eventData(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let rest = new Uint8Array(0);
  let data: string[] = [];
  function* line(bytes: Uint8Array): Generator<string> {
    // Whole lines only: a newline byte never falls inside a UTF-8 character.
    const text = decoder.decode(bytes).replace(/\r$/, "");
    if (text === "") {
      if (data.length) yield data.join("\n");
      data = [];
    } else if (text.startsWith("data:")) data.push(text.slice(5).replace(/^ /, ""));
  }
  for await (const chunk of chunks) {
    const bytes = new Uint8Array(rest.length + chunk.length);
    bytes.set(rest);
    bytes.set(chunk, rest.length);
    let start = 0;
    for (let index = bytes.indexOf(10); index >= 0; index = bytes.indexOf(10, start)) {
      yield* line(bytes.subarray(start, index));
      start = index + 1;
    }
    rest = bytes.slice(start);
  }
  if (rest.length) yield* line(rest);
  if (data.length) yield data.join("\n");
}
