import { feel } from "@/ui/feel";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Line } from "react-native-svg";

import { errorText, joinLabel, t } from "@/i18n";
import { when } from "@/lib/time";
import { useStore } from "@/lib/use-store";
import {
  clearLastRemoteModel,
  fetchRemoteModels,
  findModelOption,
  notifyRemoteModelsChanged,
  remoteModelsVersion,
} from "@/machines/catalog-data";
import type { ModelRef } from "@/models/types";
import type { MachineLink } from "@/machines/link";
import { readEndpoint, showEndpoint } from "@/machines/pairing";
import { links, machines, moveMachine, prioritizeMachineEndpoint, removeMachine, removeMachineEndpoint, updateMachine } from "@/machines/registry";
import { errorCode } from "@/machines/remote-conversation";
import { needsUser, type LinkStatus, type Machine } from "@/machines/types";
import { deviceAccessLevel, type LanModelOption } from "@/racp";
import { mono, space, type, useTheme } from "@/theme";
import { Button, Empty, Field, Group, HAIR, IconButton, Row, RowAction, Segmented, Tag, Toggle } from "@/ui/controls";
import { CapabilitiesTab } from "@/ui/desktop/CapabilitiesTab";
import { ProjectsTab } from "@/ui/desktop/ProjectsTab";
import { SystemTab } from "@/ui/desktop/SystemTab";
import { TasksTab } from "@/ui/desktop/TasksTab";
import { Icon, type IconName } from "@/ui/Icon";
import { ModelSheet } from "@/ui/ModelSheet";
import { ScalePressable, SoftEnter } from "@/ui/motion";
import { STATUS_COPY, troubleText } from "@/ui/Places";
import { RenameSheet } from "@/ui/RenameSheet";
import { Bar, Screen, column, underBars, useBarInset, useLeave } from "@/ui/Screen";
import { Confirm, Sheet } from "@/ui/Sheet";
import { toast } from "@/ui/toast";

const LEVELS = ["view", "operate", "approve", "full"] as const;
const PERM_MODES = ["ask", "accept-edits", "auto"] as const;
type TabId = "overview" | "projects" | "tasks" | "capabilities" | "system";
const TAB_BAR_H = 44;

function Addresses({
  endpoints,
  online,
  onAdd,
  onSelect,
  onRemove,
}: {
  endpoints: readonly string[];
  online: boolean;
  onAdd(endpoint: string): void;
  onSelect(endpoint: string): void;
  onRemove(endpoint: string): void;
}) {
  const { c } = useTheme();
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState(false);

  const add = () => {
    const endpoint = readEndpoint(text);
    if (!endpoint) {
      setWrong(true);
      return;
    }
    feel.select();
    setText("");
    setWrong(false);
    onAdd(endpoint);
  };

  return (
    <View style={{ gap: space.m }}>
      <Text style={[type.note, { color: c.ink2, paddingHorizontal: space.xl }]}>{t("addressesHint")}</Text>
      <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 240 }}>
        {endpoints.map((url, index) => {
          const isPrimary = index === 0;
          const isPublic = /^wss:\/\//i.test(url);
          const note = isPrimary
            ? (online ? t("addressActive") : t("addressPrimary"))
            : t("addressBackup");
          return (
            <Row
              key={url}
              role="radio"
              icon={isPublic ? "globe" : "server"}
              title={showEndpoint(url)}
              note={note}
              selected={isPrimary}
              last={index === endpoints.length - 1}
              onPress={isPrimary ? undefined : () => { feel.select(); onSelect(url); }}
              right={endpoints.length > 1 ? (
                <IconButton
                  name="remove"
                  label={t("removeAddress")}
                  size={17}
                  box={36}
                  color={c.danger}
                  onPress={() => { feel.warn(); onRemove(url); }}
                />
              ) : null}
            />
          );
        })}
      </ScrollView>
      <View style={{ paddingHorizontal: space.xl, paddingTop: space.xs, gap: space.m, borderTopWidth: HAIR, borderTopColor: c.line }}>
        <Field
          titled
          label={t("addAddress")}
          placeholder={t("addAddressPlaceholder")}
          value={text}
          monospaced
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          error={wrong ? t("addressInvalid") : null}
          onChangeText={(next) => { setText(next); setWrong(false); }}
          onSubmitEditing={add}
        />
        <Button kind="primary" icon="plus" label={t("addAndConnect")} disabled={!text.trim()} onPress={add} />
      </View>
    </View>
  );
}

