import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { createContext, use, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { useTheme } from "@/theme";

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
    return <GlassView isInteractive={interactive} tintColor={tint ?? (dense ? `${c.surface}D9` : undefined)} colorScheme={dark || night ? "dark" : "light"} style={[styles.shape, style]}>{children}</GlassView>;
  }
  return <View style={[styles.shape, { backgroundColor: tint ?? c.surface, boxShadow: low ? c.lift : c.float }, style]}>{children}</View>;
}

/** Glass behind content that has to be clipped to the same corners, such as a list. */
export function GlassPanel({ children, radius, dense, style, contentStyle }: {
  children: ReactNode; radius: number; dense?: boolean | undefined; style?: StyleProp<ViewStyle>; contentStyle?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={style}>
      <Glass dense={dense} style={[StyleSheet.absoluteFill, { borderRadius: radius }]} />
      <View style={[styles.shape, { borderRadius: radius, overflow: "hidden" }, contentStyle]}>{children}</View>
    </View>
  );
}

/** What is painted behind the content, for whatever has to melt into it. */
export const Ground = createContext<"plate" | "rail">("plate");

/** Content leaves the screen under this instead of being cut by a bar. */
export function Fade({ edge, size, solid = 0 }: { edge: "top" | "bottom" | "right"; size: number; /** The share next to the edge that hides everything. */ solid?: number }) {
  const ground = useTheme().c[use(Ground)];
  const across = edge === "right";
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute", [edge]: 0, ...(across ? { top: 0, bottom: 0, width: size } : { left: 0, right: 0, height: size }),
        backgroundImage: `linear-gradient(to ${edge === "top" ? "bottom" : edge === "bottom" ? "top" : "left"}, ${ground} ${Math.round(solid * 100)}%, ${ground}00 100%)`,
      }}
    />
  );
}

const styles = StyleSheet.create({ shape: { borderCurve: "continuous" } });
