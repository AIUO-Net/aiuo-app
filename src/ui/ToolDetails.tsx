import { ScrollView, Text, View, useWindowDimensions } from "react-native";

import { joinList, t, type CopyKey } from "@/i18n";
import type { ToolBlock, ToolBlockRole, ToolChip, ToolPresentation } from "@/machines/tool-presentation";
import { mono, radius, space, type, useTheme } from "@/theme";

import { HAIR } from "./controls";
import { ResolvedImage } from "./ImageViewer";
import { CopyButton } from "./Markdown";

const ROLE_LABELS: Record<ToolBlockRole, CopyKey> = {
  command: "toolBlock_command",
  stdout: "toolBlock_stdout",
  stderr: "toolBlock_stderr",
  diff: "toolBlock_diff",
  content: "toolBlock_content",
  written: "toolBlock_written",
  files: "toolBlock_files",
  matches: "toolBlock_matches",
  details: "toolBlock_details",
  input: "toolBlock_input",
  output: "toolBlock_output",
  error: "toolBlock_error",
  notice: "toolBlock_notice",
};

export function ToolChipsRow({ chips }: { chips: readonly ToolChip[] }) {
  const { c } = useTheme();
  if (!chips.length) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
      {chips.map((chip, index) => {
        if (chip.kind === "exit") {
          const bad = chip.code !== 0;
          return (
            <View key={index} style={{ paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 6, backgroundColor: bad ? c.dangerWash : c.fill }}>
              <Text style={{ fontFamily: mono, fontSize: 11, fontWeight: "600", color: bad ? c.danger : c.ink2 }}>{`exit ${chip.code}`}</Text>
            </View>
          );
        }
        if (chip.kind === "diff") {
          return (
            <View key={index} style={{ flexDirection: "row", gap: 4, paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 6, backgroundColor: c.fill }}>
              {chip.added > 0 ? <Text style={{ fontFamily: mono, fontSize: 11, fontWeight: "600", color: "#1B7F3A" }}>{`+${chip.added}`}</Text> : null}
              {chip.removed > 0 ? <Text style={{ fontFamily: mono, fontSize: 11, fontWeight: "600", color: c.danger }}>{`−${chip.removed}`}</Text> : null}
            </View>
          );
        }
        if (chip.kind === "count") {
          const label = chip.role === "matches"
            ? t("chipMatches", { count: chip.count })
            : chip.role === "files"
              ? t("chipFiles", { count: chip.count })
              : t("chipLines", { count: chip.count });
          return (
            <View key={index} style={{ paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 6, backgroundColor: c.fill }}>
              <Text style={{ fontSize: 11, color: c.ink2, fontVariant: ["tabular-nums"] }}>{label}</Text>
            </View>
          );
        }
        return (
          <View key={index} style={{ paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 6, backgroundColor: c.fill }}>
            <Text style={{ fontSize: 11, color: c.ink2 }}>{t("chipTruncated")}</Text>
          </View>
        );
      })}
    </View>
  );
}

function SectionHead({ role, copy }: { role: ToolBlockRole; copy?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: space.m, paddingRight: space.xs, minHeight: 30, borderBottomWidth: HAIR, borderBottomColor: c.line }}>
      <Text style={[type.note, { color: c.ink2, fontSize: 11.5, fontWeight: "600" }]}>{t(ROLE_LABELS[role])}</Text>
      {copy ? <CopyButton text={copy} size={14} /> : null}
    </View>
  );
}

