import * as Haptics from "expo-haptics";
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Image, Keyboard, LayoutAnimation, Platform, Pressable, ScrollView, Text, TextInput, View, type TextInputInstance } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { interpolate, useAnimatedStyle } from "react-native-reanimated";

import { joinLabel, t } from "@/i18n";
import type { DraftAttachment } from "@/machines/attachments";
import { mono, radius, space, type, useTheme } from "@/theme";

import { HAIR, useFieldLook } from "./controls";
import { Fade, GLASS, GlassPanel } from "./Glass";
import { Icon, type IconName } from "./Icon";
import { usePressScale } from "./motion";
import { GUTTER, column, useBarInset, useLow, useRest } from "./Screen";

/** The height of one line at the bottom, whatever it holds: a composer at rest, a search field, the way to a new conversation. */
export const LINE = 52;

const EXPAND_ANIM = {
  duration: 210,
  create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
  update: { type: LayoutAnimation.Types.easeInEaseOut },
  delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
};

export type ComposerSuggestion = {
  id: string;
  label: string;
  description?: string;
  insertText: string;
  icon: IconName;
};

/**
 * Holds what floats at the bottom of a `Body`. It clears the home indicator and
 * drops that room above a keyboard. What does not fit below the bar has to
 * shrink. `onSize` tells the list behind it how much it covers.
 */
export function Foot({ children, onSize }: { children: ReactNode; onSize?(height: number): void }) {
  const top = useBarInset();
  const rest = useRest();
  const { progress } = useReanimatedKeyboardAnimation();
  const [size, setSize] = useState(LINE);
  const style = useAnimatedStyle(() => ({ paddingBottom: interpolate(progress.value, [0, 1], [rest, space.s]) }));
  const reach = size + rest + space.xl;
  return (
    <Animated.View pointerEvents="box-none" style={[{ position: "absolute", left: 0, right: 0, top, bottom: 0, justifyContent: "flex-end" }, style]}>
      {/* Glass needs something to show through it. Beside a surface that hides the content, what is left of a line is only a remnant. */}
      <Fade edge="bottom" size={reach} solid={GLASS ? 0.12 : (rest + size) / reach} />
      <View pointerEvents="box-none" style={[column, { flexShrink: 1, paddingHorizontal: GUTTER }]} onLayout={({ nativeEvent: { layout } }) => { setSize(layout.height); onSize?.(layout.height + rest); }}>{children}</View>
    </Animated.View>
  );
}

const shrink = { flexShrink: 1 } as const;
/** One piece of glass for the composer and all that belongs to the next message. */
export function Dock({ children, dense, onSize }: { children: ReactNode; dense?: boolean; onSize?(height: number): void }) {
  return <Foot {...(onSize ? { onSize } : {})}><GlassPanel radius={radius.panel} dense={dense} style={shrink} contentStyle={shrink}>{children}</GlassPanel></Foot>;
}

/** Model & reasoning selector pill shown inside the expanded composer toolbar. */
export function Choice({ mark, label, badge, name, onPress, disabled, readOnly, short }: { mark: ReactNode | null; label: string; badge?: string; name: string; onPress?(): void; disabled?: boolean; readOnly?: boolean; short?: boolean }) {
  const { c } = useTheme();
  const inactive = Boolean(disabled || readOnly || !onPress);
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.96, inactive);
  return (
    <Animated.View style={[{ flexShrink: 1 }, animatedStyle]}>
      <Pressable accessibilityRole={readOnly ? "text" : "button"} accessibilityLabel={joinLabel(name, label, badge)} accessibilityState={{ disabled: inactive }} disabled={inactive} onPress={onPress} onPressIn={onPressIn} onPressOut={onPressOut} hitSlop={{ top: 6, bottom: 6 }}
        style={({ pressed }) => ({
          flexDirection: "row", alignItems: "center", gap: 6, height: 34, paddingLeft: 10, paddingRight: readOnly ? 10 : 8,
          borderRadius: 17, flexShrink: 1, backgroundColor: c.fill, opacity: disabled && !readOnly ? 0.45 : pressed && !inactive ? 0.78 : 1,
        })}>
        {mark}
        {short && mark ? null : <Text numberOfLines={1} ellipsizeMode="middle" maxFontSizeMultiplier={1.35} style={[type.note, { color: c.ink, fontSize: 13.5, lineHeight: 18, fontWeight: "500", flexShrink: 1 }]}>{label}</Text>}
        {badge ? (
          <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ fontSize: 12.5, lineHeight: 17, color: c.ink2, fontWeight: "500" }}>{`· ${badge}`}</Text>
        ) : null}
        {readOnly ? null : <Icon name="down" size={13} color={c.ink3} />}
      </Pressable>
    </Animated.View>
  );
}

