import { DEFAULT_CONTEXT_WINDOW, DEFAULT_MAX_OUTPUT_TOKENS, type ModelMetadata } from "./models-dev";
import type { Turn } from "./protocol";
import type { ChatMessage } from "./types";

/** Maximum text characters persisted per tool result so chats.db stays lean. */
export const MAX_STORED_TOOL_TEXT = 12_000;
/** Maximum string field length kept inside structured `toolResult` JSON. */
export const MAX_STORED_FIELD_CHARS = 14_000;
/** Number of most recent tool results sent verbatim to the model; older ones are condensed. */
const VERBATIM_RECENT_TOOLS = 4;
/** Maximum chars of an older tool result kept in model context. */
const CONDENSED_TOOL_CHARS = 600;

/** Aligned with PI-Desktop `pi-runtime-estimates.ts` and `compaction-summary-budget.ts`. */
export const ESTIMATED_TEXT_CHARS_PER_TOKEN = 3.5;
export const COMPACTION_SUMMARY_CAP_TOKENS = 8_192;
export const COMPACTION_SUMMARY_CAP_FLOOR_TOKENS = 2_048;
export const COMPACTION_SUMMARY_CAP_RATIO = 0.05;
export const COMPACTION_SUMMARY_TARGET_MAX_TOKENS = 4_096;
export const COMPACTION_AUTO_RATIO = 0.80;
export const AUTO_COMPACT_MIN_MESSAGES = 6;
/** Legacy char threshold kept for direct callers without model metadata. */
export const AUTO_COMPACT_CHARS = 100_000;
/** Circuit breaker constants aligned with PI-Desktop `compaction-admission.ts`. */
export const COMPACTION_RAPID_REFILL_MAX_ROUNDS = 3;
export const COMPACTION_RAPID_REFILL_STREAK_LIMIT = 3;
export const COMPACTION_FAILURE_STREAK_LIMIT = 3;

export type CompactionReason = "threshold" | "manual" | "overflow";

export type ContextBudget = {
  contextWindow: number;
  outputReserve: number;
  hardLimit: number;
  autoThreshold: number;
  keepRecentTokens: number;
  summaryCapTokens: number;
  summaryTargetTokens: number;
};

export type ContextUsageEstimate = ContextBudget & {
  tokens: number;
  ratio: number;
  usageAnchored: boolean;
};

/** Count Han, Hiragana, Katakana, and Hangul characters (1:1 with PI-Desktop `compaction-summary-input.ts`). */
export function countCjkChars(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af)
    ) {
      count += 1;
    }
  }
  return count;
}

/** CJK-aware token estimate (1:1 with PI-Desktop `estimatePromptTextTokens`). */
export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / ESTIMATED_TEXT_CHARS_PER_TOKEN) + Math.ceil(countCjkChars(text) * 0.75);
}

/** Estimate tokens for one stored ChatMessage (including toolCalls / compactionSummary). */
export function estimateMessageTokens(message: ChatMessage): number {
  if (message.isCompaction) {
    return estimateTextTokens(message.compactionSummary ?? message.text) + 16;
  }
  let tokens = estimateTextTokens(message.text) + 8;
  if (message.toolCalls?.length) {
    tokens += estimateTextTokens(JSON.stringify(message.toolCalls));
  }
  return tokens;
}

/** Compute model-specific context budgets from `models.dev` metadata. */
export function computeContextBudget(meta?: Pick<ModelMetadata, "contextWindow" | "inputLimit" | "maxOutputTokens"> | null): ContextBudget {
  const contextWindow = Math.max(8_192, meta?.inputLimit ?? meta?.contextWindow ?? DEFAULT_CONTEXT_WINDOW);
  const rawMaxOut = meta?.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
  const outputReserve = Math.min(rawMaxOut, Math.floor(contextWindow * 0.25));
  const hardLimit = Math.max(4_096, contextWindow - outputReserve - 2_048);
  const autoThreshold = Math.floor(hardLimit * COMPACTION_AUTO_RATIO);
  const keepRecentTokens = Math.min(16_000, Math.floor(hardLimit * 0.20));
  const share = Math.floor(hardLimit * COMPACTION_SUMMARY_CAP_RATIO);
  const summaryCapTokens = Math.min(
    COMPACTION_SUMMARY_CAP_TOKENS,
    Math.max(COMPACTION_SUMMARY_CAP_FLOOR_TOKENS, share),
  );
  const summaryTargetTokens = Math.min(COMPACTION_SUMMARY_TARGET_MAX_TOKENS, Math.floor(summaryCapTokens * 0.6));
  return {
    contextWindow,
    outputReserve,
    hardLimit,
    autoThreshold,
    keepRecentTokens,
    summaryCapTokens,
    summaryTargetTokens,
  };
}