function BlockView({ block }: { block: ToolBlock }) {
  const { c } = useTheme();
  const card = {
    borderRadius: radius.m - 2,
    borderCurve: "continuous" as const,
    borderWidth: HAIR,
    borderColor: c.line,
    backgroundColor: c.fill,
    overflow: "hidden" as const,
  };

  if (block.kind === "code") {
    return (
      <View style={card}>
        <SectionHead role={block.role} copy={block.text} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 260 }} nestedScrollEnabled>
          <ScrollView showsVerticalScrollIndicator={false} nestedScrollEnabled contentContainerStyle={{ padding: space.m }}>
            <Text selectable style={[type.code, { fontSize: 12, lineHeight: 18, color: block.tone === "error" ? c.danger : c.ink }]}>{block.text}</Text>
          </ScrollView>
        </ScrollView>
      </View>
    );
  }

  if (block.kind === "diff") {
    return (
      <View style={card}>
        <SectionHead role="diff" copy={block.copy} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 280 }} nestedScrollEnabled>
          <View style={{ paddingVertical: space.xs, minWidth: "100%" }}>
            {block.lines.map((line, index) => (
              <View
                key={index}
                style={{
                  flexDirection: "row",
                  paddingHorizontal: space.m,
                  paddingVertical: 1,
                  backgroundColor: line.kind === "added" ? c.added : line.kind === "removed" ? c.dangerWash : undefined,
                }}
              >
                <Text style={{ fontFamily: mono, fontSize: 12, lineHeight: 18, width: 16, color: line.kind === "added" ? "#1B7F3A" : line.kind === "removed" ? c.danger : c.ink3 }}>
                  {line.kind === "added" ? "+" : line.kind === "removed" ? "−" : " "}
                </Text>
                <Text selectable style={{ fontFamily: mono, fontSize: 12, lineHeight: 18, color: c.ink }}>{line.text}</Text>
              </View>
            ))}
            {block.hidden > 0 ? (
              <Text style={[type.note, { color: c.ink3, paddingHorizontal: space.m, paddingTop: space.xs }]}>
                {t("moreHidden", { count: block.hidden })}
              </Text>
            ) : null}
          </View>
        </ScrollView>
      </View>
    );
  }

  if (block.kind === "files") {
    return (
      <View style={card}>
        <SectionHead role="files" copy={block.paths.join("\n")} />
        <View style={{ padding: space.m, gap: 3 }}>
          {block.paths.map((path, index) => (
            <Text key={index} selectable numberOfLines={1} ellipsizeMode="middle" style={{ fontFamily: mono, fontSize: 12, lineHeight: 18, color: c.ink }}>
              {path}
            </Text>
          ))}
          {block.hidden > 0 ? <Text style={[type.note, { color: c.ink3, paddingTop: space.xs }]}>{t("moreHidden", { count: block.hidden })}</Text> : null}
        </View>
      </View>
    );
  }

  if (block.kind === "matches") {
    const copy = block.groups.flatMap((g) => g.lines.map((l) => `${g.path}:${l.line}: ${l.text}`)).join("\n");
    return (
      <View style={card}>
        <SectionHead role="matches" copy={copy} />
        <View style={{ padding: space.m, gap: space.s }}>
          {block.groups.map((group, index) => (
            <View key={index} style={{ gap: 2 }}>
              <Text numberOfLines={1} ellipsizeMode="middle" style={{ fontFamily: mono, fontSize: 12, fontWeight: "600", color: c.ink }}>{group.path}</Text>
              {group.lines.slice(0, 12).map((line, lIdx) => (
                <View key={lIdx} style={{ flexDirection: "row", gap: space.s }}>
                  <Text style={{ fontFamily: mono, fontSize: 11.5, lineHeight: 17, color: c.ink3, minWidth: 32, textAlign: "right", fontVariant: ["tabular-nums"] }}>{line.line}</Text>
                  <Text selectable numberOfLines={2} style={{ fontFamily: mono, fontSize: 11.5, lineHeight: 17, color: c.ink2, flex: 1 }}>{line.text}</Text>
                </View>
              ))}
            </View>
          ))}
          {block.hidden > 0 ? <Text style={[type.note, { color: c.ink3 }]}>{t("moreHidden", { count: block.hidden })}</Text> : null}
        </View>
      </View>
    );
  }

  if (block.kind === "asktool") {
    return (
      <View style={card}>
        <SectionHead role="details" />
        <View style={{ padding: space.m, gap: space.m }}>
          {block.questions.map((item, index) => (
            <View key={index} style={{ gap: 4 }}>
              <Text style={[type.note, { color: c.ink, fontWeight: "600" }]}>{`${index + 1}. ${item.question}`}</Text>
              <Text style={[type.note, { color: item.answers?.length ? c.ink2 : c.ink3 }]}>
                {item.answers?.length ? joinList(...item.answers) : t("skip")}
              </Text>
            </View>
          ))}
        </View>
      </View>
    );
  }

  if (block.kind === "fields") {
    return (
      <View style={card}>
        <SectionHead role={block.role} />
        <View style={{ padding: space.m, gap: space.xs }}>
          {block.rows.map((row, index) => (
            <View key={index} style={{ flexDirection: "row", gap: space.s }}>
              <Text style={{ fontFamily: mono, fontSize: 12, color: c.ink2, minWidth: 68 }}>{row.label}</Text>
              <Text selectable style={{ fontFamily: mono, fontSize: 12, color: c.ink, flex: 1 }}>{row.value}</Text>
            </View>
          ))}
        </View>
      </View>
    );
  }

  return (
    <View style={[card, { padding: space.m }]}>
      <Text selectable style={[type.note, { color: block.role === "error" ? c.danger : c.ink2 }]}>{block.text}</Text>
    </View>
  );
}

export function ToolDetailsView({ presentation, showImages = true }: { presentation: ToolPresentation; showImages?: boolean }) {
  const { width } = useWindowDimensions();
  const maxWidth = Math.min(width - space.xl * 2 - 24, 420);
  if (!presentation.blocks.length && !(showImages && presentation.images.length)) return null;
  return (
    <View style={{ gap: space.s, paddingTop: space.xs }}>
      {presentation.blocks.map((block, index) => <BlockView key={index} block={block} />)}
      {showImages && presentation.images.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.s }}>
          {presentation.images.map((image, index) => (
            <ResolvedImage
              key={`${image.src}-${index}`}
              src={image.src}
              {...(image.alt ? { alt: image.alt } : {})}
              {...(image.mimeType ? { mimeType: image.mimeType } : {})}
              maxWidth={maxWidth}
              maxHeight={240}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}
