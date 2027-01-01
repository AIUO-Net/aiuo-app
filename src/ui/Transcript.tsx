import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactElement, type Ref } from "react";
import { FlatList, Linking, Pressable, Text, TextInput, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import Animated, { FadeIn, FadeInDown, FadeInUp, FadeOut, ZoomOut, useReducedMotion, withTiming } from "react-native-reanimated";

import { joinLabel, t } from "@/i18n";
import type { HostedSearch, RichAttachment, RichMessage } from "@/machines/messages";
import { buildToolPresentation, formatBytes, formatDuration, type ToolImage } from "@/machines/tool-presentation";
import type { Block, TurnChangedFile } from "@/machines/transcript";
import { mono, radius, space, type, useTheme } from "@/theme";

import { GlassButton, HAIR, IconButton, useFieldLook } from "./controls";
import { Icon } from "./Icon";
import { ResolvedImage } from "./ImageViewer";
import { CopyButton, Markdown } from "./Markdown";
import { feel } from "./feel";
import { CRISP_EASE, DURATION, RotatingChevron, usePressScale } from "./motion";
import { GUTTER, column, underBars } from "./Screen";
import { Running } from "./Signs";
import { toolIcon, toolWord } from "./tool-copy";
import { ToolChipsRow, ToolDetailsView } from "./ToolDetails";

export type Entry =
  | (Block & { copy?: string; note?: string })
  | { kind: "pending"; id: string; text: string; state: "sending" | "sent" | "failed"; reason?: string }
  | { kind: "live"; id: string; text: string }
  | { kind: "liveThinking"; id: string; text: string }
  | { kind: "working"; id: string; name: string; detail: string; args?: unknown; partialResult?: unknown }
  | { kind: "problem"; id: string; title: string; detail: string; retry?: boolean };

function formatTokens(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(count);
}

function thinkingExcerpt(text: string, live: boolean): string {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return "";
  const chosen = live ? lines[lines.length - 1]! : lines[0]!;
  return chosen.replace(/^#+\s*/, "").replace(/[*_`]/g, "").slice(0, 120);
}

function AttachmentFileChip({ attachment }: { attachment: RichAttachment }) {
  const { c } = useTheme();
  const range = attachment.lineRange
    ? attachment.lineRange.end && attachment.lineRange.end !== attachment.lineRange.start
      ? `:${attachment.lineRange.start}-${attachment.lineRange.end}`
      : `:${attachment.lineRange.start}`
    : "";
  const size = formatBytes(attachment.size);
  return (
    <View style={{
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: space.m,
      paddingVertical: 6,
      borderRadius: radius.m,
      borderCurve: "continuous",
      backgroundColor: c.fill,
      borderWidth: HAIR,
      borderColor: c.line,
      maxWidth: "100%",
    }}>
      <Icon name={attachment.kind === "image" ? "image" : "file"} size={14} color={c.ink2} />
      <Text numberOfLines={1} ellipsizeMode="middle" style={{ fontFamily: mono, fontSize: 12, color: c.ink, flexShrink: 1 }}>
        {`${attachment.name}${range}`}
      </Text>
      {size ? <Text style={{ fontSize: 11, color: c.ink3, fontVariant: ["tabular-nums"] }}>{size}</Text> : null}
    </View>
  );
}

function AttachmentsRow({ attachments, align = "flex-start" }: { attachments: readonly RichAttachment[]; align?: "flex-start" | "flex-end" }) {
  const images = attachments.filter((a) => a.kind === "image" && a.ref);
  const files = attachments.filter((a) => a.kind !== "image" || !a.ref);
  return (
    <View style={{ gap: space.s, alignItems: align, maxWidth: "100%" }}>
      {images.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: align, gap: space.s }}>
          {images.map((img, index) => (
            <ResolvedImage
              key={`${img.ref}-${index}`}
              src={img.ref!}
              alt={img.name}
              {...(img.mimeType ? { mimeType: img.mimeType } : {})}
              compact={images.length > 1}
              maxWidth={260}
              maxHeight={220}
            />
          ))}
        </View>
      ) : null}
      {files.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: align, gap: 6 }}>
          {files.map((file, index) => <AttachmentFileChip key={`${file.name}-${index}`} attachment={file} />)}
        </View>
      ) : null}
    </View>
  );
}

function MentionChips({ message }: { message: RichMessage }) {
  const { c } = useTheme();
  const chips = [
    ...(message.skillMentions ?? []).map((m) => ({ kind: "skill" as const, label: `/${m.id}` })),
    ...(message.agentMentions ?? []).map((m) => ({ kind: "agent" as const, label: `@${m.name}` })),
  ];
  if (!chips.length) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: space.xs }}>
      {chips.map((chip, index) => (
        <View key={index} style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, backgroundColor: c.surface, borderWidth: HAIR, borderColor: c.line }}>
          <Icon name={chip.kind === "agent" ? "agent" : "sparkles"} size={12} color={c.ink2} />
          <Text style={[type.note, { color: c.ink, fontSize: 12, fontWeight: "600" }]}>{chip.label}</Text>
        </View>
      ))}
    </View>
  );
}