function clipString(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const omitted = text.length - limit;
  return `${text.slice(0, limit)}\n… [${omitted} chars truncated]`;
}

function sanitizeNode(node: unknown, maxFieldChars: number, depth: number): unknown {
  if (depth > 5 || node === null || node === undefined) return node;
  if (typeof node === "string") {
    if (/^data:image\//i.test(node)) return node.length <= 262_144 ? node : "[image omitted: too large]";
    return clipString(node, maxFieldChars);
  }
  if (Array.isArray(node)) {
    return node.slice(0, 120).map((item) => sanitizeNode(item, maxFieldChars, depth + 1));
  }
  if (typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      out[k] = sanitizeNode(v, maxFieldChars, depth + 1);
    }
    return out;
  }
  return node;
}

/** Bound a tool execution outcome before persisting it into SQLite. */
export function capToolPayload(
  text: string,
  result: unknown,
  maxText = MAX_STORED_TOOL_TEXT,
  maxField = MAX_STORED_FIELD_CHARS,
): { text: string; result: unknown } {
  return {
    text: clipString(text, maxText),
    result: sanitizeNode(result, maxField, 0),
  };
}

/** Slice messages starting from the latest compaction marker (inclusive). */
export function messagesAfterCompaction(messages: readonly ChatMessage[]): ChatMessage[] {
  let lastCompact = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]!.isCompaction) {
      lastCompact = i;
      break;
    }
  }
  return lastCompact >= 0 ? messages.slice(lastCompact) : [...messages];
}

/**
 * Drop tool results whose assistant toolCall is not in `messages`, preventing
 * provider rejections after slicing or retaining a recent tail (1:1 with `compaction-tail.ts`).
 */
export function pruneOrphanToolResults(messages: readonly ChatMessage[]): ChatMessage[] {
  const owned = new Set<string>();
  for (const m of messages) {
    if (m.role === "assistant" && m.toolCalls?.length) {
      for (const call of m.toolCalls) owned.add(call.id);
    }
  }
  return messages.filter((m) => m.role !== "tool" || (Boolean(m.toolCallId) && owned.has(m.toolCallId!)));
}

/**
 * Usage-anchored context occupancy estimate (1:1 with PI-Desktop `estimateContextTokens`):
 * anchors on the most recent assistant message's actual provider token usage when available,
 * estimating only trailing messages after it.
 */
export function estimateContextUsage(
  messages: readonly ChatMessage[],
  meta?: Pick<ModelMetadata, "contextWindow" | "inputLimit" | "maxOutputTokens"> | null,
): ContextUsageEstimate {
  const budget = computeContextBudget(meta);
  const active = messagesAfterCompaction(messages);

  let lastUsageIndex = -1;
  let anchorTokens = 0;
  for (let i = active.length - 1; i >= 0; i -= 1) {
    const m = active[i]!;
    if (m.role === "assistant" && m.usage && m.usage.total > 0) {
      const occupancy = m.usage.input + m.usage.output + (m.usage.cacheRead ?? 0) + (m.usage.cacheWrite ?? 0);
      anchorTokens = Math.max(occupancy, m.usage.total);
      lastUsageIndex = i;
      break;
    }
  }

  let tokens = 0;
  if (lastUsageIndex >= 0) {
    tokens = anchorTokens;
    for (let i = lastUsageIndex + 1; i < active.length; i += 1) {
      tokens += estimateMessageTokens(active[i]!);
    }
  } else {
    for (const m of active) tokens += estimateMessageTokens(m);
  }

  const ratio = budget.contextWindow > 0 ? Math.min(1, tokens / budget.contextWindow) : 0;
  return { ...budget, tokens, ratio, usageAnchored: lastUsageIndex >= 0 };
}