function RoundButton({ icon, label, onPress, disabled, quiet }: { icon: IconName | "stop"; label: string; onPress(): void; disabled?: boolean; quiet?: boolean }) {
  const { c } = useTheme();
  const ink = disabled ? c.ink3 : quiet ? c.ink : c.onInk;
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.88, Boolean(disabled));
  return (
    <Animated.View style={animatedStyle}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled} onPress={onPress} onPressIn={onPressIn} onPressOut={onPressOut} hitSlop={6}
        style={({ pressed }) => ({ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: quiet || disabled ? c.fill : c.ink, opacity: pressed ? 0.8 : 1 })}>
        {icon === "stop" ? <View style={{ width: 11, height: 11, borderRadius: 2.5, backgroundColor: ink }} /> : <Icon name={icon} size={19} color={ink} weight={2.3} />}
      </Pressable>
    </Animated.View>
  );
}

function detectTrigger(text: string): { trigger: "/" | "@"; query: string; start: number } | null {
  const slash = /(?:^|\s)(\/([^\s]*))$/.exec(text);
  if (slash) {
    const token = slash[1]!;
    return { trigger: "/", query: slash[2] ?? "", start: text.length - token.length };
  }
  const mention = /(?:^|\s)(@([^\s]*))$/.exec(text);
  if (mention) {
    const token = mention[1]!;
    return { trigger: "@", query: mention[2] ?? "", start: text.length - token.length };
  }
  return null;
}

/** Unsent text outlives its screen, not the app. */
const drafts = new Map<string, string>();
const draftAttachments = new Map<string, DraftAttachment[]>();

export type ComposerHandle = { setText(text: string, attachments?: readonly DraftAttachment[]): void; focus(): void };

/**
 * ChatGPT-style floating composer with desktop-parity capabilities:
 * - At rest (unfocused, empty): a single clean pill with placeholder + send/stop button.
 * - On focus / draft / attachments / active picker: smoothly unfolds toolbar row with attachments, model & controls.
 * - Supports `/` command & `@` mention autocomplete, image/file attachments, and running-state steer.
 */
