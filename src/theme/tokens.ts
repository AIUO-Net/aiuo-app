import { Platform, type TextStyle } from "react-native";

/**
 * White page, grey fill and charcoal ink, like PI-Desktop. `signal` is the only
 * colour, and it always means that something waits for the user. Every ink keeps
 * 4.5:1 on the page, on `fill` and on its own wash.
 */
const light = {
  plate: "#FFFFFF", surface: "#FFFFFF", rail: "#F7F7F5", fill: "#F2F2F0", pressed: "#E6E6E3", line: "#E7E7E4",
  ink: "#17181A", ink2: "#55585D", ink3: "#696C72", onInk: "#FFFFFF",
  signal: "#C2410C", signalWash: "#FDF1EA", danger: "#C2272D", dangerWash: "#FBE9E9", added: "#E4F4E8", scrim: "rgba(0,0,0,0.28)",
  /** Only what floats casts a shadow, and only where the system draws no glass of its own. Small pieces (`lift`) lie closer to the page. */
  float: "0 0 0 0.5px rgba(0,0,0,0.08), 0 6px 24px rgba(0,0,0,0.10)", lift: "0 0 0 0.5px rgba(0,0,0,0.10), 0 2px 7px rgba(0,0,0,0.07)",
};
export type Palette = typeof light;
const dark: Palette = {
  plate: "#0D0D0E", surface: "#262628", rail: "#151516", fill: "#1D1D1F", pressed: "#2C2C2F", line: "#262628",
  ink: "#F5F5F5", ink2: "#B4B5B8", ink3: "#96989D", onInk: "#141415",
  signal: "#FF8A50", signalWash: "#2A1A11", danger: "#FF7B78", dangerWash: "#3A1D1E", added: "#15301D", scrim: "rgba(0,0,0,0.55)",
  float: "0 0 0 0.5px rgba(255,255,255,0.10), 0 6px 24px rgba(0,0,0,0.45)", lift: "0 0 0 0.5px rgba(255,255,255,0.12), 0 2px 7px rgba(0,0,0,0.40)",
};
export const palettes = { light, dark };

/** Related things sit 4–12 apart, separate groups 20–40. */
export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 36 } as const;
/** Corners follow size: inline code, fields and code blocks, bubbles, then whole panels. */
export const radius = { s: 6, m: 12, l: 20, panel: 26 } as const;
export const TAP = Platform.OS === "android" ? 48 : 44;

export const mono = Platform.select({ ios: "ui-monospace", default: "monospace" });
const text = <T extends Record<string, TextStyle>>(styles: T) => styles;
/**
 * One ladder, whole points only. Each step is at least one point and one weight
 * from its neighbours, so hierarchy is read at a glance instead of measured.
 * Large type tightens, small type opens up a little, as the system fonts do.
 */
export const type = text({
  hero: { fontSize: 30, lineHeight: 37, fontWeight: "700", letterSpacing: -0.6 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: "700", letterSpacing: -0.4 },
  lead: { fontSize: 17, lineHeight: 23, fontWeight: "600", letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 26 },
  row: { fontSize: 16, lineHeight: 22, fontWeight: "500" },
  /** Secondary sentences that are still read: previews, notices, toasts. */
  callout: { fontSize: 14, lineHeight: 20 },
  note: { fontSize: 13, lineHeight: 18 },
  label: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  /** Metadata that is scanned, not read: times, places, section names. */
  caption: { fontSize: 12, lineHeight: 16, fontWeight: "500" },
  /** Inside a tag only. */
  micro: { fontSize: 11, lineHeight: 14, fontWeight: "600", letterSpacing: 0.1 },
  code: { fontSize: 13, lineHeight: 20, fontFamily: mono },
  /** Paths, output and diffs inside tool cards, where space is tight. */
  codeSmall: { fontSize: 12, lineHeight: 18, fontFamily: mono },
  /** Counts beside things: sizes, durations, line numbers, +/− tallies. */
  count: { fontSize: 11, lineHeight: 14, fontVariant: ["tabular-nums"] },
});