/** Estimate total character weight of the active context window. */
export function estimateContextChars(messages: readonly ChatMessage[]): number {
  const active = messagesAfterCompaction(messages);
  let total = 0;
  for (const m of active) {
    total += m.text.length;
    if (m.compactionSummary) total += m.compactionSummary.length;
    if (m.toolCalls?.length) total += JSON.stringify(m.toolCalls).length;
  }
  return total;
}

/**
 * Whether the active conversation window crossed the model's automatic compaction threshold.
 * When `meta` is supplied, uses the model's real `models.dev` context budget (`autoThreshold`);
 * otherwise falls back to the legacy character guard for bare callers.
 */
export function shouldAutoCompact(
  messages: readonly ChatMessage[],
  metaOrThreshold?: Pick<ModelMetadata, "contextWindow" | "inputLimit" | "maxOutputTokens"> | number | null,
): boolean {
  const active = messagesAfterCompaction(messages);
  const withoutMarker = active.filter((m) => !m.isCompaction);
  if (withoutMarker.length < AUTO_COMPACT_MIN_MESSAGES) return false;
  if (typeof metaOrThreshold === "number") {
    return estimateContextChars(active) >= metaOrThreshold;
  }
  if (metaOrThreshold) {
    const usage = estimateContextUsage(active, metaOrThreshold);
    return usage.tokens >= usage.autoThreshold;
  }
  return estimateContextChars(active) >= AUTO_COMPACT_CHARS;
}

/**
 * Convert stored `ChatMessage[]` into model-ready `Turn[]`:
 * - Respects the latest compaction summary boundary
 * - Prunes orphan tool results across boundaries
 * - Condenses older tool outputs (beyond the 4 most recent) to save context tokens
 */
export function buildTurnsForModel(messages: readonly ChatMessage[]): Turn[] {
  const active = pruneOrphanToolResults(messagesAfterCompaction(messages));
  const toolIndices: number[] = [];
  active.forEach((m, index) => {
    if (m.role === "tool") toolIndices.push(index);
  });
  const keepVerbatim = new Set(toolIndices.slice(-VERBATIM_RECENT_TOOLS));

  const turns: Turn[] = [];
  for (let i = 0; i < active.length; i += 1) {
    const m = active[i]!;
    if (m.isCompaction) {
      const summary = (m.compactionSummary ?? m.text).trim();
      if (summary) {
        turns.push({
          role: "user",
          text: `[Earlier conversation summary]\n${summary}`,
        });
      }
      continue;
    }
    if (m.role === "tool") {
      const text = keepVerbatim.has(i) || m.text.length <= CONDENSED_TOOL_CHARS
        ? m.text
        : `${m.text.slice(0, CONDENSED_TOOL_CHARS)}\n… [older tool output condensed; ${m.text.length} chars total]`;
      turns.push({
        role: "tool",
        text,
        ...(m.toolCallId ? { toolCallId: m.toolCallId } : {}),
        ...(m.toolName ? { toolName: m.toolName } : {}),
        ...(m.failed ? { failed: true } : {}),
      });
      continue;
    }
    turns.push({
      role: m.role,
      text: m.text,
      ...(m.attachments?.length ? { attachments: m.attachments } : {}),
      ...(m.toolCalls?.length ? { toolCalls: m.toolCalls } : {}),
    });
  }
  return turns;
}

export type CompactionPlan = {
  generation: number;
  tokensBefore: number;
  previousSummary?: string;
  toSummarize: ChatMessage[];
  retainedTail: ChatMessage[];
  readFiles: string[];
  modifiedFiles: string[];
  budget: ContextBudget;
};

/** Collect executed Read / Write / Edit workspace paths from summarized tool messages. */
function collectFileOps(messages: readonly ChatMessage[], prevRead: string[] = [], prevMod: string[] = []): { readFiles: string[]; modifiedFiles: string[] } {
  const read = new Set<string>(prevRead);
  const modified = new Set<string>(prevMod);
  for (const m of messages) {
    if (m.role !== "tool" || m.failed || m.toolStatus === "error" || m.toolStatus === "denied") continue;
    const args = m.toolArgs;
    const path = typeof args?.path === "string" ? args.path : typeof args?.file_path === "string" ? args.file_path : "";
    if (!path) continue;
    const lower = (m.toolName ?? "").toLowerCase();
    if (lower === "read") read.add(path);
    else if (lower === "write" || lower === "edit") modified.add(path);
  }
  return { readFiles: [...read].slice(0, 40), modifiedFiles: [...modified].slice(0, 40) };
}

