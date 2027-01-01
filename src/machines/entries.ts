import { errorText, t } from "@/i18n";
import type { Entry } from "@/ui/Transcript";

import type { RichMessage } from "./messages";
import type { ConversationState, LiveStep } from "./remote-conversation";
import { layoutTranscript, type Block } from "./transcript";

/** The last answer of each finished turn can be copied; one still being written cannot. */
export function withCopy(blocks: readonly Block[], running: boolean): Entry[] {
  return blocks.map((block, index) => {
    const next = blocks[index + 1];
    const ends = next ? next.kind === "user" : !running;
    return block.kind === "text" && ends && block.message.text.trim() ? { ...block, copy: block.message.text } : block;
  });
}

function matchesLiveStep(message: RichMessage, step: LiveStep): boolean {
  if (message.role !== "tool" || message.parentToolCallId) return false;
  if (message.toolCallId === step.id || message.id === step.id) return true;
  return message.toolStatus === "running" && (message.toolName ?? message.text) === step.name;
}

export function remoteEntries({ messages, view, live, liveThinking, step, pending }: ConversationState): Entry[] {
  const running = Boolean(view?.activeTurnId);
  let stepInMessages = false;
  const hydrated = step
    ? messages.map((message) => {
      if (!matchesLiveStep(message, step)) return message;
      stepInMessages = true;
      if (message.toolStatus !== "running") return message;
      return {
        ...message,
        ...(message.toolArgs === undefined && step.args !== undefined ? { toolArgs: step.args } : {}),
        ...(step.partialResult !== undefined ? { toolResult: step.partialResult } : {}),
        ...(!message.summary && step.detail ? { summary: step.detail } : {}),
      };
    })
    : messages;
  const hasRunningTool = hydrated.some((message) => message.role === "tool" && !message.parentToolCallId && message.toolStatus === "running");

  const entries = withCopy(layoutTranscript(hydrated), running);
  for (const { id, text, state, error } of pending) entries.push({ kind: "pending", id, text, state, ...(error ? { reason: errorText(error) } : {}) });
  if (liveThinking) entries.push({ kind: "liveThinking", id: "live-thinking", text: liveThinking });
  if (live) entries.push({ kind: "live", id: "live", text: live });
  // Words or an already-hydrated active tool card show the work themselves; avoid duplicating the running tool.
  if (running && !view?.waiting) {
    if (step && !stepInMessages) {
      entries.push({
        kind: "working",
        id: "working",
        name: step.name,
        detail: step.detail,
        ...(step.args !== undefined ? { args: step.args } : {}),
        ...(step.partialResult !== undefined ? { partialResult: step.partialResult } : {}),
      });
    } else if (!step && !live && !liveThinking && !hasRunningTool) {
      entries.push({
        kind: "working",
        id: "working",
        name: t("working"),
        detail: "",
      });
    }
  }
  return entries;
}