/** This phone, the computer and what is between them: one encrypted line while they talk, a broken one where they do not. */
function Wire({ machine, status, compact = false }: { machine: Machine; status: LinkStatus; compact?: boolean }) {
  const { c } = useTheme();
  const online = status === "online";
  const bad = needsUser(status);
  const ink = bad ? c.danger : online ? c.ink : c.ink3;
  const box = compact ? 52 : 68;
  const end = (icon: IconName, solid: boolean) => (
    <View style={{ width: box, height: box, borderRadius: compact ? 16 : 21, borderCurve: "continuous", alignItems: "center", justifyContent: "center", backgroundColor: solid ? c.ink : c.fill }}>
      <Icon name={icon} size={compact ? 24 : 30} color={solid ? c.onInk : c.ink} weight={1.5} />
    </View>
  );
  return (
    <View accessible accessibilityLabel={joinLabel(machine.name, troubleText(status, machine.name))} style={{ flexDirection: "row", justifyContent: "center", paddingHorizontal: space.xxl, paddingVertical: compact ? space.m : space.xl }}>
      {end("phone", false)}
      <View style={{ flex: 1, maxWidth: 200, height: box, marginHorizontal: space.m, alignItems: "center", justifyContent: "center" }}>
        <Svg width="100%" height={2} style={{ position: "absolute" }}><Line x1="0" y1="1" x2="100%" y2="1" stroke={ink} strokeWidth={1.5} strokeLinecap="round" {...(online ? {} : { strokeDasharray: "2 7" })} /></Svg>
        <View style={{ paddingHorizontal: space.s, backgroundColor: c.plate }}><Icon name={online ? "lock" : bad ? "warning" : "unplug"} size={16} color={ink} /></View>
        <Text numberOfLines={1} style={[type.note, { position: "absolute", top: compact ? 36 : 48, color: bad ? c.danger : c.ink2 }]}>{t(STATUS_COPY[status])}</Text>
      </View>
      {end(machine.kind, true)}
    </View>
  );
}

/** What this phone may do there, out of all a computer can grant. */
function Access({ level }: { level: (typeof LEVELS)[number] }) {
  const { c } = useTheme();
  const at = LEVELS.indexOf(level);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.m }}>
      <Text style={[type.callout, { color: c.ink2 }]}>{t(`access_${level}`)}</Text>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 3 }}>
        {LEVELS.map((entry, index) => <View key={entry} style={{ width: 5, height: 7 + index * 3, borderRadius: 1.5, backgroundColor: index <= at ? c.ink : c.pressed }} />)}
      </View>
    </View>
  );
}

type DesktopNotification = {
  id: string;
  kind: "task.completed" | "task.failed";
  sessionId: string;
  sessionTitle: string;
  createdAt: string;
  readAt?: string | null;
};

type DesktopSettingsSummary = {
  defaultPermissionMode?: "ask" | "accept-edits" | "auto";
  keepAwakeWhileRunning?: boolean;
  defaultProviderId?: string;
  defaultModelId?: string;
};