/**
 * Plan a checkpoint compaction (aligned with PI-Desktop `prepareCompaction`):
 * splits the active window into `toSummarize` + `retainedTail` on a safe turn boundary,
 * carries forward generation count & touched file lists.
 */
export function planCompaction(
  messages: readonly ChatMessage[],
  meta?: Pick<ModelMetadata, "contextWindow" | "inputLimit" | "maxOutputTokens"> | null,
  reason: CompactionReason = "manual",
): CompactionPlan {
  const usage = estimateContextUsage(messages, meta);
  const active = messagesAfterCompaction(messages);
  const prevMarker = active[0]?.isCompaction ? active[0] : undefined;
  const body = prevMarker ? active.slice(1) : active;
  const generation = (prevMarker?.compactionMeta?.generation ?? 0) + 1;
  const previousSummary = prevMarker?.compactionSummary;

  // Manual compaction summarizes the entire active range (keeping no tail unless last message is an unanswered user request);
  // threshold/overflow compaction keeps a bounded recent tail on a clean user-turn boundary.
  let cutIndex = body.length;
  if (reason !== "manual" && body.length > 2) {
    let tailTokens = 0;
    let candidate = body.length;
    for (let i = body.length - 1; i >= 1; i -= 1) {
      tailTokens += estimateMessageTokens(body[i]!);
      if (body[i]!.role === "user") {
        candidate = i;
        if (tailTokens >= usage.keepRecentTokens) break;
      }
    }
    if (candidate > 0 && candidate < body.length) cutIndex = candidate;
  }

  const toSummarize = body.slice(0, cutIndex);
  const retainedTail = pruneOrphanToolResults(body.slice(cutIndex));
  const { readFiles, modifiedFiles } = collectFileOps(
    toSummarize,
    prevMarker?.compactionMeta?.readFiles,
    prevMarker?.compactionMeta?.modifiedFiles,
  );

  return {
    generation,
    tokensBefore: usage.tokens,
    ...(previousSummary ? { previousSummary } : {}),
    toSummarize,
    retainedTail,
    readFiles,
    modifiedFiles,
    budget: usage,
  };
}

export type CheckpointAdmission =
  | { ok: true }
  | { ok: false; code: "over_hard_limit" | "not_smaller" | "over_auto_threshold" };

/** Admission gate aligned with PI-Desktop `admitCheckpoint` (issue #3099). */
export function admitCheckpoint(input: {
  reason: CompactionReason;
  before: number;
  after: number;
  hardLimit: number;
  autoThreshold: number;
}): CheckpointAdmission {
  const before = input.reason === "overflow" ? Math.max(input.before, input.hardLimit) : input.before;
  if (input.after >= input.hardLimit) return { ok: false, code: "over_hard_limit" };
  if (input.after >= before) return { ok: false, code: "not_smaller" };
  if (input.reason === "threshold" && input.after >= input.autoThreshold) {
    return { ok: false, code: "over_auto_threshold" };
  }
  return { ok: true };
}

/** Circuit breaker aligned with PI-Desktop `CompactionCircuitBreaker`. */
export class CompactionCircuitBreaker {
  private failureStreak = 0;
  private failureKey: string | undefined;
  private rapidRefillStreak = 0;
  private roundsSinceCheckpoint = Infinity;
  private probe = false;

  noteUserPrompt(): void {
    this.probe = true;
  }

  noteModelRound(): void {
    this.roundsSinceCheckpoint += 1;
  }

  canAutoCompact(reason: CompactionReason, bindingKey: string): boolean {
    if (reason === "manual") return true;
    if (this.failureStreak >= COMPACTION_FAILURE_STREAK_LIMIT && this.failureKey === bindingKey) return false;
    const probe = this.probe;
    this.probe = false;
    if (
      this.rapidRefillStreak >= COMPACTION_RAPID_REFILL_STREAK_LIMIT &&
      this.roundsSinceCheckpoint <= COMPACTION_RAPID_REFILL_MAX_ROUNDS &&
      !probe
    ) {
      return false;
    }
    return true;
  }

