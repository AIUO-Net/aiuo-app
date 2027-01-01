import type { LanMessage } from "@/racp";

export type RichAttachment = {
  kind: "file" | "image" | "session";
  name: string;
  size?: number;
  ref?: string;
  mimeType?: string;
  inlinePath?: string;
  lineRange?: { start: number; end?: number };
};

export type RichUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  reasoningTokens?: number;
  totalTokens: number;
  costTotal?: number;
};

export type HostedSearchRound = {
  id?: string;
  query?: string;
  queries?: string[];
  status?: string;
  results?: Array<{ title?: string; url?: string }>;
};

export type HostedSearch = {
  status: "searching" | "completed" | "failed";
  rounds: HostedSearchRound[];
};

/**
 * Full conversation message hydrated from RACP `session/attach` / `session/history`,
 * while staying structurally compatible with `LanMessage` for older hosts and local chats.
 */
export type RichMessage = Omit<LanMessage, "attachments"> & {
  turnId?: string;
  attachments?: RichAttachment[];
  thinking?: string;
  createdAt?: string;
  status?: "streaming" | "complete" | "error" | "aborted";
  outputTruncated?: boolean;
  modelId?: string;
  responseModelId?: string;
  usage?: RichUsage;
  responseDurationMs?: number;
  errorMessage?: string;
  command?: string;
  skillMentions?: Array<{ start: number; end: number; id: string }>;
  agentMentions?: Array<{ start: number; end: number; name: string }>;
  toolName?: string;
  toolCallId?: string;
  toolStatus?: "running" | "success" | "error" | "denied";
  toolArgs?: unknown;
  toolResult?: unknown;
  toolDurationMs?: number;
  isError?: boolean;
  parentToolCallId?: string;
  nestedParentToolCallId?: string;
  agentName?: string;
  hostedSearch?: HostedSearch;
  isCompaction?: boolean;
  compactionSummary?: string;
  sessionMessage?: boolean;
  steering?: boolean;
};

export type RacpItemLike = {
  id: string;
  turnId?: string;
  itemType: "message" | "tool" | "compaction";
  status: "streaming" | "completed";
  createdAt: string;
  parentToolCallId?: string;
  nestedParentToolCallId?: string;
  agentName?: string;
  content: unknown;
};

const SUMMARY_KEYS = [
  "command", "cmd", "file_path", "filePath", "path", "pattern", "query",
  "url", "prompt", "description", "task", "subagent_type", "agent", "title",
] as const;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function summarizeToolArgs(args: unknown): string {
  const rec = asRecord(args);
  if (!rec) return "";
  for (const key of SUMMARY_KEYS) {
    const val = rec[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim().split("\n", 1)[0]!.slice(0, 200);
    }
  }
  return "";
}

