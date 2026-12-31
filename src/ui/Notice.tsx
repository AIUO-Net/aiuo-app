import { Pressable, Text, View } from "react-native";

import { space, type, useTheme } from "@/theme";

import { Icon, type IconName } from "./Icon";

/** Why something cannot go on right now, directly above where it would. */
export function Notice({ icon, text, action, onAction }: { icon: IconName; text: string; action?: string; onAction?(): void }) {
  const { c } = useTheme();
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: space.l, paddingVertical: space.s, minHeight: 40 }}>
      <Icon name={icon} size={17} color={c.ink2} />
      <Text style={[type.note, { color: c.ink2, flex: 1 }]}>{text}</Text>
      {action ? <Pressable accessibilityRole="button" hitSlop={12} onPress={onAction}><Text style={[type.label, { color: c.ink }]}>{action}</Text></Pressable> : null}
    </View>
  );
}
