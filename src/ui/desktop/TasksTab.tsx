import { feel } from "../feel";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from "react-native";

import { errorText, t } from "@/i18n";
import { newId } from "@/lib/id";
import { when } from "@/lib/time";
import type { MachineLink } from "@/machines/link";
import { errorCode } from "@/machines/remote-conversation";
import { formatDuration } from "@/machines/tool-presentation";
import { mono, radius, space, type, useTheme } from "@/theme";
import { Button, Empty, Field, HAIR, IconButton, InsetGroup, Row, Segmented, Skeleton, Tag, Toggle } from "@/ui/controls";
import { CopyButton } from "@/ui/Markdown";
import { column, underBars } from "@/ui/Screen";
import { Confirm, Sheet } from "@/ui/Sheet";
import { Running } from "@/ui/Signs";
import { toast } from "@/ui/toast";

type BgTask = {
  id: string;
  sessionId: string;
  command: string;
  state: "running" | "exited" | "failed" | "stopped";
  elapsedMs: number;
  exitCode?: number;
};

type ScheduledItem = {
  id: string;
  title: string;
  prompt: string;
  cadence: "manual" | "hourly" | "interval" | "daily" | "weekly";
  enabled: boolean;
  lastRunAt?: string;
  nextRunAt?: string;
};

const CADENCES = ["manual", "hourly", "daily", "weekly"] as const;

