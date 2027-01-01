import { useImperativeHandle, useRef, useState, type ReactElement, type Ref } from "react";
import { FlatList, Pressable, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import Animated, { ZoomOut, withTiming } from "react-native-reanimated";

import { t } from "@/i18n";
import type { Block } from "@/machines/transcript";
import { mono, radius, space, type, useTheme } from "@/theme";

import { GlassButton } from "./controls";
import { Icon } from "./Icon";
import { CopyButton, Markdown } from "./Markdown";
import { GUTTER, column, underBars } from "./Screen";
import { Running } from "./Signs";
import { toolIcon, toolWord } from "./tool-copy";

export type Entry =
  | (Block & { copy?: string; note?: string })
  | { kind: "pending"; id: string; text: string; state: "sending" | "sent" | "failed"; reason?: string }
  | { kind: "live"; id: string; text: string }
  | { kind: "working"; id: string; name: string; detail: string }
  | { kind: "problem"; id: string; title: string; detail: string; retry?: boolean };

function Bubble({ text, faint }: { text: string; faint?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ alignSelf: "flex-end", maxWidth: "86%", backgroundColor: c.fill, borderRadius: radius.l, borderCurve: "continuous", paddingHorizontal: space.l, paddingVertical: space.s + 2, opacity: faint ? 0.6 : 1 }}>
      <Text selectable style={[type.body, { color: c.ink, lineHeight: 24 }]}>{text}</Text>
    </View>
  );
}

function Link({ label, onPress, faint }: { label: string; onPress(): void; faint?: boolean }) {
  const { c } = useTheme();
  return <Pressable accessibilityRole="button" hitSlop={12} onPress={onPress}><Text style={[type.label, { color: faint ? c.ink2 : c.ink }]}>{label}</Text></Pressable>;
}

/** One thing the agent did. Its icon says what kind, the rest says to what. */
function Step({ name, detail, failed }: { name: string; detail?: string; failed?: boolean }) {
  const { c } = useTheme();
  const ink = failed ? c.danger : c.ink2;
  return (
    <View accessible accessibilityLabel={[toolWord(name), detail, failed ? t("stepFailed") : ""].filter(Boolean).join("，")} style={{ flexDirection: "row", alignItems: "center", gap: space.s, minHeight: 28 }}>
      <Icon name={failed ? "warning" : toolIcon(name)} size={16} color={ink} />
      <Text style={[type.label, { color: ink }]}>{toolWord(name)}</Text>
      {detail ? <Text numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1, fontFamily: mono, fontSize: 12, lineHeight: 18, color: ink }}>{detail}</Text> : null}
    </View>
  );
}

/** Work between a request and its answer, folded into the kinds of things that were done. */
function Steps({ block, open, toggle }: { block: Extract<Block, { kind: "steps" }>; open: boolean; toggle(): void }) {
  const { c } = useTheme();
  const [only] = block.steps;
  if (block.steps.length === 1 && only) return <Step name={only.text} {...(only.summary ? { detail: only.summary } : {})} {...(only.failed ? { failed: true } : {})} />;
  const icons = [...new Set(block.names.map(toolIcon))].slice(0, 6);
  const failed = block.failed ? t("stepsFailed", { count: block.failed }) : "";
  return (
    <View style={{ gap: space.xs }}>
      <Pressable accessibilityRole="button" accessibilityLabel={[t("steps", { count: block.tools }), ...new Set(block.names.map(toolWord)), failed].filter(Boolean).join("，")} accessibilityState={{ expanded: open }} onPress={toggle} hitSlop={8}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: space.s, minHeight: 32, opacity: pressed ? 0.6 : 1 })}>
        <View style={{ flexDirection: "row", gap: 7 }}>{icons.map((icon) => <Icon key={icon} name={icon} size={16} color={c.ink2} />)}</View>
        <Text style={[type.label, { color: c.ink2 }]}>{t("steps", { count: block.tools })}</Text>
        {failed ? <Text style={[type.label, { color: c.danger }]}>{failed}</Text> : null}
        <View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}><Icon name="down" size={15} color={c.ink3} /></View>
      </Pressable>
      {open ? (
        <View style={{ borderLeftWidth: 1.5, borderLeftColor: c.line, marginLeft: 7, paddingLeft: space.m + 3, gap: 2 }}>
          {block.steps.map((step) => (step.role === "tool"
            ? <Step key={step.id} name={step.text} {...(step.summary ? { detail: step.summary } : {})} {...(step.failed ? { failed: true } : {})} />
            : step.text.trim() ? <Text key={step.id} style={[type.note, { color: c.ink2, lineHeight: 20, paddingVertical: space.xs }]}>{step.text.trim()}</Text> : null))}
        </View>
      ) : null}
    </View>
  );
}

