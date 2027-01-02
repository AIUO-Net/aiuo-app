import { typedAddress } from "@/lib/address";

import type { ChatAttachment, ChatRole, Protocol, Provider, TokenUsage, ToolCall, ToolDef } from "./types";

const ANTHROPIC_VERSION = "2023-06-01";
const MAX_OUTPUT_TOKENS = 8_192;

export type ServiceErrorCode = "NETWORK" | "KEY_REJECTED" | "NOT_FOUND" | "LIMITED" | "SERVICE_DOWN" | "REQUEST_REJECTED";
export class ServiceError extends Error {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  /** `message` is the service's own explanation, when it gave one. */
  constructor(
    readonly code: ServiceErrorCode,
    message = "",
    meta?: { status?: number; headers?: Readonly<Record<string, string>> },
  ) {
    super(message);
    this.name = "ServiceError";
    if (meta?.status !== undefined) this.status = meta.status;
    if (meta?.headers) this.headers = meta.headers;
  }
}

type Request = { url: string; headers: Record<string, string>; body?: string };
type Service = Pick<Provider, "protocol" | "baseUrl">;
export type Turn = {
  role: ChatRole;
  text: string;
  attachments?: ChatAttachment[];
  toolCalls?: ToolCall[];
  toolCallId?: string;
  toolName?: string;
  failed?: boolean;
};

export type ChatRequestOptions = {
  system?: string;
  tools?: readonly ToolDef[];
  /** Model output ceiling (from models.dev or summary budget). */
  maxOutputTokens?: number;
};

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

function parseImagePayload(att: ChatAttachment): { mimeType: string; base64: string; dataUrl: string } | null {
  const raw = att.data?.trim() || (att.ref?.startsWith("data:image/") ? att.ref.trim() : "");
  if (!raw) return null;
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(raw);
  if (match) {
    return { mimeType: match[1]!, base64: match[2]!, dataUrl: raw };
  }
  const mimeType = att.mimeType && att.mimeType.startsWith("image/") ? att.mimeType : "image/jpeg";
  return { mimeType, base64: raw, dataUrl: `data:${mimeType};base64,${raw}` };
}

function fileAttachmentText(att: ChatAttachment): string {
  if (att.data) return `[Attached file: ${att.name}]\n${att.data}`;
  if (att.ref) return `[Attached file: ${att.name} (${att.ref})]`;
  return `[Attached file: ${att.name}]`;
}

function serializeOpenAiMessages(turns: readonly Turn[], system?: string): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  if (system?.trim()) out.push({ role: "system", content: system });
  for (const turn of turns) {
    if (turn.role === "user") {
      if (turn.attachments?.length) {
        const parts: Array<Record<string, unknown>> = [];
        const fileTexts: string[] = [];
        for (const att of turn.attachments) {
          if (att.kind === "image") {
            const img = parseImagePayload(att);
            if (img) parts.push({ type: "image_url", image_url: { url: img.dataUrl } });
          } else {
            fileTexts.push(fileAttachmentText(att));
          }
        }
        const combinedText = [turn.text, ...fileTexts].filter(Boolean).join("\n\n");
        if (combinedText) parts.unshift({ type: "text", text: combinedText });
        out.push({ role: "user", content: parts.length ? parts : turn.text });
      } else {
        out.push({ role: "user", content: turn.text });
      }
    } else if (turn.role === "assistant") {
      if (turn.toolCalls?.length) {
        out.push({
          role: "assistant",
          content: turn.text || null,
          tool_calls: turn.toolCalls.map((call) => ({
            id: call.id,
            type: "function",
            function: { name: call.name, arguments: JSON.stringify(call.arguments ?? {}) },
          })),
        });
      } else {
        out.push({ role: "assistant", content: turn.text });
      }
    } else if (turn.role === "tool" && turn.toolCallId) {
      out.push({ role: "tool", tool_call_id: turn.toolCallId, content: turn.text });
    }
  }
  return out;
}

function serializeAnthropicMessages(turns: readonly Turn[]): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (let i = 0; i < turns.length;) {
    const turn = turns[i]!;
    if (turn.role === "tool") {
      // Anthropic requires consecutive tool_result blocks to be grouped into a single user message.
      const blocks: Array<Record<string, unknown>> = [];
      while (i < turns.length && turns[i]!.role === "tool") {
        const current = turns[i]!;
        if (current.toolCallId) {
          blocks.push({
            type: "tool_result",
            tool_use_id: current.toolCallId,
            content: current.text,
            ...(current.failed ? { is_error: true } : {}),
          });
        }
        i += 1;
      }
      if (blocks.length) out.push({ role: "user", content: blocks });
      continue;
    }
    if (turn.role === "user" && turn.attachments?.length) {
      const blocks: Array<Record<string, unknown>> = [];
      const fileTexts: string[] = [];
      for (const att of turn.attachments) {
        if (att.kind === "image") {
          const img = parseImagePayload(att);
          if (img) {
            blocks.push({
              type: "image",
              source: { type: "base64", media_type: img.mimeType, data: img.base64 },
            });
          }
        } else {
          fileTexts.push(fileAttachmentText(att));
        }
      }
      const combinedText = [turn.text, ...fileTexts].filter(Boolean).join("\n\n");
      if (combinedText) blocks.push({ type: "text", text: combinedText });
      out.push({ role: "user", content: blocks.length ? blocks : turn.text });
    } else if (turn.role === "assistant" && turn.toolCalls?.length) {
      const blocks: Array<Record<string, unknown>> = [];
      if (turn.text) blocks.push({ type: "text", text: turn.text });
      for (const call of turn.toolCalls) {
        blocks.push({ type: "tool_use", id: call.id, name: call.name, input: call.arguments ?? {} });
      }
      out.push({ role: "assistant", content: blocks });
    } else {
      out.push({ role: turn.role, content: turn.text });
    }
    i += 1;
  }
  return out;
}