function parseAttachments(raw: unknown): RichAttachment[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const out: RichAttachment[] = [];
  for (const entry of raw) {
    const rec = asRecord(entry);
    if (!rec) continue;
    const kind = rec.kind === "image" || rec.kind === "file" || rec.kind === "session" ? rec.kind : "file";
    const rawRef =
      typeof rec.ref === "string" && rec.ref ? rec.ref
        : typeof rec.path === "string" && rec.path ? rec.path
          : typeof rec.localReference === "string" && rec.localReference ? rec.localReference
            : typeof rec.data === "string" && rec.data
              ? (/^data:image\//i.test(rec.data) ? rec.data : `data:${typeof rec.mimeType === "string" ? rec.mimeType : "image/png"};base64,${rec.data}`)
              : undefined;
    const name = typeof rec.name === "string" && rec.name ? rec.name : rawRef ? rawRef.split(/[\\/]/).pop() ?? "file" : "file";
    const lineRaw = asRecord(rec.lineRange);
    const lineRange = lineRaw && typeof lineRaw.start === "number"
      ? { start: lineRaw.start, ...(typeof lineRaw.end === "number" ? { end: lineRaw.end } : {}) }
      : undefined;
    out.push({
      kind,
      name,
      ...(rawRef ? { ref: rawRef } : {}),
      ...(typeof rec.mimeType === "string" && rec.mimeType ? { mimeType: rec.mimeType } : {}),
      ...(typeof rec.size === "number" && Number.isFinite(rec.size) ? { size: rec.size } : {}),
      ...(typeof rec.inlinePath === "string" && rec.inlinePath ? { inlinePath: rec.inlinePath } : {}),
      ...(lineRange ? { lineRange } : {}),
    });
  }
  return out.length ? out : undefined;
}

function parseUsage(raw: unknown): RichUsage | undefined {
  const rec = asRecord(raw);
  if (!rec || typeof rec.totalTokens !== "number") return undefined;
  const cost = asRecord(rec.cost);
  return {
    inputTokens: typeof rec.inputTokens === "number" ? rec.inputTokens : 0,
    outputTokens: typeof rec.outputTokens === "number" ? rec.outputTokens : 0,
    ...(typeof rec.cacheReadTokens === "number" ? { cacheReadTokens: rec.cacheReadTokens } : {}),
    ...(typeof rec.reasoningTokens === "number" ? { reasoningTokens: rec.reasoningTokens } : {}),
    totalTokens: rec.totalTokens,
    ...(typeof cost?.total === "number" ? { costTotal: cost.total } : {}),
  };
}

function parseHostedSearch(raw: unknown): HostedSearch | undefined {
  const rec = asRecord(raw);
  if (!rec || !Array.isArray(rec.rounds) || !rec.rounds.length) return undefined;
  const status = rec.status === "searching" || rec.status === "failed" ? rec.status : "completed";
  const rounds: HostedSearchRound[] = rec.rounds.flatMap((entry) => {
    const r = asRecord(entry);
    if (!r) return [];
    const queries = Array.isArray(r.queries) ? r.queries.filter((q): q is string => typeof q === "string") : undefined;
    const results = Array.isArray(r.results)
      ? r.results.flatMap((res) => {
        const rr = asRecord(res);
        if (!rr) return [];
        return [{ ...(typeof rr.title === "string" ? { title: rr.title } : {}), ...(typeof rr.url === "string" ? { url: rr.url } : {}) }];
      })
      : undefined;
    return [{
      ...(typeof r.id === "string" ? { id: r.id } : {}),
      ...(typeof r.query === "string" ? { query: r.query } : {}),
      ...(queries?.length ? { queries } : {}),
      ...(typeof r.status === "string" ? { status: r.status } : {}),
      ...(results?.length ? { results } : {}),
    }];
  });
  return rounds.length ? { status, rounds } : undefined;
}

function parseErrorMessage(raw: unknown): string | undefined {
  if (typeof raw === "string" && raw.trim()) return raw.trim();
  const rec = asRecord(raw);
  if (!rec) return undefined;
  const msg = typeof rec.message === "string" ? rec.message.trim() : "";
  const code = typeof rec.code === "string" ? rec.code.trim() : "";
  return msg || code || undefined;
}

function parseMentions<K extends "id" | "name">(
  raw: unknown,
  key: K,
): Array<{ start: number; end: number } & Record<K, string>> | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const out: Array<{ start: number; end: number } & Record<K, string>> = [];
  for (const item of raw) {
    const rec = asRecord(item);
    if (rec && typeof rec.start === "number" && typeof rec.end === "number" && typeof rec[key] === "string") {
      out.push({ start: rec.start, end: rec.end, [key]: rec[key] } as { start: number; end: number } & Record<K, string>);
    }
  }
  return out.length ? out : undefined;
}

/**
 * Convert a RACP `session/attach` or `session/history` item into a `RichMessage`.
 * Returns `null` for non-visible internal records (e.g. `modelSystem`).
 */
