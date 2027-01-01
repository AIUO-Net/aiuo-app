import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { useTheme } from "@/theme";

import { CRISP_EASE } from "./motion";

const BAR_WEIGHTS = [0.45, 0.82, 1.0, 0.74, 0.42] as const;
const MIN_BAR = 4;
const MAX_BAR = 20;

function WaveBar({ level, weight }: { level: SharedValue<number>; weight: number }) {
  const { c } = useTheme();
  const style = useAnimatedStyle(() => {
    const active = Math.max(0, Math.min(1, level.value * weight + 0.08 * weight));
    return {
      height: MIN_BAR + active * (MAX_BAR - MIN_BAR),
    };
  });
  return (
    <Animated.View
      style={[
        {
          width: 3,
          borderRadius: 1.5,
          backgroundColor: c.ink,
        },
        style,
      ]}
    />
  );
}

/** Compact 5-bar live audio waveform driven on the UI thread by microphone RMS amplitude. */
export function VoiceWaveform({ level }: { level: SharedValue<number> }) {
  const { c } = useTheme();
  const still = useReducedMotion();
  const dot = useSharedValue(1);

  useEffect(() => {
    if (still) {
      dot.value = 1;
      return;
    }
    dot.value = withRepeat(withTiming(0.28, { duration: 650, easing: CRISP_EASE }), -1, true);
    return () => cancelAnimation(dot);
  }, [dot, still]);

  const dotStyle = useAnimatedStyle(() => ({ opacity: dot.value }));

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Animated.View
        style={[
          {
            width: 7,
            height: 7,
            borderRadius: 3.5,
            backgroundColor: c.danger,
          },
          dotStyle,
        ]}
      />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 3, height: MAX_BAR }}>
        {still
          ? BAR_WEIGHTS.map((w, idx) => (
              <View
                key={idx}
                style={{
                  width: 3,
                  height: MIN_BAR + w * 9,
                  borderRadius: 1.5,
                  backgroundColor: c.ink,
                }}
              />
            ))
          : BAR_WEIGHTS.map((w, idx) => <WaveBar key={idx} level={level} weight={w} />)}
      </View>
    </View>
  );
}
