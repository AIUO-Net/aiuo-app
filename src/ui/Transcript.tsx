import { useRef, useState, type ReactElement } from "react";
import { FlatList, Pressable, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";

import { t } from "@/i18n";
import type { Block } from "@/machines/transcript";
import { mono, radius, space, type, useTheme } from "@/theme";

import { IconButton } from "./controls";
import { Icon } from "./Icon";
import { CopyButton, Markdown } from "./Markdown";
import { Running } from "./Signs";

export type Entry =
  | (Block & { copy?: string; note?: string })
  | { kind: "pending"; id: string; text: string; state: "sending" | "sent" | "failed"; reason?: string }
  | { kind: "live"; id: string; text: string }
  | { kind: "working"; id: string; name: string; detail: string }
  | { kind: "problem"; id: string; title: string; detail: string; retry?: boolean };

function Bubble({ text, faint }: { text: string; faint?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ alignSelf: "flex-end", maxWidth: "86%", backgroundColor: c.fill, borderRadius: radius.l, paddingHorizontal: space.m + 2, paddingVertical: space.s + 2, opacity: faint ? 0.6 : 1 }}>
      <Text selectable style={[type.body, { color: c.ink, lineHeight: 23 }]}>{text}</Text>
    </View>
  );
}

function Step({ name, detail, failed }: { name: string; detail?: string; failed?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "baseline", gap: space.s, minHeight: 24 }}>
      <Text style={[type.label, { color: failed ? c.danger : c.ink2 }]}>{name}</Text>
      {detail ? <Text numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1, fontFamily: mono, fontSize: 12, lineHeight: 18, color: failed ? c.danger : c.ink3 }}>{detail}</Text> : null}
    </View>
  );
}

function Steps({ block, open, toggle }: { block: Extract<Block, { kind: "steps" }>; open: boolean; toggle(): void }) {
  const { c } = useTheme();
  const [only] = block.steps;
  if (block.steps.length === 1 && only) return <Step name={only.text} {...(only.summary ? { detail: only.summary } : {})} {...(only.failed ? { failed: true } : {})} />;
  return (
    <View style={{ gap: space.xs }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={toggle} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: space.s, minHeight: 28 }}>
        <Text style={[type.label, { color: c.ink2 }]}>{t("steps", { count: block.tools })}</Text>
        <Text numberOfLines={1} style={[type.note, { color: c.ink3, flexShrink: 1 }]}>{block.names.join(" · ")}</Text>
        {block.failed ? <Text style={[type.label, { color: c.danger }]}>{t("stepsFailed", { count: block.failed })}</Text> : null}
        <View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}><Icon name="down" size={16} color={c.ink3} /></View>
      </Pressable>
      {open ? (
        <View style={{ borderLeftWidth: 2, borderLeftColor: c.line, paddingLeft: space.m, gap: space.xs }}>
          {block.steps.map((step) => (step.role === "tool"
            ? <Step key={step.id} name={step.text} {...(step.summary ? { detail: step.summary } : {})} {...(step.failed ? { failed: true } : {})} />
            : step.text.trim() ? <Text key={step.id} style={[type.note, { color: c.ink2 }]}>{step.text.trim()}</Text> : null))}
        </View>
      ) : null}
    </View>
  );
}