export function richMessageFromItem(item: RacpItemLike): RichMessage | null {
  if (item.itemType === "compaction") {
    const rec = asRecord(item.content);
    const summary = typeof rec?.summary === "string" ? rec.summary : typeof rec?.content === "string" ? rec.content : "";
    return {
      id: item.id,
      role: "assistant",
      text: "",
      createdAt: item.createdAt,
      isCompaction: true,
      ...(summary ? { compactionSummary: summary } : {}),
    };
  }
  const msg = asRecord(item.content);
  if (!msg) return null;
  if (msg.modelSystem) return null;
  if (msg.isCompaction === true) {
    const summary = typeof msg.compactionSummary === "string"
      ? msg.compactionSummary
      : typeof msg.content === "string"
        ? msg.content
        : "";
    return {
      id: typeof msg.id === "string" && msg.id ? msg.id : item.id,
      role: "assistant",
      text: "",
      createdAt: typeof msg.createdAt === "string" ? msg.createdAt : item.createdAt,
      isCompaction: true,
      ...(summary ? { compactionSummary: summary } : {}),
    };
  }

  const rawRole = msg.role;
  const isTool = item.itemType === "tool" || rawRole === "tool" || (typeof msg.toolName === "string" && !rawRole);
  if (!isTool && rawRole !== "user" && rawRole !== "assistant") return null;

  const role: RichMessage["role"] = isTool ? "tool" : (rawRole as "user" | "assistant");
  const toolName = typeof msg.toolName === "string" ? msg.toolName : undefined;
  const contentText = typeof msg.content === "string" ? msg.content : "";
  const text = role === "tool" ? (toolName ?? contentText) : contentText;
  const toolArgs = msg.toolArgs ?? msg.args;
  const toolResult = msg.toolResult ?? msg.partialResult ?? (role === "tool" && contentText ? contentText : undefined);
  const toolStatus =
    msg.toolStatus === "running" || msg.toolStatus === "success" || msg.toolStatus === "error" || msg.toolStatus === "denied"
      ? msg.toolStatus
      : item.status === "streaming" && role === "tool"
        ? "running"
        : undefined;
  const isError = msg.isError === true || toolStatus === "error" || toolStatus === "denied";
  const summary = role === "tool" ? summarizeToolArgs(toolArgs) : undefined;
  const attachments = parseAttachments(msg.attachments);
  const thinking = typeof msg.thinking === "string" && msg.thinking ? msg.thinking : undefined;
  const usage = parseUsage(msg.usage);
  const hostedSearch = parseHostedSearch(msg.hostedSearch);
  const errorMessage = parseErrorMessage(msg.error);
  const skillMentions = parseMentions(msg.skillMentions, "id");
  const agentMentions = parseMentions(msg.agentMentions, "name");
  const parentToolCallId = typeof msg.parentToolCallId === "string" ? msg.parentToolCallId : item.parentToolCallId;
  const nestedParentToolCallId = typeof msg.nestedParentToolCallId === "string" ? msg.nestedParentToolCallId : item.nestedParentToolCallId;
  const agentName = typeof msg.agentName === "string" ? msg.agentName : item.agentName;
  const rawTurnId = typeof msg.turnId === "string" ? msg.turnId : item.turnId;
  const turnId = typeof rawTurnId === "string" && rawTurnId.trim() ? rawTurnId.trim() : undefined;
  const status =
    msg.status === "streaming" || msg.status === "complete" || msg.status === "error" || msg.status === "aborted"
      ? msg.status
      : item.status === "streaming"
        ? "streaming"
        : "complete";

  return {
    id: typeof msg.id === "string" && msg.id ? msg.id : item.id,
    role,
    text,
    ...(turnId ? { turnId } : {}),
    ...(attachments ? { attachments } : {}),
    ...(summary ? { summary } : {}),
    ...(isError ? { failed: true, isError: true } : {}),
    ...(thinking ? { thinking } : {}),
    createdAt: typeof msg.createdAt === "string" ? msg.createdAt : item.createdAt,
    status,
    ...(msg.outputTruncated === true ? { outputTruncated: true } : {}),
    ...(typeof msg.modelId === "string" ? { modelId: msg.modelId } : {}),
    ...(typeof msg.responseModelId === "string" ? { responseModelId: msg.responseModelId } : {}),
    ...(usage ? { usage } : {}),
    ...(typeof msg.responseDurationMs === "number" ? { responseDurationMs: msg.responseDurationMs } : {}),
    ...(errorMessage ? { errorMessage } : {}),
    ...(typeof msg.command === "string" ? { command: msg.command } : {}),
    ...(skillMentions ? { skillMentions } : {}),
    ...(agentMentions ? { agentMentions } : {}),
    ...(toolName ? { toolName } : {}),
    ...(typeof msg.toolCallId === "string" ? { toolCallId: msg.toolCallId } : {}),
    ...(toolStatus ? { toolStatus } : {}),
    ...(toolArgs !== undefined ? { toolArgs } : {}),
    ...(toolResult !== undefined ? { toolResult } : {}),
    ...(typeof msg.toolDurationMs === "number" ? { toolDurationMs: msg.toolDurationMs } : {}),
    ...(parentToolCallId ? { parentToolCallId } : {}),
    ...(nestedParentToolCallId ? { nestedParentToolCallId } : {}),
    ...(agentName ? { agentName } : {}),
    ...(hostedSearch ? { hostedSearch } : {}),
    ...(msg.sessionMessage != null ? { sessionMessage: true } : {}),
    ...(msg.steering === true ? { steering: true } : {}),
  };
}

/** Merge completed snapshot items with currently streaming active items (preserving order). */
export function mergeSnapshotItems(
  items: readonly RacpItemLike[],
  activeItems: readonly RacpItemLike[] = [],
): { messages: RichMessage[]; liveAssistant: RichMessage | null } {
  const byId = new Map<string, RichMessage>();
  const toolIdByCallId = new Map<string, string>();
  const order: string[] = [];

  const upsert = (rich: RichMessage, isActiveStreaming: boolean) => {
    const existingToolId = rich.role === "tool" && rich.toolCallId ? toolIdByCallId.get(rich.toolCallId) : undefined;
    const existing = byId.get(rich.id) ?? (existingToolId ? byId.get(existingToolId) : undefined);
    // Never let a stale streaming active item downgrade an already-completed snapshot tool.
    if (isActiveStreaming && existing && existing.status !== "streaming" && existing.toolStatus !== "running") {
      return;
    }
    if (existingToolId && existingToolId !== rich.id) {
      const idx = order.indexOf(existingToolId);
      byId.delete(existingToolId);
      if (idx >= 0) order[idx] = rich.id;
      else order.push(rich.id);
    } else if (!byId.has(rich.id)) {
      order.push(rich.id);
    }
    byId.set(rich.id, rich);
    if (rich.role === "tool" && rich.toolCallId) {
      toolIdByCallId.set(rich.toolCallId, rich.id);
    }
  };

  for (const item of items) {
    const rich = richMessageFromItem(item);
    if (!rich) continue;
    upsert(rich, false);
  }
  let liveAssistant: RichMessage | null = null;
  for (const item of activeItems) {
    const rich = richMessageFromItem(item);
    if (!rich) continue;
    if (rich.role === "assistant" && !rich.parentToolCallId && item.status === "streaming") {
      liveAssistant = rich;
      // Don't duplicate a streaming top-level assistant message that is rendered via liveText/liveThinking.
      continue;
    }
    upsert(rich, item.status === "streaming");
  }
  return { messages: order.map((id) => byId.get(id)!), liveAssistant };
}
