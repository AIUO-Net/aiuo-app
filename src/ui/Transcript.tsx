import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactElement, type Ref } from "react";
import { FlatList, Keyboard, Platform, Pressable, Text, TextInput, View, useWindowDimensions, type GestureResponderEvent, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import Animated, { FadeIn, FadeInDown, FadeInUp, FadeOut, ZoomOut, useReducedMotion, withTiming } from "react-native-reanimated";

import { joinLabel, t } from "@/i18n";
import type { RichAttachment, RichMessage } from "@/machines/messages";
import { formatBytes, formatDuration, type ToolImage } from "@/machines/tool-presentation";
import type { TurnChangedFile } from "@/machines/transcript";
import { mono, radius, space, type, useTheme } from "@/theme";

import { GlassButton, HAIR, IconButton, useFieldLook } from "./controls";
import { Icon } from "./Icon";
import { ResolvedImage } from "./ImageViewer";
import { CopyButton, Markdown } from "./Markdown";
import { feel } from "./feel";
import { CRISP_EASE, DURATION, RotatingChevron, usePressScale } from "./motion";
import { GUTTER, column, underBars } from "./Screen";
import { ActivityDots } from "./Signs";
import { createOutsideTapTracker, nextActiveActionId } from "./transcript-interactions";
import {
  groupTranscriptEntries,
  splitTurnActivitySummary,
  summarizeTurnActivity,
  type DisplayEntry,
  type TranscriptEntry,
  type TurnActivityGroup,
} from "./turn-activity";

export type Entry = TranscriptEntry;

function formatTokens(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(count);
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
      <Text numberOfLines={1} ellipsizeMode="middle" style={[type.codeSmall, { color: c.ink, flexShrink: 1 }]}>
        {`${attachment.name}${range}`}
      </Text>
      {size ? <Text style={[type.count, { color: c.ink3, fontVariant: ["tabular-nums"] }]}>{size}</Text> : null}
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
          <Text style={[type.caption, { color: c.ink, fontWeight: "600" }]}>{chip.label}</Text>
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
  showActions,
  onSetShowActions,
  onTouchInside,
  onEditMessage,
  onDeleteMessage,
}: {
  text: string;
  message?: RichMessage;
  faint?: boolean;
  busy?: boolean;
  showActions: boolean;
  onSetShowActions(open: boolean): void;
  onTouchInside(identifier?: string | number | null): void;
  onEditMessage?: ((messageId: string, text: string) => Promise<boolean> | boolean | void) | undefined;
  onDeleteMessage?: ((messageId: string) => void) | undefined;
}) {
  const { c } = useTheme();
  const look = useFieldLook();
  const still = useReducedMotion();
  const editable = Boolean(message && !message.sessionMessage && !faint);
  const editSeed = (editable && message?.command) || text;
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(editSeed);
  const [retrying, setRetrying] = useState(false);
  const display = (message?.command && (message.skillMentions?.length || message.agentMentions?.length)) ? message.command : text;
  const attachments = message?.attachments;
  const canCopy = Boolean(text.trim());
  const canEdit = Boolean(editable && onEditMessage);
  const canDelete = Boolean(editable && onDeleteMessage && message);
  const hasActions = canCopy || canEdit || canDelete;
  const actionsOpen = showActions && hasActions;
  const sink = usePressScale(0.97, !hasActions);
  const canSubmit = Boolean(editValue.trim() || attachments?.length) && !busy && !retrying;

  const beginEdit = () => {
    if (!editable || !onEditMessage || busy) return;
    setEditValue(editSeed);
    onSetShowActions(false);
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
  const markTouchInside = (event: GestureResponderEvent) => {
    onTouchInside(event.nativeEvent.identifier);
  };
  const toggleActions = () => {
    if (!hasActions) return;
    feel.select();
    onSetShowActions(!actionsOpen);
  };

  return (
    <View style={{ alignSelf: "flex-end", alignItems: "flex-end", maxWidth: "88%", gap: space.xs, opacity: faint ? 0.6 : 1 }}>
      {attachments?.length ? (
        display.trim() ? (
          <AttachmentsRow attachments={attachments} align="flex-end" />
        ) : (
          <Pressable
            disabled={!hasActions}
            onTouchStart={hasActions ? markTouchInside : undefined}
            onPress={toggleActions}
            style={{ maxWidth: "100%" }}
          >
            <AttachmentsRow attachments={attachments} align="flex-end" />
          </Pressable>
        )
      ) : null}
      {display.trim() ? (
        <Animated.View
          style={[{ maxWidth: "100%" }, sink.animatedStyle]}
          onTouchStart={hasActions ? markTouchInside : undefined}
        >
        <Pressable
          accessibilityRole={hasActions ? "button" : "text"}
          accessibilityHint={hasActions ? t("messageActionsHint") : undefined}
          accessibilityState={hasActions ? { expanded: actionsOpen } : undefined}
          disabled={!hasActions}
          onPress={toggleActions}
          onPressIn={sink.onPressIn}
          onPressOut={sink.onPressOut}
          onLongPress={() => { sink.onPressOut(); if (hasActions && !actionsOpen) { feel.hold(); onSetShowActions(true); } }}
          delayLongPress={320}
          style={({ pressed }) => ({
            backgroundColor: (pressed && hasActions) || actionsOpen ? c.pressed : c.fill,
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
      {actionsOpen && hasVisibleContent ? (
        <Animated.View
          onTouchStart={markTouchInside}
          entering={still ? undefined : FadeInDown.duration(DURATION.base).easing(CRISP_EASE).withInitialValues({ opacity: 0, transform: [{ translateY: -6 }] })}
          exiting={still ? undefined : FadeOut.duration(DURATION.instant)}
          style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: space.xs, borderRadius: 999, borderCurve: "continuous", borderWidth: HAIR, borderColor: c.line, backgroundColor: c.surface }}
        >
          {canCopy ? <CopyButton text={text} size={15} /> : null}
          {canEdit ? (
            <IconButton name="rename" label={t("editMessage")} size={15} color={c.ink2} disabled={busy} onPress={beginEdit} />
          ) : null}
          {canDelete && message ? (
            <IconButton
              name="remove"
              label={t("deleteMessage")}
              size={15}
              color={c.danger}
              disabled={busy}
              onPress={() => { onSetShowActions(false); onDeleteMessage?.(message.id); }}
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
          {totalAdd > 0 ? <Text style={[type.count, { fontFamily: mono, fontWeight: "600", color: "#1B7F3A" }]}>{`+${totalAdd}`}</Text> : null}
          {totalDel > 0 ? <Text style={[type.count, { fontFamily: mono, fontWeight: "600", color: c.danger }]}>{`−${totalDel}`}</Text> : null}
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
              <Text numberOfLines={1} ellipsizeMode="middle" style={[type.codeSmall, { color: c.ink, flex: 1 }]}>{file.path}</Text>
              <View style={{ flexDirection: "row", gap: 4 }}>
                {file.additions > 0 ? <Text style={[type.count, { fontFamily: mono, color: "#1B7F3A", fontVariant: ["tabular-nums"] }]}>{`+${file.additions}`}</Text> : null}
                {file.deletions > 0 ? <Text style={[type.count, { fontFamily: mono, color: c.danger, fontVariant: ["tabular-nums"] }]}>{`−${file.deletions}`}</Text> : null}
              </View>
              {onOpenReview ? <Icon name="next" size={12} color={c.ink3} /> : null}
            </Pressable>
          ))}
        </Animated.View>
      ) : null}
    </View>
  );
}

/** Compact Antigravity-style inline turn activity trigger row; tapping opens the Turn Activity sheet. */
function TurnActivityRow({
  activity,
  onInspect,
  onOpenReview,
}: {
  activity: TurnActivityGroup;
  onInspect?: ((activity: TurnActivityGroup) => void) | undefined;
  onOpenReview?: (() => void) | undefined;
}) {
  const { c } = useTheme();
  const { primary, suffix } = useMemo(() => splitTurnActivitySummary(activity), [activity]);
  const fullSummary = useMemo(() => summarizeTurnActivity(activity), [activity]);
  const interactive = !activity.placeholderOnly && Boolean(onInspect);

  return (
    <View style={{ gap: space.s }}>
      <Pressable
        accessibilityRole={interactive ? "button" : "text"}
        accessibilityLabel={fullSummary}
        accessibilityLiveRegion={activity.running ? "polite" : "none"}
        disabled={!interactive}
        onPress={() => {
          feel.select();
          onInspect?.(activity);
        }}
        hitSlop={{ top: 10, bottom: 10, left: 6, right: 12 }}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          alignSelf: "flex-start",
          maxWidth: "100%",
          minHeight: 30,
          paddingVertical: 3,
          opacity: pressed && interactive ? 0.5 : 1,
        })}
      >
        <View style={{ width: 18, height: 18, alignItems: "center", justifyContent: "center", marginRight: 8 }}>
          {activity.running ? (
            <ActivityDots size={15} />
          ) : (
            <Icon name="layers" size={15} color={c.ink3} weight={1.55} />
          )}
        </View>
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          style={[type.callout, { fontSize: 14.5, lineHeight: 20, color: c.ink2, fontWeight: "400", letterSpacing: -0.1, flexShrink: 1 }]}
        >
          {primary}
          {suffix ? (
            <Text style={{ color: c.ink3 }}>{` · ${suffix}`}</Text>
          ) : null}
        </Text>
        {interactive ? (
          <View style={{ marginLeft: 5, opacity: 0.65 }}>
            <Icon name="next" size={13} color={c.ink3} weight={1.6} />
          </View>
        ) : null}
      </Pressable>
      {activity.turnChanges?.length ? <TurnChangesCard files={activity.turnChanges} onOpenReview={onOpenReview} /> : null}
      {activity.generatedImages?.length ? <GeneratedGallery images={activity.generatedImages} /> : null}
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
const ARRIVING: ReadonlySet<DisplayEntry["kind"]> = new Set(["activity", "live", "problem"]);
export type TranscriptHandle = { /** Back to the end, and along with it from there. */ latest(): void; scrollToEntry(id: string): void };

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
  onInspectActivity,
  highlightEntryId,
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
  onInspectActivity?: ((activity: TurnActivityGroup) => void) | undefined;
  highlightEntryId?: string | null;
  top: number;
  bottom: number;
}) {
  const { c } = useTheme();
  const still = useReducedMotion();
  const list = useRef<FlatList<DisplayEntry>>(null);
  const from = useRef(0);
  const viewportH = useRef(0);
  const contentH = useRef(0);
  const lastOlderAt = useRef(0);
  const returning = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragged = useRef(false);
  /** What was already there when the conversation opened arrived with the screen, not after it. */
  const settled = useRef(false);
  useEffect(() => { settled.current = true; }, []);
  const [reading, setReading] = useState(false);
  const [away, setAway] = useState(false);
  const [activeActionId, setActiveActionId] = useState<string | null>(null);
  const activeActionIdRef = useRef<string | null>(null);
  activeActionIdRef.current = activeActionId;
  const tapTracker = useRef(createOutsideTapTracker());

  const dismissActions = () => {
    if (activeActionIdRef.current === null) return;
    activeActionIdRef.current = null;
    setActiveActionId(null);
  };
  const setBubbleActions = (id: string, open: boolean) => {
    const next = nextActiveActionId(activeActionIdRef.current, id, open);
    activeActionIdRef.current = next;
    setActiveActionId(next);
  };
  const markBubbleTouch = (identifier?: string | number | null) => {
    tapTracker.current.markInside(identifier);
  };

  const displayEntries = useMemo(() => groupTranscriptEntries(entries), [entries]);

  useEffect(() => {
    if (activeActionId !== null && !displayEntries.some((entry) => entry.id === activeActionId)) {
      dismissActions();
    }
  }, [activeActionId, displayEntries]);

  useEffect(() => {
    if (activeActionId === null) return;
    const event = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const sub = Keyboard.addListener(event, dismissActions);
    return () => sub.remove();
  }, [activeActionId]);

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
    dismissActions();
    if (returning.current) clearTimeout(returning.current);
    returning.current = setTimeout(() => { arrive(); returning.current = null; }, RETURN);
    setReading(false);
    toEnd(true);
  };
  const dragging = () => {
    dragged.current = true;
    tapTracker.current.cancel();
    dismissActions();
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
    if (!onOlder || !displayEntries.length) return;
    const timer = setTimeout(() => maybeLoadOlderAtTop(), 120);
    return () => clearTimeout(timer);
  }, [displayEntries.length, displayEntries[0]?.id, onOlder]);
  const newest = useMemo(() => [...displayEntries].reverse(), [displayEntries]);
  const newestRef = useRef(newest);
  newestRef.current = newest;
  useImperativeHandle(ref, () => ({
    latest,
    scrollToEntry(id: string) {
      const index = newestRef.current.findIndex((entry) => entry.id === id);
      if (index < 0) return;
      list.current?.scrollToIndex({ index, animated: true, viewPosition: 0.45 });
    },
  }), []);
  const request = newest.findIndex(({ kind }) => kind === "user" || kind === "pending");
  const fixed = Math.min(newest.length - 1, !reading ? END : request < 0 ? 1 : request);

  const draw = (entry: DisplayEntry) => {
    switch (entry.kind) {
      case "user": return (
        <Bubble
          text={entry.message.text}
          message={entry.message}
          busy={busy}
          showActions={activeActionId === entry.id}
          onSetShowActions={(open) => setBubbleActions(entry.id, open)}
          onTouchInside={markBubbleTouch}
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
      case "activity": return (
        <TurnActivityRow
          activity={entry.activity}
          onInspect={onInspectActivity}
          onOpenReview={onOpenReview}
        />
      );
      case "live": return <Markdown text={entry.text} />;
      case "pending": return (
        <Animated.View entering={still ? undefined : SENT} style={{ gap: space.s }}>
          <Bubble
            text={entry.text}
            faint={entry.state !== "sent"}
            showActions={activeActionId === entry.id}
            onSetShowActions={(open) => setBubbleActions(entry.id, open)}
            onTouchInside={markBubbleTouch}
          />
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
      busy: Boolean(busy),
      activeActionId,
      highlightEntryId: highlightEntryId ?? null,
      canEdit: Boolean(onEditMessage),
      canDelete: Boolean(onDeleteMessage),
      canFork: Boolean(onForkMessage),
      canRegenerate: Boolean(onRegenerateMessage),
      canInspectActivity: Boolean(onInspectActivity),
    }),
    [busy, activeActionId, highlightEntryId, onEditMessage, onDeleteMessage, onForkMessage, onRegenerateMessage, onInspectActivity],
  );

  return (
    <View
      style={{ flex: 1 }}
      onTouchStart={(event) => {
        tapTracker.current.start(
          {
            identifier: event.nativeEvent.identifier,
            pageX: event.nativeEvent.pageX,
            pageY: event.nativeEvent.pageY,
            touchesCount: event.nativeEvent.touches.length,
          },
          activeActionIdRef.current !== null,
        );
      }}
      onTouchMove={(event) => {
        tapTracker.current.move({
          identifier: event.nativeEvent.identifier,
          pageX: event.nativeEvent.pageX,
          pageY: event.nativeEvent.pageY,
        });
      }}
      onTouchEnd={(event) => {
        if (
          tapTracker.current.end(
            {
              identifier: event.nativeEvent.identifier,
              pageX: event.nativeEvent.pageX,
              pageY: event.nativeEvent.pageY,
            },
            activeActionIdRef.current !== null,
          )
        ) {
          dismissActions();
        }
      }}
      onTouchCancel={() => {
        tapTracker.current.cancel();
      }}
    >
      <FlatList<DisplayEntry>
        ref={list} inverted data={newest} keyExtractor={(entry?: DisplayEntry) => entry?.id ?? "end"} extraData={listExtra} removeClippedSubviews={false}
        renderItem={({ item, index }) => {
          const above = displayEntries[displayEntries.length - index - 2];
          // Work and its answer belong together; a new request starts a new part.
          const gap = !above ? 0 : item.kind === "user" || item.kind === "pending" ? space.xxl : above.kind === "user" || above.kind === "pending" ? space.xl : space.m;
          // Always an Animated.View, so the row never remounts when `settled` flips; `entering` only acts on mount.
          const entering = !still && settled.current && ARRIVING.has(item.kind) ? REPLY : undefined;
          const highlighted = highlightEntryId === item.id;
          return (
            <Animated.View
              entering={entering}
              style={{
                paddingTop: gap,
                ...(highlighted ? { borderLeftWidth: 2.5, borderLeftColor: c.signal, paddingLeft: 10, marginLeft: -12 } : {}),
              }}
            >
              {draw(item)}
            </Animated.View>
          );
        }}
        onScrollToIndexFailed={({ averageItemLength, index }) => {
          list.current?.scrollToOffset({ offset: Math.max(0, averageItemLength * index), animated: true });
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
