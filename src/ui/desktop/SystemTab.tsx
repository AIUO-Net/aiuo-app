import { feel } from "../feel";
import { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { errorText, locale, t } from "@/i18n";
import { when } from "@/lib/time";
import type { MachineLink } from "@/machines/link";
import { errorCode } from "@/machines/remote-conversation";
import { formatBytes } from "@/machines/tool-presentation";
import { deviceAccessLevel, type RacpRole } from "@/racp";
import { space, type, useTheme } from "@/theme";
import { Button, InsetGroup, Row, RowAction, Skeleton, Tag } from "@/ui/controls";
import { column, underBars } from "@/ui/Screen";
import { Confirm, Sheet } from "@/ui/Sheet";
import { toast } from "@/ui/toast";

type DeviceItem = {
  id: string;
  label: string;
  kind: "browser" | "app" | "desktop";
  roles: RacpRole[];
  lastSeenAt: string;
  current: boolean;
};

type UpdateInfo = {
  status: string;
  currentVersion: string;
  availableVersion?: string;
  progressPercent?: number;
  error?: string;
};

type StorageSummary = {
  dataPath: string;
  cacheBytes: number;
};

const ROLE_PRESETS: ReadonlyArray<{ key: "view" | "operate" | "approve" | "full"; roles: RacpRole[] }> = [
  { key: "view", roles: ["viewer"] },
  { key: "operate", roles: ["viewer", "controller"] },
  { key: "approve", roles: ["viewer", "controller", "approver"] },
  { key: "full", roles: ["viewer", "controller", "approver", "owner"] },
];

export function SystemTab({ link, top, bottom }: { link: MachineLink; top: number; bottom: number }) {
  const { c } = useTheme();
  const [pulling, setPulling] = useState(false);
  const [devices, setDevices] = useState<DeviceItem[] | null>(null);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [storage, setStorage] = useState<StorageSummary | null>(null);
  const [busyUpdate, setBusyUpdate] = useState(false);
  const [busyCache, setBusyCache] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState<DeviceItem | null>(null);
  const [deviceSheet, setDeviceSheet] = useState<"edit" | "revoke" | null>(null);

  const canDevices = link.supports("device/list");
  const canSetRoles = link.supports("device/setRoles");
  const canRevoke = link.supports("device/revoke");
  const canUpdate = link.supports("update/getState");
  const canStorage = link.supports("storage/get");

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setPulling(true);
    try {
      const [devRes, updRes, stRes] = await Promise.all([
        canDevices ? link.call("device/list", {}).catch(() => null) : Promise.resolve(null),
        canUpdate ? link.call("update/getState", {}).catch(() => null) : Promise.resolve(null),
        canStorage ? link.call("storage/get", {}).catch(() => null) : Promise.resolve(null),
      ]);
      if (devRes) setDevices(devRes.devices as DeviceItem[]);
      if (updRes) setUpdate(updRes as UpdateInfo);
      if (stRes) setStorage(stRes as StorageSummary);
    } finally {
      setPulling(false);
    }
  }, [canDevices, canStorage, canUpdate, link]);

  useEffect(() => { void load(true); }, [load]);

  const setRoles = async (device: DeviceItem, roles: RacpRole[]) => {
    feel.select();
    try {
      await link.call("device/setRoles", { deviceId: device.id, roles });
      setDevices((prev) => prev?.map((d) => (d.id === device.id ? { ...d, roles } : d)) ?? prev);
      setDeviceSheet(null);
      toast(t("permissionUpdatedToast"));
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const revokeDevice = async (device: DeviceItem) => {
    try {
      await link.call("device/revoke", { deviceId: device.id });
      setDevices((prev) => prev?.filter((d) => d.id !== device.id) ?? prev);
      toast(t("deviceRevokedToast"));
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const runUpdate = async (op: "update/check" | "update/download" | "update/install") => {
    setBusyUpdate(true);
    try {
      if (op === "update/install") {
        await link.call("update/install", {});
        toast(t("installUpdate"));
      } else {
        const next = await link.call(op, {});
        setUpdate(next as UpdateInfo);
      }
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setBusyUpdate(false);
    }
  };

  const clearCache = async () => {
    setBusyCache(true);
    try {
      await link.call("storage/clearCache", { language: locale });
      toast(t("cacheClearedToast"));
      setTimeout(() => void load(true), 1_200);
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setBusyCache(false);
    }
  };

  const updateSummary = !update ? ""
    : update.status === "available" && update.availableVersion ? t("updateAvailable", { version: update.availableVersion })
      : update.status === "downloading" ? t("downloadingUpdate", { percent: Math.round(update.progressPercent ?? 0) })
        : update.status === "downloaded" ? t("updateReady")
          : update.status === "error" && update.error ? update.error
            : `${t("upToDate")} · ${update.currentVersion}`;

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        {...underBars(top, bottom)}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void load()} progressViewOffset={top} tintColor={c.ink3} colors={[c.ink]} progressBackgroundColor={c.surface} />}
        contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: bottom + space.xxl, gap: space.xl }]}
      >
        {canDevices ? (
          <InsetGroup title={t("pairedDevices")}>
            {devices === null ? (
              <Skeleton rows={2} />
            ) : (
              devices.map((device, index) => {
                const level = deviceAccessLevel(device.roles);
                const note = [
                  t(`access_${level}`),
                  when(device.lastSeenAt),
                ].filter(Boolean).join(" · ");
                return (
                  <Row
                    key={device.id}
                    icon={device.kind === "app" ? "phone" : device.kind === "browser" ? "globe" : "desktop"}
                    title={device.label}
                    note={note}
                    right={device.current ? <Tag label={t("currentDevice")} /> : undefined}
                    more={!device.current && (canSetRoles || canRevoke)}
                    last={index === devices.length - 1}
                    onPress={!device.current && (canSetRoles || canRevoke) ? () => {
                      setSelectedDevice(device);
                      setDeviceSheet("edit");
                    } : undefined}
                  />
                );
              })
            )}
          </InsetGroup>
        ) : null}

        {canUpdate && update ? (
          <InsetGroup title={t("desktopUpdate")}>
            <View style={{ padding: space.l, gap: space.m }}>
              <View style={{ gap: 6 }}>
                <Text style={[type.callout, { color: c.ink, fontWeight: "500" }]}>{updateSummary}</Text>
                {update.status === "downloading" ? (
                  <View style={{ height: 5, borderRadius: 3, backgroundColor: c.pressed, overflow: "hidden" }}>
                    <View style={{ width: `${Math.max(4, Math.min(100, Math.round(update.progressPercent ?? 0)))}%`, height: "100%", borderRadius: 3, backgroundColor: c.ink }} />
                  </View>
                ) : null}
              </View>
              <View style={{ flexDirection: "row", gap: space.s }}>
                {update.status === "downloaded" && link.supports("update/install") ? (
                  <Button compact kind="primary" icon="download" label={t("installUpdate")} busy={busyUpdate} onPress={() => void runUpdate("update/install")} style={{ flex: 1 }} />
                ) : update.status === "available" && link.supports("update/download") ? (
                  <Button compact kind="primary" icon="download" label={t("downloadUpdate")} busy={busyUpdate} onPress={() => void runUpdate("update/download")} style={{ flex: 1 }} />
                ) : link.supports("update/check") ? (
                  <Button compact icon="retry" label={t("checkUpdate")} busy={busyUpdate} onPress={() => void runUpdate("update/check")} style={{ flex: 1 }} />
                ) : null}
              </View>
            </View>
          </InsetGroup>
        ) : null}

        {canStorage && storage ? (
          <InsetGroup title={t("desktopStorage")}>
            <Row
              icon="hardDrive"
              title={t("cacheSize")}
              note={storage.dataPath}
              last={!link.supports("storage/clearCache")}
              right={<Text style={[type.note, { color: c.ink2, fontVariant: ["tabular-nums"] }]}>{formatBytes(storage.cacheBytes) || "0 B"}</Text>}
            />
            {link.supports("storage/clearCache") ? (
              <Row
                last
                icon="remove"
                title={t("clearCache")}
                right={<RowAction busy={busyCache} label={busyCache ? t("testing") : t("clear")} />}
                onPress={busyCache ? undefined : () => void clearCache()}
              />
            ) : null}
          </InsetGroup>
        ) : null}
      </ScrollView>

      <Sheet open={deviceSheet === "edit" && selectedDevice !== null} docked centered title={selectedDevice?.label ?? ""} note={t("changeAccess")} onClose={() => setDeviceSheet(null)}>
        {selectedDevice ? (
          <View style={{ paddingTop: space.xs, gap: space.m }}>
            {canSetRoles ? (
              <InsetGroup>
                {ROLE_PRESETS.map(({ key, roles }, index) => (
                  <Row
                    key={key}
                    role="radio"
                    title={t(`access_${key}`)}
                    selected={deviceAccessLevel(selectedDevice.roles) === key}
                    last={index === ROLE_PRESETS.length - 1}
                    onPress={() => void setRoles(selectedDevice, roles)}
                  />
                ))}
              </InsetGroup>
            ) : null}
            {canRevoke ? (
              <InsetGroup>
                <Row last danger icon="remove" title={t("revokeDevice")} onPress={() => setDeviceSheet("revoke")} />
              </InsetGroup>
            ) : null}
          </View>
        ) : null}
      </Sheet>

      <Confirm
        open={deviceSheet === "revoke" && selectedDevice !== null}
        title={t("revokeDevice")}
        text={t("revokeDeviceConfirm")}
        action={t("remove")}
        onClose={() => setDeviceSheet(null)}
        onConfirm={() => { if (selectedDevice) void revokeDevice(selectedDevice); }}
      />
    </View>
  );
}
