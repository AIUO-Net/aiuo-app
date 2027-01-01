import { Pressable, Text, View } from "react-native";

import { space, type, useTheme } from "@/theme";

import { Icon, type IconName } from "./Icon";

/** Why something cannot go on right now, on the same glass as what it holds up. */
export function Notice({ icon, text, action, onAction }: { icon: IconName; text: string; action?: string; onAction?(): void }) {
  const { c } = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: space.m, paddingLeft: space.l, paddingRight: space.s, paddingVertical: space.xs, minHeight: 48 }}>
      <Icon name={icon} size={18} color={c.ink2} />
      <Text style={[type.note, { color: c.ink, flex: 1, fontSize: 14, lineHeight: 20 }]}>{text}</Text>
      {action ? (
        <Pressable accessibilityRole="button" hitSlop={4} onPress={onAction} style={({ pressed }) => ({ minHeight: 36, justifyContent: "center", paddingHorizontal: space.m, borderRadius: 18, backgroundColor: pressed ? c.pressed : c.fill })}>
          <Text style={[type.label, { color: c.ink }]}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
