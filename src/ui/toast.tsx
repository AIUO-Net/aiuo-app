import { useEffect } from "react";
import { AccessibilityInfo, Text, View } from "react-native";
import Animated, { FadeInUp, FadeOutUp } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { createStore } from "@/lib/store";
import { useStore } from "@/lib/use-store";
import { TAP, radius, space, type, useTheme } from "@/theme";

const message = createStore<{ id: number; text: string } | null>(null);
let count = 0;
export function toast(text: string): void {
  message.set({ id: ++count, text });
  AccessibilityInfo.announceForAccessibility(text);
}

/** One short result at a time, below the bar: what happens at the bottom, a keyboard or a panel, cannot hide it there. */
export function ToastHost() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const current = useStore(message);
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => message.set((shown) => (shown?.id === current.id ? null : shown)), 2_600);
    return () => clearTimeout(timer);
  }, [current]);
  if (!current) return null;
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: space.xl, right: space.xl, top: insets.top + TAP + space.xl, alignItems: "center" }}>
      <Animated.View key={current.id} entering={FadeInUp.duration(180)} exiting={FadeOutUp.duration(140)}
        style={{ backgroundColor: c.ink, borderRadius: radius.l, borderCurve: "continuous", paddingHorizontal: space.l, paddingVertical: space.m, maxWidth: 480 }}>
        <Text style={[type.note, { color: c.onInk, fontSize: 14, lineHeight: 20 }]}>{current.text}</Text>
      </Animated.View>
    </View>
  );
}
