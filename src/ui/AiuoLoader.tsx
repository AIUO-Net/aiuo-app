import { useEffect, useId } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";

import { t } from "@/i18n";
import { glyphPullReveal, glyphWaveCrest } from "@/lib/aiuo-motion";
import { useTheme } from "@/theme";

/**
 * Exact 2x2 geometric grid of the AIUO monogram (`viewBox="0 0 556 556"`):
 * each letter occupies an exact 250×250 quadrant separated by a 56-unit channel.
 * Placing each glyph in its own quadrant container lets it breathe and scale
 * around its own optical centroid with zero layout jitter.
 */
const QUAD_RATIO = 250 / 556;
const OFFSET_RATIO = 306 / 556;
const CYCLE_MS = 1_650;

export type AiuoLoaderTone = "brand" | "mono";

type GlyphId = "a" | "i" | "o" | "u";

type GlyphSpec = {
  id: GlyphId;
  /** Clockwise orbital phase in [0, 1): a -> i -> o -> u */
  phase: number;
  /** Pull-to-refresh reveal window [start, end] in [0, 1] */
  revealStart: number;
  revealEnd: number;
  /** Quadrant coordinates inside the 0..1 normalized square */
  col: 0 | 1;
  row: 0 | 1;
  viewBox: string;
  /** Light-mode diagonal gradient stops */
  lightStops: readonly [string, string, string];
  /** Dark-mode diagonal gradient stops */
  darkStops: readonly [string, string, string];
};

const GLYPHS: readonly GlyphSpec[] = [
  {
    id: "a",
    phase: 0,
    revealStart: 0.04,
    revealEnd: 0.36,
    col: 0,
    row: 0,
    viewBox: "0 0 250 250",
    lightStops: ["#C2410C", "#F97316", "#FB923C"],
    darkStops: ["#FF6B35", "#FF9A5C", "#FBBF24"],
  },
  {
    id: "i",
    phase: 0.25,
    revealStart: 0.22,
    revealEnd: 0.56,
    col: 1,
    row: 0,
    viewBox: "306 0 250 250",
    lightStops: ["#EA580C", "#E11D48", "#9333EA"],
    darkStops: ["#FF9A5C", "#F472B6", "#C084FC"],
  },
  {
    id: "o",
    phase: 0.5,
    revealStart: 0.58,
    revealEnd: 0.94,
    col: 1,
    row: 1,
    viewBox: "306 306 250 250",
    lightStops: ["#7C3AED", "#3B82F6", "#0284C7"],
    darkStops: ["#A78BFA", "#60A5FA", "#38BDF8"],
  },
  {
    id: "u",
    phase: 0.75,
    revealStart: 0.4,
    revealEnd: 0.76,
    col: 0,
    row: 1,
    viewBox: "0 306 250 250",
    lightStops: ["#0284C7", "#6366F1", "#C2410C"],
    darkStops: ["#38BDF8", "#818CF8", "#FF7A45"],
  },
];

function GlyphArtwork({ id, fill }: { id: GlyphId; fill: string }) {
  switch (id) {
    case "a":
      return (
        <Path
          fill={fill}
          fillRule="evenodd"
          d="M192 0H250V250H192V230.53A125 125 0 1 1 192 19.47ZM125 58A67 67 0 1 0 125 192A67 67 0 1 0 125 58Z"
        />
      );
    case "i":
      return (
        <>
          <Circle fill={fill} cx={431} cy={36.5} r={36.5} />
          <Rect fill={fill} x={402} y={106} width={58} height={144} />
        </>
      );
    case "u":
      return (
        <Path
          fill={fill}
          d="M3 308H61V434A64 64 0 0 0 189 434V308H247V434A122 122 0 0 1 3 434Z"
        />
      );
    case "o":
      return (
        <Path
          fill={fill}
          fillRule="evenodd"
          d="M431 306A125 125 0 1 0 431 556A125 125 0 1 0 431 306ZM431 364A67 67 0 1 0 431 498A67 67 0 1 0 431 364Z"
        />
      );
  }
}

function AnimatedGlyph({
  spec,
  size,
  quad,
  offset,
  clock,
  progress,
  active,
  still,
  tone,
  dark,
  monoColor,
  gradPrefix,
}: {
  spec: GlyphSpec;
  size: number;
  quad: number;
  offset: number;
  clock: SharedValue<number>;
  progress?: SharedValue<number> | undefined;
  active: boolean;
  still: boolean;
  tone: AiuoLoaderTone;
  dark: boolean;
  monoColor: string;
  gradPrefix: string;
}) {
  const gradId = `${gradPrefix}-${spec.id}`;
  const stops = dark ? spec.darkStops : spec.lightStops;

  const animStyle = useAnimatedStyle(() => {
    if (!active && progress) {
      const p = progress.value;
      const eased = glyphPullReveal(p, spec.revealStart, spec.revealEnd);
      const armedBump = p >= 1 ? 1.06 : 1;
      return {
        opacity: 0.12 + 0.88 * eased,
        transform: [
          { translateY: (1 - eased) * -3.5 },
          { scale: (0.58 + 0.42 * eased) * armedBump },
        ],
      };
    }

    if (still || !active) {
      return {
        opacity: 0.92,
        transform: [{ translateY: 0 }, { scale: 1 }],
      };
    }

    // Harmonic raised-cosine clockwise orbital wave: a -> i -> o -> u
    const crest = glyphWaveCrest(clock.value, spec.phase);
    const lift = size >= 20 ? -0.9 * crest : 0;
    return {
      opacity: 0.24 + 0.76 * crest,
      transform: [
        { translateY: lift },
        { scale: 0.86 + 0.2 * crest },
      ],
    };
  }, [active, size, spec.phase, spec.revealEnd, spec.revealStart, still]);

  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: spec.col ? offset : 0,
          top: spec.row ? offset : 0,
          width: quad,
          height: quad,
        },
        animStyle,
      ]}
    >
      <Svg
        width={quad}
        height={quad}
        viewBox={spec.viewBox}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Defs>
          <LinearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor={tone === "brand" ? stops[0] : monoColor} stopOpacity={1} />
            <Stop offset="52%" stopColor={tone === "brand" ? stops[1] : monoColor} stopOpacity={tone === "brand" ? 1 : 0.86} />
            <Stop offset="100%" stopColor={tone === "brand" ? stops[2] : monoColor} stopOpacity={tone === "brand" ? 1 : 0.66} />
          </LinearGradient>
        </Defs>
        <GlyphArtwork id={spec.id} fill={`url(#${gradId})`} />
      </Svg>
    </Animated.View>
  );
}