function Details({ machine, link, first, initialTab }: { machine: Machine; link: MachineLink; first: "address" | null; initialTab?: TabId }) {
  const { c } = useTheme();
  const router = useRouter();
  const leave = useLeave();
  const top = useBarInset();
  const insets = useSafeAreaInsets();
  const { status, version, roles } = useStore(link.state);
  const online = status === "online";

  const availableTabs = useMemo((): TabId[] => {
    if (!online) return ["overview"];
    const list: TabId[] = ["overview"];
    if (link.supports("project/catalog")) list.push("projects");
    if (link.supports("backgroundTask/list") || link.supports("scheduled/list")) list.push("tasks");
    if (link.supports("provider/list") || link.supports("mcp/list") || link.supports("skill/list") || link.supports("plugin/list") || link.supports("subagent/list")) {
      list.push("capabilities");
    }
    if (link.supports("device/list") || link.supports("update/getState") || link.supports("storage/get")) {
      list.push("system");
    }
    return list;
  }, [link, online, roles]);

  const [tab, setTab] = useState<TabId>(() => (initialTab && availableTabs.includes(initialTab) ? initialTab : "overview"));
  useEffect(() => {
    if (!availableTabs.includes(tab)) setTab("overview");
  }, [availableTabs, tab]);

  const [sheet, setSheet] = useState<"rename" | "address" | "remove" | "defaultModel" | null>(first);
  const [pulling, setPulling] = useState(false);
  const [settings, setSettings] = useState<DesktopSettingsSummary | null>(null);
  const [remoteModels, setRemoteModels] = useState<LanModelOption[] | null>(null);
  const [resolvedDefaultRef, setResolvedDefaultRef] = useState<ModelRef | null>(null);
  const [notifs, setNotifs] = useState<{ items: DesktopNotification[]; unread: number } | null>(null);
  const modelVersion = useStore(remoteModelsVersion)[machine.id] ?? 0;

  const canSettings = online && link.supports("setting/get") && link.supports("setting/set");
  const canNotifs = online && link.supports("notification/list");

  const loadOverview = useCallback(async (quiet = false) => {
    if (!online) return;
    if (!quiet) setPulling(true);
    try {
      const [setRes, notifRes] = await Promise.all([
        canSettings ? link.call("setting/get", {}).catch(() => null) : Promise.resolve(null),
        canNotifs ? link.call("notification/list", { limit: 10 }).catch(() => null) : Promise.resolve(null),
      ]);
      const modRes = canSettings ? await fetchRemoteModels(link, setRes?.settings ?? null).catch(() => null) : null;
      if (setRes?.settings) {
        const s = setRes.settings;
        setSettings({
          defaultPermissionMode: s.defaultPermissionMode,
          keepAwakeWhileRunning: s.keepAwakeWhileRunning,
          defaultProviderId: s.defaultProviderId,
          defaultModelId: s.defaultModelId,
        });
      }
      if (notifRes) setNotifs({ items: notifRes.notifications as DesktopNotification[], unread: notifRes.unreadCount });
      if (modRes) {
        setRemoteModels(modRes.items);
        setResolvedDefaultRef(modRes.defaultRef);
      }
    } finally {
      setPulling(false);
    }
  }, [canNotifs, canSettings, link, online]);

  useEffect(() => { if (online && tab === "overview") void loadOverview(true); }, [loadOverview, modelVersion, online, tab]);

  const patchSettings = async (patch: Partial<DesktopSettingsSummary>) => {
    const prev = settings;
    const prevDefaultRef = resolvedDefaultRef;
    setSettings((cur) => ({ ...(cur ?? {}), ...patch }));
    if (patch.defaultProviderId && patch.defaultModelId) {
      setResolvedDefaultRef({ providerId: patch.defaultProviderId, modelId: patch.defaultModelId });
    }
    try {
      await link.call("setting/set", { patch });
      if (patch.defaultPermissionMode) toast(t("permissionUpdatedToast"));
      if (patch.defaultProviderId || patch.defaultModelId) {
        clearLastRemoteModel(machine.id);
        notifyRemoteModelsChanged(machine.id);
        toast(t("defaultModelUpdatedToast"));
      }
    } catch (err) {
      setSettings(prev);
      setResolvedDefaultRef(prevDefaultRef);
      toast(errorText(errorCode(err)));
    }
  };

  const markAllRead = async () => {
    try {
      await link.call("notification/markAllRead", {});
      setNotifs((prev) => prev ? { unread: 0, items: prev.items.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })) } : prev);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const clearNotifs = async () => {
    try {
      await link.call("notification/clear", {});
      setNotifs({ items: [], unread: 0 });
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const close = () => setSheet(null);
  const address = showEndpoint(machine.endpoints[0] ?? "");
  const value = (text: string, plain?: boolean): ReactNode => <Text numberOfLines={1} ellipsizeMode="middle" style={[{ color: c.ink2, flexShrink: 1, maxWidth: "66%" }, plain ? type.callout : { ...type.code, fontFamily: mono }]}>{text}</Text>;

  const showTabs = availableTabs.length > 1;
  const contentTop = top + (showTabs ? TAB_BAR_H : 0);

  const tabLabel = (id: TabId) => {
    switch (id) {
      case "overview": return t("tabOverview");
      case "projects": return t("tabProjects");
      case "tasks": return t("tabTasks");
      case "capabilities": return t("tabCapabilities");
      case "system": return t("tabSystem");
    }
  };

  const activeDefaultModel = findModelOption(remoteModels, resolvedDefaultRef)
    ?? (settings?.defaultProviderId && settings?.defaultModelId
      ? findModelOption(remoteModels, { providerId: settings.defaultProviderId, modelId: settings.defaultModelId })
      : null);

  return (
    <View style={{ flex: 1 }}>
      <Screen bar={<Bar title={machine.name} note={online && version ? `PI-Desktop ${version}` : t(STATUS_COPY[status])} />}>
        {showTabs ? (
          <View
            style={{
              position: "absolute",
              top,
              left: 0,
              right: 0,
              zIndex: 1,
              height: TAB_BAR_H,
              backgroundColor: c.plate,
              borderBottomWidth: HAIR,
              borderBottomColor: c.line,
              justifyContent: "center",
            }}
          >
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[column, { flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: space.xl }]}>
              {availableTabs.map((id) => {
                const active = id === tab;
                return (
                  <ScalePressable
                    key={id}
                    scaleTo={0.95}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => { feel.select(); setTab(id); }}
                    style={{
                      height: 30,
                      paddingHorizontal: 13,
                      borderRadius: 15,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: active ? c.ink : c.fill,
                    }}
                  >
                    <Text style={[type.label, { color: active ? c.onInk : c.ink2 }]}>{tabLabel(id)}</Text>
                  </ScalePressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {tab === "overview" ? (
          <SoftEnter key="overview" style={{ flex: 1 }}>
          <ScrollView
            {...underBars(contentTop, insets.bottom)}
            refreshControl={online ? <RefreshControl refreshing={pulling} onRefresh={() => void loadOverview()} progressViewOffset={contentTop} tintColor={c.ink3} /> : undefined}
            contentContainerStyle={[column, { paddingTop: contentTop, paddingBottom: insets.bottom + space.xxl, gap: space.xl }]}
          >
            <Wire machine={machine} status={status} compact={online && (canSettings || canNotifs)} />

            {needsUser(status) ? (
              <View style={{ paddingHorizontal: space.xl, gap: space.l }}>
                <Text style={[type.body, { color: c.ink2, textAlign: "center", alignSelf: "center", maxWidth: 340 }]}>{troubleText(status, machine.name)}</Text>
                {status === "outdated" ? null : <Button kind="primary" label={t("pairAgain")} onPress={() => router.push("/pair")} />}
              </View>
            ) : status === "offline" ? (
              <View style={{ paddingHorizontal: space.xl, gap: space.m }}>
                <Text style={[type.callout, { color: c.ink2, textAlign: "center", alignSelf: "center", maxWidth: 320 }]}>{t("offlineHint")}</Text>
                <View style={{ flexDirection: "row", gap: space.s }}>
                  <Button kind="primary" icon="retry" label={t("reconnect")} onPress={() => { feel.select(); link.wake(); toast(t("reconnectingToast")); }} style={{ flex: 1 }} />
                  <Button label={t("openSystemSettings")} onPress={() => void Linking.openSettings()} style={{ flex: 1 }} />
                </View>
              </View>
            ) : null}

            {canSettings && settings ? (
              <Group title={t("desktopDefaults")}>
                <View style={{ paddingHorizontal: space.xl, paddingBottom: space.m, gap: space.s }}>
                  <Text style={[type.note, { color: c.ink2 }]}>{t("defaultPermission")}</Text>
                  <Segmented
                    label={t("defaultPermission")}
                    value={settings.defaultPermissionMode ?? "ask"}
                    onChange={(mode) => void patchSettings({ defaultPermissionMode: mode })}
                    options={PERM_MODES.map((m) => ({ value: m, label: t(`mode_${m}`) }))}
                  />
                </View>
                {remoteModels && remoteModels.length > 0 ? (
                  <Row
                    icon="agent"
                    more
                    title={t("defaultModel")}
                    right={value(activeDefaultModel?.label ?? t("defaultModel"), true)}
                    onPress={() => setSheet("defaultModel")}
                  />
                ) : null}
                <Row
                  last
                  icon="shield"
                  title={t("keepAwake")}
                  note={t("keepAwakeNote")}
                  right={<Toggle label={t("keepAwake")} value={Boolean(settings.keepAwakeWhileRunning)} onChange={(next) => void patchSettings({ keepAwakeWhileRunning: next })} />}
                />
              </Group>
            ) : null}

            {canNotifs && notifs && notifs.items.length > 0 ? (
              <Group
                title={t("notifications")}
                action={
                  <View style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
                    {notifs.unread > 0 ? <Tag tone="signal" label={String(notifs.unread)} /> : null}
                    {notifs.unread > 0 && link.supports("notification/markAllRead") ? (
                      <Pressable accessibilityRole="button" accessibilityLabel={t("markAllRead")} onPress={() => { feel.select(); void markAllRead(); }} hitSlop={8} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
                        <RowAction label={t("markAllRead")} />
                      </Pressable>
                    ) : null}
                    {link.supports("notification/clear") ? (
                      <IconButton name="remove" label={t("clearAll")} size={16} box={34} color={c.ink2} onPress={() => { feel.warn(); void clearNotifs(); }} />
                    ) : null}
                  </View>
                }
              >
                {notifs.items.map((n, index) => (
                  <Row
                    key={n.id}
                    icon={n.kind === "task.failed" ? "warning" : "bell"}
                    title={n.sessionTitle || t("untitled")}
                    note={`${t(n.kind === "task.failed" ? "notifFailed" : "notifCompleted")} · ${when(n.createdAt)}`}
                    more
                    last={index === notifs.items.length - 1}
                    right={!n.readAt ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.signal }} /> : null}
                    onPress={() => router.push(`/s/${encodeURIComponent(machine.id)}/${encodeURIComponent(n.sessionId)}`)}
                  />
                ))}
              </Group>
            ) : null}

            <Group>
              <Row title={t("machineName")} more onPress={() => setSheet("rename")} right={value(machine.name, true)} />
              <Row
                title={t("address")}
                note={machine.endpoints.length > 1 ? t("addressExtraCount", { count: machine.endpoints.length - 1 }) : null}
                more
                onPress={() => setSheet("address")}
                right={value(address)}
              />
              {roles.length ? <Row title={t("access")} right={<Access level={deviceAccessLevel(roles)} />} /> : null}
              {version ? <Row title={t("version")} right={value(version)} /> : null}
              <Row danger last title={t("removeMachine")} onPress={() => setSheet("remove")} />
            </Group>
          </ScrollView>
          </SoftEnter>
        ) : tab === "projects" ? (
          <SoftEnter key="projects" style={{ flex: 1 }}><ProjectsTab link={link} top={contentTop} bottom={insets.bottom} /></SoftEnter>
        ) : tab === "tasks" ? (
          <SoftEnter key="tasks" style={{ flex: 1 }}><TasksTab link={link} top={contentTop} bottom={insets.bottom} /></SoftEnter>
        ) : tab === "capabilities" ? (
          <SoftEnter key="capabilities" style={{ flex: 1 }}><CapabilitiesTab link={link} top={contentTop} bottom={insets.bottom} /></SoftEnter>
        ) : (
          <SoftEnter key="system" style={{ flex: 1 }}><SystemTab link={link} top={contentTop} bottom={insets.bottom} /></SoftEnter>
        )}
      </Screen>

      <ModelSheet
        open={sheet === "defaultModel"}
        onClose={close}
        options={remoteModels}
        selected={activeDefaultModel
          ? { providerId: activeDefaultModel.providerId, modelId: activeDefaultModel.modelId }
          : settings?.defaultProviderId && settings?.defaultModelId
            ? { providerId: settings.defaultProviderId, modelId: settings.defaultModelId }
            : null}
        empty={t("err_MODEL_NOT_CONFIGURED")}
        onChoose={({ providerId, modelId }) => {
          close();
          void patchSettings({ defaultProviderId: providerId, defaultModelId: modelId });
        }}
      />
      <RenameSheet open={sheet === "rename"} value={machine.name} onClose={close} onSave={(name) => updateMachine(machine.id, { name })} />
      <Confirm open={sheet === "remove"} title={t("removeMachine")} text={t(status === "online" ? "removeMachineBody" : "removeOffline")} action={t("remove")} onClose={close} onConfirm={() => { leave(); void removeMachine(machine.id); }} />
      <Sheet open={sheet === "address"} title={t("changeAddress")} onClose={close} keepKeyboard tall={machine.endpoints.length > 2}>
        <Addresses
          endpoints={machine.endpoints}
          online={online}
          onAdd={(endpoint) => {
            moveMachine(machine.id, endpoint);
            toast(t("addressAddedToast"));
          }}
          onSelect={(endpoint) => {
            prioritizeMachineEndpoint(machine.id, endpoint);
            toast(t("addressPrimaryToast"));
          }}
          onRemove={(endpoint) => {
            removeMachineEndpoint(machine.id, endpoint);
            toast(t("addressRemovedToast"));
          }}
        />
      </Sheet>
    </View>
  );
}

export default function MachineScreen() {
  const { id, address, tab } = useLocalSearchParams<{ id: string; address?: string; tab?: TabId }>();
  const top = useBarInset();
  const machine = useStore(machines).find((entry) => entry.id === id);
  const link = useStore(links).get(id);
  return machine && link
    ? <Details key={machine.id} machine={machine} link={link} first={address ? "address" : null} initialTab={tab} />
    : <Screen bar={<Bar title="" />}><View style={{ paddingTop: top }}><Empty text={t("err_offline")} /></View></Screen>;
}
