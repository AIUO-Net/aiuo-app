import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";

import { t } from "@/i18n";
import type { RichMessage } from "@/machines/messages";
import { formatDuration } from "@/machines/tool-presentation";
import type { RacpResult } from "@/racp";
import { mono, radius, space, type, useTheme } from "@/theme";

import { HAIR } from "./controls";
import { Sheet } from "./Sheet";

type SessionUsageCost = RacpResult<"session/usageCost">;

function formatUsd(amount: number): string {
  if (amount <= 0) return "$0.00";
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(3)}`;
}

function MetricRow({ label, value, last }: { label: string; value: string; last?: boolean }) {
  const { c } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        paddingVertical: space.s + 2,
        borderBottomWidth: last ? 0 : HAIR,
        borderBottomColor: c.line,
      }}
    >
      <Text style={[type.note, { color: c.ink2 }]}>{label}</Text>
      <Text style={{ fontFamily: mono, fontSize: 13, color: c.ink, fontVariant: ["tabular-nums"] }}>{value}</Text>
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

  return (
    <Sheet open={message !== null} title={t("usageDetailsTitle")} note={modelLabel || undefined} onClose={onClose}>
      <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: space.l, gap: space.l }}>
        {usage ? (
          <View style={{ backgroundColor: c.fill, borderRadius: radius.m, paddingHorizontal: space.m + 2 }}>
            <MetricRow label={t("usageInput")} value={usage.inputTokens.toLocaleString()} />
            <MetricRow label={t("usageOutput")} value={usage.outputTokens.toLocaleString()} />
            {usage.cacheReadTokens ? <MetricRow label={t("usageCacheRead")} value={usage.cacheReadTokens.toLocaleString()} /> : null}
            {usage.reasoningTokens ? <MetricRow label={t("usageReasoning")} value={usage.reasoningTokens.toLocaleString()} /> : null}
            <MetricRow label={t("usageTotal")} value={usage.totalTokens.toLocaleString()} last={!usage.costTotal && !duration} />
            {usage.costTotal ? <MetricRow label={t("usageCost")} value={formatUsd(usage.costTotal)} last={!duration} /> : null}
            {duration ? <MetricRow label={t("usageDuration")} value={duration} last /> : null}
          </View>
        ) : duration ? (
          <View style={{ backgroundColor: c.fill, borderRadius: radius.m, paddingHorizontal: space.m + 2 }}>
            <MetricRow label={t("usageDuration")} value={duration} last />
          </View>
        ) : null}

        {loadSessionCost ? (
          <View style={{ gap: space.xs }}>
            <Text style={[type.label, { color: c.ink2 }]}>{t("usageSessionCost")}</Text>
            {loading && !sessionCost ? (
              <ActivityIndicator color={c.ink3} style={{ padding: space.m }} />
            ) : sessionCost ? (
              <View style={{ backgroundColor: c.fill, borderRadius: radius.m, paddingHorizontal: space.m + 2 }}>
                <MetricRow
                  label={t("usageTurnsRequests", { turns: sessionCost.turnCount, requests: sessionCost.requestCount })}
                  value={formatUsd(sessionTotalUsd)}
                  last
                />
              </View>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}
