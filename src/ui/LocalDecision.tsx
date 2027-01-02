import { feel } from "./feel";
import { useEffect, useState } from "react";
import { ScrollView, Text, View, useWindowDimensions } from "react-native";

import { has, t } from "@/i18n";
import { diffLines } from "@/lib/tools";
import type { LocalToolApproval, LocalToolDecision } from "@/models/types";
import { mono, space, type, useTheme } from "@/theme";

import { Button, HAIR, Tag } from "./controls";
import { CopyButton } from "./Markdown";
import { Needed } from "./Signs";
import { toolRequest } from "./tool-copy";

/** Wait briefly before arming buttons so a panel appearing under a finger is never tapped by accident. */
const ARM_MS = 450;

function DiffPreview({ before, after }: { before: string; after: string }) {
  const { c, dark } = useTheme();
  const cardBorder = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const lines = diffLines(before, after).slice(0, 80);
  const added = lines.filter(({ kind }) => kind === "added").length;
  const removed = lines.filter(({ kind }) => kind === "removed").length;
  return (
    <View style={{ borderRadius: 14, borderCurve: "continuous", overflow: "hidden", backgroundColor: c.fill, borderWidth: HAIR, borderColor: cardBorder }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: 14, height: 32, borderBottomWidth: HAIR, borderBottomColor: cardBorder }}>
        <Text style={[type.count, { color: "#1B7F3A", fontFamily: mono, fontWeight: "600", fontVariant: ["tabular-nums"] }]}>{`+${added}`}</Text>
        <Text style={[type.count, { color: c.danger, fontFamily: mono, fontWeight: "600", fontVariant: ["tabular-nums"] }]}>{`−${removed}`}</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} nestedScrollEnabled>
        <View style={{ paddingVertical: space.xs + 2, minWidth: "100%" }}>
          {lines.map(({ kind, text }, index) => (
            <View key={index} style={{ flexDirection: "row", paddingRight: 14, paddingVertical: 1, backgroundColor: kind === "removed" ? c.dangerWash : kind === "added" ? c.added : undefined }}>
              <View style={{ width: 3, backgroundColor: kind === "removed" ? c.danger : kind === "added" ? "#1B7F3A" : "transparent", opacity: kind === "same" ? 0 : 0.75 }} />
              <Text accessibilityLabel={kind === "same" ? "" : t(kind)} style={[type.codeSmall, { width: 20, textAlign: "center", color: kind === "removed" ? c.danger : kind === "added" ? "#1B7F3A" : c.ink3 }]}>{kind === "removed" ? "−" : kind === "added" ? "+" : " "}</Text>
              <Text selectable style={[type.codeSmall, { fontFamily: mono, lineHeight: 19, color: kind === "same" ? c.ink2 : c.ink }]}>{text || " "}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

/** Floating approval card for phone-local tools and MCP calls, matching the remote Decision panel. */
export function LocalDecision({ approval, onDecide }: { approval: LocalToolApproval; onDecide(decision: LocalToolDecision): void }) {
  const { c, dark } = useTheme();
  const { height } = useWindowDimensions();
  const [armed, setArmed] = useState(false);
  const cardBorder = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";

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
    feel.tap();
    onDecide(decision);
  };

  return (
    <View style={{ flexShrink: 1, paddingVertical: space.l, gap: space.m }}>
      <View style={{ paddingHorizontal: space.l, gap: space.xs }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space.s + 2 }}>
          <View style={{ paddingTop: 2 }}><Needed size={19} /></View>
          <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[type.lead, { color: c.ink, flex: 1 }]}>{title}</Text>
          {approval.risk === "high" ? <View style={{ paddingTop: 3 }}><Tag tone="danger" label={t("riskHigh")} /></View> : null}
        </View>
        {approval.reason ? (
          <View style={{ paddingLeft: 19 + space.s + 2 }}>
            <Text style={[type.note, { color: c.ink2 }]}>{approval.reason}</Text>
          </View>
        ) : null}
      </View>

      <ScrollView style={{ maxHeight: height * 0.36, flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled">
        <View style={{ paddingHorizontal: space.l, paddingBottom: space.xs, gap: space.m }}>
          {entries.map(([key, value]) => {
            const labelKey = `arg_${key}`;
            const formatted = typeof value === "string" ? value : JSON.stringify(value, null, 2);
            return (
              <View key={key} style={{ borderRadius: 14, borderCurve: "continuous", backgroundColor: c.fill, borderWidth: HAIR, borderColor: approval.risk === "high" ? c.danger : cardBorder, overflow: "hidden" }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 14, paddingRight: 6, height: 32, borderBottomWidth: HAIR, borderBottomColor: cardBorder }}>
                  <Text style={[type.micro, { color: c.ink3, fontWeight: "500" }]}>{has(labelKey) ? t(labelKey) : key}</Text>
                  <CopyButton text={formatted} size={13} box={28} />
                </View>
                <View style={{ paddingHorizontal: 14, paddingVertical: 12 }}>
                  <Text selectable style={[type.codeSmall, { fontFamily: mono, lineHeight: 19, color: c.ink }]}>
                    {formatted.slice(0, 2000)}
                  </Text>
                </View>
              </View>
            );
          })}
          {hasDiff ? <DiffPreview before={approval.before!} after={approval.after!} /> : null}
        </View>
      </ScrollView>

      <View style={{ flexDirection: "row", gap: space.s, paddingHorizontal: space.l }}>
        <Button compact label={t("deny")} kind="secondary" disabled={!armed} onPress={() => decide("deny")} style={{ flex: 0.9 }} />
        <Button compact label={t("allowChat")} kind="secondary" disabled={!armed} onPress={() => decide("allow-chat")} style={{ flex: 1.15 }} />
        <Button compact label={t("allowOnce")} kind="primary" disabled={!armed} onPress={() => decide("allow-once")} style={{ flex: 1.15 }} />
      </View>
    </View>
  );
}
