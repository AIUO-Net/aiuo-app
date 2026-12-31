import type { LanMessage } from "@/racp";

export type Block =
  | { kind: "user" | "text"; id: string; message: LanMessage }
  | { kind: "steps"; id: string; steps: LanMessage[]; tools: number; failed: number; names: string[] };

/**
 * Folds the work between a request and its answer into one line. Only what is
 * followed by another assistant message is folded with its progress notes, so
 * the latest update and unfinished work always stay readable.
 */
export function layoutTranscript(messages: readonly LanMessage[]): Block[] {
  const blocks: Block[] = [];
  const fold = (steps: LanMessage[]) => {
    const tools = steps.filter(({ role }) => role === "tool");
    blocks.push({
      kind: "steps", id: `steps:${steps[0]!.id}`, steps, tools: tools.length,
      failed: tools.filter(({ failed }) => failed).length, names: [...new Set(tools.map(({ text }) => text).filter(Boolean))],
    });
  };
  for (let index = 0; index < messages.length;) {
    const first = messages[index]!;
    if (first.role === "user") {
      blocks.push({ kind: "user", id: first.id, message: first });
      index += 1;
      continue;
    }
    let end = index;
    let lastTool = -1;
    let foldThrough = -1;
    for (; end < messages.length && messages[end]!.role !== "user"; end += 1) {
      if (messages[end]!.role === "tool") lastTool = end;
      else foldThrough = lastTool;
    }
    if (foldThrough >= index) {
      fold(messages.slice(index, foldThrough + 1));
      index = foldThrough + 1;
    }
    while (index < end) {
      const message = messages[index]!;
      if (message.role === "tool") {
        fold(messages.slice(index, end));
        index = end;
      } else {
        // An assistant message that only called tools has nothing to show.
        if (message.text.trim() || message.attachments?.length) blocks.push({ kind: "text", id: message.id, message });
        index += 1;
      }
    }
  }
  return blocks;
}