/** Closer to the end than this, the reader follows what is being written. */
const AT_END = 24;
const FAR = 240;
/** In ms: until the list knows what to hold on to, and until it has come back to its end. */
const [SETTLE, RETURN] = [50, 1_000];
/** The header of the list stands before its first entry. */
const END = -1;
/** In screens from the end. Up to there a list draws every entry, so the place of one is known. */
const DRAWN = 8;
/** Grows into place, but not from nothing: glass may not be drawn at a scale of zero. */
const grow = () => {
  "worklet";
  return { initialValues: { transform: [{ scale: 0.6 }] }, animations: { transform: [{ scale: withTiming(1, { duration: 160 }) }] } };
};
export type TranscriptHandle = { /** Back to the end, and along with it from there. */ latest(): void };

/**
 * The conversation, newest at the bottom. It stays where the reader is and
 * follows only when they are at the end. It fills the screen; `top` and
 * `bottom` are what floats over it there.
 */
export function Transcript({ ref, entries, footer, onOlder, onRetry, onDiscard, top, bottom }: {
  ref?: Ref<TranscriptHandle>; entries: readonly Entry[]; footer?: ReactElement | null; onOlder?: (() => void) | undefined; onRetry?(id: string): void; onDiscard?(id: string): void; top: number; bottom: number;
}) {
  const { c } = useTheme();
  const list = useRef<FlatList<Entry>>(null);
  const from = useRef(0);
  const returning = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragged = useRef(false);
  const { height } = useWindowDimensions();
  const [reading, setReading] = useState(false);
  const [away, setAway] = useState(false);
  /** The place, counted from the end, of the entry that is being unfolded or folded. */
  const [folding, setFolding] = useState<number | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());

  const scrolled = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    from.current = nativeEvent.contentOffset.y;
    setReading(from.current > AT_END && returning.current === null);
    setAway(from.current > FAR);
  };
  const toEnd = (animated: boolean) => list.current?.scrollToOffset({ offset: 0, animated });
  /** Android leaves out scroll events that follow each other closely, the last one too. After a jump the place is known without one. */
  const arrive = () => {
    toEnd(false);
    from.current = 0;
    setReading(false);
    setAway(false);
  };
  /** On the way back every new word would stop the scroll, so then the list jumps the rest of the way (`resized`). */
  const latest = () => {
    if (returning.current) clearTimeout(returning.current);
    returning.current = setTimeout(() => { arrive(); returning.current = null; }, RETURN);
    setReading(false);
    toEnd(true);
  };
  const dragging = () => {
    dragged.current = true;
    if (returning.current) clearTimeout(returning.current);
    returning.current = null;
  };
  const resized = () => {
    if (returning.current) return arrive();
    // Holding on to an entry while what is below it shrinks can leave the list beyond its end on iOS.
    setTimeout(() => { if (from.current < -1 && !dragged.current) toEnd(true); }, SETTLE * 2);
  };
  useImperativeHandle(ref, () => ({ latest }), []);
  const toggle = (id: string, index: number) => {
    if (from.current < height * DRAWN) setFolding(index);
    setTimeout(() => setOpened((before) => { const next = new Set(before); if (!next.delete(id)) next.add(id); return next; }), SETTLE);
    setTimeout(() => setFolding(null), 400);
  };

  const newest = [...entries].reverse();
  const request = newest.findIndex(({ kind }) => kind === "user" || kind === "pending");
  // What keeps its place on the screen while entries grow. For a reader at the end that is the end, so new words push the
  // rest up. For one further up it is the last request: only what follows it still grows. An entry unfolds downwards, so
  // then it is the one above. A place that does not exist would leave the list with an old one and make it jump.
  const fixed = Math.min(newest.length - 1, folding !== null ? folding + 1 : !reading ? END : request < 0 ? 1 : request);

  const draw = (entry: Entry, index: number) => {
    switch (entry.kind) {
      case "user": return <Bubble text={entry.message.text} />;
      case "text": return (
        <View>
          <Markdown text={entry.message.text} />
          {entry.note ? <Text style={[type.note, { color: c.ink2, paddingTop: space.s }]}>{entry.note}</Text> : null}
          {entry.copy ? <View style={{ marginLeft: -space.m, marginBottom: -space.s }}><CopyButton text={entry.copy} /></View> : null}
        </View>
      );
      case "steps": return <Steps block={entry} open={opened.has(entry.id)} toggle={() => toggle(entry.id, index)} />;
      case "live": return <Markdown text={entry.text} />;
      case "working": return (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: space.m, minHeight: 32 }}>
          <Running size={15} />
          <Text numberOfLines={1} ellipsizeMode="middle" style={[type.label, { flex: 1, color: c.ink }]}>
            {toolWord(entry.name)}{entry.detail ? <Text style={{ fontFamily: mono, fontSize: 12, fontWeight: "400", color: c.ink2 }}>{`  ${entry.detail}`}</Text> : null}
          </Text>
        </View>
      );
      case "pending": return (
        <View style={{ gap: space.s }}>
          <Bubble text={entry.text} faint={entry.state !== "sent"} />
          {entry.state === "failed" ? (
            <View style={{ flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: space.l }}>
              <Text accessibilityLiveRegion="polite" style={[type.note, { color: c.danger, flexShrink: 1 }]}>{[t("notSent"), entry.reason].filter(Boolean).join(" · ")}</Text>
              <Link label={t("retry")} onPress={() => onRetry?.(entry.id)} />
              <Link faint label={t("remove")} onPress={() => onDiscard?.(entry.id)} />
            </View>
          ) : null}
        </View>
      );
      case "problem": return (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", gap: space.m, alignItems: "flex-start" }}>
          <Icon name="warning" size={19} color={c.danger} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[type.label, { color: c.danger, fontSize: 14, lineHeight: 20 }]}>{entry.title}</Text>
            {entry.detail ? <Text selectable style={[type.note, { color: c.ink2 }]}>{entry.detail}</Text> : null}
          </View>
          {entry.retry ? <Link label={t("retry")} onPress={() => onRetry?.(entry.id)} /> : null}
        </View>
      );
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <FlatList<Entry>
        ref={list} inverted data={newest} keyExtractor={(entry?: Entry) => entry?.id ?? "end"} extraData={opened} removeClippedSubviews={false}
        renderItem={({ item, index }) => {
          const above = entries[entries.length - index - 2];
          // Work and its answer belong together; a new request starts a new part.
          const gap = !above ? 0 : item.kind === "user" || item.kind === "pending" ? space.xxl : above.kind === "user" || above.kind === "pending" ? space.xl : space.m;
          return <View style={{ paddingTop: gap }}>{draw(item, index)}</View>;
        }}
        // Upside down: the header is what the reader sees at the bottom. It also fills up what a short conversation leaves free.
        ListHeaderComponent={<View style={{ height: bottom + space.l }} />} ListHeaderComponentStyle={{ flexGrow: 1 }} ListFooterComponent={footer ?? undefined} onEndReached={onOlder} onEndReachedThreshold={0.6} {...underBars(bottom, top)}
        keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled" maintainVisibleContentPosition={{ minIndexForVisible: fixed }}
        onScroll={scrolled} onScrollBeginDrag={dragging} onScrollEndDrag={(event) => { dragged.current = false; scrolled(event); }} onMomentumScrollEnd={scrolled} onContentSizeChange={resized} scrollEventThrottle={32}
        contentContainerStyle={[column, { flexGrow: 1, paddingHorizontal: space.xl, paddingBottom: top + space.m }]}
      />
      {away ? (
        <Animated.View entering={grow} exiting={ZoomOut.duration(120)} style={{ position: "absolute", right: GUTTER, bottom: bottom + space.m }}>
          <GlassButton name="latest" label={t("latest")} onPress={latest} />
        </Animated.View>
      ) : null}
    </View>
  );
}