export function chatRequest(service: Service, key: string, model: string, turns: readonly Turn[], options?: ChatRequestOptions): Request {
  const anthropic = service.protocol === "anthropic";
  const tools = options?.tools?.length ? options.tools : undefined;
  const maxOut = options?.maxOutputTokens && options.maxOutputTokens > 0
    ? Math.min(options.maxOutputTokens, 128_000)
    : undefined;
  const payload: Record<string, unknown> = anthropic
    ? {
      model,
      messages: serializeAnthropicMessages(turns),
      stream: true,
      max_tokens: maxOut ?? MAX_OUTPUT_TOKENS,
      ...(options?.system?.trim() ? { system: options.system } : {}),
      ...(tools ? { tools: tools.map(({ name, description, parameters }) => ({ name, description, input_schema: parameters })) } : {}),
    }
    : {
      model,
      messages: serializeOpenAiMessages(turns, options?.system),
      stream: true,
      ...(maxOut ? { max_tokens: maxOut } : {}),
      ...(tools ? { tools: tools.map(({ name, description, parameters }) => ({ type: "function", function: { name, description, parameters } })) } : {}),
    };
  return {
    url: endpoint(service, anthropic ? "/messages" : "/chat/completions"),
    headers: { ...headers(service.protocol, key), "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(payload),
  };
}

/** Whether a provider error indicates the request exceeded the model's context window. */
export function isContextOverflowError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /context[_ ]length|maximum context|prompt is too long|too many tokens|exceeds.*context|context window|input is too long/i.test(message);
}

/** What a failed answer means. Bodies differ by vendor; most carry `error.message`. */
export function serviceError(
  status: number,
  body: string,
  headers?: Readonly<Record<string, string>>,
): ServiceError {
  let message = "";
  try {
    const parsed = JSON.parse(body) as { error?: { message?: unknown } | string; message?: unknown };
    const found = typeof parsed.error === "string" ? parsed.error : parsed.error?.message ?? parsed.message;
    if (typeof found === "string") message = found.slice(0, 300);
  } catch {
    // An HTML error page explains nothing to a reader.
  }
  const code = status === 401 || status === 403 ? "KEY_REJECTED"
    : status === 404 ? "NOT_FOUND"
    : status === 402 || status === 429 ? "LIMITED"
    : status === 408 || status >= 500 ? "SERVICE_DOWN"
    : "REQUEST_REJECTED";
  return new ServiceError(code, message, { status, ...(headers ? { headers } : {}) });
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

type PendingToolCall = { id: string; name: string; rawArgs: string; initialInput?: Record<string, unknown> };

export type StreamDelta = {
  text?: string;
  thinking?: string;
  end?: "stop" | "length" | "tool_calls";
};

function parseToolArgs(raw: string, fallback?: Record<string, unknown>): Record<string, unknown> {
  const trimmed = raw.trim();
  if (!trimmed) return fallback ?? {};
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : { value: parsed };
  } catch {
    return { _raw: trimmed };
  }
}

/**
 * Accumulates streamed text, thinking, and incremental tool-call fragments across
 * both OpenAI Chat Completions and Anthropic Messages SSE streams.
 */
export class StreamAccumulator {
  private readonly pending = new Map<number, PendingToolCall>();
  private finish: "stop" | "length" | "tool_calls" | null = null;
  private recordedUsage: TokenUsage | undefined;

  push(protocol: Protocol, data: string): StreamDelta {
    if (data === "[DONE]") return { end: this.finish ?? (this.pending.size ? "tool_calls" : "stop") };
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(data) as Record<string, unknown>;
    } catch {
      return {};
    }
    if (event.error) throw serviceError(500, data);

