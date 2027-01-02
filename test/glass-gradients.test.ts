import { describe, expect, it } from "vitest";

import { buildEdgeFadeGradient, buildTopVeilGradient, withAlpha } from "@/ui/glass-gradients";

function extractStopPercentages(gradient: string): number[] {
  return [...gradient.matchAll(/#[0-9A-F]{8}\s+(\d+(?:\.\d+)?)%/g)].map((m) => Number(m[1]));
}

function extractStopAlphas(gradient: string): number[] {
  return [...gradient.matchAll(/#[0-9A-F]{6}([0-9A-F]{2})\s+\d/g)].map((m) => parseInt(m[1]!, 16));
}

describe("translucent glass gradients", () => {
  it("formats hex colors with clamped alpha channels", () => {
    expect(withAlpha("#FFFFFF", 0)).toBe("#FFFFFF00");
    expect(withAlpha("#FFFFFF", 1)).toBe("#FFFFFFFF");
    expect(withAlpha("#FFFFFF", 0.5)).toBe("#FFFFFF80");
    expect(withAlpha("#0D0D0E", -0.5)).toBe("#0D0D0E00");
    expect(withAlpha("#0D0D0E", 1.8)).toBe("#0D0D0EFF");
    expect(withAlpha("#FFFFFF80", 0.72)).toBe("#FFFFFFB8");
  });

  it("builds a progressive translucent top veil calibrated to device safe-area insets", () => {
    const css = buildTopVeilGradient({
      ground: "#FFFFFF",
      safeTop: 59,
      barHeight: 56,
      feather: 38,
      words: true,
      dark: false,
    });

    expect(css.startsWith("linear-gradient(to bottom,")).toBe(true);

    const positions = extractStopPercentages(css);
    const alphas = extractStopAlphas(css);

    expect(positions[0]).toBe(0);
    expect(positions[positions.length - 1]).toBe(100);
    // Strictly increasing positions and decreasing opacity, never hitting an opaque 0xFF wall.
    for (let i = 1; i < positions.length; i += 1) {
      expect(positions[i]).toBeGreaterThan(positions[i - 1]!);
      expect(alphas[i]).toBeLessThan(alphas[i - 1]!);
    }
    expect(alphas[0]).toBeLessThan(255);
    expect(alphas[alphas.length - 1]).toBe(0);
  });

  it("handles zero safe-area insets without duplicate 0% stops and supports glass-only headers", () => {
    const css = buildTopVeilGradient({
      ground: "#0D0D0E",
      safeTop: 0,
      barHeight: 56,
      feather: 42,
      words: false,
      dark: true,
    });

    expect(css.startsWith("linear-gradient(to bottom,")).toBe(true);
    const positions = extractStopPercentages(css);
    expect(positions[0]).toBe(0);
    expect(positions[1]).toBeGreaterThan(0);
    expect(positions[positions.length - 1]).toBe(100);
  });

  it("builds smooth multi-stop edge fades for bottom and right edges", () => {
    const bottom = buildEdgeFadeGradient({ edge: "bottom", ground: "#FFFFFF", solid: 0.25, peak: 0.85 });
    expect(bottom.startsWith("linear-gradient(to top,")).toBe(true);
    const bottomPositions = extractStopPercentages(bottom);
    const bottomAlphas = extractStopAlphas(bottom);
    expect(bottomPositions.length).toBeGreaterThanOrEqual(5);
    expect(bottomPositions[0]).toBe(0);
    expect(bottomPositions[bottomPositions.length - 1]).toBe(100);
    expect(bottomAlphas[bottomAlphas.length - 1]).toBe(0);

    const right = buildEdgeFadeGradient({ edge: "right", ground: "#F7F7F5", solid: 0.6, peak: 0.98 });
    expect(right.startsWith("linear-gradient(to left,")).toBe(true);
    const rightPositions = extractStopPercentages(right);
    for (let i = 1; i < rightPositions.length; i += 1) {
      expect(rightPositions[i]).toBeGreaterThan(rightPositions[i - 1]!);
    }
  });
});
