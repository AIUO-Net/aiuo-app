import { diffLines, toolKind, type DiffLine } from "@/lib/tools";

import type { RichMessage } from "./messages";

const MAX_CODE_CHARS = 12_000;
const MAX_LIST_ITEMS = 120;
const MAX_DIFF_LINES = 180;

export type ToolChip =
  | { kind: "exit"; code: number }
  | { kind: "diff"; added: number; removed: number }
  | { kind: "count"; role: "matches" | "files" | "lines"; count: number }
  | { kind: "truncated" };

export type ToolImage = {
  src: string;
  alt?: string;
  mimeType?: string;
};

export type ToolBlockRole =
  | "command"
  | "stdout"
  | "stderr"
  | "diff"
  | "content"
  | "written"
  | "files"
  | "matches"
  | "details"
  | "input"
  | "output"
  | "error"
  | "notice";

export type ToolBlock =
  | { kind: "code"; role: ToolBlockRole; text: string; tone?: "error" }
  | { kind: "diff"; role: "diff"; lines: DiffLine[]; hidden: number; copy: string }
  | { kind: "files"; role: "files"; paths: string[]; hidden: number }
  | { kind: "matches"; role: "matches"; groups: Array<{ path: string; lines: Array<{ line: number; text: string }> }>; hidden: number }
  | { kind: "asktool"; role: "details"; questions: Array<{ question: string; answers: string[] | null }> }
  | { kind: "fields"; role: ToolBlockRole; rows: Array<{ label: string; value: string }> }
  | { kind: "note"; role: ToolBlockRole; text: string };

