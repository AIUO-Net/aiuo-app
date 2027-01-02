import { describe, expect, it } from "vitest";

import { summarizeUsagePoints } from "@/lib/usage-analytics";

describe("summarizeUsagePoints", () => {
  it("aggregates totals, peak day, and cache hit rate accurately", () => {
    const res = summarizeUsagePoints([
      { date: "2027-01-01", inputTokens: 800, outputTokens: 200, cacheReadTokens: 200, totalTokens: 1200, turnCount: 3 },
      { date: "2027-01-02", inputTokens: 200, outputTokens: 500, cacheReadTokens: 800, totalTokens: 1500, turnCount: 5 },
    ]);
    expect(res.totalTokens).toBe(2700);
    expect(res.turnCount).toBe(8);
    expect(res.maxDayTokens).toBe(1500);
    expect(res.cacheHitPercent).toBe(50);
  });

  it("handles empty usage cleanly", () => {
    const res = summarizeUsagePoints([]);
    expect(res.totalTokens).toBe(0);
    expect(res.cacheHitPercent).toBe(0);
  });
});