export function TasksTab({ link, top, bottom }: { link: MachineLink; top: number; bottom: number }) {
  const { c, dark } = useTheme();
  const cardBorder = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const router = useRouter();
  const [bgTasks, setBgTasks] = useState<BgTask[] | null>(null);
  const [scheduled, setScheduled] = useState<ScheduledItem[] | null>(null);
  const [pulling, setPulling] = useState(false);

  // Output viewer sheet
  const [activeTask, setActiveTask] = useState<BgTask | null>(null);
  const [taskOut, setTaskOut] = useState<{ stdout: string; stderr: string; loading: boolean }>({ stdout: "", stderr: "", loading: false });

  // Create / delete scheduled task
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newPrompt, setNewPrompt] = useState("");
  const [newCadence, setNewCadence] = useState<(typeof CADENCES)[number]>("daily");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<ScheduledItem | null>(null);

  const canBg = link.supports("backgroundTask/list");
  const canBgStop = link.supports("backgroundTask/stop");
  const canBgOutput = link.supports("backgroundTask/output");
  const canScheduled = link.supports("scheduled/list");
  const canScheduledEdit = link.supports("scheduled/update");
  const canScheduledRun = link.supports("scheduled/execute");
  const canScheduledCreate = link.supports("scheduled/create");
  const canScheduledDelete = link.supports("scheduled/delete");

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setPulling(true);
    try {
      const [bgRes, schRes] = await Promise.all([
        canBg ? link.call("backgroundTask/list", {}).catch(() => null) : Promise.resolve(null),
        canScheduled ? link.call("scheduled/list", {}).catch(() => null) : Promise.resolve(null),
      ]);
      if (bgRes) setBgTasks(bgRes.tasks as BgTask[]);
      else if (!canBg) setBgTasks([]);
      if (schRes) setScheduled(schRes.tasks as ScheduledItem[]);
      else if (!canScheduled) setScheduled([]);
    } finally {
      setPulling(false);
    }
  }, [canBg, canScheduled, link]);

  useEffect(() => { void load(true); }, [load]);

  const loadOutput = useCallback(async (task: BgTask) => {
    if (!canBgOutput) return;
    setTaskOut((prev) => ({ ...prev, loading: true }));
    try {
      const res = await link.call("backgroundTask/output", { id: task.id, stdoutOffset: 0, stderrOffset: 0 });
      setTaskOut({ stdout: res.stdout || "", stderr: res.stderr || "", loading: false });
    } catch (err) {
      setTaskOut((prev) => ({ ...prev, loading: false }));
      toast(errorText(errorCode(err)));
    }
  }, [canBgOutput, link]);

  const openTask = (task: BgTask) => {
    setActiveTask(task);
    setTaskOut({ stdout: "", stderr: "", loading: true });
    void loadOutput(task);
  };

  const stopBgTask = async (task: BgTask) => {
    feel.hold();
    try {
      await link.call("backgroundTask/stop", { id: task.id });
      toast(t("taskStoppedToast"));
      if (activeTask?.id === task.id) setActiveTask({ ...task, state: "stopped" });
      void load(true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const toggleScheduled = async (item: ScheduledItem, enabled: boolean) => {
    setScheduled((prev) => prev?.map((s) => (s.id === item.id ? { ...s, enabled } : s)) ?? prev);
    try {
      await link.call("scheduled/update", { id: item.id, enabled });
    } catch (err) {
      setScheduled((prev) => prev?.map((s) => (s.id === item.id ? { ...s, enabled: item.enabled } : s)) ?? prev);
      toast(errorText(errorCode(err)));
    }
  };

  const executeScheduled = async (item: ScheduledItem) => {
    feel.tap();
    try {
      const { sessionId } = await link.call("scheduled/execute", { id: item.id }, { idempotencyKey: newId() });
      toast(t("scheduledRunToast"), sessionId ? {
        action: {
          label: t("next"),
          onPress: () => router.push(`/s/${encodeURIComponent(link.machine.id)}/${encodeURIComponent(sessionId)}`),
        },
      } : undefined);
      void load(true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const createScheduled = async () => {
    const prompt = newPrompt.trim();
    if (!prompt || saving) return;
    setSaving(true);
    try {
      await link.call("scheduled/create", {
        title: newTitle.trim() || prompt.slice(0, 32),
        prompt,
        cadence: newCadence,
        enabled: true,
      }, { idempotencyKey: newId() });
      setCreating(false);
      setNewTitle("");
      setNewPrompt("");
      void load(true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setSaving(false);
    }
  };

  const deleteScheduled = async (item: ScheduledItem) => {
    try {
      await link.call("scheduled/delete", { id: item.id });
      toast(t("deletedToast"));
      void load(true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const stateLabel = (task: BgTask) => {
    const key = task.state === "running" ? "taskRunning" : task.state === "exited" ? "taskExited" : task.state === "failed" ? "taskFailed" : "taskStopped";
    const dur = formatDuration(task.elapsedMs);
    return [t(key), task.exitCode !== undefined ? `exit ${task.exitCode}` : "", dur].filter(Boolean).join(" · ");
  };

  const combinedOut = [taskOut.stdout, taskOut.stderr].filter(Boolean).join("\n").trim();

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        {...underBars(top, bottom)}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void load()} progressViewOffset={top} tintColor={c.ink3} colors={[c.ink]} progressBackgroundColor={c.surface} />}
        contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: bottom + space.xxl, gap: space.xl }]}
      >
        {canBg ? (
          <InsetGroup title={t("backgroundTasks")}>
            {bgTasks === null ? (
              <Skeleton rows={2} />
            ) : !bgTasks.length ? (
              <Text style={[type.note, { color: c.ink3, paddingHorizontal: space.l, paddingVertical: space.l }]}>{t("noBackgroundTasks")}</Text>
            ) : (
              bgTasks.map((task, index) => (
                <Row
                  key={task.id}
                  icon="terminal"
                  title={task.command}
                  note={stateLabel(task)}
                  more={canBgOutput}
                  last={index === bgTasks.length - 1}
                  right={
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      {task.state === "running" ? <Running size={13} /> : task.state === "failed" ? <Tag tone="danger" label={t("taskFailed")} /> : null}
                      {task.state === "running" && canBgStop ? (
                        <IconButton name="close" label={t("stopTask")} size={17} box={36} color={c.danger} onPress={() => void stopBgTask(task)} />
                      ) : null}
                    </View>
                  }
                  onPress={canBgOutput ? () => openTask(task) : undefined}
                />
              ))
            )}
          </InsetGroup>
        ) : null}

        {canScheduled ? (
          <InsetGroup
            title={t("scheduledTasks")}
            action={canScheduledCreate ? <IconButton name="plus" label={t("createScheduled")} size={19} box={34} onPress={() => setCreating(true)} /> : undefined}
          >
            {scheduled === null ? (
              <Skeleton rows={2} />
            ) : !scheduled.length ? (
              <Empty
                icon="clock"
                text={t("noScheduledTasks")}
                action={canScheduledCreate ? <Button compact kind="primary" icon="plus" label={t("createScheduled")} onPress={() => setCreating(true)} style={{ width: "100%" }} /> : undefined}
              />
            ) : (
              scheduled.map((item, index) => {
                const cadenceText = t(`cadence_${item.cadence}` as "cadence_daily");
                const timeText = item.nextRunAt ? when(item.nextRunAt) : item.lastRunAt ? when(item.lastRunAt) : "";
                const note = [cadenceText, timeText, item.prompt].filter(Boolean).join(" · ");
                return (
                  <Row
                    key={item.id}
                    icon="clock"
                    title={item.title || item.prompt}
                    note={note}
                    last={index === scheduled.length - 1}
                    right={
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                        {canScheduledRun ? (
                          <IconButton name="play" label={t("runNow")} size={17} box={36} color={c.ink} onPress={() => void executeScheduled(item)} />
                        ) : null}
                        {canScheduledEdit ? (
                          <Toggle label={item.title} value={item.enabled} onChange={(next) => void toggleScheduled(item, next)} />
                        ) : null}
                      </View>
                    }
                    onPress={canScheduledDelete ? () => setDeleting(item) : undefined}
                  />
                );
              })
            )}
          </InsetGroup>
        ) : null}
      </ScrollView>

      {/* Background task live output sheet */}
      <Sheet open={activeTask !== null} docked centered title={t("taskOutput")} note={activeTask ? `${activeTask.command} · ${stateLabel(activeTask)}` : null} onClose={() => setActiveTask(null)} tall>
        {activeTask ? (
          <View style={{ flex: 1, paddingHorizontal: space.l, gap: space.m }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
                <IconButton name="retry" label={t("retry")} size={17} box={36} onPress={() => void loadOutput(activeTask)} />
                {combinedOut ? <CopyButton text={combinedOut} size={16} /> : null}
              </View>
              {activeTask.state === "running" && canBgStop ? (
                <Button compact kind="danger" label={t("stopTask")} onPress={() => void stopBgTask(activeTask)} />
              ) : null}
            </View>
            <ScrollView style={{ flex: 1, borderRadius: 14, borderCurve: "continuous", borderWidth: HAIR, borderColor: cardBorder, backgroundColor: dark ? c.plate : c.rail }} contentContainerStyle={{ padding: space.m + 2 }}>
              {taskOut.loading && !combinedOut ? (
                <ActivityIndicator color={c.ink3} style={{ padding: space.l }} />
              ) : combinedOut ? (
                <Text selectable style={[type.codeSmall, { color: c.ink }]}>{combinedOut}</Text>
              ) : (
                <Text style={[type.note, { color: c.ink3 }]}>{t("noOutputYet")}</Text>
              )}
            </ScrollView>
          </View>
        ) : null}
      </Sheet>

      {/* Create scheduled task sheet */}
      <Sheet open={creating} docked centered title={t("createScheduled")} onClose={() => setCreating(false)} keepKeyboard>
        <View style={{ paddingHorizontal: space.xl, gap: space.l }}>
          <Field label={t("scheduledTitle")} value={newTitle} onChangeText={setNewTitle} maxLength={80} />
          <Field label={t("scheduledPrompt")} value={newPrompt} onChangeText={setNewPrompt} multiline numberOfLines={3} />
          <View style={{ gap: 6 }}>
            <Text style={[type.caption, { fontSize: 12.5, fontWeight: "600", color: c.ink2 }]}>{t("cadence")}</Text>
            <Segmented<(typeof CADENCES)[number]>
              label={t("cadence")}
              value={newCadence}
              onChange={setNewCadence}
              options={CADENCES.map((value) => ({ value, label: t(`cadence_${value}`) }))}
            />
          </View>
          <Button compact kind="primary" label={t("save")} busy={saving} disabled={!newPrompt.trim() || saving} onPress={() => void createScheduled()} />
        </View>
      </Sheet>

      <Confirm
        open={deleting !== null}
        title={t("deleteScheduled")}
        text={t("deleteScheduledConfirm")}
        action={t("deleteIt")}
        onClose={() => setDeleting(null)}
        onConfirm={() => { if (deleting) void deleteScheduled(deleting); }}
      />
    </View>
  );
}