function Bubble({
  text,
  message,
  faint,
  busy,
  onEditMessage,
  onDeleteMessage,
}: {
  text: string;
  message?: RichMessage;
  faint?: boolean;
  busy?: boolean;
  onEditMessage?: ((messageId: string, text: string) => Promise<boolean> | boolean | void) | undefined;
  onDeleteMessage?: ((messageId: string) => void) | undefined;
}) {
  const { c } = useTheme();
  const look = useFieldLook();
  const [showActions, setShowActions] = useState(false);
  const still = useReducedMotion();
  const sink = usePressScale(0.97);
  const editable = Boolean(message && !message.sessionMessage && !faint);
  const editSeed = (editable && message?.command) || text;
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(editSeed);
  const [retrying, setRetrying] = useState(false);
  const display = (message?.command && (message.skillMentions?.length || message.agentMentions?.length)) ? message.command : text;
  const attachments = message?.attachments;
  const canSubmit = Boolean(editValue.trim() || attachments?.length) && !busy && !retrying;

  const beginEdit = () => {
    if (!editable || !onEditMessage || busy) return;
    setEditValue(editSeed);
    setShowActions(false);
    setEditing(true);
  };

  const cancelEdit = () => {
    setEditValue(editSeed);
    setEditing(false);
  };

  const submitEdit = async () => {
    if (!message || !onEditMessage || !canSubmit) return;
    const next = editValue.trim();
    feel.tap();
    setRetrying(true);
    try {
      const saved = await onEditMessage(message.id, next);
      if (saved !== false) setEditing(false);
    } finally {
      setRetrying(false);
    }
  };

  if (editing && editable) {
    return (
      <View style={{ width: "100%", alignItems: "flex-end", gap: space.xs }}>
        {attachments?.length ? <AttachmentsRow attachments={attachments} align="flex-end" /> : null}
        <View
          style={{
            width: "100%",
            backgroundColor: c.fill,
            borderRadius: radius.l,
            borderCurve: "continuous",
            borderWidth: 1.5,
            borderColor: c.ink,
            paddingHorizontal: space.m + 2,
            paddingTop: space.s + 2,
            paddingBottom: space.s,
            gap: space.s,
          }}
        >
          <TextInput
            accessibilityLabel={t("editMessage")}
            {...look}
            value={editValue}
            onChangeText={setEditValue}
            multiline
            autoFocus
            editable={!retrying}
            textAlignVertical="top"
            style={[type.body, { color: c.ink, lineHeight: 24, minHeight: 56, maxHeight: 240, padding: 0 }]}
          />
          <View style={{ flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: space.s }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("cancel")}
              disabled={retrying}
              onPress={cancelEdit}
              style={({ pressed }) => ({
                minHeight: 34,
                paddingHorizontal: space.m,
                borderRadius: radius.m,
                alignItems: "center",
                justifyContent: "center",
                opacity: retrying ? 0.45 : pressed ? 0.7 : 1,
              })}
            >
              <Text style={[type.label, { color: c.ink2 }]}>{t("cancel")}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={retrying ? t("retryingEdit") : t("retryEdit")}
              disabled={!canSubmit}
              onPress={() => void submitEdit()}
              style={({ pressed }) => ({
                minHeight: 34,
                paddingHorizontal: space.l,
                borderRadius: radius.m,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: canSubmit ? c.ink : c.pressed,
                opacity: pressed && canSubmit ? 0.82 : 1,
              })}
            >
              <Text style={[type.label, { color: canSubmit ? c.onInk : c.ink3 }]}>
                {retrying ? t("retryingEdit") : t("retryEdit")}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  }

  const hasVisibleContent = Boolean(display.trim() || attachments?.length);
  const toggleActions = () => { feel.select(); setShowActions((v) => !v); };

  return (
    <View style={{ alignSelf: "flex-end", alignItems: "flex-end", maxWidth: "88%", gap: space.xs, opacity: faint ? 0.6 : 1 }}>
      {attachments?.length ? (
        display.trim() ? (
          <AttachmentsRow attachments={attachments} align="flex-end" />
        ) : (
          <Pressable onPress={toggleActions} style={{ maxWidth: "100%" }}>
            <AttachmentsRow attachments={attachments} align="flex-end" />
          </Pressable>
        )
      ) : null}
      {display.trim() ? (
        <Animated.View style={[{ maxWidth: "100%" }, sink.animatedStyle]}>
        <Pressable
          accessibilityRole="button"
          accessibilityHint={t("messageActionsHint")}
          accessibilityState={{ expanded: showActions }}
          onPress={toggleActions}
          onPressIn={sink.onPressIn}
          onPressOut={sink.onPressOut}
          onLongPress={() => { sink.onPressOut(); if (!showActions) { feel.hold(); setShowActions(true); } }}
          delayLongPress={320}
          style={({ pressed }) => ({
            backgroundColor: pressed || showActions ? c.pressed : c.fill,
            borderRadius: radius.l,
            // The corner nearest the composer stays tight: the words point back to who sent them.
            borderBottomRightRadius: radius.s,
            borderCurve: "continuous",
            paddingHorizontal: space.l,
            paddingVertical: space.s + 2,
          })}
        >
          {message ? <MentionChips message={message} /> : null}
          <Text selectable style={[type.body, { color: c.ink, lineHeight: 24 }]}>{display}</Text>
        </Pressable>
        </Animated.View>
      ) : null}
      {showActions && hasVisibleContent ? (
        <Animated.View
          entering={still ? undefined : FadeInDown.duration(DURATION.base).easing(CRISP_EASE).withInitialValues({ opacity: 0, transform: [{ translateY: -6 }] })}
          exiting={still ? undefined : FadeOut.duration(DURATION.instant)}
          style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: space.xs, borderRadius: 999, borderCurve: "continuous", borderWidth: HAIR, borderColor: c.line, backgroundColor: c.surface }}
        >
          {text.trim() ? <CopyButton text={text} size={15} /> : null}
          {editable && onEditMessage ? (
            <IconButton name="rename" label={t("editMessage")} size={15} color={c.ink2} disabled={busy} onPress={beginEdit} />
          ) : null}
          {editable && onDeleteMessage && message ? (
            <IconButton
              name="remove"
              label={t("deleteMessage")}
              size={15}
              color={c.danger}
              disabled={busy}
              onPress={() => { setShowActions(false); onDeleteMessage(message.id); }}
            />
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

function Link({ label, onPress, faint }: { label: string; onPress(): void; faint?: boolean }) {
  const { c } = useTheme();
  return <Pressable accessibilityRole="button" hitSlop={12} onPress={onPress}><Text style={[type.label, { color: faint ? c.ink2 : c.ink }]}>{label}</Text></Pressable>;
}

function ThinkingCard({ text, live = false }: { text: string; live?: boolean }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const excerpt = useMemo(() => thinkingExcerpt(text, live), [live, text]);
  return (
    <View style={{ gap: space.xs }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => { feel.select(); setOpen((v) => !v); }}
        hitSlop={6}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: space.s, minHeight: 30, opacity: pressed ? 0.6 : 1 })}
      >
        {live ? <Running size={14} /> : <Icon name="sparkles" size={14} color={c.ink2} />}
        <Text style={[type.label, { color: live ? c.ink : c.ink2 }]}>{t("thinkingLabel")}</Text>
        {!open && excerpt ? (
          <Text numberOfLines={1} style={[type.note, { color: c.ink3, flex: 1 }]}>{excerpt}</Text>
        ) : <View style={{ flex: 1 }} />}
        <RotatingChevron open={open}>
          <Icon name="down" size={14} color={c.ink3} />
        </RotatingChevron>
      </Pressable>
      {open ? (
        <Animated.View entering={FadeIn.duration(DURATION.base)} style={{ borderLeftWidth: 1.5, borderLeftColor: c.line, marginLeft: 7, paddingLeft: space.m, paddingVertical: space.xs }}>
          <Markdown text={text} compact />
        </Animated.View>
      ) : null}
    </View>
  );
}

function HostedSearchCard({ search }: { search: HostedSearch }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const queries = search.rounds.flatMap((r) => (r.queries?.length ? r.queries : r.query ? [r.query] : []));
  const results = search.rounds.flatMap((r) => r.results ?? []);
  const summary = queries.join(" · ");
  const hasDetails = results.length > 0 || queries.length > 1;
  return (
    <View style={{ gap: space.xs }}>
      <Pressable
        accessibilityRole="button"
        disabled={!hasDetails}
        accessibilityState={{ expanded: open, disabled: !hasDetails }}
        onPress={() => { feel.select(); setOpen((v) => !v); }}
        hitSlop={6}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: space.s, minHeight: 28, opacity: pressed ? 0.6 : 1 })}
      >
        {search.status === "searching" ? <Running size={14} /> : <Icon name="globe" size={15} color={search.status === "failed" ? c.danger : c.ink2} />}
        <Text style={[type.label, { color: search.status === "failed" ? c.danger : c.ink2 }]}>{t("hostedSearch")}</Text>
        {summary ? <Text numberOfLines={1} style={[type.note, { color: c.ink3, flex: 1 }]}>{summary}</Text> : <View style={{ flex: 1 }} />}
        {hasDetails ? (
          <RotatingChevron open={open}>
            <Icon name="down" size={14} color={c.ink3} />
          </RotatingChevron>
        ) : null}
      </Pressable>
      {open && hasDetails ? (
        <Animated.View entering={FadeIn.duration(DURATION.base)} style={{ borderLeftWidth: 1.5, borderLeftColor: c.line, marginLeft: 7, paddingLeft: space.m, gap: 4 }}>
          {results.slice(0, 12).map((res, index) => (
            <Pressable key={index} disabled={!res.url} onPress={() => { if (res.url) void Linking.openURL(res.url).catch(() => undefined); }}>
              <Text numberOfLines={1} style={[type.note, { color: c.ink2, textDecorationLine: res.url ? "underline" : "none" }]}>
                {res.title || res.url}
              </Text>
            </Pressable>
          ))}
        </Animated.View>
      ) : null}
    </View>
  );
}

