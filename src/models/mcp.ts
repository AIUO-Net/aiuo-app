import { eventData, readBaseUrl } from "./protocol";
import { streamChunks, type StreamFetch } from "./service";
import type { McpServerConfig, McpToolInfo, ToolDef } from "./types";

const MCP_PROTOCOL_VERSION = "2025-03-26";
const CLIENT_INFO = { name: "aiuo-app", version: "0.2.1" };

export class McpError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "McpError";
  }
}

function authHeaders(server: Pick<McpServerConfig, "headerName">, secret: string): Record<string, string> {
  const token = secret.trim();
  if (!token) return {};
  const headerName = server.headerName?.trim() || "Authorization";
  const value = headerName.toLowerCase() === "authorization" && !/^\S+\s+\S+/.test(token)
    ? `Bearer ${token}`
    : token;
  return { [headerName]: value };
}

function assertValidUrl(rawUrl: string): string {
  const parsed = readBaseUrl(rawUrl);
  if ("problem" in parsed) {
    throw new McpError(parsed.problem === "insecure"
      ? "Public MCP server URLs must use https://"
      : `Invalid MCP URL: ${rawUrl}`);
  }
  return parsed.url;
}

type JsonRpcResponse = {
  jsonrpc?: string;
  id?: number | string | null;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
};

function parseRpcReply(payload: unknown): unknown {
  const obj = payload as JsonRpcResponse | null;
  if (!obj || typeof obj !== "object") throw new McpError("Invalid JSON-RPC response");
  if (obj.error) throw new McpError(obj.error.message || `MCP error (${obj.error.code ?? "unknown"})`);
  return obj.result;
}

async function readSseForId(body: ReadableStream<Uint8Array>, expectedId: number): Promise<unknown> {
  let fallback: unknown = undefined;
  for await (const data of eventData(streamChunks(body))) {
    const trimmed = data.trim();
    if (!trimmed || trimmed === "[DONE]") continue;
    let parsed: JsonRpcResponse;
    try {
      parsed = JSON.parse(trimmed) as JsonRpcResponse;
    } catch {
      continue;
    }
    if (parsed.id === expectedId) return parseRpcReply(parsed);
    if (parsed.result !== undefined || parsed.error !== undefined) fallback = parsed;
  }
  if (fallback !== undefined) return parseRpcReply(fallback);
  throw new McpError("MCP SSE stream closed before returning a result");
}

class StreamableHttpSession {
  private sessionId: string | null = null;
  private nextId = 1;

  constructor(
    private readonly fetch: StreamFetch,
    private readonly url: string,
    private readonly extraHeaders: Record<string, string>,
  ) {}

  async request(method: string, params: Record<string, unknown> | undefined, signal: AbortSignal): Promise<unknown> {
    const id = this.nextId++;
    const response = await this.fetch(this.url, {
      method: "POST",
      headers: {
        ...this.extraHeaders,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
        ...(this.sessionId ? { "Mcp-Session-Id": this.sessionId } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }),
      signal,
    });
    const sid = response.headers?.get?.("mcp-session-id") ?? response.headers?.get?.("Mcp-Session-Id");
    if (sid) this.sessionId = sid;

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new McpError(errText.slice(0, 240) || `HTTP ${response.status}`, response.status);
    }

