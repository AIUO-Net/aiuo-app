import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { createContext, use, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { palettes, useTheme } from "@/theme";

import { buildEdgeFadeGradient, buildTopVeilGradient, withAlpha } from "./glass-gradients";

/** iOS 26 and later draw Liquid Glass; Android and older iOS get a raised surface of the same shape. */
export const GLASS = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/**
 * The material of everything that floats over content. The system adapts it to
 * what is beneath and to Reduce Transparency. Never fade it or a parent: UIKit
 * drops the effect of a view that is nearly transparent.
 */
export function Glass({ children, style, tint, dense, low, night, interactive = false }: {
  children?: ReactNode; style?: StyleProp<ViewStyle>; tint?: string | undefined; /** For panels that are read, not just pressed. */ dense?: boolean | undefined; /** A small control. */ low?: boolean; /** Over something dark, whatever the theme. */ night?: boolean; interactive?: boolean;
}) {
  const { c, dark } = useTheme();
  if (GLASS) {
    return <GlassView isInteractive={interactive} tintColor={tint ?? (dense ? withAlpha(c.surface, 0.85) : undefined)} colorScheme={dark || night ? "dark" : "light"} style={[styles.shape, style]}>{children}</GlassView>;
  }
  const fallbackAlpha = dense ? 0.94 : low ? 0.9 : 0.92;
  const surfaceColor = night ? palettes.dark.surface : c.surface;
  const shadow = night ? (low ? palettes.dark.lift : palettes.dark.float) : (low ? c.lift : c.float);
  return (
    <View
      style={[
        styles.shape,
        {
          backgroundColor: tint ?? withAlpha(surfaceColor, night ? 0.84 : fallbackAlpha),
          boxShadow: shadow,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Glass behind content that has to be clipped to the same corners, such as a list. */
export function GlassPanel({ children, radius, dense, style, contentStyle }: {
  children: ReactNode; radius: number; dense?: boolean | undefined; style?: StyleProp<ViewStyle>; contentStyle?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  return (
    <View style={style}>
      <Glass dense={dense} style={[StyleSheet.absoluteFill, { borderRadius: radius }]} />
      <View style={[styles.shape, { borderRadius: radius, overflow: "hidden", backgroundColor: GLASS ? undefined : c.surface }, contentStyle]}>{children}</View>
    </View>
  );
}

/** What is painted behind the content, for whatever has to melt into it. */
export const Ground = createContext<"plate" | "rail">("plate");

/** Content leaves the screen under this instead of being cut by a bar. */
export function Fade({ edge, size, solid = 0, peak }: { edge: "top" | "bottom" | "right"; size: number; /** The share next to the edge that stays near peak opacity. */ solid?: number; /** Peak opacity at the edge (0..1). */ peak?: number }) {
  const ground = useTheme().c[use(Ground)];
  const across = edge === "right";
  const resolvedPeak = peak ?? (across ? 0.98 : 0.9);
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute", [edge]: 0, ...(across ? { top: 0, bottom: 0, width: size } : { left: 0, right: 0, height: size }),
        backgroundImage: buildEdgeFadeGradient({ edge, ground, solid, peak: resolvedPeak }),
      }}
    />
  );
}

/** Progressive translucent frost veil behind floating top navigation bars. */
export function TopVeil({ safeTop, barHeight, feather, words }: { safeTop: number; barHeight: number; feather: number; words: boolean }) {
  const { c, dark } = useTheme();
  const ground = c[use(Ground)];
  const height = safeTop + barHeight + feather;
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        height,
        backgroundImage: buildTopVeilGradient({ ground, safeTop, barHeight, feather, words, dark }),
      }}
    />
  );
}

const styles = StyleSheet.create({ shape: { borderCurve: "continuous" } });
