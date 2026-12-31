/**
 * The Markdown models write: a GFM subset as plain data. No HTML, and only
 * absolute http(s) links. Regexes avoid lookbehind, which Hermes runs slowly.
 */
export type Inline =
  | { kind: "text" | "code" | "image"; text: string }
  | { kind: "strong" | "em" | "del"; children: Inline[] }
  | { kind: "link"; href: string; children: Inline[] };
export type Align = "left" | "center" | "right";
type Content =
  | { kind: "paragraph"; children: Inline[] }
  | { kind: "heading"; level: number; children: Inline[] }
  | { kind: "code"; lang: string; text: string }
  | { kind: "quote"; blocks: MdBlock[] }
  | { kind: "list"; ordered: boolean; start: number; items: Array<{ checked: boolean | null; blocks: MdBlock[] }> }
  | { kind: "table"; align: Align[]; head: Inline[][]; rows: Inline[][][] }
  | { kind: "rule" };
/** `source` is what the block was read from, so an unchanged one need not be drawn again. */
export type MdBlock = Content & { source: string };

const FENCE = /^ {0,3}(?:(`{3,})([^`]*)|(~{3,})(.*))$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}>\s?(.*)$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const TABLE_LINE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const INLINE = [
  /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/, // 1-2 code
  /!\[([^\]]*)\]\(((?:[^()]|\([^()]*\))*)\)/, // 3-4 image
  /\[([^\]]+)\]\(\s*<?((?:[^\s()<>]|\([^\s()<>]*\))+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/, // 5-6 link
  /\*\*(?=\S)([\s\S]*?\S)\*\*/, // 7 strong
  /__(?=\S)([\s\S]*?\S)__/, // 8 strong
  /~~(?=\S)([\s\S]*?\S)~~/, // 9 strike
  /\*(?=[^\s*])([\s\S]*?[^\s*])\*/, // 10 emphasis
  /(https?:\/\/[^\s<>]*[^\s<>.,;:!?'")\]}*_~，。；：！？、）】》])/, // 11 bare address
  /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/, // 12 escape
].map(({ source }) => source).join("|");
const MAX_DEPTH = 4;

const isLink = (href: string) => /^https?:\/\/[^\s/]+/i.test(href);
const indentOf = (line: string) => line.length - line.trimStart().length;

export function parseInline(source: string, depth = 0): Inline[] {
  if (depth > MAX_DEPTH) return [{ kind: "text", text: source }];
  const out: Inline[] = [];
  const add = (text: string) => {
    const last = out.at(-1);
    if (last?.kind === "text") last.text += text;
    else if (text) out.push({ kind: "text", text });
  };
  const pattern = new RegExp(INLINE, "g");
  let end = 0;
  for (let match = pattern.exec(source); match; match = pattern.exec(source)) {
    add(source.slice(end, match.index));
    end = pattern.lastIndex;
    const nested = (text: string) => parseInline(text, depth + 1);
    if (match[1] !== undefined) {
      const code = match[2]!;
      out.push({ kind: "code", text: code.length > 2 && code.startsWith(" ") && code.endsWith(" ") ? code.slice(1, -1) : code });
    } else if (match[4] !== undefined) out.push({ kind: "image", text: match[3]! });
    else if (match[5] !== undefined) {
      if (isLink(match[6]!)) out.push({ kind: "link", href: match[6]!, children: nested(match[5]) });
      else out.push(...nested(match[5]));
    } else if (match[7] !== undefined || match[8] !== undefined) out.push({ kind: "strong", children: nested((match[7] ?? match[8])!) });
    else if (match[9] !== undefined) out.push({ kind: "del", children: nested(match[9]) });
    else if (match[10] !== undefined) out.push({ kind: "em", children: nested(match[10]) });
    else if (match[11] !== undefined) out.push({ kind: "link", href: match[11], children: [{ kind: "text", text: match[11] }] });
    else add(match[12]!);
  }
  add(source.slice(end));
  return out;
}

const isTable = (lines: readonly string[], index: number) =>
  lines[index]!.includes("|") && lines[index + 1]?.includes("-") === true && TABLE_LINE.test(lines[index + 1]!);
const startsBlock = (lines: readonly string[], index: number) => {
  const line = lines[index]!;
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || ITEM.test(line) || isTable(lines, index);
};

/** Cells of a table row: pipes split them unless escaped or inside code. */
function cells(row: string): string[] {
  const text = row.trim().replace(/^\|/, "").replace(/\|$/, "");
  const out = [""];
  let code = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === "\\" && text[index + 1] === "|") { out[out.length - 1] += "|"; index += 1; continue; }
    if (char === "`") code = !code;
    if (char === "|" && !code) out.push("");
    else out[out.length - 1] += char;
  }
  return out.map((cell) => cell.trim());
}

function readList(lines: readonly string[], start: number): { content: Content; next: number } {
  const [, lead, marker] = ITEM.exec(lines[start]!)!;
  const indent = lead!.length;
  const ordered = /\d/.test(marker!);
  const items: Array<{ checked: boolean | null; blocks: MdBlock[] }> = [];
  const belongs = (line: string) => {
    const match = ITEM.exec(line);
    return match !== null && match[1]!.length === indent && /\d/.test(match[2]!) === ordered;
  };
  let index = start;
  while (index < lines.length && belongs(lines[index]!)) {
    const [, , mark, first] = ITEM.exec(lines[index]!)!;
    const inner = indent + mark!.length + 1;
    const task = /^\[([ xX])\]\s+(.*)$/.exec(first!);
    const body = [task ? task[2]! : first!];
    index += 1;
    while (index < lines.length) {
      const line = lines[index]!;
      if (!line.trim()) {
        const following = lines[index + 1];
        if (!following?.trim() || indentOf(following) <= indent) break;
        body.push("");
      } else if (indentOf(line) > indent) body.push(line.slice(Math.min(inner, indentOf(line))));
      else if (startsBlock(lines, index)) break;
      else body.push(line);
      index += 1;
    }
    items.push({ checked: task ? task[1] !== " " : null, blocks: readBlocks(body) });
    let next = index;
    while (next < lines.length && !lines[next]!.trim()) next += 1;
    if (next >= lines.length || !belongs(lines[next]!)) break;
    index = next;
  }
  return { content: { kind: "list", ordered, start: ordered ? Number.parseInt(marker!, 10) : 1, items }, next: index };
}

function readBlock(lines: readonly string[], start: number): { content: Content; next: number } {
  const line = lines[start]!;
  const fence = FENCE.exec(line);
  if (fence) {
    const mark = (fence[1] ?? fence[3])!;
    const close = new RegExp(`^ {0,3}${mark[0] === "`" ? "`" : "~"}{${mark.length},}\\s*$`);
    let end = start + 1;
    while (end < lines.length && !close.test(lines[end]!)) end += 1;
    return { content: { kind: "code", lang: (fence[2] ?? fence[4])!.trim().split(/\s+/)[0]!.toLowerCase(), text: lines.slice(start + 1, end).join("\n") }, next: end + 1 };
  }
  const heading = HEADING.exec(line);
  if (heading) return { content: { kind: "heading", level: heading[1]!.length, children: parseInline(heading[2]!) }, next: start + 1 };
  if (RULE.test(line)) return { content: { kind: "rule" }, next: start + 1 };
  if (QUOTE.test(line)) {
    let end = start;
    const inner: string[] = [];
    for (let match = QUOTE.exec(line); match; match = end < lines.length ? QUOTE.exec(lines[end]!) : null) { inner.push(match[1]!); end += 1; }
    return { content: { kind: "quote", blocks: readBlocks(inner) }, next: end };
  }
  if (ITEM.test(line)) return readList(lines, start);
  if (isTable(lines, start)) {
    const head = cells(line);
    const align = cells(lines[start + 1]!).map((cell): Align => (cell.endsWith(":") ? (cell.startsWith(":") ? "center" : "right") : "left"));
    let end = start + 2;
    const rows: Inline[][][] = [];
    for (; end < lines.length && lines[end]!.trim() && lines[end]!.includes("|"); end += 1) {
      const row = cells(lines[end]!);
      rows.push(head.map((_, column) => parseInline(row[column] ?? "")));
    }
    return { content: { kind: "table", align: head.map((_, column) => align[column] ?? "left"), head: head.map((cell) => parseInline(cell)), rows }, next: end };
  }
  let end = start + 1;
  while (end < lines.length && lines[end]!.trim() && !startsBlock(lines, end)) end += 1;
  // Chinese lines join without a space; two trailing spaces or a backslash break.
  let text = "";
  lines.slice(start, end).forEach((part, index, all) => {
    const hard = / {2,}$|\\$/.test(part);
    text += part.replace(/\\$/, "").trim();
    if (index < all.length - 1) text += hard ? "\n" : /[\u2e80-\uffef]$/.test(part.trimEnd()) ? "" : " ";
  });
  return { content: { kind: "paragraph", children: parseInline(text) }, next: end };
}

function readBlocks(lines: readonly string[]): MdBlock[] {
  const blocks: MdBlock[] = [];
  for (let index = 0; index < lines.length;) {
    if (!lines[index]!.trim()) { index += 1; continue; }
    const { content, next } = readBlock(lines, index);
    blocks.push({ ...content, source: lines.slice(index, next).join("\n") });
    index = next;
  }
  return blocks;
}

export const parseMarkdown = (source: string): MdBlock[] => readBlocks(source.replace(/\r\n?/g, "\n").split("\n"));
