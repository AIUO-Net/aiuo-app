import { Text } from "react-native";
import Animated from "react-native-reanimated";

import { space, type, useTheme } from "@/theme";

import { feel } from "./feel";
import { Icon, type IconName } from "./Icon";
import { ScalePressable, useArrival } from "./motion";

/** Why something cannot go on right now, on the same glass as what it holds up. */
export function Notice({ icon, text, action, onAction }: { icon: IconName; text: string; action?: string; onAction?(): void }) {
  const { c } = useTheme();
  const arrival = useArrival();
  return (
    <Animated.View {...arrival} accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: space.m, paddingLeft: space.l, paddingRight: space.s, paddingVertical: space.xs, minHeight: 48 }}>
      <Icon name={icon} size={18} color={c.ink2} />
      <Text style={[type.callout, { color: c.ink, flex: 1 }]}>{text}</Text>
      {action ? (
        <ScalePressable
          accessibilityRole="button"
          hitSlop={4}
          scaleTo={0.94}
          onPress={() => { feel.select(); onAction?.(); }}
          style={({ pressed }) => ({ minHeight: 36, justifyContent: "center", paddingHorizontal: space.m, borderRadius: 18, borderCurve: "continuous", backgroundColor: pressed ? c.pressed : c.fill })}
        >
          <Text style={[type.label, { color: c.ink }]}>{action}</Text>
        </ScalePressable>
      ) : null}
    </Animated.View>
  );
}
