import { Platform, type TextStyle } from "react-native";

/**
 * The palette follows the app icon: a pale plate and charcoal strokes. `signal`
 * is the only colour, and it always means that something waits for the user.
 */
const light = {
  plate: "#F3F3F1", surface: "#FFFFFF", fill: "#E8E8E5", pressed: "#DDDDD9", line: "#DCDCD8",
  ink: "#1C1D1F", ink2: "#54575B", ink3: "#66696E", onInk: "#FFFFFF",
  signal: "#D9480F", signalWash: "#FBE9DF", danger: "#C92A2A", dangerWash: "#FBE7E7", added: "#E2F3E6", scrim: "rgba(0,0,0,0.32)",
};
export type Palette = typeof light;
const dark: Palette = {
  plate: "#141414", surface: "#1F1F1F", fill: "#2A2A2A", pressed: "#363636", line: "#303030",
  ink: "#F4F4F4", ink2: "#B9B9B9", ink3: "#949494", onInk: "#161616",
  signal: "#FF8549", signalWash: "#3A2419", danger: "#FF7B78", dangerWash: "#3B1F1F", added: "#1D3324", scrim: "rgba(0,0,0,0.56)",
};
export const palettes = { light, dark };

/** Related things sit 4–12 apart, separate groups 20–32. */
export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 32 } as const;
/** Small controls stay crisp; only surfaces that float are rounder. */
export const radius = { s: 6, m: 10, l: 14, sheet: 20 } as const;
export const TAP = Platform.OS === "android" ? 48 : 44;

export const mono = Platform.select({ ios: "Menlo", default: "monospace" });
const text = <T extends Record<string, TextStyle>>(styles: T) => styles;
export const type = text({
  hero: { fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.6 },
  title: { fontSize: 20, lineHeight: 26, fontWeight: "700", letterSpacing: -0.3 },
  lead: { fontSize: 17, lineHeight: 23, fontWeight: "600", letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 25 },
  row: { fontSize: 16, lineHeight: 22, fontWeight: "500" },
  note: { fontSize: 13, lineHeight: 18 },
  label: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  code: { fontSize: 13, lineHeight: 19, fontFamily: mono },
});
