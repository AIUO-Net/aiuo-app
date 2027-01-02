import * as Clipboard from "expo-clipboard";
import { useEffect, useMemo, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import Animated, { FadeIn, useReducedMotion } from "react-native-reanimated";
import Svg, { Circle, Rect } from "react-native-svg";

import { joinLabel, t } from "@/i18n";
import type { RichMessage } from "@/machines/messages";
import { buildToolPresentation } from "@/machines/tool-presentation";
import { space, type, useTheme } from "@/theme";

import { Button, HAIR } from "./controls";
import { feel } from "./feel";
import { toast } from "./toast";
import { Icon } from "./Icon";
import { CopyButton, Markdown } from "./Markdown";
import { Sheet } from "./Sheet";
import { ActivityDots } from "./Signs";
import { toolIcon, toolWord } from "./tool-copy";
import { ToolChipsRow, ToolDetailsView } from "./ToolDetails";
import {
  formatActivityDuration,
  itemCanInspect,
  type TurnActivityGroup,
  type TurnActivityItem,
} from "./turn-activity";

function itemLabel(item: TurnActivityItem): string {
  switch (item.kind) {
    case "tool":
      return item.title;
    case "thinking":
      return item.excerpt || t("thinkingLabel");
    case "search":
      return item.title;
    case "note":
      return item.excerpt || t("activityNoteLabel");
  }
}

function itemRightMeta(item: TurnActivityItem): { text: string; tone: "muted" | "danger" | "active" } | null {
  if (item.kind === "tool") {
    if (item.status === "stopped") return { text: t("stopped"), tone: "muted" };
    if (item.status === "error") return { text: t("stepFailed"), tone: "danger" };
    if (item.status === "running") return { text: t("running"), tone: "active" };
    const dur = formatActivityDuration(item.durationMs);
    return dur ? { text: dur, tone: "muted" } : null;
  }
  if (item.kind === "thinking") {
    if (item.live) return { text: t("running"), tone: "active" };
    const dur = formatActivityDuration(item.durationMs);
    return dur ? { text: dur, tone: "muted" } : null;
  }
  if (item.kind === "search") {
    if (item.status === "running") return { text: t("running"), tone: "active" };
    if (item.status === "error") return { text: t("stepFailed"), tone: "danger" };
    return null;
  }
  return null;
}

function itemDetailTitle(item: TurnActivityItem): string {
  switch (item.kind) {
    case "tool":
      return toolWord(item.toolName);
    case "thinking":
      return t("thinkingLabel");
    case "search":
      return t("hostedSearch");
    case "note":
      return t("activityNoteLabel");
  }
}

/** Crisp outer ring with filled center stop square, matching Antigravity's stopped step node. */
function StopCircleNode({ color }: { color: string }) {
  return (
    <Svg width={17} height={17} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Circle cx={12} cy={12} r={9.2} stroke={color} strokeWidth={1.6} fill="none" />
      <Rect x={8.8} y={8.8} width={6.4} height={6.4} rx={1.4} fill={color} />
    </Svg>
  );
}

function TimelineNode({ item }: { item: TurnActivityItem }) {
  const { c } = useTheme();
  if (item.kind === "thinking" || item.kind === "note") {
    if (item.kind === "thinking" && item.live) {
      return <ActivityDots size={11} color={c.ink2} />;
    }
    return <View style={{ width: 5.5, height: 5.5, borderRadius: 2.75, backgroundColor: c.ink2, opacity: 0.72 }} />;
  }
  if (item.kind === "search") {
    if (item.status === "running") return <ActivityDots size={12} color={c.ink} />;
    return <Icon name="globe" size={16} color={item.status === "error" ? c.danger : c.ink2} weight={1.55} />;
  }
  if (item.status === "running") {
    return <ActivityDots size={12} color={c.ink} />;
  }
  if (item.status === "stopped") {
    return <StopCircleNode color={c.ink2} />;
  }
  if (item.status === "error") {
    return <Icon name="warning" size={16} color={c.danger} weight={1.65} />;
  }
  return <Icon name={item.icon} size={16} color={c.ink2} weight={1.55} />;
}

function TimelineRow({
  item,
  first,
  last,
  onSelect,
}: {
  item: TurnActivityItem;
  first: boolean;
  last: boolean;
  onSelect(): void;
}) {
  const { c, dark } = useTheme();
  const label = itemLabel(item);
  const meta = itemRightMeta(item);
  const inspectable = itemCanInspect(item);
  const railColor = dark ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.08)";

  return (
    <Pressable
      accessibilityRole={inspectable ? "button" : "text"}
      accessibilityLabel={joinLabel(label, meta?.text)}
      disabled={!inspectable}
      onPress={() => {
        feel.select();
        onSelect();
      }}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "stretch",
        marginHorizontal: 10,
        paddingHorizontal: 12,
        borderRadius: 14,
        borderCurve: "continuous",
        backgroundColor: pressed && inspectable ? c.fill : "transparent",
      })}
    >
      <View style={{ width: 22, alignItems: "center", marginRight: 14 }}>
        <View style={{ width: 1, height: 11, marginBottom: 4, backgroundColor: first ? "transparent" : railColor }} />
        <View style={{ width: 22, height: 22, alignItems: "center", justifyContent: "center" }}>
          <TimelineNode item={item} />
        </View>
        <View style={{ width: 1, flex: 1, minHeight: 11, marginTop: 4, backgroundColor: last ? "transparent" : railColor }} />
      </View>

      <View
        style={{
          flex: 1,
          flexDirection: "row",
          alignItems: "flex-start",
          gap: 12,
          paddingTop: 15,
          paddingBottom: last ? 15 : 18,
        }}
      >
        <Text
          numberOfLines={3}
          style={{
            flex: 1,
            fontSize: 15,
            lineHeight: 22,
            fontWeight: "400",
            letterSpacing: -0.15,
            color: c.ink,
          }}
        >
          {label}
        </Text>
        {(meta || inspectable) ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingTop: 1 }}>
            {meta ? (
              <Text
                style={{
                  fontSize: 13.5,
                  lineHeight: 20,
                  fontWeight: "400",
                  color: meta.tone === "danger" ? c.danger : meta.tone === "active" ? c.ink2 : c.ink3,
                  opacity: meta.tone === "danger" ? 0.88 : 1,
                  fontVariant: ["tabular-nums"],
                }}
              >
                {meta.text}
              </Text>
            ) : null}
            {inspectable ? (
              <View style={{ opacity: 0.55 }}>
                <Icon name="next" size={13} color={c.ink3} weight={1.6} />
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

function SubagentChildStep({ child }: { child: RichMessage }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const presentation = useMemo(() => (child.role === "tool" ? buildToolPresentation(child) : null), [child]);
  if (child.role !== "tool") {
    return (
      <View style={{ gap: space.xs }}>
        {child.thinking?.trim() ? (
          <View style={{ padding: space.m, borderRadius: 12, borderCurve: "continuous", backgroundColor: c.fill }}>
            <Markdown text={child.thinking} compact />
          </View>
        ) : null}
        {child.text.trim() ? <Markdown text={child.text} compact /> : null}
      </View>
    );
  }
  const name = child.toolName ?? child.text;
  const hasDetails = Boolean(presentation && (presentation.blocks.length > 0 || presentation.images.length > 0));
  const duration = formatActivityDuration(child.toolDurationMs);
  return (
    <View style={{ gap: space.xs }}>
      <Pressable
        accessibilityRole={hasDetails ? "button" : "text"}
        disabled={!hasDetails}
        onPress={() => { feel.select(); setOpen((v) => !v); }}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: space.s,
          minHeight: 32,
          opacity: pressed && hasDetails ? 0.6 : 1,
        })}
      >
        {child.toolStatus === "running" ? (
          <ActivityDots size={11} color={c.ink} />
        ) : (
          <Icon name={presentation?.failed ? "warning" : toolIcon(name)} size={15} color={presentation?.failed ? c.danger : c.ink2} weight={1.55} />
        )}
        <Text style={[type.note, { fontWeight: "500", color: c.ink }]}>{toolWord(name)}</Text>
        {child.summary ? (
          <Text numberOfLines={1} ellipsizeMode="middle" style={[type.codeSmall, { flex: 1, color: c.ink2 }]}>
            {child.summary}
          </Text>
        ) : <View style={{ flex: 1 }} />}
        {duration ? <Text style={[type.count, { color: c.ink3 }]}>{duration}</Text> : null}
        {hasDetails ? (
          <View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }], opacity: 0.6 }}>
            <Icon name="down" size={13} color={c.ink3} />
          </View>
        ) : null}
      </Pressable>
      {presentation?.chips.length ? (
        <View style={{ paddingLeft: 23 }}>
          <ToolChipsRow chips={presentation.chips} />
        </View>
      ) : null}
      {open && presentation && hasDetails ? (
        <View style={{ paddingLeft: 23 }}>
          <ToolDetailsView presentation={presentation} />
        </View>
      ) : null}
    </View>
  );
}

