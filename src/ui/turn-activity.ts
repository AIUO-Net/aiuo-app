import { t } from "@/i18n";
import { toolKind } from "@/lib/tools";
import type { HostedSearch, RichMessage } from "@/machines/messages";
import type { ToolImage } from "@/machines/tool-presentation";
import type { Block, TurnChangedFile } from "@/machines/transcript";

import type { IconName } from "./Icon";
import { toolIcon, toolWord } from "./tool-copy";

export type TranscriptEntry =
  | (Block & { copy?: string; note?: string })
  | { kind: "pending"; id: string; text: string; state: "sending" | "sent" | "failed"; reason?: string }
  | { kind: "live"; id: string; text: string }
  | { kind: "liveThinking"; id: string; text: string }
  | { kind: "working"; id: string; name: string; detail: string; args?: unknown; partialResult?: unknown }
  | { kind: "problem"; id: string; title: string; detail: string; retry?: boolean };

export type TurnActivityItem =
  | {
      kind: "tool";
      id: string;
      step: RichMessage;
      childrenRows?: readonly RichMessage[];
      toolName: string;
      detail: string;
      title: string;
      icon: IconName;
      status: "running" | "success" | "error" | "stopped";
      durationMs?: number;
      isSubagent: boolean;
    }
  | {
      kind: "thinking";
      id: string;
      text: string;
      live: boolean;
      excerpt: string;
      durationMs?: number;
    }
  | {
      kind: "search";
      id: string;
      search: HostedSearch;
      title: string;
      status: "running" | "success" | "error";
    }
  | {
      kind: "note";
      id: string;
      text: string;
      excerpt: string;
    };

export type TurnActivityGroup = {
  id: string;
  items: TurnActivityItem[];
  running: boolean;
  stopped: boolean;
  failed: number;
  durationMs: number;
  /** True when the turn only has a generic "Working" placeholder with no concrete steps yet. */
  placeholderOnly: boolean;
  generatedImages?: ToolImage[];
  turnChanges?: TurnChangedFile[];
};

export type DisplayEntry =
  | Exclude<TranscriptEntry, { kind: "steps" | "liveThinking" | "working" }>
  | { kind: "activity"; id: string; activity: TurnActivityGroup };

export function formatActivityDuration(ms: number | undefined): string {
  if (!ms || ms < 1000) return "";
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return t("activityDurationSec", { sec: totalSec });
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return sec ? t("activityDurationMinSec", { min, sec }) : t("activityDurationMin", { min });
}

export function activityExcerpt(text: string, latest = false, maxChars = 160): string {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return "";
  const chosen = latest ? lines[lines.length - 1]! : lines[0]!;
  return chosen.replace(/^#+\s*/, "").replace(/[*_`]/g, "").slice(0, maxChars);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toolDetail(step: RichMessage): string {
  if (step.summary?.trim()) return step.summary.trim();
  const args = asRecord(step.toolArgs);
  if (!args) return "";
  for (const key of ["command", "cmd", "file_path", "filePath", "path", "pattern", "query", "url", "description", "prompt"]) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim().split("\n", 1)[0]!.slice(0, 200);
    }
  }
  return "";
}

function toolTimelineIcon(name: string): IconName {
  if (toolKind(name) === "run") return "terminalBox";
  return toolIcon(name);
}

function toolTimelineTitle(name: string, detail: string): string {
  if (toolKind(name) === "run") {
    return detail || toolWord(name);
  }
  const word = toolWord(name);
  return detail ? `${word} ${detail}` : word;
}

function toolItemStatus(step: RichMessage): "running" | "success" | "error" | "stopped" {
  if (step.toolStatus === "running") return "running";
  if (step.toolStatus === "denied" || step.status === "aborted") return "stopped";
  if (step.failed || step.isError || step.toolStatus === "error") return "error";
  return "success";
}

function toToolItem(step: RichMessage, childrenRows?: readonly RichMessage[]): Extract<TurnActivityItem, { kind: "tool" }> {
  const toolName = step.toolName ?? step.text ?? "";
  const detail = toolDetail(step);
  return {
    kind: "tool",
    id: step.id,
    step,
    ...(childrenRows?.length ? { childrenRows } : {}),
    toolName,
    detail,
    title: toolTimelineTitle(toolName, detail),
    icon: toolTimelineIcon(toolName),
    status: toolItemStatus(step),
    ...(step.toolDurationMs !== undefined ? { durationMs: step.toolDurationMs } : {}),
    isSubagent: toolName === "Task" || toolName === "Agent" || Boolean(step.agentName),
  };
}

function searchSummary(search: HostedSearch): string {
  const queries = search.rounds.flatMap((r) => (r.queries?.length ? r.queries : r.query ? [r.query] : []));
  return queries.join(" · ");
}

function toSearchItem(id: string, search: HostedSearch): Extract<TurnActivityItem, { kind: "search" }> {
  const title = searchSummary(search) || t("hostedSearch");
  const status = search.status === "searching" ? "running" : search.status === "failed" ? "error" : "success";
  return { kind: "search", id, search, title, status };
}

