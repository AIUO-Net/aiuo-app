import { feel } from "./feel";
import { useEffect } from "react";
import { AccessibilityInfo, Text, View } from "react-native";
import Animated, { FadeInUp, FadeOutUp, useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { createStore } from "@/lib/store";
import { useStore } from "@/lib/use-store";
import { TAP, radius, space, type, useTheme } from "@/theme";

import { CRISP_EASE, ScalePressable } from "./motion";

export type ToastAction = { label: string; onPress(): void };
type ToastEntry = { id: number; text: string; action?: ToastAction; duration: number };

const message = createStore<ToastEntry | null>(null);
let count = 0;

export function toast(text: string, options?: { action?: ToastAction; duration?: number }): void {
  const duration = options?.duration ?? (options?.action ? 4_000 : 2_600);
  message.set({ id: ++count, text, ...(options?.action ? { action: options.action } : {}), duration });
  AccessibilityInfo.announceForAccessibility(text);
}

/** One short result at a time, below the bar: what happens at the bottom, a keyboard or a panel, cannot hide it there. */
export function ToastHost() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const current = useStore(message);
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => message.set((shown) => (shown?.id === current.id ? null : shown)), current.duration);
    return () => clearTimeout(timer);
  }, [current]);
  if (!current) return null;
  const runAction = () => {
    const action = current.action;
    message.set((shown) => (shown?.id === current.id ? null : shown));
    feel.select();
    action?.onPress();
  };
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: space.xl, right: space.xl, top: insets.top + TAP + space.xl, alignItems: "center", zIndex: 10 }}>
      <Animated.View key={current.id} entering={still ? undefined : FadeInUp.duration(200).easing(CRISP_EASE)} exiting={still ? undefined : FadeOutUp.duration(140)}
        style={{ backgroundColor: c.ink, borderRadius: radius.l, borderCurve: "continuous", paddingLeft: space.l, paddingRight: current.action ? space.s : space.l, paddingVertical: current.action ? space.s : space.m, maxWidth: 480, flexDirection: "row", alignItems: "center", gap: space.m }}>
        <Text onPress={() => message.set((shown) => (shown?.id === current.id ? null : shown))} suppressHighlighting style={[type.callout, { color: c.onInk, fontWeight: "500", flexShrink: 1 }]}>{current.text}</Text>
        {current.action ? (
          <ScalePressable scaleTo={0.94} accessibilityRole="button" accessibilityLabel={current.action.label} onPress={runAction} hitSlop={8}
            style={({ pressed }) => ({ paddingHorizontal: space.m, paddingVertical: 6, borderRadius: radius.m, backgroundColor: pressed ? `${c.onInk}2E` : `${c.onInk}1F` })}>
            <Text style={[type.label, { color: c.onInk, fontSize: 13 }]}>{current.action.label}</Text>
          </ScalePressable>
        ) : null}
      </Animated.View>
    </View>
  );
}
