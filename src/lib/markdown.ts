/**
 * The Markdown models write: GFM + LaTeX math + footnotes + safe HTML (`<details>`,
 * `<img>`, `<sup>`, `<sub>`, `<kbd>`, `<mark>`, `<br>`). Regexes avoid lookbehind,
 * which Hermes runs slowly.
 */
export type Inline =
  | { kind: "text" | "code" | "math" | "kbd"; text: string }
  | { kind: "image"; text: string; src: string }
  | { kind: "footnote"; id: string }
  | { kind: "strong" | "em" | "del" | "sup" | "sub" | "mark" | "underline"; children: Inline[] }
  | { kind: "link"; href: string; children: Inline[] };

export type Align = "left" | "center" | "right";
type Content =
  | { kind: "paragraph"; children: Inline[] }
  | { kind: "heading"; level: number; children: Inline[] }
  | { kind: "code"; lang: string; text: string }
  | { kind: "math"; tex: string }
  | { kind: "details"; summary: Inline[]; open: boolean; blocks: MdBlock[] }
  | { kind: "footnotes"; items: Array<{ id: string; blocks: MdBlock[] }> }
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
const MATH_OPEN_DOLLAR = /^ {0,3}\$\$(.*)$/;
const MATH_OPEN_BRACKET = /^ {0,3}\\\[(.*)$/;
const DETAILS_OPEN = /^ {0,3}<details(\s[^>]*)?>\s*(.*)$/i;
const DETAILS_CLOSE = /^ {0,3}<\/details>\s*$/i;
const FOOTNOTE_DEF = /^ {0,3}\[\^([^\]\s]+)\]:\s*(.*)$/;

