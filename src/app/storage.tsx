import * as Clipboard from "expo-clipboard";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, Share, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { t } from "@/i18n";
import { useStore } from "@/lib/use-store";
import { formatBytes } from "@/machines/tool-presentation";
import {
  clearLocalWorkspace,
  clearOfflineRemoteCache,
  ensureModelsDevCatalog,
  exportAllLocalBackup,
  importLocalBackup,
  inspectLocalBackup,
  localStorageStats,
  localUsageHistory,
  modelsDevStatus,
  pruneLocalToolResults,
  refreshModelsDevCatalog,
} from "@/models/registry";
import type { BackupImportPreview, ParsedBackup } from "@/models/export";
import type { DailyUsageBucket, StorageStats } from "@/models/types";
import { space, type, useTheme } from "@/theme";
import { Button, HAIR, InsetGroup, Row, RowAction } from "@/ui/controls";
import { feel } from "@/ui/feel";
import { pickDraftAttachment } from "@/ui/QueueBar";
import { Bar, Screen, column, underBars, useBarInset } from "@/ui/Screen";
import { Confirm, Sheet } from "@/ui/Sheet";
import { toast } from "@/ui/toast";
import { UsageAnalyticsCard } from "@/ui/UsageAnalyticsCard";

const showSize = (bytes: number): string => (bytes <= 0 ? "0 B" : formatBytes(bytes));

