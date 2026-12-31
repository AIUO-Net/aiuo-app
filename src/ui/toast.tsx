import { useEffect } from "react";
import { AccessibilityInfo, Text, View } from "react-native";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { createStore } from "@/lib/store";
import { useStore } from "@/lib/use-store";
import { radius, space, type, useTheme } from "@/theme";

const message = createStore<{ id: number; text: string } | null>(null);
let count = 0;
export function toast(text: string): void {
  message.set({ id: ++count, text });
  AccessibilityInfo.announceForAccessibility(text);
}

/** One short result at a time, above the bottom bar. */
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
    <View pointerEvents="none" style={{ position: "absolute", left: space.xl, right: space.xl, bottom: insets.bottom + 96, alignItems: "center" }}>
      <Animated.View key={current.id} entering={FadeInDown.duration(160)} exiting={FadeOutDown.duration(140)}
        style={{ backgroundColor: c.ink, borderRadius: radius.m, paddingHorizontal: space.l, paddingVertical: space.m, maxWidth: 480 }}>
        <Text style={[type.note, { color: c.onInk, fontSize: 14, lineHeight: 20 }]}>{current.text}</Text>
      </Animated.View>
    </View>
  );
}
