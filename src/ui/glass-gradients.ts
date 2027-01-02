export type FadeEdge = "top" | "bottom" | "right";

export type TopVeilOptions = {
  /** Base 6-digit hex surface color (#RRGGBB) the veil dissolves into. */
  ground: string;
  /** Status-bar / safe-area height in logical px. */
  safeTop: number;
  /** Navigation bar height in logical px. */
  barHeight: number;
  /** Soft dissolve distance extending below the navigation bar in logical px. */
  feather: number;
  /** True when bare title/subtitle typography floats directly over the veil. */
  words: boolean;
  /** True in dark appearance for slightly deeper contrast calibration. */
  dark: boolean;
};

export type EdgeFadeOptions = {
  edge: FadeEdge;
  ground: string;
  /** Share of the fade (0..1) that stays near peak opacity before easing out. */
  solid?: number;
  /** Peak opacity at the screen edge (0..1). Defaults to translucent mist rather than opaque wall. */
  peak?: number;
};

/** Attach an alpha channel (0..1) to a 6-digit hex color (#RRGGBB -> #RRGGBBAA). */
export function withAlpha(hex: string, alpha: number): string {
  const clamped = Math.max(0, Math.min(1, alpha));
  const byte = Math.round(clamped * 255)
    .toString(16)
    .padStart(2, "0")
    .toUpperCase();
  const base = hex.length === 9 && hex.startsWith("#") ? hex.slice(0, 7) : hex;
  return `${base}${byte}`;
}

function pct(value: number): string {
  return `${Math.round(Math.max(0, Math.min(100, value)) * 10) / 10}%`;
}

/**
 * Builds a progressive translucent frost veil for the floating top header.
 *
 * Keeps the status bar and title/subtitle effortlessly legible under a milky frosted veil while
 * letting scrolled content softly breathe through the lower header rim and melt away over an
 * extended eased feather zone with zero hard seam.
 */
export function buildTopVeilGradient({
  ground,
  safeTop,
  barHeight,
  feather,
  words,
  dark,
}: TopVeilOptions): string {
  const safe = Math.max(0, safeTop);
  const bar = Math.max(1, barHeight);
  const mist = Math.max(1, feather);
  const total = safe + bar + mist;

  const alphas = words
    ? dark
      ? { top: 0.97, safe: 0.95, sub: 0.89, end: 0.70, f1: 0.38, f2: 0.14, f3: 0.03 }
      : { top: 0.96, safe: 0.94, sub: 0.87, end: 0.66, f1: 0.35, f2: 0.12, f3: 0.03 }
    : dark
      ? { top: 0.92, safe: 0.86, sub: 0.72, end: 0.46, f1: 0.22, f2: 0.07, f3: 0.01 }
      : { top: 0.90, safe: 0.84, sub: 0.68, end: 0.42, f1: 0.20, f2: 0.06, f3: 0.01 };

  const stops: string[] = [`${withAlpha(ground, alphas.top)} 0%`];
  if (safe >= 4) {
    stops.push(`${withAlpha(ground, alphas.safe)} ${pct((safe / total) * 100)}`);
  }
  stops.push(
    `${withAlpha(ground, alphas.sub)} ${pct(((safe + bar * 0.74) / total) * 100)}`,
    `${withAlpha(ground, alphas.end)} ${pct(((safe + bar) / total) * 100)}`,
    `${withAlpha(ground, alphas.f1)} ${pct(((safe + bar + mist * 0.30) / total) * 100)}`,
    `${withAlpha(ground, alphas.f2)} ${pct(((safe + bar + mist * 0.62) / total) * 100)}`,
    `${withAlpha(ground, alphas.f3)} ${pct(((safe + bar + mist * 0.86) / total) * 100)}`,
    `${withAlpha(ground, 0)} 100%`,
  );

  return `linear-gradient(to bottom, ${stops.join(", ")})`;
}

/**
 * Builds a smooth multi-stop eased edge fade so gradients dissolve without a linear Mach-band seam.
 */
export function buildEdgeFadeGradient({
  edge,
  ground,
  solid = 0,
  peak = 0.92,
}: EdgeFadeOptions): string {
  const dir = edge === "top" ? "bottom" : edge === "bottom" ? "top" : "left";
  const clampedSolid = Math.max(0, Math.min(0.92, solid));
  const clampedPeak = Math.max(0, Math.min(1, peak));
  const span = 1 - clampedSolid;

  const stops: string[] = [`${withAlpha(ground, clampedPeak)} 0%`];
  if (clampedSolid > 0.01) {
    stops.push(`${withAlpha(ground, clampedPeak * 0.95)} ${pct(clampedSolid * 100)}`);
  }
  stops.push(
    `${withAlpha(ground, clampedPeak * 0.68)} ${pct((clampedSolid + span * 0.28) * 100)}`,
    `${withAlpha(ground, clampedPeak * 0.34)} ${pct((clampedSolid + span * 0.56) * 100)}`,
    `${withAlpha(ground, clampedPeak * 0.11)} ${pct((clampedSolid + span * 0.8) * 100)}`,
    `${withAlpha(ground, 0)} 100%`,
  );

  return `linear-gradient(to ${dir}, ${stops.join(", ")})`;
}