export default function StorageScreen() {
  const { c, dark } = useTheme();
  const router = useRouter();
  const top = useBarInset();
  const insets = useSafeAreaInsets();
  const [stats, setStats] = useState<StorageStats>(() => localStorageStats());
  const [usageRange, setUsageRange] = useState<"7d" | "30d">("7d");
  const [usagePoints, setUsagePoints] = useState<DailyUsageBucket[]>(() => localUsageHistory(7));
  const [pendingImport, setPendingImport] = useState<{ backup: ParsedBackup; preview: BackupImportPreview } | null>(null);
  const catalog = useStore(modelsDevStatus);
  useEffect(() => { ensureModelsDevCatalog(); }, []);
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const [confirm, setConfirm] = useState<"prune" | "workspace" | "cache" | null>(null);
  const cardBorder = dark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.055)";

  const syncModelsDev = async () => {
    setSyncingCatalog(true);
    try {
      const res = await refreshModelsDevCatalog();
      toast(t("modelsDevSyncedToast", { count: res.modelCount }));
    } catch {
      toast(t("err_NETWORK"));
    } finally {
      setSyncingCatalog(false);
    }
  };

  const refresh = useCallback(() => {
    setStats(localStorageStats());
    setUsagePoints(localUsageHistory(usageRange === "30d" ? 30 : 7));
  }, [usageRange]);

  useFocusEffect(refresh);
  useEffect(() => { setUsagePoints(localUsageHistory(usageRange === "30d" ? 30 : 7)); }, [usageRange]);

  const stageImportRaw = (raw: string) => {
    const inspected = inspectLocalBackup(raw);
    if ("error" in inspected) {
      toast(t("importBackupInvalid"));
      return;
    }
    if (inspected.preview.newChats === 0 && inspected.preview.workspaceFiles === 0) {
      toast(t("importBackupEmpty"));
      return;
    }
    setPendingImport(inspected);
  };

  const importFromFile = async () => {
    const picked = await pickDraftAttachment("file");
    if (!picked) return;
    if (!picked.textContent) {
      toast(t("importBackupInvalid"));
      return;
    }
    stageImportRaw(picked.textContent);
  };

  const importFromClipboard = async () => {
    const text = await Clipboard.getStringAsync();
    if (!text.trim()) {
      toast(t("importBackupInvalid"));
      return;
    }
    stageImportRaw(text);
  };

  const confirmImport = () => {
    if (!pendingImport) return;
    feel.success();
    const res = importLocalBackup(pendingImport.backup);
    setPendingImport(null);
    refresh();
    toast(t("importBackupSuccess", { chats: res.newChats, files: res.workspaceFiles }));
  };

  const totalBytes = stats.messageBytes + stats.toolMetaBytes + stats.workspaceBytes + stats.remoteCacheBytes;
  const segments = [
    { key: "chats", bytes: stats.messageBytes, color: c.ink },
    { key: "tools", bytes: stats.toolMetaBytes, color: c.ink2 },
    { key: "workspace", bytes: stats.workspaceBytes, color: c.ink3 },
    { key: "cache", bytes: stats.remoteCacheBytes, color: c.signal },
  ].filter((seg) => seg.bytes > 0);
  const dot = (color: string) => <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: color }} />;
  const sizeBadge = (bytes: number, color: string) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      {dot(color)}
      <Text style={[type.note, { color: c.ink2, fontVariant: ["tabular-nums"] }]}>{showSize(bytes)}</Text>
    </View>
  );

  const shareBackup = async () => {
    const json = exportAllLocalBackup();
    try {
      await Share.share({ message: json, title: t("exportBackupTitle") });
    } catch {
      await Clipboard.setStringAsync(json);
      toast(t("copied"));
    }
  };

  const copyBackup = async () => {
    await Clipboard.setStringAsync(exportAllLocalBackup());
    toast(t("storageBackupCopied"));
  };

  return (
    <Screen bar={<Bar title={t("localStorage")} />}>
      <ScrollView
        {...underBars(top, insets.bottom)}
        contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: insets.bottom + space.xxl, gap: space.xl }]}
      >
        <View
          style={{
            marginHorizontal: space.l,
            padding: space.l,
            borderRadius: 18,
            borderCurve: "continuous",
            backgroundColor: dark ? c.fill : c.rail,
            borderWidth: HAIR,
            borderColor: cardBorder,
            gap: space.s,
          }}
        >
          <View style={{ gap: 2 }}>
            <Text style={[type.caption, { color: c.ink3 }]}>{t("storageTotal")}</Text>
            <Text style={[type.hero, { color: c.ink, fontVariant: ["tabular-nums"] }]}>{showSize(totalBytes)}</Text>
            <Text style={[type.note, { color: c.ink2 }]}>
              {t("storageSummary", { chats: stats.chats + stats.archivedChats, messages: stats.messages })}
            </Text>
          </View>
          <View
            style={{
              height: 7,
              borderRadius: 3.5,
              backgroundColor: dark ? c.plate : c.pressed,
              overflow: "hidden",
              flexDirection: "row",
              gap: segments.length > 1 ? 2 : 0,
              marginTop: 4,
            }}
          >
            {segments.map((seg) => (
              <View
                key={seg.key}
                style={{
                  flex: Math.max(seg.bytes, totalBytes * 0.04),
                  height: "100%",
                  backgroundColor: seg.color,
                  borderRadius: 3.5,
                }}
              />
            ))}
          </View>
        </View>

        <UsageAnalyticsCard points={usagePoints} range={usageRange} onRangeChange={setUsageRange} />

        <InsetGroup title={t("storageBreakdown")}>
          <Row
            icon="phone"
            title={t("storageChats")}
            note={t("storageChatsNote", { active: stats.chats, archived: stats.archivedChats })}
            right={sizeBadge(stats.messageBytes, c.ink)}
          />
          <Row
            icon="tool"
            title={t("storageToolPayloads")}
            note={t("storageToolPayloadsNote")}
            right={sizeBadge(stats.toolMetaBytes, c.ink2)}
          />
          <Row
            icon="folder"
            more
            title={t("localWorkspace")}
            note={t("chipFiles", { count: stats.workspaceFiles })}
            right={sizeBadge(stats.workspaceBytes, c.ink3)}
            onPress={() => router.push("/workspace")}
          />
          <Row
            icon="clock"
            title={t("storageRemoteCache")}
            note={t("storageRemoteCacheNote", { count: stats.remoteCacheSessions })}
            right={sizeBadge(stats.remoteCacheBytes, c.signal)}
          />
          <Row
            icon="sparkles"
            last
            title={t("modelsDevCatalog")}
            note={t("modelsDevStatus", { source: catalog.source === "models.dev" ? "models.dev" : t("builtinLabel"), count: catalog.modelCount })}
            right={<RowAction busy={syncingCatalog} label={syncingCatalog ? t("testing") : t("modelsDevRefresh")} />}
            onPress={syncingCatalog ? undefined : () => void syncModelsDev()}
          />
        </InsetGroup>

        <InsetGroup title={t("storageExport")}>
          <Row icon="download" title={t("exportAllShare")} note={t("exportAllNote")} onPress={() => void shareBackup()} />
          <Row icon="copy" title={t("exportAllCopy")} onPress={() => void copyBackup()} />
          <Row icon="folderPlus" title={t("importBackupFile")} note={t("importBackupFileNote")} onPress={() => void importFromFile()} />
          <Row icon="paste" last title={t("importBackupClipboard")} onPress={() => void importFromClipboard()} />
        </InsetGroup>

        <InsetGroup title={t("storageCleanup")}>
          <Row
            icon="compact"
            title={t("pruneToolOutputs")}
            note={t("pruneToolOutputsNote")}
            onPress={() => setConfirm("prune")}
          />
          <Row
            icon="remove"
            title={t("clearRemoteCache")}
            note={t("storageRemoteCacheNote", { count: stats.remoteCacheSessions })}
            onPress={() => setConfirm("cache")}
          />
          <Row
            icon="remove"
            danger
            last
            title={t("clearWorkspace")}
            note={t("clearWorkspaceNote")}
            onPress={() => setConfirm("workspace")}
          />
        </InsetGroup>
      </ScrollView>

      <Confirm
        open={confirm === "prune"}
        title={t("pruneToolOutputs")}
        text={t("pruneToolOutputsConfirm")}
        action={t("pruneAction")}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          const count = pruneLocalToolResults();
          refresh();
          toast(t("prunedToast", { count }));
        }}
      />
      <Confirm
        open={confirm === "cache"}
        title={t("clearRemoteCache")}
        text={t("clearRemoteCacheConfirm")}
        action={t("clear")}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          clearOfflineRemoteCache();
          refresh();
          toast(t("cacheClearedToast"));
        }}
      />
      <Confirm
        open={confirm === "workspace"}
        title={t("clearWorkspace")}
        text={t("clearWorkspaceConfirm")}
        action={t("deleteIt")}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          clearLocalWorkspace();
          refresh();
          toast(t("deletedToast"));
        }}
      />
      <Sheet open={pendingImport !== null} docked centered title={t("importBackupTitle")} onClose={() => setPendingImport(null)}>
        {pendingImport ? (
          <View style={{ paddingTop: space.xs, gap: space.l }}>
            <InsetGroup>
              <Row title={t("importBackupNewChats")} right={<Text style={[type.code, { color: c.ink, fontVariant: ["tabular-nums"] }]}>{pendingImport.preview.newChats}</Text>} />
              <Row title={t("importBackupMessages")} right={<Text style={[type.code, { color: c.ink, fontVariant: ["tabular-nums"] }]}>{pendingImport.preview.newMessages}</Text>} />
              <Row title={t("importBackupWorkspace")} last={pendingImport.preview.skippedChats === 0} right={<Text style={[type.code, { color: c.ink, fontVariant: ["tabular-nums"] }]}>{pendingImport.preview.workspaceFiles}</Text>} />
              {pendingImport.preview.skippedChats > 0 ? (
                <Row last title={t("importBackupSkippedChats")} right={<Text style={[type.code, { color: c.ink3, fontVariant: ["tabular-nums"] }]}>{pendingImport.preview.skippedChats}</Text>} />
              ) : null}
            </InsetGroup>
            <View style={{ flexDirection: "row", gap: 10, paddingHorizontal: space.l }}>
              <Button compact label={t("cancel")} onPress={() => setPendingImport(null)} style={{ flex: 1 }} />
              <Button compact kind="primary" icon="restore" label={t("importBackupConfirm")} onPress={confirmImport} style={{ flex: 1.4 }} />
            </View>
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}
