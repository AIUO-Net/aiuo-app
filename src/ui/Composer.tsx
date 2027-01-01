import { useEffect, useRef, useState, type ReactNode } from "react";
import { Keyboard, Platform, Pressable, Text, TextInput, View, type TextInputInstance } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { interpolate, useAnimatedStyle } from "react-native-reanimated";

import { t } from "@/i18n";
import { radius, space, type, useTheme } from "@/theme";

import { useFieldLook } from "./controls";
import { Fade, GLASS, GlassPanel } from "./Glass";
import { Icon, type IconName } from "./Icon";
import { GUTTER, column, useBarInset, useLow, useRest } from "./Screen";

/** The height of one line at the bottom, whatever it holds: a composer at rest, a search field, the way to a new conversation. */
export const LINE = 52;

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

/** A setting of the next message. At rest its mark is enough, if it has one; the words come with the keyboard. */
export function Choice({ mark, label, badge, name, onPress, disabled, short }: { mark: ReactNode | null; label: string; badge?: string; name: string; onPress(): void; disabled?: boolean; short?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[name, label, badge].filter(Boolean).join("，")} accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled} onPress={onPress} hitSlop={{ top: 6, bottom: 6 }}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, height: 36, paddingHorizontal: space.s + 2, borderRadius: 18, flexShrink: 1, opacity: disabled ? 0.45 : 1, backgroundColor: pressed ? c.fill : undefined })}>
      {mark}
      {short && mark ? null : <Text numberOfLines={1} ellipsizeMode="middle" maxFontSizeMultiplier={1.4} style={[type.note, { color: c.ink2, fontWeight: "500", flexShrink: 1 }]}>{label}</Text>}
      {badge ? (
        <View style={{ paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 6, backgroundColor: c.fill }}>
          <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ fontSize: 11.5, lineHeight: 15, color: c.ink2, fontWeight: "500" }}>{badge}</Text>
        </View>
      ) : null}
      <Icon name="down" size={14} color={c.ink3} />
    </Pressable>
  );
}

function RoundButton({ icon, label, onPress, disabled, quiet }: { icon: IconName | "stop"; label: string; onPress(): void; disabled?: boolean; quiet?: boolean }) {
  const { c } = useTheme();
  const ink = disabled ? c.ink3 : quiet ? c.ink : c.onInk;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled} onPress={onPress} hitSlop={6}
      style={({ pressed }) => ({ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: quiet || disabled ? c.fill : c.ink, opacity: pressed ? 0.7 : 1 })}>
      {icon === "stop" ? <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: ink }} /> : <Icon name={icon} size={20} color={ink} weight={2.2} />}
    </Pressable>
  );
}

/** Unsent text outlives its screen, not the app. */
const drafts = new Map<string, string>();

/** One line while nothing is written, and always where there is no height for more. With the keyboard or a draft the text gets the full width and its settings move below. */
export function Composer({ id, placeholder, onSend, onStop, disabled, autoFocus, children }: {
  id: string; placeholder: string; /** Resolve with `false` to give the text back. */
  onSend(text: string): unknown; onStop?: (() => void) | undefined; disabled?: boolean; autoFocus?: boolean; children?(short: boolean): ReactNode;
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
  const open = !low && (focused || text !== "");
  const change = (next: string) => { setText(next); if (next) drafts.set(id, next); else drafts.delete(id); };
  const ready = text.trim() !== "" && !disabled;
  const send = async () => {
    const message = text.trim();
    change("");
    if (await onSend(message) === false) change(message);
  };
  return (
    <View style={{ flexDirection: "row", flexWrap: open ? "wrap" : "nowrap", alignItems: "center", minHeight: LINE, paddingRight: space.s, paddingBottom: open ? space.s : 0 }}>
      <TextInput
        ref={input} accessibilityLabel={placeholder} placeholder={placeholder} {...look} value={text} onChangeText={change} multiline autoFocus={autoFocus} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        textAlignVertical="top"
        style={{ flexGrow: 1, flexShrink: 1, flexBasis: open ? "100%" : 120, minWidth: 0, minHeight: open ? 46 : LINE, maxHeight: low ? LINE : 176, paddingLeft: space.xl, paddingRight: open ? space.m : space.s, paddingTop: 15, paddingBottom: open ? space.xs : 15, color: c.ink, fontSize: 16, lineHeight: 22 }}
      />
      <View style={{ flexDirection: "row", alignItems: "center", flexGrow: open ? 1 : 0, flexShrink: 1, gap: space.s, paddingLeft: open ? space.s : 0 }}>
        {children?.(!open)}
        <View style={{ flexGrow: open ? 1 : 0 }} />
        {onStop ? <RoundButton icon="stop" label={t("stop")} onPress={onStop} quiet={text.trim() !== ""} /> : null}
        {onStop && !text.trim() ? null : <RoundButton icon="send" label={t("send")} disabled={!ready} onPress={() => void send()} />}
      </View>
    </View>
  );
}