    const contentType = response.headers?.get?.("content-type") ?? "";
    if (/text\/event-stream/i.test(contentType) && response.body) {
      return readSseForId(response.body, id);
    }
    const text = await response.text();
    if (!text.trim()) return {};
    const parsed = JSON.parse(text) as JsonRpcResponse | JsonRpcResponse[];
    if (Array.isArray(parsed)) {
      const hit = parsed.find((item) => item.id === id) ?? parsed[0];
      return parseRpcReply(hit);
    }
    return parseRpcReply(parsed);
  }

  async notify(method: string, signal: AbortSignal): Promise<void> {
    try {
      await this.fetch(this.url, {
        method: "POST",
        headers: {
          ...this.extraHeaders,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
          ...(this.sessionId ? { "Mcp-Session-Id": this.sessionId } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", method }),
        signal,
      });
    } catch {
      // Notifications are fire-and-forget per MCP spec.
    }
  }
}

/**
 * Legacy MCP HTTP+SSE transport (2024-11-05): opens GET SSE stream to receive
 * an `endpoint` event, then sends JSON-RPC requests via POST and reads replies from SSE.
 */
async function withLegacySse<T>(
  fetch: StreamFetch,
  sseUrl: string,
  extraHeaders: Record<string, string>,
  signal: AbortSignal,
  run: (call: (method: string, params?: Record<string, unknown>) => Promise<unknown>, notify: (method: string) => Promise<void>) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort, { once: true });

  const response = await fetch(sseUrl, {
    method: "GET",
    headers: { ...extraHeaders, Accept: "text/event-stream" },
    signal: controller.signal,
  });
  if (!response.ok || !response.body) {
    signal.removeEventListener("abort", abort);
    throw new McpError(`SSE HTTP ${response.status}`, response.status);
  }

  let nextId = 1;
  let resolveEndpoint!: (url: string) => void;
  let rejectEndpoint!: (error: Error) => void;
  const endpointReady = new Promise<string>((resolve, reject) => {
    resolveEndpoint = resolve;
    rejectEndpoint = reject;
  });
  const waiters = new Map<number, { resolve(value: unknown): void; reject(err: Error): void }>();

  const reader = response.body.getReader();

  const pump = (async () => {
    const decoder = new TextDecoder();
    let rest = new Uint8Array(0);
    let eventName = "message";
    let dataLines: string[] = [];

    const dispatch = () => {
      if (!dataLines.length) {
        eventName = "message";
        return;
      }
      const payload = dataLines.join("\n").trim();
      const currentEvent = eventName;
      eventName = "message";
      dataLines = [];
      if (currentEvent === "endpoint" && payload) {
        try {
          resolveEndpoint(new URL(payload, sseUrl).toString());
        } catch {
          resolveEndpoint(payload);
        }
        return;
      }
      try {
        const msg = JSON.parse(payload) as JsonRpcResponse;
        if (typeof msg.id === "number") {
          const waiter = waiters.get(msg.id);
          if (waiter) {
            waiters.delete(msg.id);
            try {
              waiter.resolve(parseRpcReply(msg));
            } catch (err) {
              waiter.reject(err instanceof Error ? err : new McpError(String(err)));
            }
          }
        }
      } catch {
        // Ignore non-JSON keepalive or commentary events.
      }
    };

    try {
      for (;;) {
        const { done, value: chunk } = await reader.read();
        if (done) break;
        if (!chunk) continue;
        const bytes = new Uint8Array(rest.length + chunk.length);
        bytes.set(rest);
        bytes.set(chunk, rest.length);
        let start = 0;
        for (let i = 0; i < bytes.length; i += 1) {
          if (bytes[i] !== 10) continue;
          const line = decoder.decode(bytes.subarray(start, i)).replace(/\r$/, "");
          start = i + 1;
          if (line === "") dispatch();
          else if (line.startsWith("event:")) eventName = line.slice(6).trim();
          else if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));
        }
        rest = bytes.subarray(start);
      }
      if (dataLines.length) dispatch();
    } catch (error) {
      const err = error instanceof Error ? error : new McpError(String(error));
      rejectEndpoint(err);
      for (const waiter of waiters.values()) waiter.reject(err);
      waiters.clear();
    } finally {
      const closed = new McpError("SSE stream closed");
      rejectEndpoint(closed);
      for (const waiter of waiters.values()) waiter.reject(closed);
      waiters.clear();
    }
  })();

  try {
    const postUrl = await endpointReady;
    const call = async (method: string, params?: Record<string, unknown>) => {
      const id = nextId++;
      const pending = new Promise<unknown>((resolve, reject) => {
        waiters.set(id, { resolve, reject });
      });
      const post = await fetch(postUrl, {
        method: "POST",
        headers: { ...extraHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }),
        signal: controller.signal,
      });
      if (!post.ok) {
        waiters.delete(id);
        throw new McpError(`HTTP ${post.status}: ${(await post.text().catch(() => "")).slice(0, 200)}`, post.status);
      }
      // Some servers reply synchronously on POST instead of over the SSE stream.
      const ct = post.headers?.get?.("content-type") ?? "";
      if (/application\/json/i.test(ct)) {
        const bodyText = await post.text().catch(() => "");
        if (bodyText.trim()) {
          try {
            const parsed = JSON.parse(bodyText) as JsonRpcResponse;
            if (parsed.id === id) {
              waiters.delete(id);
              return parseRpcReply(parsed);
            }
          } catch {
            // Fall through to wait on SSE stream.
          }
        }
      }
      return pending;
    };

    const notify = async (method: string) => {
      try {
        await fetch(postUrl, {
          method: "POST",
          headers: { ...extraHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", method }),
          signal: controller.signal,
        });
      } catch {
        // Ignore notification errors.
      }
    };

    return await run(call, notify);
  } finally {
    signal.removeEventListener("abort", abort);
    controller.abort();
    await reader.cancel().catch(() => undefined);
    await pump.catch(() => undefined);
  }
}

