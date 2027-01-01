import * as Haptics from "expo-haptics";
import { useEffect, useState } from "react";
import { ScrollView, Text, View, useWindowDimensions } from "react-native";

import { has, t } from "@/i18n";
import { diffLines } from "@/lib/tools";
import type { LocalToolApproval, LocalToolDecision } from "@/models/types";
import { mono, radius, space, type, useTheme } from "@/theme";

import { Button } from "./controls";
import { Needed } from "./Signs";
import { toolRequest } from "./tool-copy";

/** Wait briefly before arming buttons so a panel appearing under a finger is never tapped by accident. */
const ARM_MS = 450;

function DiffPreview({ before, after }: { before: string; after: string }) {
  const { c } = useTheme();
  return (
    <View style={{ borderRadius: radius.m, borderCurve: "continuous", overflow: "hidden", backgroundColor: c.fill, paddingVertical: space.s }}>
      {diffLines(before, after).slice(0, 80).map(({ kind, text }, index) => (
        <View key={index} style={{ flexDirection: "row", paddingHorizontal: space.m, backgroundColor: kind === "removed" ? c.dangerWash : kind === "added" ? c.added : undefined }}>
          <Text accessibilityLabel={kind === "same" ? "" : t(kind)} style={[type.code, { width: 16, color: c.ink2 }]}>{kind === "removed" ? "−" : kind === "added" ? "+" : " "}</Text>
          <Text selectable style={[type.code, { flex: 1, color: kind === "same" ? c.ink2 : c.ink }]}>{text || " "}</Text>
        </View>
      ))}
    </View>
  );
}

/** Floating approval card for phone-local tools and MCP calls, matching the remote Decision panel. */
export function LocalDecision({ approval, onDecide }: { approval: LocalToolApproval; onDecide(decision: LocalToolDecision): void }) {
  const { c } = useTheme();
  const { height } = useWindowDimensions();
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    setArmed(false);
    const timer = setTimeout(() => setArmed(true), ARM_MS);
    return () => clearTimeout(timer);
  }, [approval.requestId]);

  const title = approval.serverName ? t("request_other", { name: approval.displayName }) : toolRequest(approval.toolName);
  const hasDiff = approval.before !== undefined && approval.after !== undefined;
  const entries = Object.entries(approval.args).filter(([key, val]) => {
    if (val === undefined || val === null) return false;
    if (hasDiff && ["content", "old_string", "new_string", "oldText", "newText"].includes(key)) return false;
    return true;
  });

  const decide = (decision: LocalToolDecision) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onDecide(decision);
  };

  return (
    <View style={{ flexShrink: 1, paddingVertical: space.l, gap: space.m }}>
      <View style={{ paddingHorizontal: space.l, gap: space.xs }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space.s + 2 }}>
          <View style={{ paddingTop: 2 }}><Needed size={19} /></View>
          <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[type.lead, { color: c.ink, flex: 1 }]}>{title}</Text>
          {approval.risk === "high" ? <Text style={[type.label, { color: c.danger, paddingTop: 3 }]}>{t("riskHigh")}</Text> : null}
        </View>
        {approval.reason ? <Text style={[type.note, { color: c.ink2 }]}>{approval.reason}</Text> : null}
      </View>

      <ScrollView style={{ maxHeight: height * 0.36, flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled">
        <View style={{ paddingHorizontal: space.l, paddingBottom: space.xs, gap: space.m }}>
          {entries.map(([key, value]) => {
            const labelKey = `arg_${key}`;
            const formatted = typeof value === "string" ? value : JSON.stringify(value, null, 2);
            return (
              <View key={key} style={{ gap: space.xs }}>
                {entries.length > 1 ? <Text style={[type.note, { color: c.ink2 }]}>{has(labelKey) ? t(labelKey) : key}</Text> : null}
                <Text selectable style={[type.code, { fontFamily: mono, color: c.ink, backgroundColor: c.fill, borderRadius: radius.m, paddingHorizontal: space.m, paddingVertical: space.m, overflow: "hidden" }]}>
                  {formatted.slice(0, 2000)}
                </Text>
              </View>
            );
          })}
          {hasDiff ? <DiffPreview before={approval.before!} after={approval.after!} /> : null}
        </View>
      </ScrollView>

      <View style={{ flexDirection: "row", gap: space.s, paddingHorizontal: space.l }}>
        <Button label={t("deny")} kind="secondary" disabled={!armed} onPress={() => decide("deny")} style={{ flex: 0.9 }} />
        <Button label={t("allowChat")} kind="secondary" disabled={!armed} onPress={() => decide("allow-chat")} style={{ flex: 1.15 }} />
        <Button label={t("allowOnce")} kind="primary" disabled={!armed} onPress={() => decide("allow-once")} style={{ flex: 1.2 }} />
      </View>
    </View>
  );
}
