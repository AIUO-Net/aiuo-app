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
  localStorageStats,
  modelsDevStatus,
  pruneLocalToolResults,
  refreshModelsDevCatalog,
} from "@/models/registry";
import type { StorageStats } from "@/models/types";
import { radius, space, type, useTheme } from "@/theme";
import { Group, Row } from "@/ui/controls";
import { Bar, Screen, column, underBars, useBarInset } from "@/ui/Screen";
import { Confirm } from "@/ui/Sheet";
import { toast } from "@/ui/toast";

const showSize = (bytes: number): string => (bytes <= 0 ? "0 B" : formatBytes(bytes));

export default function StorageScreen() {
  const { c } = useTheme();
  const router = useRouter();
  const top = useBarInset();
  const insets = useSafeAreaInsets();
  const [stats, setStats] = useState<StorageStats>(() => localStorageStats());
  const catalog = useStore(modelsDevStatus);
  useEffect(() => { ensureModelsDevCatalog(); }, []);
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const [confirm, setConfirm] = useState<"prune" | "workspace" | "cache" | null>(null);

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
  }, []);

  useFocusEffect(refresh);

  const totalBytes = stats.messageBytes + stats.toolMetaBytes + stats.workspaceBytes + stats.remoteCacheBytes;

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
        contentContainerStyle={[column, { paddingTop: top + space.s, paddingBottom: insets.bottom + space.xxl, gap: space.xxl }]}
      >
        <View style={{ marginHorizontal: space.xl, padding: space.l, borderRadius: radius.l, backgroundColor: c.fill, gap: space.xs }}>
          <Text style={[type.note, { color: c.ink2 }]}>{t("storageTotal")}</Text>
          <Text style={[type.hero, { color: c.ink }]}>{showSize(totalBytes)}</Text>
          <Text style={[type.note, { color: c.ink2 }]}>
            {t("storageSummary", { chats: stats.chats + stats.archivedChats, messages: stats.messages })}
          </Text>
        </View>

        <Group title={t("storageBreakdown")}>
          <Row
            icon="phone"
            title={t("storageChats")}
            note={t("storageChatsNote", { active: stats.chats, archived: stats.archivedChats })}
            right={<Text style={[type.note, { color: c.ink2 }]}>{showSize(stats.messageBytes)}</Text>}
          />
          <Row
            icon="tool"
            title={t("storageToolPayloads")}
            note={t("storageToolPayloadsNote")}
            right={<Text style={[type.note, { color: c.ink2 }]}>{showSize(stats.toolMetaBytes)}</Text>}
          />
          <Row
            icon="folder"
            more
            title={t("localWorkspace")}
            note={t("chipFiles", { count: stats.workspaceFiles })}
            right={<Text style={[type.note, { color: c.ink2 }]}>{showSize(stats.workspaceBytes)}</Text>}
            onPress={() => router.push("/workspace")}
          />
          <Row
            icon="clock"
            title={t("storageRemoteCache")}
            note={t("storageRemoteCacheNote", { count: stats.remoteCacheSessions })}
            right={<Text style={[type.note, { color: c.ink2 }]}>{showSize(stats.remoteCacheBytes)}</Text>}
          />
          <Row
            icon="sparkles"
            last
            title={t("modelsDevCatalog")}
            note={t("modelsDevStatus", { source: catalog.source === "models.dev" ? "models.dev" : t("builtinLabel"), count: catalog.modelCount })}
            right={<Text style={[type.label, { color: c.ink }]}>{syncingCatalog ? t("testing") : t("modelsDevRefresh")}</Text>}
            onPress={syncingCatalog ? undefined : () => void syncModelsDev()}
          />
        </Group>

        <Group title={t("storageExport")}>
          <Row icon="download" title={t("exportAllShare")} note={t("exportAllNote")} onPress={() => void shareBackup()} />
          <Row icon="copy" last title={t("exportAllCopy")} onPress={() => void copyBackup()} />
        </Group>

        <Group title={t("storageCleanup")}>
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
        </Group>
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
    </Screen>
  );
}
