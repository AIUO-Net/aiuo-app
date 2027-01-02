import * as Clipboard from "expo-clipboard";
import { useEffect, useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { t } from "@/i18n";
import { computeUsageMetrics, formatUsageSummaryText } from "@/lib/usage-metrics";
import type { RichMessage } from "@/machines/messages";
import { formatDuration } from "@/machines/tool-presentation";
import type { RacpResult } from "@/racp";
import { space, type, useTheme } from "@/theme";

import { AiuoLoadingStage } from "./AiuoLoader";
import { Button, HAIR, InsetGroup } from "./controls";
import { feel } from "./feel";
import { Sheet } from "./Sheet";
import { toast } from "./toast";

type SessionUsageCost = RacpResult<"session/usageCost">;

function formatUsd(amount: number): string {
  if (amount <= 0) return "$0.00";
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(3)}`;
}

function MetricRow({ label, value, bold, last }: { label: string; value: string; bold?: boolean; last?: boolean }) {
  const { c, dark } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        paddingHorizontal: space.l,
        paddingVertical: space.m,
        borderBottomWidth: last ? 0 : HAIR,
        borderBottomColor: dark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.055)",
      }}
    >
      <Text style={[bold ? type.row : type.note, { fontSize: bold ? 14.5 : 13.5, color: bold ? c.ink : c.ink2 }]}>{label}</Text>
      <Text style={[type.code, { color: c.ink, fontWeight: bold ? "600" : "400", fontVariant: ["tabular-nums"] }]}>{value}</Text>
    </View>
  );
}

/** Token usage & cost detail sheet opened when tapping an assistant turn's metadata line (1:1 with Desktop `TurnUsageCapsule`). */
export function UsageSheet({
  message,
  onClose,
  loadSessionCost,
}: {
  message: RichMessage | null;
  onClose(): void;
  loadSessionCost?: (() => Promise<SessionUsageCost>) | undefined;
}) {
  const { c } = useTheme();
  const [sessionCost, setSessionCost] = useState<SessionUsageCost | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!message || !loadSessionCost) {
      setSessionCost(null);
      return;
    }
    let alive = true;
    setLoading(true);
    void loadSessionCost()
      .then((res) => { if (alive) setSessionCost(res); })
      .catch(() => { if (alive) setSessionCost(null); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [loadSessionCost, message]);

  const usage = message?.usage;
  const duration = formatDuration(message?.responseDurationMs);
  const modelLabel = message?.responseModelId ?? message?.modelId ?? "";
  const sessionTotalUsd = sessionCost?.providers.reduce((sum, p) => sum + p.total, 0) ?? 0;
  const metrics = useMemo(() => computeUsageMetrics(usage, message?.responseDurationMs), [message?.responseDurationMs, usage]);

  const copySummary = () => {
    const text = formatUsageSummaryText({
      modelLabel,
      usage,
      durationLabel: duration,
      tokensPerSecond: metrics.tokensPerSecond,
      cacheHitPercent: metrics.cacheHitPercent,
      costLabel: usage?.costTotal ? formatUsd(usage.costTotal) : undefined,
    });
    if (!text) return;
    feel.select();
    void Clipboard.setStringAsync(text);
    toast(t("copied"));
  };

  return (
    <Sheet open={message !== null} docked centered title={t("usageDetailsTitle")} note={modelLabel || undefined} onClose={onClose}>
      <ScrollView style={{ maxHeight: 440 }} contentContainerStyle={{ paddingTop: space.xs, paddingBottom: space.m, gap: space.l }}>
        {usage ? (
          <InsetGroup>
            <MetricRow label={t("usageInput")} value={usage.inputTokens.toLocaleString()} />
            <MetricRow label={t("usageOutput")} value={usage.outputTokens.toLocaleString()} />
            {usage.cacheReadTokens ? (
              <MetricRow
                label={t("usageCacheRead")}
                value={
                  metrics.cacheHitPercent !== null
                    ? `${usage.cacheReadTokens.toLocaleString()} (${metrics.cacheHitPercent}%)`
                    : usage.cacheReadTokens.toLocaleString()
                }
              />
            ) : null}
            {usage.reasoningTokens ? <MetricRow label={t("usageReasoning")} value={usage.reasoningTokens.toLocaleString()} /> : null}
            <MetricRow
              bold
              label={t("usageTotal")}
              value={usage.totalTokens.toLocaleString()}
              last={!usage.costTotal && !duration && metrics.tokensPerSecond === null}
            />
            {usage.costTotal ? (
              <MetricRow
                bold
                label={t("usageCost")}
                value={formatUsd(usage.costTotal)}
                last={!duration && metrics.tokensPerSecond === null}
              />
            ) : null}
            {duration ? <MetricRow label={t("usageDuration")} value={duration} last={metrics.tokensPerSecond === null} /> : null}
            {metrics.tokensPerSecond !== null ? <MetricRow label={t("usageSpeed")} value={`${metrics.tokensPerSecond} tok/s`} last /> : null}
          </InsetGroup>
        ) : duration ? (
          <InsetGroup>
            <MetricRow label={t("usageDuration")} value={duration} last />
          </InsetGroup>
        ) : null}

        {loadSessionCost ? (
          <InsetGroup title={t("usageSessionCost")}>
            {loading && !sessionCost ? (
              <AiuoLoadingStage size={20} padding={space.m} />
            ) : sessionCost ? (
              <>
                <MetricRow
                  bold
                  label={t("usageTurnsRequests", { turns: sessionCost.turnCount, requests: sessionCost.requestCount })}
                  value={formatUsd(sessionTotalUsd)}
                  last={sessionCost.providers.length <= 1}
                />
                {sessionCost.providers.length > 1
                  ? sessionCost.providers.map((p, idx) => (
                    <MetricRow
                      key={p.providerId ?? idx}
                      label={p.providerId ?? t("customService")}
                      value={formatUsd(p.total)}
                      last={idx === sessionCost.providers.length - 1}
                    />
                  ))
                  : null}
              </>
            ) : null}
          </InsetGroup>
        ) : null}

        {usage || duration ? (
          <View style={{ paddingHorizontal: space.l }}>
            <Button compact icon="copy" label={t("copyUsageSummary")} onPress={copySummary} />
          </View>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}