async function runMcpSession<T>(
  fetch: StreamFetch,
  server: Pick<McpServerConfig, "url" | "transport" | "headerName">,
  secret: string,
  signal: AbortSignal,
  action: (call: (method: string, params?: Record<string, unknown>) => Promise<unknown>) => Promise<T>,
): Promise<T> {
  const url = assertValidUrl(server.url);
  const extraHeaders = authHeaders(server, secret);
  const initParams = { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO };

  const runStreamable = async () => {
    const session = new StreamableHttpSession(fetch, url, extraHeaders);
    await session.request("initialize", initParams, signal);
    await session.notify("notifications/initialized", signal);
    return action((method, params) => session.request(method, params, signal));
  };

  const runSse = () =>
    withLegacySse(fetch, url, extraHeaders, signal, async (call, notify) => {
      await call("initialize", initParams);
      await notify("notifications/initialized");
      return action(call);
    });

  if (server.transport === "streamable-http") return runStreamable();
  if (server.transport === "sse") return runSse();

  // Auto mode: prefer Streamable HTTP, fall back to Legacy SSE when server rejects POST.
  try {
    return await runStreamable();
  } catch (error) {
    if (signal.aborted) throw error;
    if (error instanceof McpError && (error.status === 404 || error.status === 405 || error.status === 406)) {
      return runSse();
    }
    throw error;
  }
}

function normalizeTools(raw: unknown): McpToolInfo[] {
  const obj = raw as { tools?: unknown } | null;
  if (!obj || !Array.isArray(obj.tools)) return [];
  return obj.tools.flatMap((entry) => {
    const item = entry as { name?: unknown; description?: unknown; inputSchema?: unknown } | null;
    if (!item || typeof item.name !== "string" || !item.name.trim()) return [];
    const schema = item.inputSchema && typeof item.inputSchema === "object" && !Array.isArray(item.inputSchema)
      ? (item.inputSchema as Record<string, unknown>)
      : { type: "object", properties: {} };
    return [{
      name: item.name.trim(),
      description: typeof item.description === "string" ? item.description : "",
      inputSchema: schema,
    }];
  });
}

/** Connect to a remote MCP server, initialize, and fetch its available tool definitions. */
export async function discoverMcpTools(
  fetch: StreamFetch,
  server: Pick<McpServerConfig, "url" | "transport" | "headerName">,
  secret: string,
  signal: AbortSignal,
): Promise<McpToolInfo[]> {
  return runMcpSession(fetch, server, secret, signal, async (call) => {
    const result = await call("tools/list", {});
    return normalizeTools(result);
  });
}

export type McpCallOutcome = {
  text: string;
  result: unknown;
  failed: boolean;
};

function extractMcpText(result: unknown): string {
  const obj = result as { content?: unknown } | null;
  if (obj && Array.isArray(obj.content)) {
    const lines = obj.content.flatMap((entry) => {
      const block = entry as { type?: string; text?: string; mimeType?: string; resource?: { text?: string; uri?: string } } | null;
      if (!block) return [];
      if (block.type === "text" && typeof block.text === "string") return [block.text];
      if (block.type === "image") return [`[image: ${block.mimeType ?? "image"}]`];
      if (block.type === "resource" && block.resource?.text) return [block.resource.text];
      return [JSON.stringify(block)];
    });
    if (lines.length) return lines.join("\n");
  }
  return typeof result === "string" ? result : JSON.stringify(result ?? {}, null, 2);
}

/** Execute one tool on a remote MCP server (`tools/call`). */
export async function callMcpTool(
  fetch: StreamFetch,
  server: Pick<McpServerConfig, "url" | "transport" | "headerName">,
  secret: string,
  toolName: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
): Promise<McpCallOutcome> {
  try {
    const result = await runMcpSession(fetch, server, secret, signal, (call) =>
      call("tools/call", { name: toolName, arguments: args }),
    );
    const isError = Boolean((result as { isError?: unknown } | null)?.isError);
    return { text: extractMcpText(result), result, failed: isError };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      text: `MCP error: ${message}`,
      result: { content: [{ type: "text", text: `MCP error: ${message}` }], isError: true },
      failed: true,
    };
  }
}

function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 20) || "mcp";
}

export type BoundMcpTool = {
  /** Model-safe function name (`mcp__<server>__<tool>`). */
  callName: string;
  /** Human-readable label shown in UI (`Server · tool`). */
  displayName: string;
  server: McpServerConfig;
  tool: McpToolInfo;
  def: ToolDef;
};

/** Map every enabled MCP server's discovered tools into collision-free OpenAI/Anthropic ToolDefs. */
export function buildMcpToolBindings(servers: readonly McpServerConfig[]): BoundMcpTool[] {
  const used = new Set<string>();
  const bindings: BoundMcpTool[] = [];
  for (const server of servers) {
    if (!server.enabled || !server.tools.length) continue;
    const serverSlug = slugify(server.name);
    for (const tool of server.tools) {
      const toolSlug = tool.name.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 36) || "tool";
      let callName = `mcp__${serverSlug}__${toolSlug}`.slice(0, 64);
      let suffix = 2;
      while (used.has(callName)) {
        callName = `mcp__${serverSlug}__${toolSlug.slice(0, 28)}_${suffix++}`.slice(0, 64);
      }
      used.add(callName);
      bindings.push({
        callName,
        displayName: `${server.name} · ${tool.name}`,
        server,
        tool,
        def: {
          name: callName,
          description: `[MCP: ${server.name}] ${tool.description || tool.name}`,
          parameters: tool.inputSchema,
        },
      });
    }
  }
  return bindings;
}