  recordSuccess(reason: CompactionReason): void {
    this.failureStreak = 0;
    this.failureKey = undefined;
    if (reason === "manual") {
      this.rapidRefillStreak = 0;
    } else if (this.roundsSinceCheckpoint <= COMPACTION_RAPID_REFILL_MAX_ROUNDS) {
      this.rapidRefillStreak += 1;
    } else {
      this.rapidRefillStreak = 0;
    }
    this.roundsSinceCheckpoint = 0;
  }

  recordFailure(reason: CompactionReason, bindingKey: string): void {
    if (reason === "manual") return;
    if (this.failureKey !== bindingKey) {
      this.failureKey = bindingKey;
      this.failureStreak = 0;
    }
    this.failureStreak += 1;
  }
}

/** Append a bounded file-operations appendix onto a compaction summary (1:1 with PI-Desktop). */
export function appendFileAppendix(summary: string, readFiles: readonly string[], modifiedFiles: readonly string[]): string {
  if (!readFiles.length && !modifiedFiles.length) return summary;
  const extra: string[] = [];
  if (modifiedFiles.length) extra.push(`Modified workspace files: ${modifiedFiles.join(", ")}`);
  const readOnly = readFiles.filter((p) => !modifiedFiles.includes(p));
  if (readOnly.length) extra.push(`Read workspace files: ${readOnly.join(", ")}`);
  return extra.length ? `${summary.trim()}\n\n${extra.join("\n")}` : summary;
}

/** Build a compact, budget-aware prompt asking the active model to summarize earlier messages cleanly. */
export function buildCompactionPrompt(
  messages: readonly ChatMessage[],
  options?: { previousSummary?: string; targetTokens?: number },
): string {
  const active = messagesAfterCompaction(messages);
  const targetWords = Math.max(180, Math.min(800, Math.floor((options?.targetTokens ?? 1_500) * 0.6)));
  const lines: string[] = [
    "Summarize the conversation so far into a concise, high-signal continuation brief.",
    "Preserve: user goals, key decisions, workspace files created/modified, important tool findings, and open questions.",
    `Keep it under ${targetWords} words in the same language the user uses.`,
    "",
  ];
  if (options?.previousSummary) {
    lines.push("--- PREVIOUS SUMMARY ---", options.previousSummary.slice(0, 4_000), "");
  }
  lines.push("--- CONVERSATION ---");
  let budget = 24_000;
  for (const m of active) {
    if (m.isCompaction && m.compactionSummary) {
      if (options?.previousSummary) continue;
      const part = `[Previous summary]: ${m.compactionSummary.slice(0, 2000)}`;
      lines.push(part);
      budget -= part.length;
    } else if (m.role === "user") {
      const part = `User: ${m.text.slice(0, 1500)}`;
      lines.push(part);
      budget -= part.length;
    } else if (m.role === "assistant" && m.text.trim()) {
      const part = `Assistant: ${m.text.slice(0, 1500)}`;
      lines.push(part);
      budget -= part.length;
    } else if (m.role === "tool") {
      const part = `Tool(${m.toolName ?? "tool"}, ${m.toolStatus ?? "success"}): ${m.text.slice(0, 450)}`;
      lines.push(part);
      budget -= part.length;
    }
    if (budget <= 0) break;
  }
  return lines.join("\n");
}

/** Deterministic local fallback summary used if the model cannot be reached during compaction. */
export function fallbackCompactionSummary(messages: readonly ChatMessage[]): string {
  const active = messagesAfterCompaction(messages);
  const userPrompts = active.filter((m) => m.role === "user").slice(-5).map((m) => `- ${m.text.trim().slice(0, 180)}`);
  const lastAssistant = [...active].reverse().find((m) => m.role === "assistant" && !m.isCompaction && m.text.trim());
  const toolsUsed = [...new Set(active.filter((m) => m.role === "tool" && m.toolName).map((m) => m.toolName!))];
  const parts: string[] = [];
  if (userPrompts.length) parts.push(`Recent requests:\n${userPrompts.join("\n")}`);
  if (toolsUsed.length) parts.push(`Tools used: ${toolsUsed.join(", ")}`);
  if (lastAssistant) parts.push(`Latest conclusion:\n${lastAssistant.text.trim().slice(0, 600)}`);
  return parts.join("\n\n") || "Earlier conversation compacted.";
}