export type ToolPresentation = {
  chips: ToolChip[];
  blocks: ToolBlock[];
  images: ToolImage[];
  failed: boolean;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(rec: Record<string, unknown> | null, ...keys: string[]): string | null {
  if (!rec) return null;
  for (const key of keys) {
    const val = rec[key];
    if (typeof val === "string" && val !== "") return val;
  }
  return null;
}

function num(rec: Record<string, unknown> | null, ...keys: string[]): number | null {
  if (!rec) return null;
  for (const key of keys) {
    const val = rec[key];
    if (typeof val === "number" && Number.isFinite(val)) return val;
  }
  return null;
}

function clipText(text: string): { text: string; clipped: boolean } {
  if (text.length <= MAX_CODE_CHARS) return { text, clipped: false };
  return { text: `${text.slice(0, MAX_CODE_CHARS)}\n…`, clipped: true };
}

function toDataUrl(mimeType: unknown, data: unknown): string | null {
  if (typeof data !== "string" || !data) return null;
  if (/^data:image\//i.test(data)) return data;
  const mime = typeof mimeType === "string" && /^image\//i.test(mimeType) ? mimeType : "image/png";
  return `data:${mime};base64,${data}`;
}

/** Collect inline base64 images and referenced generated images from any tool result envelope. */
export function extractToolImages(rawResult: unknown): ToolImage[] {
  const inlineImages: ToolImage[] = [];
  const referencedImages: ToolImage[] = [];
  const seen = new Set<string>();
  const push = (target: ToolImage[], img: ToolImage) => {
    if (!img.src || seen.has(img.src)) return;
    seen.add(img.src);
    target.push(img);
  };

  const scan = (node: unknown, depth: number) => {
    if (depth > 4 || !node) return;
    if (Array.isArray(node)) {
      for (const item of node) scan(item, depth + 1);
      return;
    }
    const rec = asRecord(node);
    if (!rec) return;
    if (rec.type === "image") {
      const uri = toDataUrl(rec.mimeType, rec.data);
      if (uri) push(inlineImages, { src: uri, ...(typeof rec.mimeType === "string" ? { mimeType: rec.mimeType } : {}) });
      return;
    }
    if (rec.type === "resource") {
      const res = asRecord(rec.resource);
      if (res && typeof res.mimeType === "string" && res.mimeType.startsWith("image/")) {
        const uri = toDataUrl(res.mimeType, res.blob);
        if (uri) push(inlineImages, { src: uri, mimeType: res.mimeType });
      }
      return;
    }
    if (rec.kind === "generated-images" && Array.isArray(rec.results)) {
      rec.results.forEach((entry, index) => {
        const item = asRecord(entry);
        if (!item || item.status !== "succeeded") return;
        const mime = typeof item.mimeType === "string" ? item.mimeType : undefined;
        const dataUri = toDataUrl(mime, item.data);
        if (dataUri) {
          push(inlineImages, { src: dataUri, alt: `#${index + 1}`, ...(mime ? { mimeType: mime } : {}) });
          return;
        }
        const ref = typeof item.ref === "string" ? item.ref : undefined;
        const path = typeof item.path === "string" ? item.path : undefined;
        const src = ref ?? path;
        if (src) push(referencedImages, { src, alt: `#${index + 1}`, ...(mime ? { mimeType: mime } : {}) });
      });
      return;
    }
    if (Array.isArray(rec.content)) scan(rec.content, depth + 1);
    if (Array.isArray(rec.images)) {
      for (const entry of rec.images) {
        const img = asRecord(entry);
        if (!img) continue;
        const uri = toDataUrl(img.mimeType, img.data);
        if (uri) push(inlineImages, { src: uri, ...(typeof img.mimeType === "string" ? { mimeType: img.mimeType } : {}) });
      }
    }
    if (rec.details) scan(rec.details, depth + 1);
  };

  scan(rawResult, 0);
  // Prefer inline base64 payloads when present so generated-image paths do not duplicate the same picture.
  return inlineImages.length ? inlineImages : referencedImages;
}

function envelopeText(raw: unknown): string | null {
  if (typeof raw === "string") return raw;
  const rec = asRecord(raw);
  if (!rec || !Array.isArray(rec.content)) return null;
  const parts = rec.content.flatMap((entry) => {
    const item = asRecord(entry);
    return item?.type === "text" && typeof item.text === "string" ? [item.text] : [];
  });
  return parts.length ? parts.join("\n") : null;
}

/** Unwrap `{ content, details }` down to the structured details when present. */
export function unwrapToolResult(raw: unknown): { payload: unknown; text: string | null } {
  const rec = asRecord(raw);
  const text = envelopeText(raw);
  if (rec && rec.details !== undefined && rec.details !== null) {
    return { payload: rec.details, text };
  }
  return { payload: raw, text };
}

function buildDiffBlock(before: string, after: string): { block: Extract<ToolBlock, { kind: "diff" }>; added: number; removed: number } {
  const all = diffLines(before, after);
  let added = 0;
  let removed = 0;
  for (const line of all) {
    if (line.kind === "added") added += 1;
    else if (line.kind === "removed") removed += 1;
  }
  const copy = all.map((line) => `${line.kind === "added" ? "+" : line.kind === "removed" ? "-" : " "}${line.text}`).join("\n");
  const lines = all.slice(0, MAX_DIFF_LINES);
  return {
    block: { kind: "diff", role: "diff", lines, hidden: Math.max(0, all.length - lines.length), copy },
    added,
    removed,
  };
}

function parseGrepText(text: string): Array<{ path: string; lines: Array<{ line: number; text: string }> }> | null {
  const groups = new Map<string, Array<{ line: number; text: string }>>();
  let matched = 0;
  for (const rawLine of text.split("\n")) {
    const m = /^([^:\n]+):(\d+):(.*)$/.exec(rawLine);
    if (!m) continue;
    const [, path, lineNo, content] = m;
    const list = groups.get(path!) ?? [];
    list.push({ line: Number(lineNo), text: content! });
    groups.set(path!, list);
    matched += 1;
  }
  if (matched === 0) return null;
  return [...groups.entries()].map(([path, lines]) => ({ path, lines }));
}

function buildAskToolBlock(args: Record<string, unknown> | null, payload: Record<string, unknown> | null): Extract<ToolBlock, { kind: "asktool" }> | null {
  const rawQuestions = Array.isArray(payload?.questions) ? payload.questions : Array.isArray(args?.questions) ? args.questions : null;
  const rawAnswers = Array.isArray(payload?.answers) ? payload.answers : null;
  if (!rawQuestions?.length) return null;
  const questions = rawQuestions.flatMap((entry, index) => {
    const q = asRecord(entry);
    const question = typeof q?.question === "string" ? q.question : typeof entry === "string" ? entry : "";
    if (!question) return [];
    const ans = rawAnswers?.[index];
    const answers = Array.isArray(ans)
      ? ans.filter((a): a is string => typeof a === "string")
      : typeof ans === "string"
        ? [ans]
        : null;
    return [{ question, answers }];
  });
  return questions.length ? { kind: "asktool", role: "details", questions } : null;
}

/** Build structured presentation blocks, chips and images for one tool message (1:1 with Desktop D192). */
export function buildToolPresentation(message: Pick<RichMessage, "toolName" | "text" | "toolArgs" | "toolResult" | "toolStatus" | "failed" | "isError">): ToolPresentation {
  const name = message.toolName ?? message.text ?? "";
  const kind = toolKind(name);
  const args = asRecord(message.toolArgs);
  const { payload, text: envText } = unwrapToolResult(message.toolResult);
  const res = asRecord(payload);
  const images = extractToolImages(message.toolResult);
  const chips: ToolChip[] = [];
  const blocks: ToolBlock[] = [];
  let failed = Boolean(message.failed || message.isError || message.toolStatus === "error" || message.toolStatus === "denied");

  if (res?.truncated === true) chips.push({ kind: "truncated" });

  // 1. Run / Bash
  if (kind === "run") {
    const command = str(args, "command", "cmd");
    if (command) blocks.push({ kind: "code", role: "command", text: `$ ${command}` });
    const exitCode = num(res, "exitCode", "exit_code", "code");
    if (exitCode !== null) {
      chips.push({ kind: "exit", code: exitCode });
      if (exitCode !== 0) failed = true;
    }
    const stdout = str(res, "stdout", "output");
    const stderr = str(res, "stderr");
    if (stdout) {
      const clipped = clipText(stdout);
      if (clipped.clipped) chips.push({ kind: "truncated" });
      blocks.push({ kind: "code", role: "stdout", text: clipped.text });
    }
    if (stderr) {
      const clipped = clipText(stderr);
      blocks.push({ kind: "code", role: "stderr", text: clipped.text, tone: "error" });
    }
    if (!stdout && !stderr && envText?.trim()) {
      const clipped = clipText(envText.trim());
      blocks.push({ kind: "code", role: failed ? "error" : "output", text: clipped.text, ...(failed ? { tone: "error" as const } : {}) });
    }
    return { chips, blocks, images, failed };
  }

  // 2. Edit / MultiEdit / Write with diff
  if (kind === "edit" || kind === "write") {
    const review = asRecord(res?.review);
    const reviewBefore = str(review, "before");
    const reviewAfter = str(review, "after");
    const oldText = reviewBefore ?? str(args, "oldText", "old_string", "old_str");
    const newText = reviewAfter ?? str(args, "newText", "new_string", "new_str");
    if (oldText !== null || newText !== null) {
      const { block, added, removed } = buildDiffBlock(oldText ?? "", newText ?? "");
      if (added || removed) chips.push({ kind: "diff", added, removed });
      blocks.push(block);
    } else {
      const content = str(args, "content");
      if (content) {
        const clipped = clipText(content);
        if (clipped.clipped) chips.push({ kind: "truncated" });
        blocks.push({ kind: "code", role: "written", text: clipped.text });
      }
    }
    const errText = failed ? (str(res, "error", "message") ?? envText) : null;
    if (errText) blocks.push({ kind: "note", role: "error", text: errText });
    return { chips, blocks, images, failed };
  }

  // 3. Read
  if (kind === "read") {
    const content = str(res, "content") ?? envText;
    if (content) {
      const lineCount = content.split("\n").length;
      chips.push({ kind: "count", role: "lines", count: lineCount });
      const clipped = clipText(content);
      if (clipped.clipped) chips.push({ kind: "truncated" });
      blocks.push({ kind: "code", role: failed ? "error" : "content", text: clipped.text, ...(failed ? { tone: "error" as const } : {}) });
    }
    return { chips, blocks, images, failed };
  }

  // 4. Find / Glob / LS
  if (kind === "find") {
    const rawList = Array.isArray(res?.files) ? res.files : Array.isArray(res?.paths) ? res.paths : Array.isArray(res?.entries) ? res.entries : null;
    const paths = rawList
      ? rawList.map((e) => (typeof e === "string" ? e : str(asRecord(e), "path", "name") ?? "")).filter(Boolean)
      : envText ? envText.split("\n").map((l) => l.trim()).filter(Boolean) : [];
    if (paths.length) {
      chips.push({ kind: "count", role: "files", count: paths.length });
      blocks.push({ kind: "files", role: "files", paths: paths.slice(0, MAX_LIST_ITEMS), hidden: Math.max(0, paths.length - MAX_LIST_ITEMS) });
    }
    return { chips, blocks, images, failed };
  }

  // 5. Search / Grep
  if (kind === "search") {
    const rawMatches = Array.isArray(res?.matches) ? res.matches : null;
    let groups: Array<{ path: string; lines: Array<{ line: number; text: string }> }> | null = null;
    if (rawMatches?.length) {
      const byPath = new Map<string, Array<{ line: number; text: string }>>();
      for (const entry of rawMatches) {
        const m = asRecord(entry);
        const path = str(m, "path", "file");
        if (!path) continue;
        const list = byPath.get(path) ?? [];
        list.push({ line: num(m, "line", "lineNumber") ?? 0, text: str(m, "text", "content", "lineText") ?? "" });
        byPath.set(path, list);
      }
      groups = [...byPath.entries()].map(([path, lines]) => ({ path, lines }));
    } else if (envText) {
      groups = parseGrepText(envText);
    }
    if (groups?.length) {
      const total = groups.reduce((sum, g) => sum + g.lines.length, 0);
      chips.push({ kind: "count", role: "matches", count: total });
      blocks.push({ kind: "matches", role: "matches", groups: groups.slice(0, 40), hidden: Math.max(0, groups.length - 40) });
    } else if (envText?.trim()) {
      const clipped = clipText(envText.trim());
      blocks.push({ kind: "code", role: "output", text: clipped.text });
    }
    return { chips, blocks, images, failed };
  }

  // 6. AskTool
  if (kind === "ask") {
    const ask = buildAskToolBlock(args, res);
    if (ask) {
      blocks.push(ask);
      return { chips, blocks, images, failed };
    }
  }

  // 7. Generic / plugin / MCP / web / agent
  if (args) {
    const rows: Array<{ label: string; value: string }> = [];
    for (const [key, value] of Object.entries(args)) {
      if (value === undefined || value === null || key === "review") continue;
      const formatted = typeof value === "string" ? value : JSON.stringify(value);
      if (formatted.length <= 160 && !formatted.includes("\n")) {
        rows.push({ label: key, value: formatted });
      } else {
        const clipped = clipText(formatted);
        blocks.push({ kind: "code", role: "input", text: `${key}:\n${clipped.text}` });
      }
    }
    if (rows.length) blocks.push({ kind: "fields", role: "input", rows });
  }

  if (envText?.trim()) {
    const clipped = clipText(envText.trim());
    if (clipped.clipped) chips.push({ kind: "truncated" });
    blocks.push({ kind: "code", role: failed ? "error" : "output", text: clipped.text, ...(failed ? { tone: "error" as const } : {}) });
  } else if (payload !== undefined && payload !== null && typeof payload !== "string") {
    const serialized = JSON.stringify(payload, null, 2);
    if (serialized && serialized !== "{}") {
      const clipped = clipText(serialized);
      blocks.push({ kind: "code", role: failed ? "error" : "output", text: clipped.text, ...(failed ? { tone: "error" as const } : {}) });
    }
  }

  return { chips, blocks, images, failed };
}

export function formatDuration(ms: number | undefined): string {
  if (!ms || ms < 1000) return "";
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem ? `${min}m ${rem}s` : `${min}m`;
}

export function formatBytes(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