/** The conversation, newest at the bottom. It stays where the reader is and follows only when they are at the end. */
export function Transcript({ entries, footer, onOlder, onRetry, onDiscard }: {
  entries: readonly Entry[]; footer?: ReactElement | null; onOlder?(): void; onRetry?(id: string): void; onDiscard?(id: string): void;
}) {
  const { c } = useTheme();
  const list = useRef<FlatList<Entry>>(null);
  const [away, setAway] = useState(false);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) => setOpened((before) => { const next = new Set(before); if (!next.delete(id)) next.add(id); return next; });

  const draw = (entry: Entry) => {
    switch (entry.kind) {
      case "user": return <Bubble text={entry.message.text} />;
      case "text": return (
        <View>
          <Markdown text={entry.message.text} />
          {entry.note ? <Text style={[type.note, { color: c.ink3, paddingTop: space.s }]}>{entry.note}</Text> : null}
          {entry.copy ? <View style={{ marginLeft: -space.m, marginBottom: -space.s }}><CopyButton text={entry.copy} /></View> : null}
        </View>
      );
      case "steps": return <Steps block={entry} open={opened.has(entry.id)} toggle={() => toggle(entry.id)} />;
      case "live": return <Markdown text={entry.text} />;
      case "working": return (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: space.m, minHeight: 28 }}>
          <Running size={15} />
          <View style={{ flex: 1 }}><Step name={entry.name} detail={entry.detail} /></View>
        </View>
      );
      case "pending": return (
        <View style={{ gap: space.xs }}>
          <Bubble text={entry.text} faint={entry.state !== "sent"} />
          {entry.state === "failed" ? (
            <View style={{ flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: space.l }}>
              <Text style={[type.note, { color: c.danger, flexShrink: 1 }]}>{[t("notSent"), entry.reason].filter(Boolean).join(" · ")}</Text>
              <Pressable accessibilityRole="button" hitSlop={10} onPress={() => onRetry?.(entry.id)}><Text style={[type.label, { color: c.ink }]}>{t("retry")}</Text></Pressable>
              <Pressable accessibilityRole="button" hitSlop={10} onPress={() => onDiscard?.(entry.id)}><Text style={[type.label, { color: c.ink3 }]}>{t("remove")}</Text></Pressable>
            </View>
          ) : null}
        </View>
      );
      case "problem": return (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", gap: space.m, alignItems: "flex-start" }}>
          <Icon name="warning" size={19} color={c.danger} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[type.label, { color: c.danger }]}>{entry.title}</Text>
            {entry.detail ? <Text selectable style={[type.note, { color: c.ink2 }]}>{entry.detail}</Text> : null}
          </View>
          {entry.retry ? <Pressable accessibilityRole="button" hitSlop={12} onPress={() => onRetry?.(entry.id)}><Text style={[type.label, { color: c.ink }]}>{t("retry")}</Text></Pressable> : null}
        </View>
      );
    }
  };

  const latest = () => list.current?.scrollToOffset({ offset: 0, animated: true });
  return (
    <View style={{ flex: 1 }}>
      <FlatList
        ref={list} inverted data={[...entries].reverse()} keyExtractor={({ id }) => id} extraData={opened}
        renderItem={({ item, index }) => {
          const above = entries[entries.length - index - 2];
          // Work and its answer belong together; a new request starts a new part.
          const gap = !above ? 0 : item.kind === "user" || item.kind === "pending" ? space.xxl - 4 : above.kind === "user" || above.kind === "pending" ? space.xl : space.m;
          return <View style={{ paddingTop: gap }}>{draw(item)}</View>;
        }}
        ListFooterComponent={footer ?? undefined} onEndReached={onOlder} onEndReachedThreshold={0.6}
        keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled" maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 60 }}
        onScroll={({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => setAway(nativeEvent.contentOffset.y > 240)} scrollEventThrottle={64}
        contentContainerStyle={{ flexGrow: 1, justifyContent: "flex-end", paddingHorizontal: space.l, paddingTop: space.l, paddingBottom: space.m }}
      />
      {away ? (
        <Animated.View entering={FadeIn.duration(120)} exiting={FadeOut.duration(120)} style={{ position: "absolute", right: space.l, bottom: space.m, borderRadius: radius.m, backgroundColor: c.surface, shadowColor: "#000", shadowOpacity: 0.16, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 4 }}>
          <IconButton name="latest" label={t("latest")} onPress={latest} size={20} />
        </Animated.View>
      ) : null}
    </View>
  );
}
