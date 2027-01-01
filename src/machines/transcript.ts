import type { RichMessage } from "./messages";
import { extractToolImages, type ToolImage } from "./tool-presentation";

export type Block =
  | { kind: "user"; id: string; message: RichMessage }
  | { kind: "text"; id: string; message: RichMessage; generatedImages?: ToolImage[] }
  | { kind: "compaction"; id: string; summary?: string }
  | {
    kind: "steps";
    id: string;
    steps: RichMessage[];
    tools: number;
    failed: number;
    names: string[];
    durationMs: number;
    childrenByToolCallId: Readonly<Record<string, RichMessage[]>>;
    generatedImages?: ToolImage[];
  };

function hasVisibleAssistantContent(message: RichMessage): boolean {
  return Boolean(
    message.text.trim() ||
    message.attachments?.length ||
    message.thinking?.trim() ||
    message.hostedSearch?.rounds.length ||
    message.errorMessage,
  );
}

/**
 * Folds the work between a request and its answer into a collapsible turn process,
 * while keeping subagent child rows nested under their spawning `Task` tool call
 * and surfacing generated images directly in the conversation (1:1 with Desktop).
 */
export function layoutTranscript(messages: readonly RichMessage[]): Block[] {
  // Separate subagent child rows so they nest under their spawning Task tool call.
  const topLevel: RichMessage[] = [];
  const childrenMap = new Map<string, RichMessage[]>();
  for (const message of messages) {
    if (message.parentToolCallId) {
      const list = childrenMap.get(message.parentToolCallId) ?? [];
      list.push(message);
      childrenMap.set(message.parentToolCallId, list);
    } else {
      topLevel.push(message);
    }
  }

  const childrenFor = (steps: readonly RichMessage[]): Record<string, RichMessage[]> => {
    const out: Record<string, RichMessage[]> = {};
    for (const step of steps) {
      if (step.toolCallId) {
        const kids = childrenMap.get(step.toolCallId);
        if (kids?.length) out[step.toolCallId] = kids;
      }
    }
    return out;
  };

  const generatedIn = (steps: readonly RichMessage[]): ToolImage[] =>
    steps.flatMap((step) => (step.toolName === "GenerateImages" ? extractToolImages(step.toolResult) : []));

  const blocks: Block[] = [];
  const fold = (steps: RichMessage[], pendingGenerated?: ToolImage[]) => {
    const tools = steps.filter(({ role }) => role === "tool");
    const durationMs = tools.reduce((sum, item) => sum + (item.toolDurationMs ?? 0), 0);
    const images = pendingGenerated ?? generatedIn(steps);
    blocks.push({
      kind: "steps",
      id: `steps:${steps[0]!.id}`,
      steps,
      tools: tools.length,
      failed: tools.filter(({ failed, toolStatus }) => failed || toolStatus === "error" || toolStatus === "denied").length,
      names: [...new Set(tools.map(({ toolName, text }) => toolName ?? text).filter(Boolean))],
      durationMs,
      childrenByToolCallId: childrenFor(steps),
      ...(images.length ? { generatedImages: images } : {}),
    });
  };

  for (let index = 0; index < topLevel.length;) {
    const first = topLevel[index]!;
    if (first.isCompaction) {
      blocks.push({ kind: "compaction", id: first.id, ...(first.compactionSummary ? { summary: first.compactionSummary } : {}) });
      index += 1;
      continue;
    }
    if (first.role === "user") {
      blocks.push({ kind: "user", id: first.id, message: first });
      index += 1;
      continue;
    }
    let end = index;
    let lastTool = -1;
    let foldThrough = -1;
    for (; end < topLevel.length && topLevel[end]!.role !== "user" && !topLevel[end]!.isCompaction; end += 1) {
      if (topLevel[end]!.role === "tool") lastTool = end;
      else foldThrough = lastTool;
    }
    let carriedImages: ToolImage[] = [];
    if (foldThrough >= index) {
      const folded = topLevel.slice(index, foldThrough + 1);
      carriedImages = generatedIn(folded);
      fold(folded, []);
      index = foldThrough + 1;
    }
    while (index < end) {
      const message = topLevel[index]!;
      if (message.role === "tool") {
        const tail = topLevel.slice(index, end);
        fold(tail, [...carriedImages, ...generatedIn(tail)]);
        carriedImages = [];
        index = end;
      } else {
        if (hasVisibleAssistantContent(message)) {
          const isLastAssistant = index === end - 1;
          blocks.push({
            kind: "text",
            id: message.id,
            message,
            ...(isLastAssistant && carriedImages.length ? { generatedImages: carriedImages } : {}),
          });
          if (isLastAssistant) carriedImages = [];
        }
        index += 1;
      }
    }
    // If generated images were produced in a turn with no trailing assistant prose, attach them to the steps block.
    if (carriedImages.length) {
      const last = blocks.at(-1);
      if (last?.kind === "steps") last.generatedImages = [...(last.generatedImages ?? []), ...carriedImages];
    }
  }
  return blocks;
}