    if (protocol === "anthropic") {
      if (event.type === "message_start") {
        const u = (event.message as { usage?: Record<string, unknown> } | undefined)?.usage;
        if (u) {
          const input = typeof u.input_tokens === "number" ? u.input_tokens : 0;
          const output = typeof u.output_tokens === "number" ? u.output_tokens : 0;
          const cacheRead = typeof u.cache_read_input_tokens === "number" ? u.cache_read_input_tokens : 0;
          const cacheWrite = typeof u.cache_creation_input_tokens === "number" ? u.cache_creation_input_tokens : 0;
          this.recordedUsage = {
            input,
            output,
            ...(cacheRead ? { cacheRead } : {}),
            ...(cacheWrite ? { cacheWrite } : {}),
            total: input + output + cacheRead + cacheWrite,
          };
        }
        return {};
      }
      if (event.type === "content_block_start") {
        const idx = typeof event.index === "number" ? event.index : this.pending.size;
        const block = event.content_block as { type?: string; id?: string; name?: string; input?: unknown } | undefined;
        if (block?.type === "tool_use" && block.name) {
          const initialInput = block.input && typeof block.input === "object" && !Array.isArray(block.input)
            ? (block.input as Record<string, unknown>)
            : undefined;
          this.pending.set(idx, {
            id: block.id || `tool_${idx}`,
            name: block.name,
            rawArgs: "",
            ...(initialInput && Object.keys(initialInput).length ? { initialInput } : {}),
          });
        }
        return {};
      }
      if (event.type === "content_block_delta") {
        const idx = typeof event.index === "number" ? event.index : 0;
        const delta = event.delta as { type?: string; text?: string; thinking?: string; partial_json?: string } | undefined;
        if (delta?.type === "text_delta" && delta.text) return { text: delta.text };
        if (delta?.type === "thinking_delta" && delta.thinking) return { thinking: delta.thinking };
        if (delta?.type === "input_json_delta" && typeof delta.partial_json === "string") {
          const entry = this.pending.get(idx);
          if (entry) entry.rawArgs += delta.partial_json;
        }
        return {};
      }
      if (event.type === "message_delta") {
        const u = event.usage as Record<string, unknown> | undefined;
        if (u && typeof u.output_tokens === "number") {
          const prev = this.recordedUsage ?? { input: 0, output: 0, total: 0 };
          const output = u.output_tokens;
          const total = prev.input + output + (prev.cacheRead ?? 0) + (prev.cacheWrite ?? 0);
          this.recordedUsage = { ...prev, output, total };
        }
        const stopReason = (event.delta as { stop_reason?: string } | undefined)?.stop_reason;
        if (stopReason === "max_tokens") this.finish = "length";
        else if (stopReason === "tool_use") this.finish = "tool_calls";
        return this.finish === "length" ? { end: "length" } : {};
      }
      if (event.type === "message_stop") {
        return { end: this.finish ?? (this.pending.size ? "tool_calls" : "stop") };
      }
      return {};
    }

    const oaUsage = event.usage as Record<string, unknown> | undefined;
    if (oaUsage && (typeof oaUsage.prompt_tokens === "number" || typeof oaUsage.total_tokens === "number")) {
      const input = typeof oaUsage.prompt_tokens === "number" ? oaUsage.prompt_tokens : 0;
      const output = typeof oaUsage.completion_tokens === "number" ? oaUsage.completion_tokens : 0;
      const details = oaUsage.prompt_tokens_details as Record<string, unknown> | undefined;
      const cacheRead = typeof details?.cached_tokens === "number" ? details.cached_tokens : 0;
      const total = typeof oaUsage.total_tokens === "number" ? oaUsage.total_tokens : input + output;
      this.recordedUsage = { input, output, ...(cacheRead ? { cacheRead } : {}), total };
    }

    const [choice] = (event.choices ?? []) as Array<{
      delta?: {
        content?: unknown;
        reasoning_content?: unknown;
        reasoning?: unknown;
        tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }>;
      };
      finish_reason?: string | null;
    }>;
    if (!choice) return {};
    const delta = choice.delta;
    if (Array.isArray(delta?.tool_calls)) {
      for (const tc of delta.tool_calls) {
        const idx = typeof tc.index === "number" ? tc.index : this.pending.size;
        const existing = this.pending.get(idx) ?? { id: tc.id || `call_${idx}`, name: "", rawArgs: "" };
        if (tc.id) existing.id = tc.id;
        if (tc.function?.name) existing.name += tc.function.name;
        if (typeof tc.function?.arguments === "string") existing.rawArgs += tc.function.arguments;
        this.pending.set(idx, existing);
      }
    }
    const out: StreamDelta = {};
    if (typeof delta?.content === "string" && delta.content) out.text = delta.content;
    const thought = typeof delta?.reasoning_content === "string"
      ? delta.reasoning_content
      : typeof delta?.reasoning === "string"
        ? delta.reasoning
        : "";
    if (thought) out.thinking = thought;
    if (choice.finish_reason === "length") {
      this.finish = "length";
      out.end = "length";
    } else if (choice.finish_reason === "tool_calls" || choice.finish_reason === "function_call") {
      this.finish = "tool_calls";
    }
    return out;
  }

  usage(): TokenUsage | undefined {
    return this.recordedUsage;
  }

  toolCalls(): ToolCall[] {
    return [...this.pending.entries()]
      .sort(([a], [b]) => a - b)
      .filter(([, entry]) => entry.name.trim() !== "")
      .map(([, entry]) => ({
        id: entry.id,
        name: entry.name.trim(),
        arguments: parseToolArgs(entry.rawArgs, entry.initialInput),
      }));
  }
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
