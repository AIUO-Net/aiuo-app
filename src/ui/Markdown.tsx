import * as Clipboard from "expo-clipboard";
import { feel } from "./feel";
import { memo, useMemo, useState } from "react";
import { Linking, Pressable, ScrollView, Text, View, useWindowDimensions, type TextStyle } from "react-native";

import { t } from "@/i18n";
import { parseMarkdown, type Inline, type MdBlock } from "@/lib/markdown";
import { mono, radius, space, type, useTheme } from "@/theme";

import { HAIR, IconButton } from "./controls";
import { Icon } from "./Icon";
import { ResolvedImage } from "./ImageViewer";
import { MathBlock, MathInline } from "./MathView";
import { RotatingChevron } from "./motion";

type ParagraphPiece =
  | { kind: "inline"; items: Inline[] }
  | { kind: "image"; src: string; alt: string };

/** Split a paragraph's inline items around images so each image renders as a real responsive block view. */
function splitParagraphImages(items: readonly Inline[]): ParagraphPiece[] {
  const pieces: ParagraphPiece[] = [];
  let buf: Inline[] = [];
  const flush = () => {
    const meaningful = buf.some((item) => item.kind !== "text" || item.text.trim() !== "");
    if (meaningful) pieces.push({ kind: "inline", items: buf });
    buf = [];
  };
  for (const item of items) {
    if (item.kind === "image" && item.src) {
      flush();
      pieces.push({ kind: "image", src: item.src, alt: item.text });
    } else if (item.kind === "link" && item.children.length === 1 && item.children[0]?.kind === "image" && item.children[0].src) {
      flush();
      pieces.push({ kind: "image", src: item.children[0].src, alt: item.children[0].text });
    } else {
      buf.push(item);
    }
  }
  flush();
  return pieces;
}

function Spans({ items }: { items: readonly Inline[] }) {
  const { c } = useTheme();
  return items.map((item, index) => {
    if (item.kind === "text") return item.text;
    if (item.kind === "code") {
      return (
        <Text key={index} style={{ fontFamily: mono, fontSize: 13, fontWeight: "500", backgroundColor: c.fill, color: c.ink }}>
          {` ${item.text} `}
        </Text>
      );
    }
    if (item.kind === "kbd") {
      return (
        <Text key={index} style={{ fontFamily: mono, fontSize: 12, fontWeight: "600", backgroundColor: c.pressed, color: c.ink }}>
          {` ${item.text} `}
        </Text>
      );
    }
    if (item.kind === "math") {
      return <MathInline key={index} tex={item.text} />;
    }
    if (item.kind === "footnote") {
      return (
        <Text key={index} style={[type.count, { fontWeight: "600", color: c.ink2 }]}>
          {`[${item.id}]`}
        </Text>
      );
    }
    if (item.kind === "image") return <Text key={index} style={{ color: c.ink3 }}>{`[${item.text || t("imagePreview")}]`}</Text>;
    if (item.kind === "link") {
      return (
        <Text
          key={index}
          accessibilityRole="link"
          onPress={() => void Linking.openURL(item.href).catch(() => undefined)}
          style={{ textDecorationLine: "underline", textDecorationColor: c.ink3 }}
        >
          <Spans items={item.children} />
        </Text>
      );
    }
    if (!("children" in item)) return null;
    const style: TextStyle =
      item.kind === "strong" ? { fontWeight: "700" }
        : item.kind === "em" ? { fontStyle: "italic" }
          : item.kind === "del" ? { textDecorationLine: "line-through", color: c.ink3 }
            : item.kind === "underline" ? { textDecorationLine: "underline" }
              : item.kind === "mark" ? { backgroundColor: c.signalWash, color: c.ink }
                : { fontSize: 12, color: c.ink2 };
    return <Text key={index} style={style}><Spans items={item.children} /></Text>;
  });
}

export function CopyButton({ text, size = 17, box }: { text: string; size?: number; box?: number }) {
  const { c } = useTheme();
  const [copied, setCopied] = useState(false);
  return (
    <IconButton name={copied ? "check" : "copy"} label={t(copied ? "copied" : "copy")} size={size} {...(box !== undefined ? { box } : {})} color={copied ? c.ink : c.ink2} onPress={() => {
      feel.select();
      void Clipboard.setStringAsync(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1_500); });
    }} />
  );
}

