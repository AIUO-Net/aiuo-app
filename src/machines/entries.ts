import { errorText, t } from "@/i18n";
import type { Entry } from "@/ui/Transcript";

import type { ConversationState } from "./remote-conversation";
import { layoutTranscript, type Block } from "./transcript";

/** The last answer of each finished turn can be copied; one still being written cannot. */
export function withCopy(blocks: readonly Block[], running: boolean): Entry[] {
  return blocks.map((block, index) => {
    const next = blocks[index + 1];
    const ends = next ? next.kind === "user" : !running;
    return block.kind === "text" && ends && block.message.text.trim() ? { ...block, copy: block.message.text } : block;
  });
}

export function remoteEntries({ messages, view, live, liveThinking, step, pending }: ConversationState): Entry[] {
  const running = Boolean(view?.activeTurnId);
  const entries = withCopy(layoutTranscript(messages), running);
  for (const { id, text, state, error } of pending) entries.push({ kind: "pending", id, text, state, ...(error ? { reason: errorText(error) } : {}) });
  if (liveThinking) entries.push({ kind: "liveThinking", id: "live-thinking", text: liveThinking });
  if (live) entries.push({ kind: "live", id: "live", text: live });
  // Words that keep coming show the work themselves.
  if (running && !view?.waiting && (step || (!live && !liveThinking))) {
    entries.push({
      kind: "working",
      id: "working",
      name: step?.name ?? t("working"),
      detail: step?.detail ?? "",
      ...(step?.args !== undefined ? { args: step.args } : {}),
      ...(step?.partialResult !== undefined ? { partialResult: step.partialResult } : {}),
    });
  }
  return entries;
}