function hasAssistantBody(entry: Extract<TranscriptEntry, { kind: "text" }>): boolean {
  const { message } = entry;
  return Boolean(
    message.text.trim() ||
    message.attachments?.length ||
    message.errorMessage ||
    entry.generatedImages?.length ||
    entry.turnChanges?.length,
  );
}

function isGenericWorking(entry: Extract<TranscriptEntry, { kind: "working" }>): boolean {
  return !entry.detail.trim() && entry.args === undefined && entry.partialResult === undefined && entry.name === t("working");
}

function finalizeGroup(
  id: string,
  items: TurnActivityItem[],
  opts: {
    hasWorkingPlaceholder: boolean;
    stopped: boolean;
    generatedImages: ToolImage[];
    turnChanges: TurnChangedFile[];
  },
): TurnActivityGroup {
  const running =
    opts.hasWorkingPlaceholder ||
    items.some(
      (item) =>
        (item.kind === "tool" && item.status === "running") ||
        (item.kind === "thinking" && item.live) ||
        (item.kind === "search" && item.status === "running"),
    );
  const failed = items.filter((item) => item.kind === "tool" && item.status === "error").length;
  const anyStopped =
    opts.stopped ||
    items.some((item) => item.kind === "tool" && item.status === "stopped");
  const durationMs = items.reduce(
    (sum, item) => sum + ((item.kind === "tool" || item.kind === "thinking") && item.durationMs ? item.durationMs : 0),
    0,
  );
  return {
    id,
    items,
    running,
    stopped: !running && anyStopped,
    failed,
    durationMs,
    placeholderOnly: items.length === 0 && opts.hasWorkingPlaceholder,
    ...(opts.generatedImages.length ? { generatedImages: opts.generatedImages } : {}),
    ...(opts.turnChanges.length ? { turnChanges: opts.turnChanges } : {}),
  };
}

/**
 * Groups consecutive turn processing entries (`steps`, `liveThinking`, `working`,
 * and any leading `thinking`/`hostedSearch` on the following assistant message)
 * into compact Antigravity-style turn activity rows while preserving exact chat
 * ordering and stable turn-anchored IDs across live streaming updates.
 */
export function groupTranscriptEntries(entries: readonly TranscriptEntry[]): DisplayEntry[] {
  const out: DisplayEntry[] = [];
  let anchorId = "root";
  let slotIndex = 0;

  let items: TurnActivityItem[] = [];
  let hasWorkingPlaceholder = false;
  let stopped = false;
  let generatedImages: ToolImage[] = [];
  let turnChanges: TurnChangedFile[] = [];

  const hasPendingActivity = () => items.length > 0 || hasWorkingPlaceholder;

  const flushActivity = () => {
    if (!hasPendingActivity()) return;
    const id = `activity:${anchorId}:${slotIndex}`;
    slotIndex += 1;
    out.push({
      kind: "activity",
      id,
      activity: finalizeGroup(id, items, {
        hasWorkingPlaceholder,
        stopped,
        generatedImages,
        turnChanges,
      }),
    });
    items = [];
    hasWorkingPlaceholder = false;
    stopped = false;
    generatedImages = [];
    turnChanges = [];
  };

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    if (entry.kind === "user" || entry.kind === "pending" || entry.kind === "compaction") {
      flushActivity();
      out.push(entry);
      anchorId = entry.id;
      slotIndex = 0;
      continue;
    }

    if (entry.kind === "problem") {
      flushActivity();
      out.push(entry);
      continue;
    }

    if (entry.kind === "steps") {
      for (const step of entry.steps) {
        if (step.role === "tool") {
          const children = step.toolCallId ? entry.childrenByToolCallId[step.toolCallId] : undefined;
          items.push(toToolItem(step, children));
        } else {
          if (step.thinking?.trim()) {
            items.push({
              kind: "thinking",
              id: `${step.id}:thinking`,
              text: step.thinking,
              live: false,
              excerpt: activityExcerpt(step.thinking, false),
            });
          }
          if (step.hostedSearch?.rounds.length) {
            items.push(toSearchItem(`${step.id}:search`, step.hostedSearch));
          }
          if (step.text.trim()) {
            items.push({
              kind: "note",
              id: `${step.id}:note`,
              text: step.text,
              excerpt: activityExcerpt(step.text, false),
            });
          }
          if (step.status === "aborted") {
            stopped = true;
          }
        }
      }
      if (entry.generatedImages?.length) generatedImages.push(...entry.generatedImages);
      if (entry.turnChanges?.length) turnChanges.push(...entry.turnChanges);
      continue;
    }

    if (entry.kind === "liveThinking") {
      const nextEntry = entries[i + 1];
      const liveTextStreaming = nextEntry?.kind === "live" && Boolean(nextEntry.text.trim());
      if (entry.text.trim()) {
        items.push({
          kind: "thinking",
          id: entry.id,
          text: entry.text,
          live: !liveTextStreaming,
          excerpt: activityExcerpt(entry.text, true),
        });
      }
      continue;
    }

    if (entry.kind === "working") {
      if (isGenericWorking(entry)) {
        hasWorkingPlaceholder = true;
      } else {
        const liveTool: RichMessage = {
          id: entry.id,
          role: "tool",
          text: entry.name,
          toolName: entry.name,
          toolStatus: "running",
          summary: entry.detail,
          ...(entry.args !== undefined ? { toolArgs: entry.args } : {}),
          ...(entry.partialResult !== undefined ? { toolResult: entry.partialResult } : {}),
        };
        items.push(toToolItem(liveTool));
      }
      continue;
    }

    if (entry.kind === "live") {
      flushActivity();
      out.push(entry);
      continue;
    }

    if (entry.kind === "text") {
      const { message } = entry;
      const hasThinking = Boolean(message.thinking?.trim());
      const hasSearch = Boolean(message.hostedSearch?.rounds.length);
      const hasBody = hasAssistantBody(entry);
      const aborted = message.status === "aborted" || entry.note === t("stopped");

      if (hasThinking) {
        items.push({
          kind: "thinking",
          id: `${message.id}:thinking`,
          text: message.thinking!,
          live: false,
          excerpt: activityExcerpt(message.thinking!, false),
          ...(!hasBody && message.responseDurationMs ? { durationMs: message.responseDurationMs } : {}),
        });
      }
      if (hasSearch) {
        items.push(toSearchItem(`${message.id}:search`, message.hostedSearch!));
      }
      if (aborted && !hasBody) {
        stopped = true;
      }

      if (hasBody || (!hasThinking && !hasSearch && aborted)) {
        flushActivity();
        out.push(entry);
      }
      continue;
    }
  }

  flushActivity();
  return out;
}

