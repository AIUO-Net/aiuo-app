import { useEffect } from "react";
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import Svg, { Circle, Path } from "react-native-svg";
import { View } from "react-native";

import { t } from "@/i18n";
import { useTheme } from "@/theme";

/**
 * Two states are worth a sign, and both come from the mark: its strokes move
 * while work goes on, and its "i" stands where the user is needed.
 */
const STROKE = "M8 0H12.4A1.6 1.6 0 0 1 14 1.9L11.6 18.3A2 2 0 0 1 9.6 20H1.6A1.6 1.6 0 0 1 0 18.1L2.4 1.7A2 2 0 0 1 4.4 0Z";

function Stroke({ height, color, late }: { height: number; color: string; late: boolean }) {
  const still = useReducedMotion();
  const beat = useSharedValue(late ? 0 : 1);
  useEffect(() => {
    if (still) { beat.value = 1; return; }
    beat.value = withRepeat(withTiming(late ? 1 : 0, { duration: 640, easing: Easing.inOut(Easing.quad) }), -1, true);
    return () => cancelAnimation(beat);
  }, [beat, late, still]);
  const style = useAnimatedStyle(() => ({ opacity: 0.22 + 0.78 * beat.value }));
  return (
    <Animated.View style={style}>
      <Svg width={(height * 14) / 40} height={height} viewBox="0 0 14 20" preserveAspectRatio="none"><Path d={STROKE} fill={color} /></Svg>
    </Animated.View>
  );
}

export function Running({ size = 13, color }: { size?: number; color?: string }) {
  const { c } = useTheme();
  const ink = color ?? c.ink;
  return (
    <View accessible accessibilityLabel={t("running")} style={{ flexDirection: "row", gap: size * 0.16 }}>
      <Stroke height={size} color={ink} late={false} />
      <Stroke height={size} color={ink} late />
    </View>
  );
}

export function Needed({ size = 16, color }: { size?: number; color?: string }) {
  const { c } = useTheme();
  const ink = color ?? c.signal;
  return (
    <View accessible accessibilityLabel={t("waiting")}>
      <Svg width={(size * 176) / 366} height={size} viewBox="405 392 176 366">
        <Path fill={ink} d="M470 541L546 541L521 700C516 730 495 751 466 751L427 751C419 751 414 745 415 737L447 560C449 549 458 541 470 541Z" />
        <Circle fill={ink} cx={518} cy={452} r={53} />
      </Svg>
    </View>
  );
}
