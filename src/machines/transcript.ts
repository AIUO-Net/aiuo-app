import type { RichMessage } from "./messages";
import { extractToolImages, type ToolImage } from "./tool-presentation";

export type TurnChangedFile = {
  path: string;
  additions: number;
  deletions: number;
};

export type Block =
  | { kind: "user"; id: string; message: RichMessage }
  | { kind: "text"; id: string; message: RichMessage; generatedImages?: ToolImage[]; turnChanges?: TurnChangedFile[] }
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
    turnChanges?: TurnChangedFile[];
  };

const CHANGE_TOOLS = new Set(["write", "edit", "multiedit", "write_file", "edit_file", "deletefile", "create_file", "apply_patch"]);

function countLines(text: string): number {
  if (!text) return 0;
  return text.split("\n").length;
}

function summarizeChangedFiles(steps: readonly RichMessage[]): TurnChangedFile[] {
  const byPath = new Map<string, { additions: number; deletions: number }>();
  for (const step of steps) {
    if (step.role !== "tool" || step.failed || step.toolStatus === "error" || step.toolStatus === "denied") continue;
    const toolName = (step.toolName ?? step.text ?? "").toLowerCase();
    if (!CHANGE_TOOLS.has(toolName)) continue;
    const args = step.toolArgs && typeof step.toolArgs === "object" ? (step.toolArgs as Record<string, unknown>) : {};
    const details = step.toolResult && typeof step.toolResult === "object" && "details" in step.toolResult
      ? ((step.toolResult as { details?: Record<string, unknown> }).details ?? {})
      : {};
    const path = String(details.path ?? args.path ?? args.file_path ?? args.filePath ?? "").trim();
    if (!path) continue;
    const review = details.review && typeof details.review === "object"
      ? (details.review as { before?: unknown; after?: unknown })
      : null;
    const before = typeof review?.before === "string"
      ? review.before
      : typeof args.old_string === "string"
        ? args.old_string
        : typeof args.oldText === "string"
          ? args.oldText
          : "";
    const after = typeof review?.after === "string"
      ? review.after
      : typeof args.new_string === "string"
        ? args.new_string
        : typeof args.newText === "string"
          ? args.newText
          : typeof args.content === "string"
            ? args.content
            : "";
    const entry = byPath.get(path) ?? { additions: 0, deletions: 0 };
    entry.additions += countLines(after);
    entry.deletions += countLines(before);
    byPath.set(path, entry);
  }
  return [...byPath.entries()].map(([path, counts]) => ({ path, ...counts }));
}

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
    const startTurnId = first.turnId;
    for (; end < topLevel.length && topLevel[end]!.role !== "user" && !topLevel[end]!.isCompaction; end += 1) {
      const current = topLevel[end]!;
      // Separate turns with distinct `turnId`s (e.g. autonomous / Goal / continuation turns) just like PI-Desktop.
      if (startTurnId && current.turnId && current.turnId !== startTurnId) break;
      if (current.role === "tool") lastTool = end;
      else foldThrough = lastTool;
    }
    let carriedImages: ToolImage[] = [];
    let carriedChanges: TurnChangedFile[] = [];
    if (foldThrough >= index) {
      const folded = topLevel.slice(index, foldThrough + 1);
      carriedImages = generatedIn(folded);
      carriedChanges = summarizeChangedFiles(folded);
      fold(folded, []);
      index = foldThrough + 1;
    }
    while (index < end) {
      const message = topLevel[index]!;
      if (message.role === "tool") {
        const tail = topLevel.slice(index, end);
        const tailChanges = summarizeChangedFiles(tail);
        fold(tail, [...carriedImages, ...generatedIn(tail)]);
        if (carriedChanges.length || tailChanges.length) {
          const last = blocks.at(-1);
          if (last?.kind === "steps") last.turnChanges = [...carriedChanges, ...tailChanges];
        }
        carriedImages = [];
        carriedChanges = [];
        index = end;
      } else {
        if (hasVisibleAssistantContent(message)) {
          const isLastAssistant = index === end - 1;
          blocks.push({
            kind: "text",
            id: message.id,
            message,
            ...(isLastAssistant && carriedImages.length ? { generatedImages: carriedImages } : {}),
            ...(isLastAssistant && carriedChanges.length ? { turnChanges: carriedChanges } : {}),
          });
          if (isLastAssistant) {
            carriedImages = [];
            carriedChanges = [];
          }
        }
        index += 1;
      }
    }
    // If generated images or file changes were produced in a turn with no trailing assistant prose, attach them to the steps block.
    if (carriedImages.length || carriedChanges.length) {
      const last = blocks.at(-1);
      if (last?.kind === "steps") {
        if (carriedImages.length) last.generatedImages = [...(last.generatedImages ?? []), ...carriedImages];
        if (carriedChanges.length) last.turnChanges = [...(last.turnChanges ?? []), ...carriedChanges];
      }
    }
  }
  return blocks;
}
