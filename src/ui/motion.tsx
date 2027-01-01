import { useCallback, useEffect, type ReactNode } from "react";
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/** Critically damped tactile spring: crisp, physical, zero overshoot. */
export const PRESS_SPRING = { damping: 24, stiffness: 420, mass: 0.6 } as const;

/** Smooth, restrained spring for sliding thumbs (Segmented, Levels). */
export const SLIDE_SPRING = { damping: 25, stiffness: 360, mass: 0.7 } as const;

/** Silky critically damped spring for Sheet entrance & drag snap-back. */
export const SHEET_SPRING = { damping: 30, stiffness: 340, mass: 0.85 } as const;

/** Fast ease-out curve for compact UI micro-transitions (chevrons, exits). */
export const CRISP_EASE = Easing.bezier(0.22, 1, 0.36, 1);

/**
 * Subtle UI-thread scale feedback for buttons, icon buttons, and pills.
 * Respects Reduce Motion and never animates opacity on GlassView parents.
 */
export function usePressScale(scaleTo = 0.96, disabled = false) {
  const still = useReducedMotion();
  const scale = useSharedValue(1);

  const onPressIn = useCallback(() => {
    if (disabled || still) return;
    scale.value = withTiming(scaleTo, { duration: 90, easing: CRISP_EASE });
  }, [disabled, scale, scaleTo, still]);

  const onPressOut = useCallback(() => {
    if (still) {
      scale.value = 1;
      return;
    }
    scale.value = withSpring(1, PRESS_SPRING);
  }, [scale, still]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return { animatedStyle, onPressIn, onPressOut };
}

/** Animated Pressable with crisp tactile micro-scale and zero bounce. */
export function ScalePressable({
  scaleTo = 0.96,
  style,
  containerStyle,
  disabled,
  onPressIn,
  onPressOut,
  children,
  ...rest
}: Omit<PressableProps, "style"> & {
  scaleTo?: number;
  style?: PressableProps["style"];
  containerStyle?: StyleProp<ViewStyle>;
  children: PressableProps["children"];
}) {
  const { animatedStyle, onPressIn: down, onPressOut: up } = usePressScale(scaleTo, Boolean(disabled));
  return (
    <Animated.View style={[containerStyle, animatedStyle]}>
      <Pressable
        {...rest}
        disabled={disabled}
        style={style}
        onPressIn={(event) => { down(); onPressIn?.(event); }}
        onPressOut={(event) => { up(); onPressOut?.(event); }}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

/** Whisper-subtle cross-fade for switching in-place tabs or toolbars without hard cuts. */
export function SoftEnter({
  children,
  style,
  duration = 150,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  duration?: number;
}) {
  const still = useReducedMotion();
  return (
    <Animated.View entering={still ? undefined : FadeIn.duration(duration)} style={style}>
      {children}
    </Animated.View>
  );
}

/** Smoothly rotating wrapper for expand/collapse chevrons. */
export function RotatingChevron({
  open,
  closedDeg = 0,
  openDeg = 180,
  children,
}: {
  open: boolean;
  closedDeg?: number;
  openDeg?: number;
  children: ReactNode;
}) {
  const still = useReducedMotion();
  const target = open ? openDeg : closedDeg;
  const deg = useSharedValue(target);

  useEffect(() => {
    deg.value = still ? target : withTiming(target, { duration: 180, easing: CRISP_EASE });
  }, [deg, still, target]);

  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${deg.value}deg` }],
  }));

  return <Animated.View style={style}>{children}</Animated.View>;
}
