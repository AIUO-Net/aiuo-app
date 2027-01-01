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
/** Auto-compaction character threshold (~25k tokens). */
export const AUTO_COMPACT_CHARS = 100_000;
/** Minimum messages since the last compaction before auto-compaction triggers. */
export const AUTO_COMPACT_MIN_MESSAGES = 8;

function clipString(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const omitted = text.length - limit;
  return `${text.slice(0, limit)}\n… [${omitted} chars truncated]`;
}

function sanitizeNode(node: unknown, maxFieldChars: number, depth: number): unknown {
  if (depth > 5 || node === null || node === undefined) return node;
  if (typeof node === "string") {
    // Preserve compact inline data-URI images up to 256 KB; clip oversized text blobs.
    if (/^data:image\//i.test(node)) return node.length <= 262_144 ? node : "[image omitted: too large]";
    return clipString(node, maxFieldChars);
  }
  if (Array.isArray(node)) {
    const capped = node.slice(0, 120).map((item) => sanitizeNode(item, maxFieldChars, depth + 1));
    return capped;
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

/** Whether the active conversation window has grown large enough to benefit from auto-compaction. */
export function shouldAutoCompact(messages: readonly ChatMessage[], thresholdChars = AUTO_COMPACT_CHARS): boolean {
  const active = messagesAfterCompaction(messages);
  const withoutMarker = active.filter((m) => !m.isCompaction);
  if (withoutMarker.length < AUTO_COMPACT_MIN_MESSAGES) return false;
  return estimateContextChars(active) >= thresholdChars;
}

/**
 * Convert stored `ChatMessage[]` into model-ready `Turn[]`:
 * - Respects the latest compaction summary boundary
 * - Condenses older tool outputs (beyond the 4 most recent) to save context tokens
 */
export function buildTurnsForModel(messages: readonly ChatMessage[]): Turn[] {
  const active = messagesAfterCompaction(messages);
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
      ...(m.toolCalls?.length ? { toolCalls: m.toolCalls } : {}),
    });
  }
  return turns;
}

/** Build a compact prompt asking the active model to summarize earlier messages cleanly. */
export function buildCompactionPrompt(messages: readonly ChatMessage[]): string {
  const active = messagesAfterCompaction(messages);
  const lines: string[] = [
    "Summarize the conversation so far into a concise, high-signal continuation brief.",
    "Preserve: user goals, key decisions, workspace files created/modified, important tool findings, and open questions.",
    "Keep it under 400 words in the same language the user uses.",
    "",
    "--- CONVERSATION ---",
  ];
  let budget = 24_000;
  for (const m of active) {
    if (m.isCompaction && m.compactionSummary) {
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
      const part = `Tool(${m.toolName ?? "tool"}, ${m.toolStatus ?? "success"}): ${m.text.slice(0, 400)}`;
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