const INLINE = [
  /(?<ticks>`+)(?<code>[^`]|[^`][\s\S]*?[^`])\k<ticks>(?!`)/,
  /\\\((?<mathParen>[\s\S]*?)\\\)/,
  /\$\$(?<mathDouble>[^\n]+?)\$\$/,
  /\$(?<mathSingle>[^\s$](?:[^$\n]*?[^\s$])?)\$(?!\d)/,
  /<(?<autoUrl>https?:\/\/[^\s<>]+)>/,
  /<(?<autoEmail>[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})>/,
  /<img\b(?<imgAttrs>[^>]*?)\/?>/i,
  /(?<brTag><br\s*\/?>)/i,
  /<(?<htmlTag>sup|sub|kbd|mark|u|b|strong|i|em|s|del|code)\b[^>]*>(?<htmlBody>[\s\S]*?)<\/\k<htmlTag>>/i,
  /!\[(?<imgAlt>[^\]]*)\]\((?<imgSrc>(?:[^()]|\([^()]*\))*)\)/,
  /\[\^(?<fnId>[^\]\s]+)\]/,
  /\[(?<linkText>[^\]]+)\]\(\s*<?(?<linkHref>(?:[^\s()<>]|\([^\s()<>]*\))+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/,
  /\*\*(?=\S)(?<strongStar>[\s\S]*?\S)\*\*/,
  /__(?=\S)(?<strongUnder>[\s\S]*?\S)__/,
  /~~(?=\S)(?<strike>[\s\S]*?\S)~~/,
  /\*(?=[^\s*])(?<em>[\s\S]*?[^\s*])\*/,
  /(?<bareUrl>https?:\/\/[^\s<>]*[^\s<>.,;:!?'")\]}*_~，。；：！？、）】》])/,
  /\\(?<escaped>[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/,
].map(({ source }) => source).join("|");

const MAX_DEPTH = 4;

const isLink = (href: string) => /^(?:https?:\/\/[^\s/]+|mailto:[^\s]+)/i.test(href);
const cleanImageSrc = (raw: string): string => {
  const trimmed = raw.trim().replace(/\s+(?:"[^"]*"|'[^']*')\s*$/, "").trim();
  return trimmed.startsWith("<") && trimmed.endsWith(">") ? trimmed.slice(1, -1).trim() : trimmed;
};
const indentOf = (line: string) => line.length - line.trimStart().length;

function attr(attrs: string, name: string): string {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "").trim() : "";
}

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
    const g = match.groups ?? {};
    const nested = (text: string) => parseInline(text, depth + 1);
    if (g.code !== undefined) {
      const code = g.code;
      out.push({ kind: "code", text: code.length > 2 && code.startsWith(" ") && code.endsWith(" ") ? code.slice(1, -1) : code });
    } else if (g.mathParen !== undefined || g.mathDouble !== undefined || g.mathSingle !== undefined) {
      out.push({ kind: "math", text: (g.mathParen ?? g.mathDouble ?? g.mathSingle)!.trim() });
    } else if (g.autoUrl !== undefined) {
      out.push({ kind: "link", href: g.autoUrl, children: [{ kind: "text", text: g.autoUrl }] });
    } else if (g.autoEmail !== undefined) {
      out.push({ kind: "link", href: `mailto:${g.autoEmail}`, children: [{ kind: "text", text: g.autoEmail }] });
    } else if (g.imgAttrs !== undefined) {
      const src = attr(g.imgAttrs, "src");
      const alt = attr(g.imgAttrs, "alt");
      if (src) out.push({ kind: "image", text: alt, src: cleanImageSrc(src) });
    } else if (g.brTag !== undefined) {
      add("\n");
    } else if (g.htmlTag !== undefined) {
      const tag = g.htmlTag.toLowerCase();
      const inner = g.htmlBody ?? "";
      if (tag === "kbd") out.push({ kind: "kbd", text: inner });
      else if (tag === "code") out.push({ kind: "code", text: inner });
      else if (tag === "sup") out.push({ kind: "sup", children: nested(inner) });
      else if (tag === "sub") out.push({ kind: "sub", children: nested(inner) });
      else if (tag === "mark") out.push({ kind: "mark", children: nested(inner) });
      else if (tag === "u") out.push({ kind: "underline", children: nested(inner) });
      else if (tag === "b" || tag === "strong") out.push({ kind: "strong", children: nested(inner) });
      else if (tag === "i" || tag === "em") out.push({ kind: "em", children: nested(inner) });
      else out.push({ kind: "del", children: nested(inner) });
    } else if (g.imgSrc !== undefined) {
      out.push({ kind: "image", text: g.imgAlt ?? "", src: cleanImageSrc(g.imgSrc) });
    } else if (g.fnId !== undefined) {
      out.push({ kind: "footnote", id: g.fnId });
    } else if (g.linkText !== undefined) {
      if (isLink(g.linkHref!)) out.push({ kind: "link", href: g.linkHref!, children: nested(g.linkText) });
      else out.push(...nested(g.linkText));
    } else if (g.strongStar !== undefined || g.strongUnder !== undefined) {
      out.push({ kind: "strong", children: nested((g.strongStar ?? g.strongUnder)!) });
    } else if (g.strike !== undefined) {
      out.push({ kind: "del", children: nested(g.strike) });
    } else if (g.em !== undefined) {
      out.push({ kind: "em", children: nested(g.em) });
    } else if (g.bareUrl !== undefined) {
      out.push({ kind: "link", href: g.bareUrl, children: [{ kind: "text", text: g.bareUrl }] });
    } else if (g.escaped !== undefined) {
      add(g.escaped);
    }
  }
  add(source.slice(end));
  return out;
}

const isTable = (lines: readonly string[], index: number) =>
  lines[index]!.includes("|") && lines[index + 1]?.includes("-") === true && TABLE_LINE.test(lines[index + 1]!);

const startsBlock = (lines: readonly string[], index: number) => {
  const line = lines[index]!;
  return (
    FENCE.test(line) ||
    HEADING.test(line) ||
    RULE.test(line) ||
    QUOTE.test(line) ||
    ITEM.test(line) ||
    MATH_OPEN_DOLLAR.test(line) ||
    MATH_OPEN_BRACKET.test(line) ||
    DETAILS_OPEN.test(line) ||
    FOOTNOTE_DEF.test(line) ||
    isTable(lines, index)
  );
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

function readMathBlock(lines: readonly string[], start: number, style: "dollar" | "bracket"): { content: Content; next: number } {
  const openRe = style === "dollar" ? MATH_OPEN_DOLLAR : MATH_OPEN_BRACKET;
  const closeToken = style === "dollar" ? "$$" : "\\]";
  const firstTail = openRe.exec(lines[start]!)![1]!;
  // Single-line `$$ ... $$` or `\[ ... \]`
  const sameLineClose = firstTail.lastIndexOf(closeToken);
  if (sameLineClose >= 0) {
    const after = firstTail.slice(sameLineClose + closeToken.length).trim();
    if (!after) {
      return { content: { kind: "math", tex: firstTail.slice(0, sameLineClose).trim() }, next: start + 1 };
    }
  }
  const body: string[] = [];
  if (firstTail.trim()) body.push(firstTail);
  let end = start + 1;
  while (end < lines.length) {
    const line = lines[end]!;
    const closeAt = line.lastIndexOf(closeToken);
    if (closeAt >= 0 && !line.slice(closeAt + closeToken.length).trim()) {
      const before = line.slice(0, closeAt);
      if (before.trim()) body.push(before);
      end += 1;
      break;
    }
    body.push(line);
    end += 1;
  }
  return { content: { kind: "math", tex: body.join("\n").trim() }, next: end };
}

function readDetailsBlock(lines: readonly string[], start: number): { content: Content; next: number } {
  const match = DETAILS_OPEN.exec(lines[start]!)!;
  const attrs = match[1] ?? "";
  const open = /\bopen\b/i.test(attrs);
  let rest = match[2] ?? "";
  let summaryText = "";
  const bodyLines: string[] = [];

  const summaryRe = /<summary\b[^>]*>([\s\S]*?)<\/summary>/i;
  const inlineSummary = summaryRe.exec(rest);
  if (inlineSummary) {
    summaryText = inlineSummary[1]!.trim();
    const afterSummary = rest.slice(inlineSummary.index + inlineSummary[0].length);
    const inlineClose = /<\/details>/i.exec(afterSummary);
    if (inlineClose) {
      const inner = afterSummary.slice(0, inlineClose.index).trim();
      if (inner) bodyLines.push(inner);
      return {
        content: { kind: "details", summary: parseInline(summaryText), open, blocks: readBlocks(bodyLines) },
        next: start + 1,
      };
    }
    if (afterSummary.trim()) bodyLines.push(afterSummary);
  } else if (rest.trim()) {
    bodyLines.push(rest);
  }

  let depth = 1;
  let end = start + 1;
  while (end < lines.length && depth > 0) {
    const line = lines[end]!;
    if (DETAILS_OPEN.test(line)) depth += 1;
    if (DETAILS_CLOSE.test(line)) {
      depth -= 1;
      end += 1;
      if (depth === 0) break;
      bodyLines.push(line);
      continue;
    }
    if (!summaryText && depth === 1) {
      const sm = summaryRe.exec(line);
      if (sm) {
        summaryText = sm[1]!.trim();
        const trailing = line.slice(sm.index + sm[0].length).trim();
        if (trailing) bodyLines.push(trailing);
        end += 1;
        continue;
      }
    }
    const inlineClose = depth === 1 ? /<\/details>\s*$/i.exec(line) : null;
    if (inlineClose) {
      const before = line.slice(0, inlineClose.index);
      if (before.trim()) bodyLines.push(before);
      end += 1;
      depth = 0;
      break;
    }
    bodyLines.push(line);
    end += 1;
  }

  return {
    content: { kind: "details", summary: parseInline(summaryText || "Details"), open, blocks: readBlocks(bodyLines) },
    next: end,
  };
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
  if (MATH_OPEN_DOLLAR.test(line)) return readMathBlock(lines, start, "dollar");
  if (MATH_OPEN_BRACKET.test(line)) return readMathBlock(lines, start, "bracket");
  if (DETAILS_OPEN.test(line)) return readDetailsBlock(lines, start);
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

function readBlocks(lines: readonly string[], collectFootnotes = false): MdBlock[] {
  const blocks: MdBlock[] = [];
  const footnotes: Array<{ id: string; blocks: MdBlock[]; source: string }> = [];
  for (let index = 0; index < lines.length;) {
    if (!lines[index]!.trim()) { index += 1; continue; }
    if (collectFootnotes) {
      const fn = FOOTNOTE_DEF.exec(lines[index]!);
      if (fn) {
        const body = [fn[2]!];
        let end = index + 1;
        while (end < lines.length && (lines[end]!.startsWith("  ") || lines[end]!.startsWith("\t"))) {
          body.push(lines[end]!.replace(/^(?: {2,4}|\t)/, ""));
          end += 1;
        }
        footnotes.push({ id: fn[1]!, blocks: readBlocks(body), source: lines.slice(index, end).join("\n") });
        index = end;
        continue;
      }
    }
    const { content, next } = readBlock(lines, index);
    blocks.push({ ...content, source: lines.slice(index, next).join("\n") });
    index = next;
  }
  if (footnotes.length) {
    blocks.push({
      kind: "footnotes",
      items: footnotes.map(({ id, blocks: inner }) => ({ id, blocks: inner })),
      source: footnotes.map(({ source }) => source).join("\n"),
    });
  }
  return blocks;
}

export const parseMarkdown = (source: string): MdBlock[] => readBlocks(source.replace(/\r\n?/g, "\n").split("\n"), true);