export function Composer({
  ref,
  id,
  placeholder,
  onSend,
  onSteer,
  onStop,
  onAttach,
  suggestions,
  onOpenChange,
  disabled,
  autoFocus,
  expanded,
  children,
}: {
  ref?: Ref<ComposerHandle>;
  id: string;
  placeholder: string;
  /** Resolve with `false` to give the text back. */
  onSend(text: string, attachments?: readonly DraftAttachment[]): unknown;
  /** Mid-turn steering while a turn is running. */
  onSteer?: ((text: string, attachments?: readonly DraftAttachment[]) => unknown) | undefined;
  onStop?: (() => void) | undefined;
  /** Pick an image or file attachment from the device. */
  onAttach?: ((kind: "image" | "file") => Promise<DraftAttachment | null>) | undefined;
  /** Provide `/` command or `@` file/subagent suggestions. */
  suggestions?: ((trigger: "/" | "@", query: string) => Promise<ComposerSuggestion[]> | ComposerSuggestion[]) | undefined;
  onOpenChange?(open: boolean): void;
  disabled?: boolean;
  autoFocus?: boolean;
  expanded?: boolean;
  children?(short: boolean): ReactNode;
}) {
  const { c } = useTheme();
  const look = useFieldLook();
  const [text, setText] = useState(drafts.get(id) ?? "");
  const [attachments, setAttachments] = useState<DraftAttachment[]>(() => draftAttachments.get(id) ?? []);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [matches, setMatches] = useState<ComposerSuggestion[]>([]);
  const [focused, setFocused] = useState(Boolean(autoFocus));
  const input = useRef<TextInputInstance>(null);
  // Android puts the keyboard away and leaves the caret. Without a keyboard nobody is writing.
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const hidden = Keyboard.addListener("keyboardDidHide", () => input.current?.blur());
    return () => hidden.remove();
  }, []);
  const low = useLow();
  const open = focused || text !== "" || attachments.length > 0 || attachMenuOpen || Boolean(expanded);
  const change = (next: string) => { setText(next); if (next) drafts.set(id, next); else drafts.delete(id); };
  const changeAttachments = (next: DraftAttachment[]) => {
    setAttachments(next);
    if (next.length) draftAttachments.set(id, next);
    else draftAttachments.delete(id);
  };
  useEffect(() => { onOpenChange?.(open); }, [onOpenChange, open]);
  useImperativeHandle(ref, () => ({
    setText(next: string, nextAttachments?: readonly DraftAttachment[]) {
      LayoutAnimation.configureNext(EXPAND_ANIM);
      change(next);
      if (nextAttachments) changeAttachments([...nextAttachments]);
      input.current?.focus();
    },
    focus() {
      input.current?.focus();
    },
  }), [id]);

  // Live `/` and `@` autocomplete suggestions.
  const trigger = suggestions && focused ? detectTrigger(text) : null;
  const triggerKey = trigger ? `${trigger.trigger}:${trigger.query}` : "";
  useEffect(() => {
    if (!trigger || !suggestions) {
      setMatches([]);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      void Promise.resolve(suggestions(trigger.trigger, trigger.query))
        .then((items) => { if (alive) setMatches(items.slice(0, 8)); })
        .catch(() => { if (alive) setMatches([]); });
    }, 90);
    return () => { alive = false; clearTimeout(timer); };
  }, [suggestions, triggerKey]);

  const pickSuggestion = (item: ComposerSuggestion) => {
    if (!trigger) return;
    void Haptics.selectionAsync();
    const next = `${text.slice(0, trigger.start)}${item.insertText}`;
    change(next);
    setMatches([]);
  };

  const handleAttach = async (kind: "image" | "file") => {
    setAttachMenuOpen(false);
    if (!onAttach) return;
    const picked = await onAttach(kind);
    if (!picked) return;
    void Haptics.selectionAsync();
    LayoutAnimation.configureNext(EXPAND_ANIM);
    changeAttachments([...attachments, picked]);
  };

  const removeAttachment = (attId: string) => {
    void Haptics.selectionAsync();
    changeAttachments(attachments.filter((a) => a.id !== attId));
  };

  const hasContent = text.trim() !== "" || attachments.length > 0;
  const ready = hasContent && !disabled;
  const toolbar = children?.(false);
  const hasExtra = Boolean(toolbar || onAttach);
  const extra = open ? toolbar : null;
  const twoRows = open && (hasExtra || hasContent);
  const animateIfChanging = (nextFocused: boolean) => {
    const nextOpen = nextFocused || text !== "" || attachments.length > 0 || attachMenuOpen || Boolean(expanded);
    const nextTwoRows = nextOpen && (hasExtra || hasContent);
    if (nextTwoRows !== twoRows) LayoutAnimation.configureNext(EXPAND_ANIM);
  };
  const submit = async (mode: "send" | "steer") => {
    const message = text.trim();
    const currentAttachments = attachments;
    if ((!message && !currentAttachments.length) || disabled) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setAttachMenuOpen(false);
    setMatches([]);
    if (!hasExtra && !focused && !expanded) LayoutAnimation.configureNext(EXPAND_ANIM);
    change("");
    changeAttachments([]);
    const runner = mode === "steer" && onSteer ? onSteer : onSend;
    if (await runner(message, currentAttachments.length ? currentAttachments : undefined) === false) {
      change(message);
      changeAttachments(currentAttachments);
    }
  };
  const stop = onStop ? () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onStop(); } : undefined;

  return (
    <View>
      {matches.length > 0 && trigger ? (
        <View style={{ borderBottomWidth: HAIR, borderBottomColor: c.line, maxHeight: 184 }}>
          <View style={{ paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: 2 }}>
            <Text style={[type.note, { color: c.ink3, fontSize: 11 }]}>
              {t(trigger.trigger === "/" ? "slashCommands" : "mentions")}
            </Text>
          </View>
          <ScrollView keyboardShouldPersistTaps="always" style={{ maxHeight: 156 }}>
            {matches.map((item) => (
              <Pressable
                key={item.id}
                onPress={() => pickSuggestion(item)}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: space.s,
                  paddingHorizontal: space.l,
                  paddingVertical: space.s,
                  backgroundColor: pressed ? c.fill : undefined,
                })}
              >
                <Icon name={item.icon} size={15} color={c.ink2} />
                <Text numberOfLines={1} style={[type.label, { color: c.ink, fontFamily: trigger.trigger === "@" ? mono : undefined, fontSize: 13 }]}>
                  {item.label}
                </Text>
                {item.description ? (
                  <Text numberOfLines={1} style={[type.note, { color: c.ink3, flex: 1, fontSize: 12 }]}>
                    {item.description}
                  </Text>
                ) : null}
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {attachments.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: space.m, paddingTop: space.s + 2, gap: space.s }}
        >
          {attachments.map((att) => (
            <View
              key={att.id}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingLeft: att.kind === "image" && att.ref ? 4 : space.s + 2,
                paddingRight: 4,
                paddingVertical: 4,
                borderRadius: radius.m,
                backgroundColor: c.fill,
                borderWidth: HAIR,
                borderColor: c.line,
                maxWidth: 190,
              }}
            >
              {att.kind === "image" && att.ref ? (
                <Image source={{ uri: att.ref }} style={{ width: 28, height: 28, borderRadius: radius.s }} resizeMode="cover" />
              ) : (
                <Icon name={att.kind === "image" ? "image" : "file"} size={14} color={c.ink2} />
              )}
              <Text numberOfLines={1} ellipsizeMode="middle" style={[type.note, { color: c.ink, fontSize: 12, maxWidth: 112 }]}>
                {att.name}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("removeAttachment")}
                hitSlop={6}
                onPress={() => removeAttachment(att.id)}
                style={{ width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" }}
              >
                <Icon name="close" size={12} color={c.ink3} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}

      {attachMenuOpen && onAttach ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: space.m, paddingTop: space.s }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("attachImage")}
            onPress={() => void handleAttach("image")}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingHorizontal: space.m,
              height: 32,
              borderRadius: 16,
              backgroundColor: c.fill,
              opacity: pressed ? 0.72 : 1,
            })}
          >
            <Icon name="image" size={14} color={c.ink} />
            <Text style={[type.label, { color: c.ink, fontSize: 13 }]}>{t("attachImage")}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("attachFile")}
            onPress={() => void handleAttach("file")}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingHorizontal: space.m,
              height: 32,
              borderRadius: 16,
              backgroundColor: c.fill,
              opacity: pressed ? 0.72 : 1,
            })}
          >
            <Icon name="file" size={14} color={c.ink} />
            <Text style={[type.label, { color: c.ink, fontSize: 13 }]}>{t("attachFile")}</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={twoRows ? { paddingBottom: 9 } : { flexDirection: "row", alignItems: "center", minHeight: LINE, paddingRight: 9 }}>
        <TextInput
          ref={input}
          accessibilityLabel={placeholder}
          placeholder={placeholder}
          {...look}
          value={text}
          onChangeText={change}
          multiline
          autoFocus={autoFocus}
          onFocus={() => { animateIfChanging(true); setFocused(true); }}
          onBlur={() => { animateIfChanging(false); setFocused(false); }}
          textAlignVertical={twoRows ? "top" : "center"}
          style={twoRows
            ? { width: "100%", minWidth: 0, minHeight: 44, maxHeight: low ? 84 : 172, paddingLeft: 18, paddingRight: 16, paddingTop: 14, paddingBottom: 8, color: c.ink, fontSize: 16, lineHeight: 22 }
            : { flex: 1, minWidth: 0, minHeight: LINE, maxHeight: LINE, paddingLeft: 18, paddingRight: space.s, paddingTop: 15, paddingBottom: 15, color: c.ink, fontSize: 16, lineHeight: 22 }}
        />
        <View
          style={twoRows
            ? { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.s, paddingLeft: 10, paddingRight: 9, paddingTop: 2 }
            : { flexDirection: "row", alignItems: "center", gap: space.s }}
        >
          {twoRows ? (
            <View style={{ flexDirection: "row", alignItems: "center", flexShrink: 1, gap: space.s }}>
              {onAttach ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("attach")}
                  onPress={() => { void Haptics.selectionAsync(); setAttachMenuOpen((v) => !v); }}
                  hitSlop={6}
                  style={({ pressed }) => ({
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: attachMenuOpen ? c.ink : c.fill,
                    opacity: pressed ? 0.78 : 1,
                  })}
                >
                  <Icon name="paperclip" size={16} color={attachMenuOpen ? c.onInk : c.ink2} />
                </Pressable>
              ) : null}
              {extra}
            </View>
          ) : null}
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
            {stop ? <RoundButton icon="stop" label={t("stop")} onPress={stop} quiet={hasContent} /> : null}
            {stop && onSteer && hasContent ? (
              <RoundButton icon="zap" label={t("steer")} disabled={!ready} quiet onPress={() => void submit("steer")} />
            ) : null}
            {stop && !hasContent ? null : <RoundButton icon="send" label={t("send")} disabled={!ready} onPress={() => void submit("send")} />}
          </View>
        </View>
      </View>
    </View>
  );
}