type TokenKind = "plain" | "comment" | "string" | "keyword" | "number" | "type";
const KEYWORDS = new Set([
  "const", "let", "var", "function", "return", "if", "else", "for", "while", "switch", "case", "break", "continue",
  "import", "export", "from", "default", "type", "interface", "class", "extends", "implements", "new", "async", "await",
  "try", "catch", "finally", "throw", "typeof", "instanceof", "in", "of", "as", "null", "undefined", "true", "false",
  "def", "elif", "lambda", "with", "yield", "pass", "None", "True", "False", "and", "or", "not", "is",
  "fn", "pub", "struct", "enum", "impl", "trait", "match", "mut", "mod", "use", "where", "crate", "self", "Self",
  "func", "package", "go", "defer", "chan", "select", "range", "map", "nil",
  "SELECT", "FROM", "WHERE", "INSERT", "UPDATE", "DELETE", "JOIN", "ON", "GROUP", "ORDER", "BY", "LIMIT", "AS", "AND", "OR",
]);

const CODE_TOKEN_RE = /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

function tokenizeCode(source: string, lang: string): Array<{ kind: TokenKind; text: string }> {
  if (!source || source.length > 16_000 || lang === "text" || lang === "plain" || lang === "txt") {
    return [{ kind: "plain", text: source }];
  }
  const out: Array<{ kind: TokenKind; text: string }> = [];
  const hashComment = ["py", "python", "sh", "bash", "zsh", "shell", "yaml", "yml", "toml", "ruby", "rb", "r"].includes(lang);
  let last = 0;
  CODE_TOKEN_RE.lastIndex = 0;
  for (let m = CODE_TOKEN_RE.exec(source); m; m = CODE_TOKEN_RE.exec(source)) {
    if (m.index > last) out.push({ kind: "plain", text: source.slice(last, m.index) });
    const tok = m[0];
    let kind: TokenKind = "plain";
    if (tok.startsWith("//") || tok.startsWith("/*") || (hashComment && tok.startsWith("#"))) kind = "comment";
    else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith("`")) kind = "string";
    else if (/^\d/.test(tok)) kind = "number";
    else if (KEYWORDS.has(tok)) kind = "keyword";
    else if (/^[A-Z][A-Za-z0-9_]*$/.test(tok)) kind = "type";
    out.push({ kind, text: tok });
    last = CODE_TOKEN_RE.lastIndex;
  }
  if (last < source.length) out.push({ kind: "plain", text: source.slice(last) });
  return out;
}

function Code({ lang, text }: { lang: string; text: string }) {
  const { c, dark } = useTheme();
  const [wrapped, setWrapped] = useState(false);
  const tokens = useMemo(() => tokenizeCode(text, lang), [lang, text]);
  const lineCount = useMemo(() => (text ? text.split("\n").length : 0), [text]);
  const colors: Record<TokenKind, string> = dark
    ? { plain: c.ink, comment: "#7D8590", string: "#A5D6FF", keyword: "#FF7B72", number: "#79C0FF", type: "#FFA657" }
    : { plain: c.ink, comment: "#6E7781", string: "#0A3069", keyword: "#CF222E", number: "#0550AE", type: "#953800" };
  const rendered = (
    <Text selectable style={[type.code, { color: c.ink }]}>
      {tokens.map((tok, index) => (
        tok.kind === "plain" ? tok.text : <Text key={index} style={{ color: colors[tok.kind] }}>{tok.text}</Text>
      ))}
    </Text>
  );
  return (
    <View style={{ backgroundColor: c.fill, borderRadius: radius.m, borderCurve: "continuous", borderWidth: HAIR, borderColor: c.line, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: space.l, paddingRight: space.xs, height: 38, borderBottomWidth: HAIR, borderBottomColor: c.line, gap: space.s }}>
        <Text numberOfLines={1} style={[type.codeSmall, { color: c.ink2, flex: 1 }]}>
          {lineCount > 1 ? `${lang || "text"} · ${t("codeLines", { count: lineCount })}` : (lang || "text")}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(wrapped ? "codeUnwrap" : "codeWrap")}
          onPress={() => { feel.select(); setWrapped((v) => !v); }}
          style={({ pressed }) => ({
            paddingHorizontal: 8,
            height: 24,
            borderRadius: 12,
            backgroundColor: wrapped ? c.ink : c.surface,
            borderWidth: wrapped ? 0 : HAIR,
            borderColor: c.line,
            alignItems: "center",
            justifyContent: "center",
            opacity: pressed ? 0.72 : 1,
          })}
        >
          <Text style={[type.micro, { color: wrapped ? c.onInk : c.ink2, fontWeight: "600" }]}>
            {t(wrapped ? "codeWrap" : "codeUnwrap")}
          </Text>
        </Pressable>
        <CopyButton text={text} size={15} />
      </View>
      {wrapped ? (
        <View style={{ paddingHorizontal: space.l, paddingVertical: space.m }}>
          {rendered}
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.l, paddingVertical: space.m }}>
          {rendered}
        </ScrollView>
      )}
    </View>
  );
}