function GeneratedGallery({ images }: { images: readonly ToolImage[] }) {
  const { width } = useWindowDimensions();
  if (!images.length) return null;
  const maxWidth = Math.min(width - space.xl * 2, 460);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.s, paddingTop: space.s }}>
      {images.map((img, index) => (
        <ResolvedImage
          key={`${img.src}-${index}`}
          src={img.src}
          {...(img.alt ? { alt: img.alt } : {})}
          {...(img.mimeType ? { mimeType: img.mimeType } : {})}
          maxWidth={images.length > 1 ? Math.min(180, (maxWidth - space.s) / 2) : maxWidth}
          maxHeight={images.length > 1 ? 180 : 300}
        />
      ))}
    </View>
  );
}

function TurnChangesCard({ files, onOpenReview }: { files: readonly TurnChangedFile[]; onOpenReview?: (() => void) | undefined }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  if (!files.length) return null;
  const totalAdd = files.reduce((sum, f) => sum + f.additions, 0);
  const totalDel = files.reduce((sum, f) => sum + f.deletions, 0);
  return (
    <View style={{ borderRadius: radius.m, borderCurve: "continuous", borderWidth: HAIR, borderColor: c.line, backgroundColor: c.fill, overflow: "hidden" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => { feel.select(); setOpen((v) => !v); }}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: space.m, paddingVertical: space.s + 1, backgroundColor: pressed ? c.line : "transparent" })}
      >
        <RotatingChevron open={open} closedDeg={-90} openDeg={0}>
          <Icon name="down" size={13} color={c.ink3} />
        </RotatingChevron>
        <Text style={[type.caption, { color: c.ink, fontWeight: "600" }]}>{t("turnChangesTitle")}</Text>
        <Text style={[type.caption, { color: c.ink3, fontWeight: "400", flex: 1 }]}>{t("chipFiles", { count: files.length })}</Text>
        <View style={{ flexDirection: "row", gap: 4 }}>
          {totalAdd > 0 ? <Text style={{ fontFamily: mono, fontSize: 11, fontWeight: "600", color: "#1B7F3A" }}>{`+${totalAdd}`}</Text> : null}
          {totalDel > 0 ? <Text style={{ fontFamily: mono, fontSize: 11, fontWeight: "600", color: c.danger }}>{`−${totalDel}`}</Text> : null}
        </View>
      </Pressable>
      {open ? (
        <Animated.View entering={FadeIn.duration(DURATION.base)} style={{ borderTopWidth: HAIR, borderTopColor: c.line, paddingVertical: 4 }}>
          {files.slice(0, 12).map((file) => (
            <Pressable
              key={file.path}
              disabled={!onOpenReview}
              onPress={onOpenReview}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: space.m, paddingVertical: 6, opacity: pressed && onOpenReview ? 0.65 : 1 })}
            >
              <Icon name="file" size={13} color={c.ink2} />
              <Text numberOfLines={1} ellipsizeMode="middle" style={{ fontFamily: mono, fontSize: 12, color: c.ink, flex: 1 }}>{file.path}</Text>
              <View style={{ flexDirection: "row", gap: 4 }}>
                {file.additions > 0 ? <Text style={{ fontFamily: mono, fontSize: 11, color: "#1B7F3A", fontVariant: ["tabular-nums"] }}>{`+${file.additions}`}</Text> : null}
                {file.deletions > 0 ? <Text style={{ fontFamily: mono, fontSize: 11, color: c.danger, fontVariant: ["tabular-nums"] }}>{`−${file.deletions}`}</Text> : null}
              </View>
              {onOpenReview ? <Icon name="next" size={12} color={c.ink3} /> : null}
            </Pressable>
          ))}
        </Animated.View>
      ) : null}
    </View>
  );
}

