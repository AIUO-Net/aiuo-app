export type TurnUsageInput = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  reasoningTokens?: number;
  totalTokens: number;
  costTotal?: number;
};

export type ComputedUsageMetrics = {
  tokensPerSecond: number | null;
  cacheHitPercent: number | null;
};

export function computeUsageMetrics(
  usage: TurnUsageInput | undefined,
  durationMs: number | undefined,
): ComputedUsageMetrics {
  if (!usage) return { tokensPerSecond: null, cacheHitPercent: null };
  const seconds = durationMs && durationMs >= 200 ? durationMs / 1000 : 0;
  const tokensPerSecond = seconds > 0 && usage.outputTokens > 0
    ? Math.round((usage.outputTokens / seconds) * 10) / 10
    : null;
  const cacheRead = usage.cacheReadTokens ?? 0;
  const denom = usage.inputTokens + cacheRead;
  const cacheHitPercent = cacheRead > 0 && denom > 0 ? Math.round((cacheRead / denom) * 100) : null;
  return { tokensPerSecond, cacheHitPercent };
}

export function formatUsageSummaryText(params: {
  modelLabel?: string;
  usage?: TurnUsageInput;
  durationLabel?: string;
  tokensPerSecond?: number | null;
  cacheHitPercent?: number | null;
  costLabel?: string;
}): string {
  const lines: string[] = [];
  if (params.modelLabel) lines.push(`Model: ${params.modelLabel}`);
  if (params.usage) {
    lines.push(`Input: ${params.usage.inputTokens.toLocaleString()} tokens`);
    lines.push(`Output: ${params.usage.outputTokens.toLocaleString()} tokens`);
    if (params.usage.cacheReadTokens) {
      const pct = params.cacheHitPercent !== null && params.cacheHitPercent !== undefined ? ` (${params.cacheHitPercent}%)` : "";
      lines.push(`Cache read: ${params.usage.cacheReadTokens.toLocaleString()} tokens${pct}`);
    }
    if (params.usage.reasoningTokens) {
      lines.push(`Reasoning: ${params.usage.reasoningTokens.toLocaleString()} tokens`);
    }
    lines.push(`Total: ${params.usage.totalTokens.toLocaleString()} tokens`);
  }
  if (params.costLabel) lines.push(`Cost: ${params.costLabel}`);
  if (params.durationLabel) lines.push(`Duration: ${params.durationLabel}`);
  if (params.tokensPerSecond) lines.push(`Speed: ${params.tokensPerSecond} tok/s`);
  return lines.join("\n");
}
