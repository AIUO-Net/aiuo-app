import * as Haptics from "expo-haptics";
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Keyboard, LayoutAnimation, Platform, Pressable, Text, TextInput, View, type TextInputInstance } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { interpolate, useAnimatedStyle } from "react-native-reanimated";

import { t } from "@/i18n";
import { radius, space, type, useTheme } from "@/theme";

import { useFieldLook } from "./controls";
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
      <Pressable accessibilityRole={readOnly ? "text" : "button"} accessibilityLabel={[name, label, badge].filter(Boolean).join("，")} accessibilityState={{ disabled: inactive }} disabled={inactive} onPress={onPress} onPressIn={onPressIn} onPressOut={onPressOut} hitSlop={{ top: 6, bottom: 6 }}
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

/** Unsent text outlives its screen, not the app. */
const drafts = new Map<string, string>();

export type ComposerHandle = { setText(text: string): void; focus(): void };

/**
 * ChatGPT-style floating composer:
 * - At rest (unfocused, empty): a single clean pill with placeholder + send/stop button; model controls stay hidden.
 * - On focus / draft / active picker: smoothly unfolds a second toolbar row below the input for model & reasoning controls.
 */
export function Composer({ ref, id, placeholder, onSend, onStop, onOpenChange, disabled, autoFocus, expanded, children }: {
  ref?: Ref<ComposerHandle>; id: string; placeholder: string; /** Resolve with `false` to give the text back. */
  onSend(text: string): unknown; onStop?: (() => void) | undefined; onOpenChange?(open: boolean): void; disabled?: boolean; autoFocus?: boolean; expanded?: boolean; children?(short: boolean): ReactNode;
}) {
  const { c } = useTheme();
  const look = useFieldLook();
  const [text, setText] = useState(drafts.get(id) ?? "");
  const [focused, setFocused] = useState(Boolean(autoFocus));
  const input = useRef<TextInputInstance>(null);
  // Android puts the keyboard away and leaves the caret. Without a keyboard nobody is writing.
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const hidden = Keyboard.addListener("keyboardDidHide", () => input.current?.blur());
    return () => hidden.remove();
  }, []);
  const low = useLow();
  const open = focused || text !== "" || Boolean(expanded);
  const change = (next: string) => { setText(next); if (next) drafts.set(id, next); else drafts.delete(id); };
  useEffect(() => { onOpenChange?.(open); }, [onOpenChange, open]);
  useImperativeHandle(ref, () => ({
    setText(next: string) {
      LayoutAnimation.configureNext(EXPAND_ANIM);
      change(next);
      input.current?.focus();
    },
    focus() {
      input.current?.focus();
    },
  }), [id]);
  const ready = text.trim() !== "" && !disabled;
  const toolbar = children?.(false);
  const hasExtra = Boolean(toolbar);
  const extra = open ? toolbar : null;
  const twoRows = open && (hasExtra || text !== "");
  const animateIfChanging = (nextFocused: boolean) => {
    const nextOpen = nextFocused || text !== "" || Boolean(expanded);
    const nextTwoRows = nextOpen && (hasExtra || text !== "");
    if (nextTwoRows !== twoRows) LayoutAnimation.configureNext(EXPAND_ANIM);
  };
  const send = async () => {
    const message = text.trim();
    if (!message || disabled) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (!hasExtra && !focused && !expanded) LayoutAnimation.configureNext(EXPAND_ANIM);
    change("");
    if (await onSend(message) === false) change(message);
  };
  const stop = onStop ? () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onStop(); } : undefined;

  return (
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
            {extra}
          </View>
        ) : null}
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
          {stop ? <RoundButton icon="stop" label={t("stop")} onPress={stop} quiet={text.trim() !== ""} /> : null}
          {stop && !text.trim() ? null : <RoundButton icon="send" label={t("send")} disabled={!ready} onPress={() => void send()} />}
        </View>
      </View>
    </View>
  );
}
