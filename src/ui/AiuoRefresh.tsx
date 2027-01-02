import { useCallback, useEffect, type ReactNode } from "react";
import { Platform, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

import { PULL_HOLD_HEIGHT as HOLD_HEIGHT, PULL_MAX as MAX_PULL, PULL_THRESHOLD, rubberBandPull } from "@/lib/aiuo-motion";
import { useTheme } from "@/theme";

import { AiuoLoader } from "./AiuoLoader";
import { HAIR } from "./controls";
import { feel } from "./feel";

export type AiuoRefreshScrollProps = {
  onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onScrollEndDrag?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  scrollEventThrottle: number;
  bounces?: boolean;
  overScrollMode?: "never" | "auto" | "always";
};

/**
 * Master-grade cross-platform pull-to-refresh featuring the AIUO kinetic gradient mark:
 * - Pulling down progressively reveals `a -> i -> u -> o` inside an elevated pill medallion.
 * - Crossing the threshold triggers a crisp haptic and snaps into the clockwise gradient wave.
 * - Works smoothly on both iOS (native overscroll) and Android (simultaneous RNGH pan at y === 0)
 *   without interfering with horizontal swipes or normal vertical scrolling.
 */
export function AiuoRefresh({
  refreshing,
  onRefresh,
  top = 0,
  enabled = true,
  children,
}: {
  refreshing: boolean;
  onRefresh(): void;
  top?: number;
  enabled?: boolean;
  children(scrollProps: AiuoRefreshScrollProps): ReactNode;
}) {
  const { c, dark } = useTheme();
  const scrollY = useSharedValue(0);
  const pullY = useSharedValue(0);
  const iosOverscroll = useSharedValue(0);
  const armed = useSharedValue(false);
  const refreshingSV = useSharedValue(refreshing);

  const fireHaptic = useCallback(() => {
    feel.select();
  }, []);

  const triggerRefresh = useCallback(() => {
    if (!enabled) return;
    onRefresh();
  }, [enabled, onRefresh]);

  useEffect(() => {
    refreshingSV.value = refreshing;
    if (refreshing) {
      pullY.value = withSpring(HOLD_HEIGHT, { damping: 20, stiffness: 240, mass: 0.75 });
    } else {
      pullY.value = withSpring(0, { damping: 22, stiffness: 260, mass: 0.75 });
      armed.value = false;
    }
  }, [armed, pullY, refreshing, refreshingSV]);

  const effectivePull = useDerivedValue(() => {
    if (Platform.OS === "ios") {
      return Math.max(pullY.value, iosOverscroll.value);
    }
    return pullY.value;
  });

  const progress = useDerivedValue(() => {
    return Math.max(0, Math.min(1.15, effectivePull.value / PULL_THRESHOLD));
  });

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y;
    scrollY.value = y;
    if (Platform.OS === "ios" && enabled) {
      if (y < 0) {
        const pull = Math.min(MAX_PULL, -y);
        iosOverscroll.value = pull;
        if (pull >= PULL_THRESHOLD && !armed.value && !refreshingSV.value) {
          armed.value = true;
          feel.select();
        } else if (pull < PULL_THRESHOLD * 0.85 && armed.value) {
          armed.value = false;
        }
      } else {
        iosOverscroll.value = 0;
        if (armed.value && !refreshingSV.value) armed.value = false;
      }
    }
  }, [armed, enabled, iosOverscroll, refreshingSV, scrollY]);

  const handleScrollEndDrag = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (Platform.OS !== "ios" || !enabled) return;
    const y = event.nativeEvent.contentOffset.y;
    if (-y >= PULL_THRESHOLD && !refreshingSV.value) {
      pullY.value = withSpring(HOLD_HEIGHT, { damping: 20, stiffness: 240, mass: 0.75 });
      iosOverscroll.value = 0;
      onRefresh();
    }
  }, [enabled, iosOverscroll, onRefresh, pullY, refreshingSV]);

  // Android simultaneous downward pan when resting at scrollY <= 1
  const androidPan = Gesture.Pan()
    .enabled(Platform.OS === "android" && enabled)
    .activeOffsetY(10)
    .failOffsetY(-6)
    .failOffsetX([-16, 16])
    .onUpdate((e) => {
      if (refreshingSV.value) return;
      if (scrollY.value > 2) {
        if (pullY.value > 0) pullY.value = 0;
        return;
      }
      const next = rubberBandPull(e.translationY);
      pullY.value = next;
      if (next >= PULL_THRESHOLD && !armed.value) {
        armed.value = true;
        runOnJS(fireHaptic)();
      } else if (next < PULL_THRESHOLD * 0.85 && armed.value) {
        armed.value = false;
      }
    })
    .onEnd(() => {
      if (refreshingSV.value) return;
      if (pullY.value >= PULL_THRESHOLD) {
        pullY.value = withSpring(HOLD_HEIGHT, { damping: 20, stiffness: 240, mass: 0.75 });
        runOnJS(triggerRefresh)();
      } else {
        pullY.value = withSpring(0, { damping: 22, stiffness: 260, mass: 0.75 });
        armed.value = false;
      }
    })
    .onFinalize(() => {
      if (!refreshingSV.value && pullY.value < PULL_THRESHOLD) {
        pullY.value = withSpring(0, { damping: 22, stiffness: 260, mass: 0.75 });
        armed.value = false;
      }
    });

  const nativeScroll = Gesture.Native();
  const composed = Gesture.Simultaneous(androidPan, nativeScroll);

  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: pullY.value }],
  }));

  const medallionStyle = useAnimatedStyle(() => {
    const p = Math.max(0, Math.min(1, effectivePull.value / PULL_THRESHOLD));
    const visible = effectivePull.value > 3 || refreshingSV.value;
    return {
      opacity: visible ? Math.min(1, p * 1.4) : 0,
      transform: [
        { translateY: -12 + Math.min(20, effectivePull.value * 0.34) },
        { scale: 0.72 + 0.28 * Math.min(1, p) },
      ],
    };
  });

  const borderTint = dark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.07)";

  const inner = (
    <View style={{ flex: 1 }}>
      {/* Floating AIUO Medallion Refresh Indicator */}
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: "absolute",
            top: top + 6,
            left: 0,
            right: 0,
            zIndex: 5,
            alignItems: "center",
          },
          medallionStyle,
        ]}
      >
        <View
          style={{
            width: 42,
            height: 42,
            borderRadius: 21,
            backgroundColor: c.surface,
            borderWidth: HAIR,
            borderColor: borderTint,
            boxShadow: c.lift,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <AiuoLoader size={20} glow active={refreshing} progress={progress} />
        </View>
      </Animated.View>

      <Animated.View style={[{ flex: 1 }, contentStyle]}>
        {children({
          onScroll: handleScroll,
          onScrollEndDrag: handleScrollEndDrag,
          scrollEventThrottle: 16,
          bounces: Platform.OS === "ios" ? true : undefined,
          overScrollMode: Platform.OS === "android" && enabled ? "never" : "auto",
        })}
      </Animated.View>
    </View>
  );

  if (Platform.OS === "android" && enabled) {
    return <GestureDetector gesture={composed}>{inner}</GestureDetector>;
  }
  return inner;
}
