import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { t } from "@/i18n";
import { summarizeUsagePoints, type UsageHistoryPoint } from "@/lib/usage-analytics";
import { formatTokenCount } from "@/models/models-dev";
import { space, type, useTheme } from "@/theme";

import { HAIR, InsetGroup } from "./controls";
import { feel } from "./feel";

export { summarizeUsagePoints, type UsageHistoryPoint };

function shortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length === 3) return `${Number(parts[1])}/${Number(parts[2])}`;
  return isoDate.slice(-5);
}

/**
 * Clean, interactive token usage & activity trend card used in both
 * local Storage & Backup and remote Machine Console.
 */
export function UsageAnalyticsCard({
  points,
  range,
  onRangeChange,
  loading,
}: {
  points: readonly UsageHistoryPoint[];
  range?: "7d" | "30d";
  onRangeChange?(next: "7d" | "30d"): void;
  loading?: boolean;
}) {
  const { c, dark } = useTheme();
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const summary = useMemo(() => summarizeUsagePoints(points), [points]);
  const divider = dark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.055)";
  const activePoint = selectedIndex !== null && points[selectedIndex] ? points[selectedIndex]! : null;

  const rangeToggle = range && onRangeChange ? (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      {(["7d", "30d"] as const).map((opt) => {
        const active = range === opt;
        return (
          <Pressable
            key={opt}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => {
              if (!active) {
                feel.select();
                setSelectedIndex(null);
                onRangeChange(opt);
              }
            }}
            style={{
              height: 26,
              paddingHorizontal: 10,
              borderRadius: 13,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: active ? c.ink : c.fill,
            }}
          >
            <Text style={[type.caption, { fontSize: 11.5, fontWeight: "600", color: active ? c.onInk : c.ink2, includeFontPadding: false }]}>
              {t(opt === "7d" ? "usageRange7d" : "usageRange30d")}
            </Text>
          </Pressable>
        );
      })}
    </View>
  ) : undefined;

  return (
    <InsetGroup title={t("usageAnalyticsTitle")} action={rangeToggle}>
      <View style={{ padding: space.l, gap: space.m }}>
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: space.m }}>
          <View style={{ gap: 2 }}>
            <Text style={[type.caption, { color: c.ink3 }]}>{t("usageTotal")}</Text>
            <Text style={[type.title, { color: c.ink, fontVariant: ["tabular-nums"] }]}>
              {formatTokenCount(summary.totalTokens)}
            </Text>
          </View>
          <View style={{ flexDirection: "row", gap: space.l }}>
            <View style={{ alignItems: "flex-end", gap: 2 }}>
              <Text style={[type.caption, { color: c.ink3 }]}>{t("usageTurns")}</Text>
              <Text style={[type.row, { color: c.ink, fontWeight: "600", fontVariant: ["tabular-nums"] }]}>
                {summary.turnCount.toLocaleString()}
              </Text>
            </View>
            {summary.cacheReadTokens > 0 ? (
              <View style={{ alignItems: "flex-end", gap: 2 }}>
                <Text style={[type.caption, { color: c.ink3 }]}>{t("usageCacheHit")}</Text>
                <Text style={[type.row, { color: c.ink, fontWeight: "600", fontVariant: ["tabular-nums"] }]}>
                  {`${summary.cacheHitPercent}%`}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {loading && !points.length ? (
          <View style={{ height: 84, justifyContent: "center", alignItems: "center" }}>
            <Text style={[type.note, { color: c.ink3 }]}>{t("loading")}</Text>
          </View>
        ) : summary.totalTokens === 0 ? (
          <View style={{ height: 56, justifyContent: "center", alignItems: "center", borderTopWidth: HAIR, borderTopColor: divider }}>
            <Text style={[type.note, { color: c.ink3 }]}>{t("usageNoHistory")}</Text>
          </View>
        ) : (
          <View style={{ gap: space.s }}>
            <View style={{ height: 88, flexDirection: "row", alignItems: "flex-end", gap: points.length > 14 ? 3 : 6, paddingTop: space.xs }}>
              {points.map((point, index) => {
                const ratio = summary.maxDayTokens > 0 ? point.totalTokens / summary.maxDayTokens : 0;
                const heightPct = point.totalTokens > 0 ? Math.max(8, Math.round(ratio * 100)) : 4;
                const picked = selectedIndex === index;
                return (
                  <Pressable
                    key={point.date}
                    accessibilityRole="button"
                    accessibilityLabel={`${shortDate(point.date)} ${formatTokenCount(point.totalTokens)}`}
                    onPress={() => {
                      feel.select();
                      setSelectedIndex((cur) => (cur === index ? null : index));
                    }}
                    style={{ flex: 1, height: "100%", justifyContent: "flex-end", alignItems: "center" }}
                  >
                    <View
                      style={{
                        width: "100%",
                        maxWidth: points.length > 14 ? 10 : 28,
                        height: `${heightPct}%`,
                        borderRadius: points.length > 14 ? 3 : 5,
                        borderCurve: "continuous",
                        backgroundColor: point.totalTokens === 0
                          ? (dark ? c.plate : c.pressed)
                          : picked
                            ? c.signal
                            : selectedIndex !== null
                              ? c.ink3
                              : c.ink,
                      }}
                    />
                  </Pressable>
                );
              })}
            </View>

            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingTop: 2, borderTopWidth: HAIR, borderTopColor: divider }}>
              {activePoint ? (
                <>
                  <Text style={[type.caption, { color: c.ink, fontWeight: "600", fontVariant: ["tabular-nums"] }]}>
                    {shortDate(activePoint.date)}
                  </Text>
                  <Text style={[type.caption, { color: c.ink2, fontWeight: "400", fontVariant: ["tabular-nums"] }]}>
                    {`${formatTokenCount(activePoint.totalTokens)} · ${activePoint.turnCount} ${t("usageTurns")}`}
                  </Text>
                </>
              ) : (
                <>
                  <Text style={[type.caption, { color: c.ink3, fontWeight: "400", fontVariant: ["tabular-nums"] }]}>
                    {points[0] ? shortDate(points[0].date) : ""}
                  </Text>
                  <Text style={[type.caption, { color: c.ink3, fontWeight: "400", fontVariant: ["tabular-nums"] }]}>
                    {points.at(-1) ? shortDate(points.at(-1)!.date) : ""}
                  </Text>
                </>
              )}
            </View>
          </View>
        )}
      </View>
    </InsetGroup>
  );
}