/**
 * Signature AIUO kinetic gradient loader:
 * The 2x2 geometric monogram (`a i / u o`) breathes in a clockwise luminous
 * prism wave (`a -> i -> o -> u`) on the native UI thread.
 *
 * - Default (`tone="brand"`): luminous AIUO ember-to-violet-to-azure gradient.
 * - `tone="mono"`: subtle monochrome sheen for solid primary buttons or tinted bars.
 * - `glow`: soft ambient halo for hero loading states and pull-to-refresh medallions.
 * - `progress`: optional Reanimated SharedValue (0..1) for interactive pull-to-refresh reveal.
 */
export function AiuoLoader({
  size = 16,
  tone = "brand",
  color,
  glow = false,
  active = true,
  progress,
  label,
  style,
}: {
  size?: number;
  tone?: AiuoLoaderTone;
  color?: string;
  glow?: boolean;
  active?: boolean;
  progress?: SharedValue<number>;
  label?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { c, dark } = useTheme();
  const still = useReducedMotion();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const clock = useSharedValue(0);

  useEffect(() => {
    if (still || !active) {
      cancelAnimation(clock);
      clock.value = 0;
      return;
    }
    clock.value = 0;
    clock.value = withRepeat(
      withTiming(1, { duration: CYCLE_MS, easing: Easing.linear }),
      -1,
      false,
    );
    return () => cancelAnimation(clock);
  }, [active, clock, still]);

  const haloStyle = useAnimatedStyle(() => {
    if (!glow) return { opacity: 0 };
    if (!active && progress) {
      const p = Math.max(0, Math.min(1, progress.value));
      return {
        opacity: p * (dark ? 0.34 : 0.24),
        transform: [{ scale: 0.72 + 0.34 * p }],
      };
    }
    if (still) return { opacity: dark ? 0.24 : 0.16, transform: [{ scale: 1 }] };
    const breath = (1 + Math.sin(clock.value * Math.PI * 2)) * 0.5;
    return {
      opacity: (dark ? 0.18 : 0.12) + breath * (dark ? 0.16 : 0.12),
      transform: [{ scale: 0.92 + breath * 0.16 }],
    };
  }, [active, dark, glow, still]);

  const quad = size * QUAD_RATIO;
  const offset = size * OFFSET_RATIO;
  const monoColor = color ?? c.ink;
  const haloSize = Math.round(size * 1.9);

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label ?? t("loading")}
      style={[{ width: size, height: size, alignItems: "center", justifyContent: "center" }, style]}
    >
      {glow && tone === "brand" ? (
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: "absolute",
              width: haloSize,
              height: haloSize,
            },
            haloStyle,
          ]}
        >
          <Svg width={haloSize} height={haloSize} viewBox="0 0 100 100">
            <Defs>
              <RadialGradient id={`${uid}-halo`} cx="50%" cy="50%" r="50%">
                <Stop offset="0%" stopColor={dark ? "#FF8A50" : "#F97316"} stopOpacity={0.85} />
                <Stop offset="55%" stopColor={dark ? "#818CF8" : "#7C3AED"} stopOpacity={0.35} />
                <Stop offset="100%" stopColor={dark ? "#38BDF8" : "#0284C7"} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Circle cx={50} cy={50} r={50} fill={`url(#${uid}-halo)`} />
          </Svg>
        </Animated.View>
      ) : null}

      <View style={StyleSheet.absoluteFill}>
        {GLYPHS.map((spec) => (
          <AnimatedGlyph
            key={spec.id}
            spec={spec}
            size={size}
            quad={quad}
            offset={offset}
            clock={clock}
            progress={progress}
            active={active}
            still={still}
            tone={tone}
            dark={dark}
            monoColor={monoColor}
            gradPrefix={uid}
          />
        ))}
      </View>
    </View>
  );
}

/** Centered hero loading stage for sheets, tabs, and async panels. */
export function AiuoLoadingStage({
  size = 26,
  padding = 28,
  tone = "brand",
  color,
}: {
  size?: number;
  padding?: number;
  tone?: AiuoLoaderTone;
  color?: string;
}) {
  return (
    <View style={{ alignItems: "center", justifyContent: "center", padding }}>
      <AiuoLoader size={size} tone={tone} color={color} glow={tone === "brand" && size >= 20} />
    </View>
  );
}
