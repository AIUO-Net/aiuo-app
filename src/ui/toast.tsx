import { feel } from "./feel";
import { useEffect } from "react";
import { AccessibilityInfo, Text, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  FadeOutUp,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type EntryAnimationsValues,
  type LayoutAnimation,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { createStore } from "@/lib/store";
import { useStore } from "@/lib/use-store";
import { TAP, radius, space, type, useTheme } from "@/theme";

import { CRISP_EASE, SLIDE_SPRING, ScalePressable } from "./motion";

export type ToastAction = { label: string; onPress(): void };
type ToastEntry = { id: number; text: string; action?: ToastAction; duration: number };

const message = createStore<ToastEntry | null>(null);
let count = 0;

/** Upward past this, or flicked faster than this, a toast is let go. */
const FLICK_DISTANCE = 24;
const FLICK_VELOCITY = 500;
/** Downward it only gives this much, so it cannot be dragged over the content. */
const GIVE = 10;

export function toast(text: string, options?: { action?: ToastAction; duration?: number }): void {
  const duration = options?.duration ?? (options?.action ? 4_000 : 2_600);
  message.set({ id: ++count, text, ...(options?.action ? { action: options.action } : {}), duration });
  AccessibilityInfo.announceForAccessibility(text);
}

function dismiss(id: number) {
  message.set((shown) => (shown?.id === id ? null : shown));
}

/** Drops from under the bar and settles, a touch larger than it started. */
function slideDown(_values: EntryAnimationsValues): LayoutAnimation {
  "worklet";
  return {
    initialValues: { opacity: 0, transform: [{ translateY: -28 }, { scale: 0.94 }] },
    animations: {
      opacity: withTiming(1, { duration: 160, easing: CRISP_EASE }),
      transform: [{ translateY: withSpring(0, SLIDE_SPRING) }, { scale: withSpring(1, SLIDE_SPRING) }],
    },
  };
}

/** One short result at a time, below the bar: what happens at the bottom, a keyboard or a panel, cannot hide it there. */
export function ToastHost() {
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const current = useStore(message);
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => dismiss(current.id), current.duration);
    return () => clearTimeout(timer);
  }, [current]);
  if (!current) return null;
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: space.xl, right: space.xl, top: insets.top + TAP + space.xl, alignItems: "center", zIndex: 10 }}>
      <Animated.View key={current.id} entering={still ? undefined : slideDown} exiting={still ? undefined : FadeOutUp.duration(160).easing(CRISP_EASE)} style={{ maxWidth: 480 }}>
        <ToastCard entry={current} still={still} />
      </Animated.View>
    </View>
  );
}

function ToastCard({ entry, still }: { entry: ToastEntry; still: boolean }) {
  const { c } = useTheme();
  const drag = useSharedValue(0);
  const swipe = usePanGesture({
    activeOffsetY: [-6, 6],
    failOffsetX: [-14, 14],
    onUpdate: ({ translationY }) => {
      "worklet";
      drag.value = translationY <= 0 ? translationY : GIVE * (1 - 1 / (translationY / GIVE + 1));
    },
    onDeactivate: ({ translationY, velocityY }) => {
      "worklet";
      if (translationY < -FLICK_DISTANCE || velocityY < -FLICK_VELOCITY) {
        runOnJS(feel.select)();
        runOnJS(dismiss)(entry.id);
      } else {
        drag.value = still ? 0 : withSpring(0, SLIDE_SPRING);
      }
    },
  });
  const follow = useAnimatedStyle(() => ({
    transform: [{ translateY: drag.value }],
    opacity: drag.value < 0 ? Math.max(0.35, 1 + drag.value / 80) : 1,
  }));
  const runAction = () => {
    const action = entry.action;
    dismiss(entry.id);
    feel.select();
    action?.onPress();
  };
  return (
    <GestureDetector gesture={swipe}>
      <Animated.View
        style={[
          { backgroundColor: c.ink, borderRadius: radius.l, borderCurve: "continuous", paddingLeft: space.l, paddingRight: entry.action ? space.s : space.l, paddingVertical: entry.action ? space.s : space.m, flexDirection: "row", alignItems: "center", gap: space.m },
          follow,
        ]}>
        <Text onPress={() => dismiss(entry.id)} suppressHighlighting style={[type.callout, { color: c.onInk, fontWeight: "500", flexShrink: 1 }]}>{entry.text}</Text>
        {entry.action ? (
          <ScalePressable scaleTo={0.94} accessibilityRole="button" accessibilityLabel={entry.action.label} onPress={runAction} hitSlop={8}
            style={({ pressed }) => ({ paddingHorizontal: space.m, paddingVertical: 6, borderRadius: radius.m, backgroundColor: pressed ? `${c.onInk}2E` : `${c.onInk}1F` })}>
            <Text style={[type.label, { color: c.onInk, fontSize: 13 }]}>{entry.action.label}</Text>
          </ScalePressable>
        ) : null}
      </Animated.View>
    </GestureDetector>
  );
}
