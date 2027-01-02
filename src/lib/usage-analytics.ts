export type UsageHistoryPoint = {
  date: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
  turnCount: number;
};

export function summarizeUsagePoints(points: readonly UsageHistoryPoint[]) {
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let totalTokens = 0;
  let turnCount = 0;
  let maxDayTokens = 0;
  for (const p of points) {
    inputTokens += p.inputTokens;
    outputTokens += p.outputTokens;
    cacheReadTokens += p.cacheReadTokens;
    totalTokens += p.totalTokens;
    turnCount += p.turnCount;
    if (p.totalTokens > maxDayTokens) maxDayTokens = p.totalTokens;
  }
  const cacheDenominator = inputTokens + cacheReadTokens;
  const cacheHitPercent = cacheDenominator > 0 ? Math.round((cacheReadTokens / cacheDenominator) * 100) : 0;
  return { inputTokens, outputTokens, cacheReadTokens, totalTokens, turnCount, maxDayTokens, cacheHitPercent };
}
