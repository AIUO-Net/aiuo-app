import { useState, type ReactNode } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { interpolate, useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { t } from "@/i18n";
import { radius, space, type, useTheme } from "@/theme";

import { Icon, type IconName } from "./Icon";

/** The bottom of a conversation. It clears the home indicator, and drops that room above a keyboard. */
export function Dock({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { progress } = useReanimatedKeyboardAnimation();
  const rest = Math.max(insets.bottom, space.s);
  const style = useAnimatedStyle(() => ({ paddingBottom: interpolate(progress.value, [0, 1], [rest, space.s]) }));
  return <Animated.View style={[{ backgroundColor: c.surface, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet }, style]}>{children}</Animated.View>;
}

/** A setting of the next message, such as its model. */
export function Choice({ icon, label, name, onPress, disabled }: { icon?: IconName; label: string; name: string; onPress(): void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name}，${label}`} accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled} onPress={onPress} hitSlop={{ top: 6, bottom: 6 }}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 5, height: 36, paddingHorizontal: space.s, borderRadius: radius.s, flexShrink: 1, opacity: disabled ? 0.45 : 1, backgroundColor: pressed ? c.fill : undefined })}>
      {icon ? <Icon name={icon} size={16} color={c.ink2} /> : null}
      <Text numberOfLines={1} ellipsizeMode="middle" style={[type.note, { color: c.ink2, fontWeight: "500", flexShrink: 1 }]}>{label}</Text>
      <Icon name="down" size={14} color={c.ink3} />
    </Pressable>
  );
}

function RoundButton({ icon, label, onPress, disabled, quiet }: { icon: IconName | "stop"; label: string; onPress(): void; disabled?: boolean; quiet?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled} onPress={onPress} hitSlop={6}
      style={({ pressed }) => ({ width: 38, height: 38, borderRadius: radius.m, alignItems: "center", justifyContent: "center", backgroundColor: quiet || disabled ? c.fill : c.ink, opacity: pressed ? 0.7 : 1 })}>
      {icon === "stop" ? <View style={{ width: 12, height: 12, borderRadius: 2.5, backgroundColor: c.ink }} /> : <Icon name={icon} size={20} color={disabled ? c.ink3 : quiet ? c.ink : c.onInk} weight={2.2} />}
    </Pressable>
  );
}

/** Unsent text outlives its screen, not the app. */
const drafts = new Map<string, string>();

export function Composer({ id, placeholder, onSend, onStop, disabled, autoFocus, children }: {
  id: string; placeholder: string; /** Resolve with `false` to give the text back. */
  onSend(text: string): unknown; onStop?: (() => void) | undefined; disabled?: boolean; autoFocus?: boolean; children?: ReactNode;
}) {
  const { c, dark } = useTheme();
  const [text, setText] = useState(drafts.get(id) ?? "");
  const change = (next: string) => { setText(next); if (next) drafts.set(id, next); else drafts.delete(id); };
  const ready = text.trim() !== "" && !disabled;
  const send = async () => {
    const message = text.trim();
    change("");
    if (await onSend(message) === false) change(message);
  };
  return (
    <Dock>
      <TextInput
        accessibilityLabel={placeholder} placeholder={placeholder} placeholderTextColor={c.ink3} value={text} onChangeText={change} multiline autoFocus={autoFocus}
        keyboardAppearance={dark ? "dark" : "light"} selectionColor={c.ink} cursorColor={c.ink} textAlignVertical="top"
        style={{ minHeight: 50, maxHeight: 168, paddingHorizontal: space.l, paddingTop: space.m + 2, paddingBottom: space.xs, color: c.ink, fontSize: 16, lineHeight: 22 }}
      />
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.s, paddingLeft: space.s, paddingRight: space.m, minHeight: 46 }}>
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: space.xs }}>{children}</View>
        {onStop ? <RoundButton icon="stop" label={t("stop")} onPress={onStop} quiet /> : null}
        {onStop && !text.trim() ? null : <RoundButton icon="send" label={t("send")} disabled={!ready} onPress={() => void send()} />}
      </View>
    </Dock>
  );
}
