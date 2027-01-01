import * as Clipboard from "expo-clipboard";
import { memo, useMemo, useState } from "react";
import { Linking, ScrollView, Text, View, useWindowDimensions, type TextStyle } from "react-native";

import { t } from "@/i18n";
import { parseMarkdown, type Inline, type MdBlock } from "@/lib/markdown";
import { mono, radius, space, type, useTheme } from "@/theme";

import { HAIR, IconButton } from "./controls";
import { Icon } from "./Icon";

function Spans({ items }: { items: readonly Inline[] }) {
  const { c } = useTheme();
  return items.map((item, index) => {
    if (item.kind === "text") return item.text;
    if (item.kind === "code") return <Text key={index} style={{ fontFamily: mono, fontSize: 14.5, fontWeight: "500" }}>{item.text}</Text>;
    if (item.kind === "image") return <Text key={index} style={{ color: c.ink3 }}>{`[${item.text}]`}</Text>;
    if (item.kind === "link") {
      return <Text key={index} accessibilityRole="link" onPress={() => void Linking.openURL(item.href).catch(() => undefined)} style={{ textDecorationLine: "underline", textDecorationColor: c.ink3 }}><Spans items={item.children} /></Text>;
    }
    if (!("children" in item)) return null;
    const style: TextStyle = item.kind === "strong" ? { fontWeight: "700" } : item.kind === "em" ? { fontStyle: "italic" } : { textDecorationLine: "line-through", color: c.ink3 };
    return <Text key={index} style={style}><Spans items={item.children} /></Text>;
  });
}

export function CopyButton({ text, size = 17 }: { text: string; size?: number }) {
  const { c } = useTheme();
  const [copied, setCopied] = useState(false);
  return (
    <IconButton name={copied ? "check" : "copy"} label={t(copied ? "copied" : "copy")} size={size} color={copied ? c.ink : c.ink2} onPress={() => {
      void Clipboard.setStringAsync(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1_500); });
    }} />
  );
}

function Code({ lang, text }: { lang: string; text: string }) {
  const { c } = useTheme();
  return (
    <View style={{ backgroundColor: c.fill, borderRadius: radius.m, borderCurve: "continuous", overflow: "hidden" }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: space.l, height: 40 }}>
        <Text style={[type.note, { color: c.ink2, flex: 1 }]}>{lang}</Text>
        <CopyButton text={text} size={16} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.l, paddingBottom: space.l }}>
        <Text selectable style={[type.code, { color: c.ink }]}>{text}</Text>
      </ScrollView>
    </View>
  );
}

const plain = (items: readonly Inline[]): string => items.map((item) => ("children" in item ? plain(item.children) : item.text)).join("");
/** Chinese characters take about twice the width of Latin ones. */
const widthOf = (text: string) => Math.min(240, Math.max(56, [...text].reduce((sum, char) => sum + (char > "\u2e80" ? 15 : 8.4), 0) + 24));

function Table({ block }: { block: Extract<MdBlock, { kind: "table" }> }) {
  const { c } = useTheme();
  const { fontScale } = useWindowDimensions();
  const widths = block.head.map((head, column) => fontScale * Math.max(widthOf(plain(head)), ...block.rows.map((row) => widthOf(plain(row[column] ?? [])))));
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View>
        {[block.head, ...block.rows].map((row, index) => (
          <View key={index} style={{ flexDirection: "row", borderBottomWidth: HAIR, borderBottomColor: c.line }}>
            {row.map((cell, column) => (
              <Text key={column} selectable style={{ width: widths[column], paddingRight: space.m, paddingVertical: space.s, fontSize: 14, lineHeight: 20, color: c.ink, textAlign: block.align[column], fontWeight: index ? "400" : "600" }}>
                <Spans items={cell} />
              </Text>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const HEADINGS = [type.title, { ...type.lead, fontSize: 18 }, type.lead, { ...type.body, fontWeight: "600" }] as const;

const Block = memo(function Block({ block }: { block: MdBlock }) {
  const { c } = useTheme();
  switch (block.kind) {
    case "paragraph": return <Text selectable style={[type.body, { color: c.ink }]}><Spans items={block.children} /></Text>;
    case "heading": return <Text selectable accessibilityRole="header" style={[HEADINGS[Math.min(block.level, 4) - 1], { color: c.ink, paddingTop: space.s }]}><Spans items={block.children} /></Text>;
    case "code": return <Code lang={block.lang} text={block.text} />;
    case "table": return <Table block={block} />;
    case "rule": return <View style={{ height: HAIR, backgroundColor: c.line, marginVertical: space.xs }} />;
    case "quote": return <View style={{ borderLeftWidth: 2, borderLeftColor: c.line, paddingLeft: space.m }}><Blocks blocks={block.blocks} /></View>;
    case "list": return (
      <View style={{ gap: space.xs + 2 }}>
        {block.items.map((item, index) => (
          <View key={index} style={{ flexDirection: "row" }}>
            {item.checked === null
              ? <Text style={[type.body, { color: c.ink2, minWidth: block.ordered ? 26 : 18, fontVariant: ["tabular-nums"] }]}>{block.ordered ? `${block.start + index}.` : "•"}</Text>
              : (
                <View accessible accessibilityRole="checkbox" accessibilityState={{ checked: item.checked }} style={{ width: 28, height: 25, justifyContent: "center" }}>
                  <View style={{ width: 16, height: 16, borderRadius: 4, borderWidth: item.checked ? 0 : 1.5, borderColor: c.ink3, backgroundColor: item.checked ? c.ink : undefined, alignItems: "center", justifyContent: "center" }}>
                    {item.checked ? <Icon name="check" size={12} color={c.onInk} weight={3} /> : null}
                  </View>
                </View>
              )}
            <View style={{ flex: 1 }}><Blocks blocks={item.blocks} /></View>
          </View>
        ))}
      </View>
    );
  }
}, (before, after) => before.block.kind === after.block.kind && before.block.source === after.block.source);

function Blocks({ blocks }: { blocks: readonly MdBlock[] }) {
  return <View style={{ gap: space.m }}>{blocks.map((block, index) => <Block key={index} block={block} />)}</View>;
}

export function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return <Blocks blocks={blocks} />;
}