/** One expandable tool call row, matching Desktop `ToolRow` + structured `ToolDetails` + nested subagent steps. */
function ToolStepCard({
  step,
  childrenRows,
  imagesOutside = false,
  onStopSubagent,
}: {
  step: RichMessage;
  childrenRows?: readonly RichMessage[];
  imagesOutside?: boolean;
  onStopSubagent?: ((toolCallId?: string) => void) | undefined;
}) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const name = step.toolName ?? step.text;
  const presentation = useMemo(() => buildToolPresentation(step), [step]);
  const running = step.toolStatus === "running";
  const failed = presentation.failed;
  const ink = failed ? c.danger : c.ink2;
  const duration = formatDuration(step.toolDurationMs);
  const hasChildren = Boolean(childrenRows?.length);
  const hasDetails = presentation.blocks.length > 0 || hasChildren || (!imagesOutside && presentation.images.length > 0);
  const inlineImages = !imagesOutside && name !== "GenerateImages" ? presentation.images : [];
  const { width } = useWindowDimensions();
  const imageMaxWidth = Math.min(width - space.xl * 2 - 24, 380);
  const isSubagent = running && (name === "Task" || name === "Agent" || Boolean(step.agentName));

  return (
    <View style={{ gap: space.xs }}>
      <Pressable
        accessibilityRole={hasDetails ? "button" : "text"}
        accessibilityState={hasDetails ? { expanded: open } : undefined}
        accessibilityLabel={joinLabel(toolWord(name), step.summary, failed ? t("stepFailed") : "")}
        disabled={!hasDetails}
        onPress={() => { feel.select(); setOpen((v) => !v); }}
        hitSlop={4}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: space.s, minHeight: 30, opacity: pressed && hasDetails ? 0.6 : 1 })}
      >
        {running ? <Running size={14} /> : <Icon name={failed ? "warning" : toolIcon(name)} size={15} color={ink} />}
        <Text style={[type.label, { color: running ? c.ink : ink }]}>{toolWord(name)}</Text>
        {step.summary ? (
          <Text numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1, fontFamily: mono, fontSize: 12, lineHeight: 18, color: ink }}>
            {step.summary}
          </Text>
        ) : <View style={{ flex: 1 }} />}
        {isSubagent && onStopSubagent ? (
          <IconButton name="close" label={t("stopSubagent")} size={14} box={28} color={c.danger} onPress={() => onStopSubagent(step.toolCallId)} />
        ) : null}
        {duration ? <Text style={{ fontSize: 11, color: c.ink3, fontVariant: ["tabular-nums"] }}>{duration}</Text> : null}
        {hasDetails ? (
          <View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}>
            <Icon name="down" size={14} color={c.ink3} />
          </View>
        ) : null}
      </Pressable>

      {presentation.chips.length ? (
        <View style={{ paddingLeft: 23 }}>
          <ToolChipsRow chips={presentation.chips} />
        </View>
      ) : null}

      {!open && inlineImages.length ? (
        <View style={{ paddingLeft: 23, flexDirection: "row", flexWrap: "wrap", gap: space.s, paddingTop: 2 }}>
          {inlineImages.map((img, index) => (
            <ResolvedImage
              key={`${img.src}-${index}`}
              src={img.src}
              {...(img.alt ? { alt: img.alt } : {})}
              {...(img.mimeType ? { mimeType: img.mimeType } : {})}
              maxWidth={imageMaxWidth}
              maxHeight={220}
            />
          ))}
        </View>
      ) : null}

      {open && hasDetails ? (
        <View style={{ paddingLeft: 23, gap: space.s, paddingBottom: space.xs }}>
          <ToolDetailsView presentation={presentation} showImages={!imagesOutside} />
          {hasChildren && childrenRows ? (
            <View style={{ borderLeftWidth: 1.5, borderLeftColor: c.line, paddingLeft: space.m, gap: space.xs }}>
              {childrenRows.map((child) => {
                if (child.role === "tool") {
                  return <ToolStepCard key={child.id} step={child} />;
                }
                return (
                  <View key={child.id} style={{ gap: space.xs }}>
                    {child.thinking ? <ThinkingCard text={child.thinking} /> : null}
                    {child.text.trim() ? <Markdown text={child.text} compact /> : null}
                  </View>
                );
              })}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** Work between a request and its answer, folded into a turn process (1:1 Desktop `TurnProcess`). */
function Steps({
  block,
  open,
  toggle,
  onOpenReview,
  onStopSubagent,
}: {
  block: Extract<Block, { kind: "steps" }>;
  open: boolean;
  toggle(): void;
  onOpenReview?: (() => void) | undefined;
  onStopSubagent?: ((toolCallId?: string) => void) | undefined;
}) {
  const { c } = useTheme();
  const [only] = block.steps;
  if (block.steps.length === 1 && only && only.role === "tool") {
    return (
      <View style={{ gap: space.s }}>
        <ToolStepCard
          step={only}
          childrenRows={only.toolCallId ? block.childrenByToolCallId[only.toolCallId] : undefined}
          imagesOutside={Boolean(block.generatedImages?.length)}
          onStopSubagent={onStopSubagent}
        />
        {block.turnChanges?.length ? <TurnChangesCard files={block.turnChanges} onOpenReview={onOpenReview} /> : null}
        {block.generatedImages?.length ? <GeneratedGallery images={block.generatedImages} /> : null}
      </View>
    );
  }
  const icons = [...new Set(block.names.map(toolIcon))].slice(0, 6);
  const failed = block.failed ? t("stepsFailed", { count: block.failed }) : "";
  const duration = formatDuration(block.durationMs);
  return (
    <View style={{ gap: space.xs }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={joinLabel(t("steps", { count: block.tools }), ...new Set(block.names.map(toolWord)), failed)}
        accessibilityState={{ expanded: open }}
        onPress={toggle}
        hitSlop={8}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: space.s, minHeight: 32, opacity: pressed ? 0.6 : 1 })}
      >
        <View style={{ flexDirection: "row", gap: 6 }}>
          {icons.length ? icons.map((icon) => <Icon key={icon} name={icon} size={15} color={c.ink2} />) : <Icon name="sparkles" size={15} color={c.ink2} />}
        </View>
        <Text style={[type.label, { color: c.ink2 }]}>{t("steps", { count: block.tools })}</Text>
        {duration ? <Text style={[type.note, { color: c.ink3, fontVariant: ["tabular-nums"] }]}>{duration}</Text> : null}
        {failed ? <Text style={[type.label, { color: c.danger }]}>{failed}</Text> : null}
        <RotatingChevron open={open}><Icon name="down" size={14} color={c.ink3} /></RotatingChevron>
      </Pressable>
      {open ? (
        <View style={{ borderLeftWidth: 1.5, borderLeftColor: c.line, marginLeft: 7, paddingLeft: space.m + 2, gap: space.s, paddingVertical: space.xs }}>
          {block.steps.map((step) => {
            if (step.role === "tool") {
              return (
                <ToolStepCard
                  key={step.id}
                  step={step}
                  childrenRows={step.toolCallId ? block.childrenByToolCallId[step.toolCallId] : undefined}
                  imagesOutside={step.toolName === "GenerateImages"}
                />
              );
            }
            return (
              <View key={step.id} style={{ gap: space.xs }}>
                {step.thinking ? <ThinkingCard text={step.thinking} /> : null}
                {step.hostedSearch ? <HostedSearchCard search={step.hostedSearch} /> : null}
                {step.text.trim() ? <Markdown text={step.text} compact /> : null}
              </View>
            );
          })}
        </View>
      ) : null}
      {block.turnChanges?.length ? <TurnChangesCard files={block.turnChanges} onOpenReview={onOpenReview} /> : null}
      {block.generatedImages?.length ? <GeneratedGallery images={block.generatedImages} /> : null}
    </View>
  );
}

const ACTION_ICON = 16;
const ACTION_BOX = 32;
const ACTION_INSET = (ACTION_BOX - ACTION_ICON) / 2;

function shortModelId(modelId: string): string {
  const slash = modelId.lastIndexOf("/");
  return slash >= 0 && slash < modelId.length - 1 ? modelId.slice(slash + 1) : modelId;
}

function AssistantMessage({
  message,
  note,
  copy,
  generatedImages,
  turnChanges,
  busy,
  onForkMessage,
  onRegenerateMessage,
  onOpenReview,
  onInspectUsage,
}: {
  message: RichMessage;
  note?: string;
  copy?: string;
  generatedImages?: readonly ToolImage[];
  turnChanges?: readonly TurnChangedFile[];
  busy?: boolean;
  onForkMessage?: ((messageId: string) => void) | undefined;
  onRegenerateMessage?: ((messageId: string) => void) | undefined;
  onOpenReview?: (() => void) | undefined;
  onInspectUsage?: ((message: RichMessage) => void) | undefined;
}) {
  const { c } = useTheme();
  const statusNote = note ?? (message.outputTruncated ? t("cutOff") : message.status === "aborted" ? t("stopped") : undefined);
  const complete = Boolean(copy && !message.errorMessage);
  const hasActions = Boolean(copy || (complete && (onForkMessage || onRegenerateMessage)));
  const rawModel = message.responseModelId ?? message.modelId ?? "";
  const metaParts = [
    rawModel ? shortModelId(rawModel) : "",
    message.usage?.totalTokens ? t("tokensUsed", { count: formatTokens(message.usage.totalTokens) }) : "",
    formatDuration(message.responseDurationMs),
  ].filter(Boolean);

  return (
    <View style={{ gap: space.s }}>
      {message.thinking ? <ThinkingCard text={message.thinking} /> : null}
      {message.hostedSearch ? <HostedSearchCard search={message.hostedSearch} /> : null}
      {message.text.trim() ? <Markdown text={message.text} /> : null}
      {message.attachments?.length ? <AttachmentsRow attachments={message.attachments} /> : null}
      {generatedImages?.length ? <GeneratedGallery images={generatedImages} /> : null}
      {complete && turnChanges?.length ? <TurnChangesCard files={turnChanges} onOpenReview={onOpenReview} /> : null}
      {message.errorMessage ? (
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space.s, padding: space.m, borderRadius: radius.m, borderCurve: "continuous", backgroundColor: c.dangerWash }}>
          <Icon name="warning" size={16} color={c.danger} />
          <Text selectable style={[type.callout, { color: c.danger, flex: 1 }]}>{message.errorMessage}</Text>
        </View>
      ) : null}
      {statusNote ? <Text style={[type.note, { color: c.ink2 }]}>{statusNote}</Text> : null}
      {(hasActions || metaParts.length > 0) ? (
        <View style={{ flexDirection: "row", alignItems: "center", marginTop: -2, marginBottom: -4 }}>
          {hasActions ? (
            <View style={{ flexDirection: "row", alignItems: "center", marginLeft: -ACTION_INSET }}>
              {copy ? <CopyButton text={copy} size={ACTION_ICON} box={ACTION_BOX} /> : null}
              {complete && onForkMessage ? (
                <IconButton name="branch" label={t("forkResponse")} size={ACTION_ICON} box={ACTION_BOX} color={c.ink2} onPress={() => onForkMessage(message.id)} />
              ) : null}
              {complete && onRegenerateMessage ? (
                <IconButton name="retry" label={t("regenerate")} size={ACTION_ICON} box={ACTION_BOX} color={c.ink2} disabled={busy} onPress={() => onRegenerateMessage(message.id)} />
              ) : null}
            </View>
          ) : null}
          {hasActions && metaParts.length > 0 ? (
            <View style={{ width: HAIR, height: 12, backgroundColor: c.line, marginRight: space.s }} />
          ) : null}
          {metaParts.length ? (
            <Pressable
              accessibilityRole={onInspectUsage ? "button" : "text"}
              accessibilityLabel={joinLabel(...metaParts)}
              disabled={!onInspectUsage}
              onPress={() => onInspectUsage?.(message)}
              hitSlop={{ top: 6, bottom: 6, left: 4, right: 6 }}
              style={({ pressed }) => ({
                flexShrink: 1,
                minHeight: ACTION_BOX,
                justifyContent: "center",
                opacity: pressed && onInspectUsage ? 0.55 : 1,
              })}
            >
              <Text numberOfLines={1} ellipsizeMode="tail" style={[type.caption, { color: c.ink3, fontWeight: "400", fontVariant: ["tabular-nums"] }]}>
                {metaParts.join(" · ")}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function CompactionDivider({ summary }: { summary?: string }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: space.s, paddingVertical: space.xs }}>
      <Pressable
        accessibilityRole={summary ? "button" : "text"}
        accessibilityState={summary ? { expanded: open } : undefined}
        disabled={!summary}
        onPress={() => { feel.select(); setOpen((v) => !v); }}
        hitSlop={8}
        style={{ flexDirection: "row", alignItems: "center", gap: space.m }}
      >
        <View style={{ flex: 1, height: HAIR, backgroundColor: c.line }} />
        <Icon name="compact" size={12} color={c.ink3} />
        <Text style={[type.caption, { color: c.ink3 }]}>{t("compacted")}</Text>
        {summary ? <RotatingChevron open={open}><Icon name="down" size={12} color={c.ink3} /></RotatingChevron> : null}
        <View style={{ flex: 1, height: HAIR, backgroundColor: c.line }} />
      </Pressable>
      {open && summary ? (
        <View style={{ padding: space.m, borderRadius: radius.m, borderCurve: "continuous", backgroundColor: c.fill }}>
          <Text selectable style={[type.note, { color: c.ink2 }]}>{summary}</Text>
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
/** A message just sent rises out of the composer it left, settling as it arrives. */
const SENT = FadeInUp.duration(DURATION.base + 60).easing(CRISP_EASE).withInitialValues({ opacity: 0, transform: [{ translateY: 18 }] });
/** A reply beginning while the reader watches surfaces gently, a shorter distance than what they sent. */
const REPLY = FadeInUp.duration(DURATION.base).easing(CRISP_EASE).withInitialValues({ opacity: 0, transform: [{ translateY: 8 }] });
/** The parts of a reply that appear as it is being written; each keeps its id while it streams. */
const ARRIVING: ReadonlySet<Entry["kind"]> = new Set(["liveThinking", "live", "working", "problem"]);
export type TranscriptHandle = { /** Back to the end, and along with it from there. */ latest(): void };

/**
 * The conversation, newest at the bottom. It stays where the reader is and
 * follows only when they are at the end. It fills the screen; `top` and
 * `bottom` are what floats over it there.
 */
export function Transcript({
  ref,
  entries,
  footer,
  busy,
  onOlder,
  onRetry,
  onDiscard,
  onEditMessage,
  onDeleteMessage,
  onRegenerateMessage,
  onForkMessage,
  onOpenReview,
  onInspectUsage,
  onStopSubagent,
  top,
  bottom,
}: {
  ref?: Ref<TranscriptHandle>;
  entries: readonly Entry[];
  footer?: ReactElement | null;
  busy?: boolean;
  onOlder?: (() => void) | undefined;
  onRetry?(id: string): void;
  onDiscard?(id: string): void;
  onEditMessage?: ((messageId: string, text: string) => Promise<boolean> | boolean | void) | undefined;
  onDeleteMessage?: ((messageId: string) => void) | undefined;
  onRegenerateMessage?: ((messageId: string) => void) | undefined;
  onForkMessage?: ((messageId: string) => void) | undefined;
  onOpenReview?: (() => void) | undefined;
  onInspectUsage?: ((message: RichMessage) => void) | undefined;
  onStopSubagent?: ((toolCallId?: string) => void) | undefined;
  top: number;
  bottom: number;
}) {
  const { c } = useTheme();
  const still = useReducedMotion();
  const list = useRef<FlatList<Entry>>(null);
  const from = useRef(0);
  const viewportH = useRef(0);
  const contentH = useRef(0);
  const lastOlderAt = useRef(0);
  const returning = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragged = useRef(false);
  /** What was already there when the conversation opened arrived with the screen, not after it. */
  const settled = useRef(false);
  useEffect(() => { settled.current = true; }, []);
  const { height } = useWindowDimensions();
  const [reading, setReading] = useState(false);
  const [away, setAway] = useState(false);
  /** The place, counted from the end, of the entry that is being unfolded or folded. */
  const [folding, setFolding] = useState<number | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());

  const requestOlder = () => {
    if (!onOlder) return;
    const now = Date.now();
    if (now - lastOlderAt.current < 250) return;
    lastOlderAt.current = now;
    onOlder();
  };

  const maybeLoadOlderAtTop = () => {
    if (!onOlder) return;
    const vh = viewportH.current;
    const ch = contentH.current;
    if (vh <= 0 || ch <= 0) return;
    const distanceFromTop = ch - vh - from.current;
    if (distanceFromTop < Math.max(260, vh * 0.6)) {
      requestOlder();
    }
  };

  const scrolled = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    from.current = nativeEvent.contentOffset.y;
    viewportH.current = nativeEvent.layoutMeasurement.height;
    contentH.current = nativeEvent.contentSize.height;
    setReading(from.current > AT_END && returning.current === null);
    setAway(from.current > FAR);
    maybeLoadOlderAtTop();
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
  const resized = (_w: number, h: number) => {
    contentH.current = h;
    if (returning.current) return arrive();
    // Holding on to an entry while what is below it shrinks can leave the list beyond its end on iOS.
    setTimeout(() => { if (from.current < -1 && !dragged.current) toEnd(true); }, SETTLE * 2);
    maybeLoadOlderAtTop();
  };

  // When a tool-heavy turn collapses into a few short entries, contentHeight stays near viewportHeight
  // and FlatList's built-in onEndReached won't re-fire after the previous page; re-check after entries settle.
  useEffect(() => {
    if (!onOlder || !entries.length) return;
    const timer = setTimeout(() => maybeLoadOlderAtTop(), 120);
    return () => clearTimeout(timer);
  }, [entries.length, entries[0]?.id, onOlder]);
  useImperativeHandle(ref, () => ({ latest }), []);
  const toggle = (id: string, index: number) => {
    if (from.current < height * DRAWN) setFolding(index);
    setTimeout(() => setOpened((before) => { const next = new Set(before); if (!next.delete(id)) next.add(id); return next; }), SETTLE);
    setTimeout(() => setFolding(null), 400);
  };

  const newest = [...entries].reverse();
  const request = newest.findIndex(({ kind }) => kind === "user" || kind === "pending");
  const fixed = Math.min(newest.length - 1, folding !== null ? folding + 1 : !reading ? END : request < 0 ? 1 : request);

  const draw = (entry: Entry, index: number) => {
    switch (entry.kind) {
      case "user": return (
        <Bubble
          text={entry.message.text}
          message={entry.message}
          busy={busy}
          onEditMessage={onEditMessage}
          onDeleteMessage={onDeleteMessage}
        />
      );
      case "text": return (
        <AssistantMessage
          message={entry.message}
          busy={busy}
          onForkMessage={onForkMessage}
          onRegenerateMessage={onRegenerateMessage}
          onOpenReview={onOpenReview}
          onInspectUsage={onInspectUsage}
          {...(entry.note ? { note: entry.note } : {})}
          {...(entry.copy ? { copy: entry.copy } : {})}
          {...(entry.generatedImages ? { generatedImages: entry.generatedImages } : {})}
          {...(entry.turnChanges ? { turnChanges: entry.turnChanges } : {})}
        />
      );
      case "compaction": return <CompactionDivider {...(entry.summary ? { summary: entry.summary } : {})} />;
      case "steps": return <Steps block={entry} open={opened.has(entry.id)} toggle={() => toggle(entry.id, index)} onOpenReview={onOpenReview} onStopSubagent={onStopSubagent} />;
      case "liveThinking": return <ThinkingCard text={entry.text} live />;
      case "live": return <Markdown text={entry.text} />;
      case "working": {
        const liveTool: RichMessage = {
          id: entry.id,
          role: "tool",
          text: entry.name,
          toolName: entry.name,
          toolStatus: "running",
          summary: entry.detail,
          ...(entry.args !== undefined ? { toolArgs: entry.args } : {}),
          ...(entry.partialResult !== undefined ? { toolResult: entry.partialResult } : {}),
        };
        if (entry.args !== undefined || entry.partialResult !== undefined) {
          return <ToolStepCard step={liveTool} onStopSubagent={onStopSubagent} />;
        }
        return (
          <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: space.m, minHeight: 32 }}>
            <Running size={15} />
            <Text numberOfLines={1} ellipsizeMode="middle" style={[type.label, { flex: 1, color: c.ink }]}>
              {toolWord(entry.name)}{entry.detail ? <Text style={[type.caption, { fontFamily: mono, fontWeight: "400", color: c.ink2 }]}>{`  ${entry.detail}`}</Text> : null}
            </Text>
          </View>
        );
      }
      case "pending": return (
        <Animated.View entering={still ? undefined : SENT} style={{ gap: space.s }}>
          <Bubble text={entry.text} faint={entry.state !== "sent"} />
          {entry.state === "failed" ? (
            <Animated.View entering={FadeIn.duration(DURATION.quick)} style={{ flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: space.l }}>
              <Text accessibilityLiveRegion="polite" style={[type.note, { color: c.danger, flexShrink: 1 }]}>{[t("notSent"), entry.reason].filter(Boolean).join(" · ")}</Text>
              <Link label={t("retry")} onPress={() => onRetry?.(entry.id)} />
              <Link faint label={t("remove")} onPress={() => onDiscard?.(entry.id)} />
            </Animated.View>
          ) : null}
        </Animated.View>
      );
      case "problem": return (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", gap: space.m, alignItems: "flex-start" }}>
          <Icon name="warning" size={19} color={c.danger} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[type.callout, { color: c.danger, fontWeight: "600" }]}>{entry.title}</Text>
            {entry.detail ? <Text selectable style={[type.note, { color: c.ink2 }]}>{entry.detail}</Text> : null}
          </View>
          {entry.retry ? <Link label={t("retry")} onPress={() => onRetry?.(entry.id)} /> : null}
        </View>
      );
    }
  };

  const listExtra = useMemo(
    () => ({
      opened,
      busy: Boolean(busy),
      canEdit: Boolean(onEditMessage),
      canDelete: Boolean(onDeleteMessage),
      canFork: Boolean(onForkMessage),
      canRegenerate: Boolean(onRegenerateMessage),
    }),
    [opened, busy, onEditMessage, onDeleteMessage, onForkMessage, onRegenerateMessage],
  );

  return (
    <View style={{ flex: 1 }}>
      <FlatList<Entry>
        ref={list} inverted data={newest} keyExtractor={(entry?: Entry) => entry?.id ?? "end"} extraData={listExtra} removeClippedSubviews={false}
        renderItem={({ item, index }) => {
          const above = entries[entries.length - index - 2];
          // Work and its answer belong together; a new request starts a new part.
          const gap = !above ? 0 : item.kind === "user" || item.kind === "pending" ? space.xxl : above.kind === "user" || above.kind === "pending" ? space.xl : space.m;
          // Always an Animated.View, so the row never remounts when `settled` flips; `entering` only acts on mount.
          const entering = !still && settled.current && ARRIVING.has(item.kind) ? REPLY : undefined;
          return <Animated.View entering={entering} style={{ paddingTop: gap }}>{draw(item, index)}</Animated.View>;
        }}
        // Upside down: the header is what the reader sees at the bottom. It also fills up what a short conversation leaves free.
        ListHeaderComponent={<View style={{ height: bottom + space.l }} />} ListHeaderComponentStyle={{ flexGrow: 1 }} ListFooterComponent={footer ? <Pressable disabled={!onOlder} onPress={requestOlder}>{footer}</Pressable> : undefined} onEndReached={requestOlder} onEndReachedThreshold={0.6} {...underBars(bottom, top)}
        onLayout={({ nativeEvent: { layout } }) => { viewportH.current = layout.height; maybeLoadOlderAtTop(); }}
        keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled" maintainVisibleContentPosition={{ minIndexForVisible: fixed }}
        onScroll={scrolled} onScrollBeginDrag={dragging} onScrollEndDrag={(event) => { dragged.current = false; scrolled(event); }} onMomentumScrollEnd={scrolled} onContentSizeChange={resized} scrollEventThrottle={32}
        contentContainerStyle={[column, { flexGrow: 1, paddingHorizontal: space.xl, paddingBottom: top + space.m }]}
      />
      {away ? (
        <Animated.View entering={grow} exiting={ZoomOut.duration(120)} style={{ position: "absolute", right: GUTTER, bottom: bottom + space.m }}>
          <GlassButton name="latest" label={t("latest")} onPress={() => { feel.select(); latest(); }} />
        </Animated.View>
      ) : null}
    </View>
  );
}
