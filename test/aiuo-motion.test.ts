import { describe, expect, it } from "vitest";

import { PULL_MAX, glyphPullReveal, glyphWaveCrest, rubberBandPull } from "@/lib/aiuo-motion";

describe("AIUO kinetic loader & pull-to-refresh physics", () => {
  it("computes monotonic rubber-band pull capped at maxPull", () => {
    expect(rubberBandPull(-10)).toBe(0);
    expect(rubberBandPull(0)).toBe(0);
    const p1 = rubberBandPull(40);
    const p2 = rubberBandPull(120);
    expect(p1).toBeGreaterThan(0);
    expect(p2).toBeGreaterThan(p1);
    expect(rubberBandPull(5000)).toBe(PULL_MAX);
  });

  it("peaks at phase alignment and troughs half a cycle later", () => {
    expect(glyphWaveCrest(0.25, 0.25)).toBeCloseTo(1, 5);
    expect(glyphWaveCrest(0.75, 0.25)).toBeCloseTo(0, 5);
    expect(glyphWaveCrest(0.5, 0.25)).toBeGreaterThan(0);
    expect(glyphWaveCrest(0.5, 0.25)).toBeLessThan(1);
  });

  it("reveals each glyph sequentially over its pull progress window", () => {
    expect(glyphPullReveal(0, 0.2, 0.6)).toBe(0);
    expect(glyphPullReveal(0.2, 0.2, 0.6)).toBe(0);
    expect(glyphPullReveal(0.4, 0.2, 0.6)).toBeGreaterThan(0.5);
    expect(glyphPullReveal(0.6, 0.2, 0.6)).toBe(1);
    expect(glyphPullReveal(1.2, 0.2, 0.6)).toBe(1);
  });
});