export function splitTurnActivitySummary(group: TurnActivityGroup): { primary: string; suffix: string } {
  if (group.running) {
    for (let i = group.items.length - 1; i >= 0; i -= 1) {
      const item = group.items[i]!;
      if (item.kind === "tool" && item.status === "running") {
        if (toolKind(item.toolName) === "run" && item.detail) {
          return { primary: t("activityRunningCommand", { detail: item.detail }), suffix: "" };
        }
        if (item.detail) {
          return { primary: t("activityRunningTool", { tool: toolWord(item.toolName), detail: item.detail }), suffix: "" };
        }
        return { primary: t("activityRunningToolOnly", { tool: toolWord(item.toolName) }), suffix: "" };
      }
      if (item.kind === "thinking" && item.live) {
        return { primary: item.excerpt ? t("activityThinkingExcerpt", { excerpt: item.excerpt }) : t("activityThinkingLive"), suffix: "" };
      }
      if (item.kind === "search" && item.status === "running") {
        return {
          primary: item.title && item.title !== t("hostedSearch")
            ? t("activityRunningTool", { tool: t("hostedSearch"), detail: item.title })
            : t("activityRunningToolOnly", { tool: t("hostedSearch") }),
          suffix: "",
        };
      }
    }
    return { primary: t("activityWorking"), suffix: "" };
  }

  const tools = group.items.filter((item): item is Extract<TurnActivityItem, { kind: "tool" }> => item.kind === "tool");
  let primary: string;
  if (tools.length > 0) {
    const first = toolWord(tools[0]!.toolName);
    const more = tools.length - 1;
    primary = more > 0 ? t("activityUsedMore", { tool: first, more }) : t("activityUsedOne", { tool: first });
  } else if (group.items.some((item) => item.kind === "search")) {
    primary = t("hostedSearch");
  } else if (group.items.some((item) => item.kind === "thinking")) {
    const more = group.items.length - 1;
    primary = more > 0 ? t("activityThoughtCount", { more }) : t("activityThought");
  } else {
    primary = t("turnActivityTitle");
  }

  const suffix = group.stopped
    ? t("stopped")
    : group.failed > 0
      ? t("stepsFailed", { count: group.failed })
      : formatActivityDuration(group.durationMs);

  return { primary, suffix };
}

/** Single-line inline summary shown in the chat timeline for a turn activity group. */
export function summarizeTurnActivity(group: TurnActivityGroup): string {
  const { primary, suffix } = splitTurnActivitySummary(group);
  return suffix ? `${primary} · ${suffix}` : primary;
}

export function itemCanInspect(item: TurnActivityItem): boolean {
  if (item.kind === "thinking" || item.kind === "note") return Boolean(item.text.trim());
  if (item.kind === "search") return item.search.rounds.length > 0;
  return true;
}

export function findTurnActivity(entries: readonly TranscriptEntry[], id: string): TurnActivityGroup | null {
  for (const entry of groupTranscriptEntries(entries)) {
    if (entry.kind === "activity" && entry.id === id) return entry.activity;
  }
  return null;
}
