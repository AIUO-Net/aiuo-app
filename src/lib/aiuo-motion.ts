export const PULL_THRESHOLD = 60;
export const PULL_HOLD_HEIGHT = 56;
export const PULL_MAX = 96;

/** Rubber-band curve for natural pull-to-refresh resistance. */
export function rubberBandPull(dy: number, maxPull = PULL_MAX): number {
  "worklet";
  if (dy <= 0) return 0;
  return Math.min(maxPull, Math.pow(dy, 0.84) * 1.48);
}

/** Smooth raised-cosine crest height in [0, 1] for one AIUO glyph at a given phase. */
export function glyphWaveCrest(clock: number, phase: number): number {
  "worklet";
  const angle = (clock - phase) * Math.PI * 2;
  const raw = (1 + Math.cos(angle)) * 0.5;
  return Math.pow(raw, 1.45);
}

/** Progressive cubic ease-out reveal for one glyph during pull-to-refresh. */
export function glyphPullReveal(progress: number, start: number, end: number): number {
  "worklet";
  const span = Math.max(0.01, end - start);
  const local = Math.max(0, Math.min(1, (progress - start) / span));
  return 1 - Math.pow(1 - local, 3);
}
