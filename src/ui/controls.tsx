import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";

import { TAP, radius, space, type, useTheme } from "@/theme";

import { Icon, type IconName } from "./Icon";

export function IconButton({ name, label, onPress, disabled, color, size = 22, style }: {
  name: IconName; label: string; onPress(): void; disabled?: boolean; color?: string; size?: number; style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: Boolean(disabled) }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [{ width: TAP, height: TAP, borderRadius: radius.m, alignItems: "center", justifyContent: "center", opacity: disabled ? 0.35 : 1 }, pressed && { backgroundColor: c.fill }, style]}
    >
      <Icon name={name} size={size} color={color ?? c.ink} />
    </Pressable>
  );
}

export function Button({ label, onPress, kind = "secondary", icon, busy, disabled, style }: {
  label: string; onPress(): void; kind?: "primary" | "secondary" | "danger"; icon?: IconName; busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  const ink = kind === "primary" ? c.onInk : kind === "danger" ? c.danger : c.ink;
  const off = Boolean(disabled || busy);
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off, busy: Boolean(busy) }} disabled={off} onPress={onPress}
      style={({ pressed }) => [{
        minHeight: 48, paddingHorizontal: space.l, paddingVertical: space.m, borderRadius: radius.l - 2, flexDirection: "row", gap: space.s, alignItems: "center", justifyContent: "center",
        backgroundColor: kind === "primary" ? c.ink : kind === "danger" ? c.dangerWash : c.fill, opacity: off && !busy ? 0.4 : pressed ? 0.72 : 1,
      }, style]}
    >
      {busy ? <ActivityIndicator size="small" color={ink} /> : icon ? <Icon name={icon} size={19} color={ink} /> : null}
      <Text style={[type.row, { color: ink, fontWeight: "600", flexShrink: 1, textAlign: "center" }]}>{label}</Text>
    </Pressable>
  );
}

/** A line of a list. Lines share one surface; a hairline is all that separates them. */
export function Row({ title, note, icon, right, onPress, selected, last, danger, label, titleLines = 1 }: {
  title: string; note?: string | null; icon?: IconName; right?: ReactNode; onPress?(): void; selected?: boolean; last?: boolean; danger?: boolean; label?: string; titleLines?: number;
}) {
  const { c } = useTheme();
  const ink = danger ? c.danger : c.ink;
  const body = (pressed: boolean) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.m, paddingLeft: space.l, backgroundColor: pressed ? c.fill : undefined }}>
      {icon ? <Icon name={icon} size={20} color={danger ? c.danger : c.ink2} /> : null}
      <View style={{ flex: 1, minHeight: 52, flexDirection: "row", alignItems: "center", gap: space.m, paddingVertical: space.s + 2, paddingRight: space.l, borderBottomWidth: last ? 0 : 0.5, borderBottomColor: c.line }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={titleLines} style={[type.row, { color: ink }]}>{title}</Text>
          {note ? <Text numberOfLines={2} style={[type.note, { color: c.ink3 }]}>{note}</Text> : null}
        </View>
        {right}
        {selected ? <Icon name="check" size={20} color={c.ink} weight={2.2} /> : null}
      </View>
    </View>
  );
  if (!onPress) return body(false);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? [title, note].filter(Boolean).join("，")} accessibilityState={selected === undefined ? {} : { selected }} onPress={onPress}>
      {({ pressed }) => body(pressed)}
    </Pressable>
  );
}

/** Lines that belong together, on one surface. */
export function Group({ title, children, action }: { title?: string; children: ReactNode; action?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: space.s }}>
      {title ? (
        <View style={{ flexDirection: "row", alignItems: "center", minHeight: 24, paddingLeft: space.l, paddingRight: space.s }}>
          <Text accessibilityRole="header" style={[type.label, { color: c.ink2, flex: 1 }]}>{title}</Text>
          {action}
        </View>
      ) : null}
      <View style={{ backgroundColor: c.surface, borderRadius: radius.l, overflow: "hidden" }}>{children}</View>
    </View>
  );
}

export function Field({ label, error, hint, monospaced, ...input }: TextInputProps & { label: string; error?: string | null; hint?: string; monospaced?: boolean }) {
  const { c, dark } = useTheme();
  return (
    <View style={{ gap: space.xs + 2 }}>
      <Text style={[type.label, { color: c.ink2 }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label} accessibilityHint={error ?? hint} placeholderTextColor={c.ink3} keyboardAppearance={dark ? "dark" : "light"} selectionColor={c.ink} cursorColor={c.ink}
        {...input}
        style={[{ minHeight: 48, paddingHorizontal: space.m, paddingVertical: space.m, borderRadius: radius.m, backgroundColor: c.surface, color: c.ink, fontSize: 16, borderWidth: 1, borderColor: error ? c.danger : c.surface }, monospaced && { ...type.code, fontSize: 14, lineHeight: undefined }]}
      />
      {error ? <Text accessibilityLiveRegion="polite" style={[type.note, { color: c.danger }]}>{error}</Text> : hint ? <Text style={[type.note, { color: c.ink3 }]}>{hint}</Text> : null}
    </View>
  );
}

/** A search field for lists long enough to need one. */
export function Search({ value, onChange, placeholder, autoFocus }: { value: string; onChange(text: string): void; placeholder: string; autoFocus?: boolean }) {
  const { c, dark } = useTheme();
  return (
    <View style={{ flex: 1, height: 44, flexDirection: "row", alignItems: "center", gap: space.s, paddingLeft: space.m, borderRadius: radius.m, backgroundColor: c.fill }}>
      <Icon name="search" size={18} color={c.ink3} />
      <TextInput
        accessibilityLabel={placeholder} placeholder={placeholder} placeholderTextColor={c.ink3} value={value} onChangeText={onChange} autoFocus={autoFocus} autoCapitalize="none" autoCorrect={false}
        returnKeyType="search" clearButtonMode="while-editing" keyboardAppearance={dark ? "dark" : "light"} selectionColor={c.ink} cursorColor={c.ink} style={{ flex: 1, height: 44, paddingVertical: 0, paddingRight: space.m, color: c.ink, fontSize: 16 }}
      />
    </View>
  );
}

/** A state in place of content: what is so, and the one thing to do about it. */
export function Empty({ text, action }: { text: string; action?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: "center", gap: space.l, paddingHorizontal: space.xxl, paddingVertical: space.xxl * 1.5 }}>
      <Text style={[type.body, { color: c.ink3, textAlign: "center" }]}>{text}</Text>
      {action}
    </View>
  );
}