function ToolDetailBody({
  item,
  onStopSubagent,
}: {
  item: Extract<TurnActivityItem, { kind: "tool" }>;
  onStopSubagent?: ((toolCallId?: string) => void) | undefined;
}) {
  const { c, dark } = useTheme();
  const presentation = useMemo(() => buildToolPresentation(item.step), [item.step]);
  const hasDetails = presentation.blocks.length > 0 || presentation.images.length > 0;
  const hasCommandBlock = presentation.blocks.some((block) => block.role === "command");
  const showDetailHeader = Boolean(item.detail) && !hasCommandBlock;
  const hasChildren = Boolean(item.childrenRows?.length);
  const canStop = item.status === "running" && item.isSubagent && Boolean(onStopSubagent);
  const cardBorder = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";

  return (
    <View style={{ gap: 12 }}>
      {showDetailHeader ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: space.s,
            paddingLeft: 14,
            paddingRight: 6,
            paddingVertical: 8,
            borderRadius: 14,
            borderCurve: "continuous",
            backgroundColor: c.fill,
            borderWidth: HAIR,
            borderColor: cardBorder,
          }}
        >
          <Text selectable style={[type.codeSmall, { color: c.ink, flex: 1 }]}>
            {item.detail}
          </Text>
          <CopyButton text={item.detail} size={14} box={30} />
        </View>
      ) : null}

      {presentation.chips.length ? (
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
          <ToolChipsRow chips={presentation.chips} />
        </View>
      ) : null}

      {canStop && onStopSubagent ? (
        <Button
          kind="danger"
          icon="close"
          label={t("stopSubagent")}
          onPress={() => onStopSubagent(item.step.toolCallId)}
        />
      ) : null}

      {hasDetails ? (
        <ToolDetailsView presentation={presentation} />
      ) : !hasChildren && !item.detail ? (
        <View style={{ paddingVertical: 20, alignItems: "center" }}>
          <Text style={[type.note, { color: c.ink3 }]}>{t("activityEmpty")}</Text>
        </View>
      ) : null}

      {hasChildren && item.childrenRows ? (
        <View style={{ gap: space.s, paddingTop: 4 }}>
          <Text style={[type.caption, { color: c.ink3, letterSpacing: 0.2 }]}>{t("activitySubagentSteps")}</Text>
          <View
            style={{
              borderLeftWidth: 1,
              borderLeftColor: cardBorder,
              paddingLeft: space.m,
              gap: space.s,
            }}
          >
            {item.childrenRows.map((child) => (
              <SubagentChildStep key={child.id} child={child} />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function SearchDetailBody({ item }: { item: Extract<TurnActivityItem, { kind: "search" }> }) {
  const { c, dark } = useTheme();
  const queries = item.search.rounds.flatMap((r) => (r.queries?.length ? r.queries : r.query ? [r.query] : []));
  const results = item.search.rounds.flatMap((r) => r.results ?? []);
  const cardBorder = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";

  return (
    <View style={{ gap: space.l }}>
      {queries.length ? (
        <View style={{ gap: space.s }}>
          <Text style={[type.caption, { color: c.ink3 }]}>{t("activitySearchQueries")}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.s }}>
            {queries.map((query, index) => (
              <View
                key={`${query}-${index}`}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 12,
                  borderCurve: "continuous",
                  backgroundColor: c.fill,
                  borderWidth: HAIR,
                  borderColor: cardBorder,
                }}
              >
                <Text selectable style={[type.note, { color: c.ink }]}>{query}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {results.length ? (
        <View style={{ gap: space.s }}>
          <Text style={[type.caption, { color: c.ink3 }]}>{t("activitySearchResults")}</Text>
          <View
            style={{
              borderRadius: 14,
              borderCurve: "continuous",
              backgroundColor: c.fill,
              borderWidth: HAIR,
              borderColor: cardBorder,
              overflow: "hidden",
            }}
          >
            {results.map((res, index) => (
              <Pressable
                key={index}
                disabled={!res.url}
                onPress={() => { if (res.url) void Linking.openURL(res.url).catch(() => undefined); }}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: space.s,
                  paddingHorizontal: 14,
                  paddingVertical: 11,
                  borderTopWidth: index === 0 ? 0 : HAIR,
                  borderTopColor: cardBorder,
                  opacity: pressed && res.url ? 0.6 : 1,
                })}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text numberOfLines={2} style={[type.note, { color: c.ink, fontWeight: "500" }]}>
                    {res.title || res.url}
                  </Text>
                  {res.url && res.title ? (
                    <Text numberOfLines={1} style={[type.caption, { color: c.ink3, fontWeight: "400" }]}>
                      {res.url}
                    </Text>
                  ) : null}
                </View>
                {res.url ? (
                  <View style={{ opacity: 0.55 }}>
                    <Icon name="next" size={13} color={c.ink3} weight={1.6} />
                  </View>
                ) : null}
              </Pressable>
            ))}
          </View>
        </View>
      ) : !queries.length ? (
        <View style={{ paddingVertical: 20, alignItems: "center" }}>
          <Text style={[type.note, { color: c.ink3 }]}>{t("activityEmpty")}</Text>
        </View>
      ) : null}
    </View>
  );
}

function TextDetailBody({ label, text }: { label: string; text: string }) {
  const { c, dark } = useTheme();
  const cardBorder = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  return (
    <View
      style={{
        borderRadius: 14,
        borderCurve: "continuous",
        backgroundColor: c.fill,
        borderWidth: HAIR,
        borderColor: cardBorder,
        overflow: "hidden",
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingLeft: 14,
          paddingRight: 6,
          height: 36,
          borderBottomWidth: HAIR,
          borderBottomColor: cardBorder,
        }}
      >
        <Text style={[type.micro, { color: c.ink3, fontWeight: "500", letterSpacing: 0.2 }]}>{label}</Text>
        <CopyButton text={text} size={14} box={30} />
      </View>
      <View style={{ padding: 14 }}>
        <Markdown text={text} compact />
      </View>
    </View>
  );
}

function formatActivityTrace(group: TurnActivityGroup): string {
  return group.items.map((item, idx) => {
    const num = `${idx + 1}.`;
    if (item.kind === "tool") {
      const dur = item.durationMs ? ` (${formatActivityDuration(item.durationMs)})` : "";
      return `${num} [${item.status}] ${item.title}${dur}`;
    }
    if (item.kind === "search") return `${num} [search] ${item.title}`;
    if (item.kind === "thinking") return `${num} [thinking] ${item.excerpt || item.text.slice(0, 120)}`;
    return `${num} [note] ${item.excerpt || item.text.slice(0, 120)}`;
  }).join("\n");
}

/**
 * Antigravity-style "Turn activity" bottom drawer showing the vertical timeline of
 * tools, thinking steps, searches, and progress notes for one turn, with smooth
 * drill-down into any step's structured details.
 */
export function TurnActivitySheet({
  activity,
  onClose,
  onStopSubagent,
}: {
  activity: TurnActivityGroup | null;
  onClose(): void;
  onStopSubagent?: ((toolCallId?: string) => void) | undefined;
}) {
  const { height } = useWindowDimensions();
  const still = useReducedMotion();
  const open = activity !== null;
  const cachedRef = useRef<TurnActivityGroup | null>(activity);
  if (activity) cachedRef.current = activity;
  const shown = activity ?? cachedRef.current;

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const lastGroupIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!activity) {
      setSelectedItemId(null);
      lastGroupIdRef.current = null;
      return;
    }
    if (lastGroupIdRef.current && lastGroupIdRef.current !== activity.id) {
      setSelectedItemId(null);
    }
    lastGroupIdRef.current = activity.id;
  }, [activity]);

  const selectedItem = useMemo(
    () => (selectedItemId && shown ? shown.items.find((item) => item.id === selectedItemId) ?? null : null),
    [selectedItemId, shown],
  );

  const detailMeta = selectedItem ? itemRightMeta(selectedItem) : null;
  const timelineNote = shown
    ? [
      t("steps", { count: shown.items.length }),
      shown.durationMs >= 1000 ? formatActivityDuration(shown.durationMs) : "",
    ].filter(Boolean).join(" · ")
    : undefined;
  const drawerMinHeight = Math.round(height * 0.48);

  const copyTrace = () => {
    if (!shown?.items.length) return;
    feel.select();
    void Clipboard.setStringAsync(formatActivityTrace(shown));
    toast(t("copied"));
  };

  return (
    <Sheet
      open={open}
      docked
      centered
      minHeight={drawerMinHeight}
      title={selectedItem ? itemDetailTitle(selectedItem) : t("turnActivityTitle")}
      note={selectedItem ? detailMeta?.text : timelineNote}
      onBack={selectedItem ? () => { feel.select(); setSelectedItemId(null); } : undefined}
      onClose={onClose}
    >
      {selectedItem ? (
        <Animated.View
          key={`detail:${selectedItem.id}`}
          entering={still ? undefined : FadeIn.duration(150)}
          style={{ flexShrink: 1 }}
        >
          <ScrollView
            style={{ flexShrink: 1 }}
            contentContainerStyle={{ paddingHorizontal: space.xl, paddingTop: 2, paddingBottom: space.xl }}
            showsVerticalScrollIndicator={false}
          >
            {selectedItem.kind === "tool" ? (
              <ToolDetailBody item={selectedItem} onStopSubagent={onStopSubagent} />
            ) : selectedItem.kind === "search" ? (
              <SearchDetailBody item={selectedItem} />
            ) : (
              <TextDetailBody
                label={selectedItem.kind === "thinking" ? t("thinkingLabel") : t("activityNoteLabel")}
                text={selectedItem.text}
              />
            )}
          </ScrollView>
        </Animated.View>
      ) : (
        <Animated.View
          key="timeline"
          entering={still ? undefined : FadeIn.duration(140)}
          style={{ flexShrink: 1 }}
        >
          <ScrollView
            style={{ flexShrink: 1 }}
            contentContainerStyle={{ paddingTop: 4, paddingBottom: space.xl }}
            showsVerticalScrollIndicator={false}
          >
            {shown?.items.map((item, index) => (
              <TimelineRow
                key={item.id}
                item={item}
                first={index === 0}
                last={index === shown.items.length - 1}
                onSelect={() => setSelectedItemId(item.id)}
              />
            ))}
            {shown && shown.items.length > 0 ? (
              <View style={{ paddingHorizontal: space.xl, paddingTop: space.m }}>
                <Button compact icon="copy" label={t("copyActivityTrace")} onPress={copyTrace} />
              </View>
            ) : null}
          </ScrollView>
        </Animated.View>
      )}
    </Sheet>
  );
}
