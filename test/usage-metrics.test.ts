import { describe, expect, it } from "vitest";

import { computeUsageMetrics, formatUsageSummaryText } from "@/lib/usage-metrics";

describe("usage metrics helpers", () => {
  it("computes output tokens/sec and cache hit percentage cleanly", () => {
    const res = computeUsageMetrics(
      { inputTokens: 1000, outputTokens: 250, cacheReadTokens: 3000, totalTokens: 4250 },
      5000,
    );
    expect(res.tokensPerSecond).toBe(50);
    expect(res.cacheHitPercent).toBe(75);
  });

  it("omits speed for sub-200ms durations and zero cache reads", () => {
    const res = computeUsageMetrics({ inputTokens: 100, outputTokens: 20, totalTokens: 120 }, 100);
    expect(res.tokensPerSecond).toBeNull();
    expect(res.cacheHitPercent).toBeNull();
  });

  it("formats readable plain-text usage summaries", () => {
    const text = formatUsageSummaryText({
      modelLabel: "claude-sonnet-4",
      usage: { inputTokens: 500, outputTokens: 120, cacheReadTokens: 500, totalTokens: 1120 },
      durationLabel: "2s",
      tokensPerSecond: 60,
      cacheHitPercent: 50,
      costLabel: "$0.012",
    });
    expect(text).toContain("Model: claude-sonnet-4");
    expect(text).toContain("Cache read: 500 tokens (50%)");
    expect(text).toContain("Speed: 60 tok/s");
    expect(text).toContain("Cost: $0.012");
  });
});
