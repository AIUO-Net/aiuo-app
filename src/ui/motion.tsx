import { useCallback, useEffect, type ReactNode } from "react";
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOut,
  LinearTransition,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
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

/**
 * The time things take, in four steps. Feedback under the finger is `instant`;
 * a control changing state is `quick`; a piece of the screen arriving is `base`;
 * a whole screen composing itself is `slow`. Nothing in the app waits longer.
 */
export const DURATION = { instant: 90, quick: 150, base: 220, slow: 380 } as const;

/** How far apart the parts of one entrance start, so the eye reads them in order. */
const STAGGER = 60;

/**
 * One part of a screen that composes itself on arrival: it rises a few points
 * while it appears, a beat after the part above it. Use once per screen.
 */
export function Rise({ children, order = 0, style }: { children: ReactNode; order?: number; style?: StyleProp<ViewStyle> }) {
  const still = useReducedMotion();
  const entering = still ? undefined : FadeInUp.duration(DURATION.slow).delay(order * STAGGER).easing(CRISP_EASE).withInitialValues({ opacity: 0, transform: [{ translateY: 10 }] });
  return <Animated.View entering={entering} style={style}>{children}</Animated.View>;
}

/**
 * Content taking over from its placeholder dissolves in where the placeholder stood,
 * without moving: the eye stays put and the shapes simply become real. When the
 * content was already there as the screen arrived, the push itself was the
 * transition, so `after` is false and nothing animates a second time.
 */
export function Unveil({ children, after, style }: { children: ReactNode; after: boolean; style?: StyleProp<ViewStyle> }) {
  const still = useReducedMotion();
  const entering = still || !after ? undefined : FadeIn.duration(DURATION.base).easing(CRISP_EASE);
  return <Animated.View entering={entering} style={style}>{children}</Animated.View>;
}

/** Shapes that stand for content still on its way breathe slowly, so waiting never looks frozen. */
export function Breathe({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const still = useReducedMotion();
  const level = useSharedValue(1);
  useEffect(() => {
    if (still) return;
    level.value = withRepeat(withTiming(0.45, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true);
    return () => cancelAnimation(level);
  }, [level, still]);
  const animated = useAnimatedStyle(() => ({ opacity: level.value }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

/**
 * For a piece that comes and goes while the screen stays: a queued prompt, a notice,
 * a chip. It unfolds from where it will sit and folds away faster than it came, so
 * leaving never holds the eye longer than arriving did.
 */
export function useArrival() {
  const still = useReducedMotion();
  if (still) return {};
  return {
    entering: FadeInDown.duration(DURATION.base).easing(CRISP_EASE).withInitialValues({ opacity: 0, transform: [{ translateY: -6 }] }),
    exiting: FadeOut.duration(DURATION.quick).easing(CRISP_EASE),
    layout: LinearTransition.duration(DURATION.base).easing(CRISP_EASE),
  } as const;
}

/** Rows that move to a new place in a list slide there instead of jumping. */
export function useRowMotion() {
  const still = useReducedMotion();
  return still ? undefined : LinearTransition.duration(DURATION.base + 40).easing(CRISP_EASE);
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