const plain = (items: readonly Inline[]): string => items.map((item) => ("children" in item ? plain(item.children) : item.kind === "footnote" ? `[${item.id}]` : item.text)).join("");
/** Chinese characters take about twice the width of Latin ones. */
const widthOf = (text: string) => Math.min(240, Math.max(56, [...text].reduce((sum, char) => sum + (char > "\u2e80" ? 15 : 8.4), 0) + 24));

function Table({ block }: { block: Extract<MdBlock, { kind: "table" }> }) {
  const { c, dark } = useTheme();
  const { fontScale } = useWindowDimensions();
  const widths = block.head.map((head, column) => fontScale * Math.max(widthOf(plain(head)), ...block.rows.map((row) => widthOf(plain(row[column] ?? [])))));
  const zebra = dark ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.02)";
  return (
    <View style={{ borderRadius: radius.m, borderCurve: "continuous", borderWidth: HAIR, borderColor: c.line, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: space.m, paddingRight: space.xs, height: 34, backgroundColor: c.fill, borderBottomWidth: HAIR, borderBottomColor: c.line }}>
        <Text style={[type.caption, { color: c.ink3, flex: 1, fontVariant: ["tabular-nums"] }]}>
          {t("tableRows", { count: block.rows.length })}
        </Text>
        <CopyButton text={block.source} size={14} box={30} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View>
          {[block.head, ...block.rows].map((row, index) => (
            <View
              key={index}
              style={{
                flexDirection: "row",
                backgroundColor: index === 0 ? c.fill : index % 2 === 0 ? zebra : undefined,
                borderBottomWidth: index === block.rows.length ? 0 : HAIR,
                borderBottomColor: c.line,
              }}
            >
              {row.map((cell, column) => (
                <Text key={column} selectable style={{ width: widths[column], paddingHorizontal: space.m, paddingVertical: space.s, fontSize: 14, lineHeight: 20, color: c.ink, textAlign: block.align[column], fontWeight: index ? "400" : "600" }}>
                  <Spans items={cell} />
                </Text>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function DetailsBlock({ block, compact }: { block: Extract<MdBlock, { kind: "details" }>; compact?: boolean }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(block.open);
  return (
    <View style={{ borderRadius: radius.m, borderCurve: "continuous", borderWidth: HAIR, borderColor: c.line, backgroundColor: c.fill, overflow: "hidden" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: space.s,
          paddingHorizontal: space.m + 2,
          paddingVertical: space.m,
          opacity: pressed ? 0.65 : 1,
        })}
      >
        <RotatingChevron open={open} closedDeg={-90} openDeg={0}>
          <Icon name="down" size={14} color={c.ink2} />
        </RotatingChevron>
        <Text style={[type.row, { color: c.ink, fontSize: 15, flex: 1 }]}>
          <Spans items={block.summary} />
        </Text>
      </Pressable>
      {open && block.blocks.length ? (
        <View style={{ paddingHorizontal: space.m + 2, paddingBottom: space.m, paddingTop: space.xs, borderTopWidth: HAIR, borderTopColor: c.line }}>
          <Blocks blocks={block.blocks} compact={compact} />
        </View>
      ) : null}
    </View>
  );
}

function FootnotesBlock({ block }: { block: Extract<MdBlock, { kind: "footnotes" }> }) {
  const { c } = useTheme();
  return (
    <View style={{ borderTopWidth: HAIR, borderTopColor: c.line, paddingTop: space.m, gap: space.xs }}>
      {block.items.map((item, index) => (
        <View key={`${item.id}-${index}`} style={{ flexDirection: "row", gap: space.s, alignItems: "flex-start" }}>
          <Text style={[type.note, { color: c.ink3, fontWeight: "600", minWidth: 22, fontVariant: ["tabular-nums"] }]}>{`${item.id}.`}</Text>
          <View style={{ flex: 1 }}><Blocks blocks={item.blocks} compact /></View>
        </View>
      ))}
    </View>
  );
}

const HEADINGS = [type.title, { ...type.lead, fontSize: 18 }, type.lead, { ...type.body, fontWeight: "600" }] as const;

function Paragraph({ items, compact }: { items: readonly Inline[]; compact?: boolean }) {
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const pieces = useMemo(() => splitParagraphImages(items), [items]);
  const maxWidth = Math.min(width - space.xl * 2, 480);
  const textStyle = compact ? [type.note, { color: c.ink2, fontSize: 14, lineHeight: 21 }] : [type.body, { color: c.ink }];
  if (pieces.length === 1 && pieces[0]?.kind === "inline") {
    return <Text selectable style={textStyle}><Spans items={pieces[0].items} /></Text>;
  }
  return (
    <View style={{ gap: space.s }}>
      {pieces.map((piece, index) =>
        piece.kind === "image"
          ? <ResolvedImage key={index} src={piece.src} alt={piece.alt} maxWidth={maxWidth} maxHeight={280} />
          : <Text key={index} selectable style={textStyle}><Spans items={piece.items} /></Text>,
      )}
    </View>
  );
}

const Block = memo(function Block({ block, compact }: { block: MdBlock; compact?: boolean }) {
  const { c } = useTheme();
  switch (block.kind) {
    case "paragraph": return <Paragraph items={block.children} compact={compact} />;
    case "heading": return <Text selectable accessibilityRole="header" style={[HEADINGS[Math.min(block.level, 4) - 1], { color: compact ? c.ink2 : c.ink, paddingTop: space.s }]}><Spans items={block.children} /></Text>;
    case "code": return <Code lang={block.lang} text={block.text} />;
    case "math": return <MathBlock tex={block.tex} />;
    case "details": return <DetailsBlock block={block} compact={compact} />;
    case "footnotes": return <FootnotesBlock block={block} />;
    case "table": return <Table block={block} />;
    case "rule": return <View style={{ height: HAIR, backgroundColor: c.line, marginVertical: space.xs }} />;
    case "quote": return <View style={{ borderLeftWidth: 2.5, borderLeftColor: c.ink3, paddingLeft: space.m, opacity: 0.9 }}><Blocks blocks={block.blocks} compact={compact} /></View>;
    case "list": return (
      <View style={{ gap: space.xs + 2 }}>
        {block.items.map((item, index) => (
          <View key={index} style={{ flexDirection: "row" }}>
            {item.checked === null
              ? <Text style={[compact ? type.note : type.body, { color: c.ink2, minWidth: block.ordered ? 24 : 16, fontVariant: ["tabular-nums"], lineHeight: compact ? 21 : 26 }]}>{block.ordered ? `${block.start + index}.` : "•"}</Text>
              : (
                <View accessible accessibilityRole="checkbox" accessibilityState={{ checked: item.checked }} style={{ width: 26, height: compact ? 21 : 25, justifyContent: "center" }}>
                  <View style={{ width: 15, height: 15, borderRadius: 4, borderWidth: item.checked ? 0 : 1.5, borderColor: c.ink3, backgroundColor: item.checked ? c.ink : undefined, alignItems: "center", justifyContent: "center" }}>
                    {item.checked ? <Icon name="check" size={11} color={c.onInk} weight={3} /> : null}
                  </View>
                </View>
              )}
            <View style={{ flex: 1 }}><Blocks blocks={item.blocks} compact={compact} /></View>
          </View>
        ))}
      </View>
    );
  }
}, (before, after) => before.block.kind === after.block.kind && before.block.source === after.block.source && before.compact === after.compact);

function Blocks({ blocks, compact }: { blocks: readonly MdBlock[]; compact?: boolean }) {
  return <View style={{ gap: compact ? space.s : space.m }}>{blocks.map((block, index) => <Block key={index} block={block} compact={compact} />)}</View>;
}

export function Markdown({ text, compact = false }: { text: string; compact?: boolean }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return <Blocks blocks={blocks} compact={compact} />;
}
