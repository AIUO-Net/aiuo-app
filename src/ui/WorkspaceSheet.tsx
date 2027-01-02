import { feel } from "./feel";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import { errorText, t } from "@/i18n";
import type { MachineLink } from "@/machines/link";
import { errorCode } from "@/machines/remote-conversation";
import { formatBytes, formatDuration } from "@/machines/tool-presentation";
import type { RacpResult } from "@/racp";
import { mono, radius, space, type, useTheme } from "@/theme";

import { Button, Empty, Group, HAIR, IconButton, InsetGroup, Row, Segmented } from "./controls";
import { Icon } from "./Icon";
import { CopyButton } from "./Markdown";
import { RotatingChevron, SoftEnter } from "./motion";
import { Sheet } from "./Sheet";
import { Running } from "./Signs";
import { toast } from "./toast";

type SubTab = "changes" | "files" | "control";
const PERM_MODES = ["ask", "accept-edits", "auto"] as const;
const SESSION_MODES = ["agent", "ptc", "plan", "goal"] as const;
type SessionMode = (typeof SESSION_MODES)[number];

type DiffFile = {
  path: string;
  status: string;
  additions: number;
  deletions: number;
  binary?: boolean;
  tooLarge?: boolean;
  hunks: Array<{ header: string; lines: Array<{ type: string; text: string }> }>;
};

type FsEntry = { name: string; kind: "dir" | "file"; size: number };
type BgTask = { id: string; sessionId: string; command: string; state: string; elapsedMs: number; exitCode?: number };
type ReviewTurnItem = {
  id: string;
  title: string;
  changeCount: number;
  additions?: number | null;
  deletions?: number | null;
};
type ReviewChangeItem = {
  messageId: string;
  snapshotId: string;
  path: string;
  rolledBack: boolean;
};
type SubagentItem = RacpResult<"subagentRun/list">["subagents"][number];
type GoalRecord = NonNullable<RacpResult<"goal/get">["goal"]>;
type ModeRunRecord = NonNullable<RacpResult<"mode/runGet">["run"]>;

function extractReviewChange(entry: { message?: unknown }): ReviewChangeItem | null {
  const msg = entry.message as { id?: unknown; toolArgs?: Record<string, unknown>; toolResult?: { details?: Record<string, unknown> } } | undefined;
  if (!msg || typeof msg.id !== "string") return null;
  const details = msg.toolResult?.details;
  const review = details?.review && typeof details.review === "object" ? (details.review as Record<string, unknown>) : null;
  const snapshotId = typeof review?.snapshotId === "string" && review.snapshotId.trim()
    ? review.snapshotId.trim()
    : typeof details?.snapshotId === "string" && details.snapshotId.trim()
      ? details.snapshotId.trim()
      : "";
  if (!snapshotId) return null;
  const path = String(review?.path ?? details?.path ?? msg.toolArgs?.path ?? msg.toolArgs?.file_path ?? msg.id);
  const rolledBack = review?.state === "rolledBack" || review?.rolledBack === true;
  return { messageId: msg.id, snapshotId, path, rolledBack };
}

/**
 * In-place workspace inspector & runtime control panel opened directly over a remote conversation:
 * - Changes: Git branch, checklist progress, turn review & rollback (`workspace/review*`), and expandable git diffs
 * - Files: In-place project file browser & text preview (`workspace/list` + `workspace/read`)
 * - Controls: Session mode & permission (`session/configure`), Goal / ModeRun control, Subagents, Background tasks
 */
export function WorkspaceSheet({
  open,
  link,
  machineId,
  machineName,
  sessionId,
  onClose,
}: {
  open: boolean;
  link: MachineLink;
  machineId: string;
  machineName: string;
  sessionId: string;
  onClose(): void;
}) {
  const { c, dark } = useTheme();
  const cardBorder = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const router = useRouter();
  const [tab, setTab] = useState<SubTab>("changes");

  // Changes + context + review rollback state
  const [context, setContext] = useState<RacpResult<"session/context"> | null>(null);
  const [diff, setDiff] = useState<{ repo: boolean; clean: boolean; files: DiffFile[] } | null>(null);
  const [reviewTurns, setReviewTurns] = useState<ReviewTurnItem[]>([]);
  const [expandedTurn, setExpandedTurn] = useState<string | null>(null);
  const [turnChanges, setTurnChanges] = useState<Record<string, ReviewChangeItem[]>>({});
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [expandedFile, setExpandedFile] = useState<string | null>(null);

  // Files state
  const [relPath, setRelPath] = useState("");
  const [entries, setEntries] = useState<FsEntry[] | null>(null);
  const [filesLoading, setFilesLoading] = useState(false);
  const [preview, setPreview] = useState<{ path: string; kind: string; content?: string; loading: boolean } | null>(null);

  // Control state
  const [sessionMode, setSessionMode] = useState<SessionMode>("agent");
  const [permMode, setPermMode] = useState<(typeof PERM_MODES)[number]>("ask");
  const [tasks, setTasks] = useState<BgTask[] | null>(null);
  const [subagents, setSubagents] = useState<SubagentItem[] | null>(null);
  const [goal, setGoal] = useState<GoalRecord | null>(null);
  const [modeRun, setModeRun] = useState<ModeRunRecord | null>(null);

  const canDiff = link.supports("workspace/diff");
  const canReview = link.supports("workspace/reviewTurns") && link.supports("workspace/reviewChanges");
  const canRollback = link.supports("workspace/reviewRollback");
  const canFiles = link.supports("workspace/list") && link.supports("workspace/read");
  const canConfigure = link.supports("session/configure");
  const canBg = link.supports("backgroundTask/list");
  const canSubagents = link.supports("subagentRun/list");
  const canGoal = link.supports("goal/get");
  const canModeRun = link.supports("mode/runGet");

  const loadChanges = useCallback(async () => {
    setDiffLoading(true);
    try {
      const [ctxRes, diffRes, reviewRes] = await Promise.all([
        link.supports("session/context") ? link.call("session/context", { sessionId }).catch(() => null) : Promise.resolve(null),
        canDiff ? link.call("workspace/diff", { sessionId }).catch(() => null) : Promise.resolve(null),
        canReview ? link.call("workspace/reviewTurns", { sessionId, limit: 10 }).catch(() => null) : Promise.resolve(null),
      ]);
      if (ctxRes) setContext(ctxRes);
      if (diffRes) setDiff(diffRes as { repo: boolean; clean: boolean; files: DiffFile[] });
      if (reviewRes?.turns) setReviewTurns(reviewRes.turns);
    } finally {
      setDiffLoading(false);
    }
  }, [canDiff, canReview, link, sessionId]);

  const toggleReviewTurn = async (turnId: string) => {
    feel.select();
    if (expandedTurn === turnId) {
      setExpandedTurn(null);
      return;
    }
    setExpandedTurn(turnId);
    try {
      const res = await link.call("workspace/reviewChanges", { sessionId, turnId, limit: 50 });
      const parsed = (res.changes ?? []).map(extractReviewChange).filter((item): item is ReviewChangeItem => item !== null);
      setTurnChanges((prev) => ({ ...prev, [turnId]: parsed }));
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const handleRollback = async (turnId: string, snapshotId: string) => {
    if (!canRollback || rollingBackId) return;
    feel.hold();
    setRollingBackId(snapshotId);
    try {
      const res = await link.call("workspace/reviewRollback", { sessionId, snapshotId });
      if (res.status === "rolledBack" || res.status === "alreadyRolledBack") {
        toast(t(res.status === "rolledBack" ? "rollbackSuccess" : "rollbackAlready"));
        setTurnChanges((prev) => ({
          ...prev,
          [turnId]: (prev[turnId] ?? []).map((item) =>
            item.snapshotId === snapshotId ? { ...item, rolledBack: true } : item,
          ),
        }));
        void loadChanges();
      } else if (res.status === "conflict") {
        toast(t("rollbackConflict"));
      } else {
        toast(t("rollbackUnavailable"));
      }
    } catch {
      toast(t("rollbackFailed"));
    } finally {
      setRollingBackId(null);
    }
  };

  const loadDir = useCallback(async (dir: string) => {
    if (!canFiles) return;
    setFilesLoading(true);
    setPreview(null);
    try {
      const res = await link.call("workspace/list", { sessionId, ...(dir ? { path: dir } : {}) });
      const sorted = [...(res.entries as FsEntry[])].sort((a, b) => Number(b.kind === "dir") - Number(a.kind === "dir") || a.name.localeCompare(b.name));
      setRelPath(dir);
      setEntries(sorted);
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setFilesLoading(false);
    }
  }, [canFiles, link, sessionId]);

  const openFile = async (filePath: string) => {
    setPreview({ path: filePath, kind: "loading", loading: true });
    try {
      const res = await link.call("workspace/read", { sessionId, path: filePath });
      setPreview({ path: filePath, kind: res.kind, content: res.content, loading: false });
    } catch (err) {
      setPreview(null);
      toast(errorText(errorCode(err)));
    }
  };

  const loadControls = useCallback(async () => {
    try {
      const [sessRes, bgRes, subRes, goalRes, runRes] = await Promise.all([
        link.supports("session/get") ? link.call("session/get", { sessionId }).catch(() => null) : Promise.resolve(null),
        canBg ? link.call("backgroundTask/list", {}).catch(() => null) : Promise.resolve(null),
        canSubagents ? link.call("subagentRun/list", { sessionId }).catch(() => null) : Promise.resolve(null),
        canGoal ? link.call("goal/get", { sessionId }).catch(() => null) : Promise.resolve(null),
        canModeRun ? link.call("mode/runGet", { sessionId }).catch(() => null) : Promise.resolve(null),
      ]);
      if (sessRes?.session?.permissionMode) setPermMode(sessRes.session.permissionMode);
      if (sessRes?.session?.mode && SESSION_MODES.includes(sessRes.session.mode as SessionMode)) {
        setSessionMode(sessRes.session.mode as SessionMode);
      }
      if (bgRes) setTasks((bgRes.tasks as BgTask[]).filter((item) => item.sessionId === sessionId));
      if (subRes) setSubagents(subRes.subagents);
      if (goalRes) setGoal(goalRes.goal);
      if (runRes) setModeRun(runRes.run ?? null);
    } catch {
      // ignore transient error
    }
  }, [canBg, canGoal, canModeRun, canSubagents, link, sessionId]);

  useEffect(() => {
    if (!open) {
      setExpandedFile(null);
      setExpandedTurn(null);
      setPreview(null);
      return;
    }
    if (tab === "changes") void loadChanges();
    else if (tab === "files") void loadDir(relPath);
    else void loadControls();
  }, [loadChanges, loadControls, loadDir, open, relPath, tab]);

  const setMode = async (next: SessionMode) => {
    const prev = sessionMode;
    setSessionMode(next);
    try {
      await link.call("session/configure", { sessionId, mode: next });
      toast(t("modeUpdatedToast"));
      void loadControls();
    } catch (err) {
      setSessionMode(prev);
      toast(errorText(errorCode(err)));
    }
  };

  const setPermission = async (next: (typeof PERM_MODES)[number]) => {
    const prev = permMode;
    setPermMode(next);
    try {
      await link.call("session/configure", { sessionId, permissionMode: next });
      toast(t("permissionUpdatedToast"));
    } catch (err) {
      setPermMode(prev);
      toast(errorText(errorCode(err)));
    }
  };

  const updateGoalStatus = async (status: "active" | "paused" | "abandoned") => {
    if (!goal || !link.supports("goal/setStatus")) return;
    feel.select();
    try {
      const res = await link.call("goal/setStatus", { sessionId, status, expectedRevision: goal.revision });
      setGoal(res.goal);
      toast(t("goalUpdatedToast"));
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const clearGoal = async () => {
    if (!link.supports("goal/clear")) return;
    feel.hold();
    try {
      await link.call("goal/clear", { sessionId });
      setGoal(null);
      toast(t("goalUpdatedToast"));
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const controlModeRun = async (action: "pause" | "resume" | "stop") => {
    if (!modeRun || !link.supports("mode/runControl")) return;
    feel.select();
    try {
      const res = await link.call("mode/runControl", {
        sessionId,
        runId: modeRun.id,
        action,
        expectedRevision: modeRun.revision,
      });
      setModeRun(res.run ?? null);
      toast(t("goalUpdatedToast"));
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const stopSubagent = async (delegationId: string) => {
    if (!link.supports("subagentRun/stop")) return;
    feel.hold();
    try {
      await link.call("subagentRun/stop", { sessionId, delegationIds: [delegationId] });
      toast(t("subagentStoppedToast"));
      void loadControls();
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const stopTask = async (id: string) => {
    feel.hold();
    try {
      await link.call("backgroundTask/stop", { id });
      toast(t("taskStoppedToast"));
      void loadControls();
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const parentOf = (p: string) => {
    const parts = p.split("/").filter(Boolean);
    parts.pop();
    return parts.join("/");
  };

  const previewingFile = tab === "files" && preview !== null;

  return (
    <Sheet
      open={open}
      docked
      centered
      tall
      title={previewingFile ? (preview.path.split("/").pop() || preview.path) : t("workspaceTitle")}
      note={previewingFile ? preview.path : (context?.branch ? `${t("gitBranch")}: ${context.branch}` : machineName)}
      onBack={previewingFile ? () => { feel.select(); setPreview(null); } : undefined}
      onClose={onClose}
    >
      {!previewingFile ? (
        <View style={{ paddingHorizontal: space.l, paddingBottom: space.m }}>
          <Segmented<SubTab>
            label={t("workspaceTitle")}
            value={tab}
            onChange={setTab}
            options={[
              { value: "changes", label: t("tabChanges") },
              ...(canFiles ? [{ value: "files" as const, label: t("tabFiles") }] : []),
              { value: "control", label: t("tabControl") },
            ]}
          />
        </View>
      ) : null}

      {tab === "changes" ? (
        <SoftEnter key="changes" style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: space.l, gap: space.m }}>
          {context?.todos && context.todos.total > 0 ? (
            <Group title={`${t("todosTitle")} (${context.todos.done}/${context.todos.total})`}>
              <View style={{ paddingHorizontal: space.xl, gap: 6 }}>
                {context.todos.items.slice(0, 8).map((todo, idx) => (
                  <View key={idx} style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
                    <Icon name={todo.status === "completed" ? "check" : "list"} size={14} color={todo.status === "completed" ? c.ink3 : c.ink} />
                    <Text numberOfLines={1} style={[type.note, { color: todo.status === "completed" ? c.ink3 : c.ink, flex: 1, textDecorationLine: todo.status === "completed" ? "line-through" : "none" }]}>
                      {todo.content}
                    </Text>
                  </View>
                ))}
              </View>
            </Group>
          ) : null}

          {reviewTurns.length > 0 ? (
            <Group title={t("reviewHistory")}>
              <View style={{ paddingHorizontal: space.xl, gap: space.s }}>
                {reviewTurns.map((turn) => {
                  const isOpen = expandedTurn === turn.id;
                  const changes = turnChanges[turn.id];
                  return (
                    <View key={turn.id} style={{ borderRadius: 14, borderCurve: "continuous", borderWidth: HAIR, borderColor: cardBorder, backgroundColor: c.fill, overflow: "hidden" }}>
                      <Pressable
                        onPress={() => void toggleReviewTurn(turn.id)}
                        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: space.m, paddingVertical: space.s + 2, opacity: pressed ? 0.65 : 1 })}
                      >
                        <Text numberOfLines={1} style={[type.label, { color: c.ink, flex: 1 }]}>
                          {turn.title || t("untitled")}
                        </Text>
                        <Text style={[type.caption, { color: c.ink3 }]}>{t("chipFiles", { count: turn.changeCount })}</Text>
                        <RotatingChevron open={isOpen}>
                          <Icon name="down" size={13} color={c.ink3} />
                        </RotatingChevron>
                      </Pressable>
                      {isOpen ? (
                        <View style={{ borderTopWidth: HAIR, borderTopColor: c.line, paddingVertical: 4 }}>
                          {!changes ? (
                            <ActivityIndicator color={c.ink3} style={{ padding: space.m }} />
                          ) : !changes.length ? (
                            <Text style={[type.note, { color: c.ink3, paddingHorizontal: space.m, paddingVertical: space.s }]}>{t("noItems")}</Text>
                          ) : (
                            changes.map((item) => (
                              <View
                                key={item.snapshotId}
                                style={{ flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: space.m, paddingVertical: 6 }}
                              >
                                <Icon name="file" size={13} color={c.ink2} />
                                <Text numberOfLines={1} ellipsizeMode="middle" style={[type.codeSmall, { color: item.rolledBack ? c.ink3 : c.ink, flex: 1 }]}>
                                  {item.path}
                                </Text>
                                {item.rolledBack ? (
                                  <Text style={[type.micro, { color: c.ink3 }]}>{t("rolledBackBadge")}</Text>
                                ) : canRollback ? (
                                  <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={t("rollbackChange")}
                                    disabled={rollingBackId === item.snapshotId}
                                    onPress={() => void handleRollback(turn.id, item.snapshotId)}
                                    style={({ pressed }) => ({
                                      flexDirection: "row",
                                      alignItems: "center",
                                      gap: 4,
                                      paddingHorizontal: 8,
                                      paddingVertical: 4,
                                      borderRadius: radius.s,
                                      backgroundColor: c.surface,
                                      opacity: rollingBackId === item.snapshotId ? 0.45 : pressed ? 0.7 : 1,
                                    })}
                                  >
                                    <Icon name="undo" size={12} color={c.danger} />
                                    <Text style={[type.micro, { color: c.danger }]}>{t("rollbackChange")}</Text>
                                  </Pressable>
                                ) : null}
                              </View>
                            ))
                          )}
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            </Group>
          ) : null}

          {diffLoading && !diff ? (
            <ActivityIndicator color={c.ink3} style={{ padding: space.xxl }} />
          ) : !diff ? (
            <Empty icon="code" text={t("noItems")} />
          ) : !diff.repo ? (
            <Empty icon="folder" text={t("notGitRepo")} />
          ) : diff.clean || !diff.files.length ? (
            <Empty icon="check" text={t("workingTreeClean")} />
          ) : (
            <View style={{ paddingHorizontal: space.xl, gap: space.s }}>
              {diff.files.map((file) => {
                const isOpen = expandedFile === file.path;
                const expandable = !file.binary && !file.tooLarge && file.hunks.length > 0;
                return (
                  <View key={file.path} style={{ borderRadius: 14, borderCurve: "continuous", borderWidth: HAIR, borderColor: cardBorder, backgroundColor: c.fill, overflow: "hidden" }}>
                    <Pressable
                      disabled={!expandable}
                      onPress={() => { feel.select(); setExpandedFile(isOpen ? null : file.path); }}
                      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: 14, paddingVertical: 12, opacity: pressed && expandable ? 0.65 : 1 })}
                    >
                      <Icon name="file" size={15} color={c.ink2} />
                      <Text numberOfLines={1} ellipsizeMode="middle" style={[type.codeSmall, { color: c.ink, flex: 1 }]}>
                        {file.path}
                      </Text>
                      <View style={{ flexDirection: "row", gap: 4 }}>
                        {file.additions > 0 ? <Text style={[type.count, { fontFamily: mono, fontWeight: "600", color: "#1B7F3A" }]}>{`+${file.additions}`}</Text> : null}
                        {file.deletions > 0 ? <Text style={[type.count, { fontFamily: mono, fontWeight: "600", color: c.danger }]}>{`−${file.deletions}`}</Text> : null}
                      </View>
                      {expandable ? (
                        <RotatingChevron open={isOpen}>
                          <Icon name="down" size={13} color={c.ink3} />
                        </RotatingChevron>
                      ) : null}
                    </Pressable>
                    {isOpen ? (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ borderTopWidth: HAIR, borderTopColor: c.line, maxHeight: 280 }}>
                        <View style={{ paddingVertical: space.xs, minWidth: "100%" }}>
                          {file.hunks.map((hunk, hIdx) => (
                            <View key={hIdx}>
                              <Text style={[type.count, { fontFamily: mono, color: c.ink3, paddingHorizontal: space.m, paddingVertical: 2 }]}>{hunk.header}</Text>
                              {hunk.lines.map((line, lIdx) => (
                                <View
                                  key={lIdx}
                                  style={{
                                    flexDirection: "row",
                                    paddingHorizontal: space.m,
                                    paddingVertical: 1,
                                    backgroundColor: line.type === "add" ? c.added : line.type === "delete" ? c.dangerWash : undefined,
                                  }}
                                >
                                  <Text style={[type.count, { fontFamily: mono, width: 14, color: line.type === "add" ? "#1B7F3A" : line.type === "delete" ? c.danger : c.ink3 }]}>
                                    {line.type === "add" ? "+" : line.type === "delete" ? "−" : " "}
                                  </Text>
                                  <Text selectable style={[type.count, { fontFamily: mono, color: c.ink }]}>{line.text}</Text>
                                </View>
                              ))}
                            </View>
                          ))}
                        </View>
                      </ScrollView>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>
        </SoftEnter>
      ) : tab === "files" ? (
        <SoftEnter key={preview ? `file:${preview.path}` : `dir:${relPath}`} style={{ flex: 1 }}>
        {preview ? (
          <View style={{ flex: 1, paddingHorizontal: space.l, paddingBottom: space.m }}>
            <View style={{ flex: 1, borderRadius: 14, borderCurve: "continuous", backgroundColor: c.fill, borderWidth: HAIR, borderColor: cardBorder, overflow: "hidden" }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 14, paddingRight: 6, height: 36, borderBottomWidth: HAIR, borderBottomColor: cardBorder }}>
                <Text numberOfLines={1} ellipsizeMode="middle" style={[type.codeSmall, { color: c.ink3, flex: 1 }]}>{preview.path}</Text>
                {preview.content ? <CopyButton text={preview.content} size={14} box={30} /> : null}
              </View>
              <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14 }}>
                {preview.loading ? (
                  <ActivityIndicator color={c.ink3} style={{ padding: space.xl }} />
                ) : preview.kind === "text" && preview.content !== undefined ? (
                  <Text selectable style={[type.codeSmall, { lineHeight: 19, color: c.ink }]}>{preview.content}</Text>
                ) : (
                  <Text style={[type.note, { color: c.ink2 }]}>{t(preview.kind === "tooLarge" ? "fileTooLarge" : "fileBinary")}</Text>
                )}
              </ScrollView>
            </View>
          </View>
        ) : (
          <ScrollView style={{ flex: 1 }}>
            {relPath ? (
              <Pressable
                onPress={() => void loadDir(parentOf(relPath))}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: space.s,
                  paddingHorizontal: space.xl,
                  paddingVertical: space.s + 2,
                  borderBottomWidth: HAIR,
                  borderBottomColor: c.line,
                  backgroundColor: pressed ? c.fill : undefined,
                })}
              >
                <Icon name="back" size={16} color={c.ink2} />
                <Text style={[type.label, { color: c.ink2 }]}>{t("parentFolder")}</Text>
                <Text numberOfLines={1} ellipsizeMode="head" style={[type.codeSmall, { color: c.ink3, flex: 1 }]}>{relPath}</Text>
              </Pressable>
            ) : null}
            {filesLoading && !entries ? (
              <ActivityIndicator color={c.ink3} style={{ padding: space.xxl }} />
            ) : !entries?.length ? (
              <Empty icon="folder" text={t("noItems")} />
            ) : (
              entries.map((entry, index) => {
                const nextPath = relPath ? `${relPath}/${entry.name}` : entry.name;
                return (
                  <Row
                    key={entry.name}
                    icon={entry.kind === "dir" ? "folder" : "file"}
                    more={entry.kind === "dir"}
                    title={entry.name}
                    right={entry.kind === "file" ? <Text style={[type.note, { color: c.ink3, fontVariant: ["tabular-nums"] }]}>{formatBytes(entry.size)}</Text> : null}
                    last={index === entries.length - 1}
                    onPress={() => {
                      if (entry.kind === "dir") void loadDir(nextPath);
                      else void openFile(nextPath);
                    }}
                  />
                );
              })
            )}
          </ScrollView>
        )}
        </SoftEnter>
      ) : (
        <SoftEnter key="control" style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: space.xl, paddingBottom: space.l }}>
          {canConfigure ? (
            <View style={{ paddingHorizontal: space.xl, gap: space.l }}>
              <View style={{ gap: space.s }}>
                <Text style={[type.label, { color: c.ink2 }]}>{t("sessionMode")}</Text>
                <Segmented<SessionMode>
                  label={t("sessionMode")}
                  value={sessionMode}
                  onChange={(m) => void setMode(m)}
                  options={SESSION_MODES.map((m) => ({ value: m, label: t(`sessionMode_${m}`) }))}
                />
              </View>
              <View style={{ gap: space.s }}>
                <Text style={[type.label, { color: c.ink2 }]}>{t("sessionPermission")}</Text>
                <Segmented
                  label={t("sessionPermission")}
                  value={permMode}
                  onChange={(m) => void setPermission(m)}
                  options={PERM_MODES.map((m) => ({ value: m, label: t(`mode_${m}`) }))}
                />
              </View>
            </View>
          ) : null}

          {goal ? (
            <Group title={t("goalTitle")}>
              <View style={{ marginHorizontal: space.xl, padding: space.m, borderRadius: radius.m, backgroundColor: c.fill, gap: space.s }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.s }}>
                  <Text numberOfLines={2} style={[type.label, { color: c.ink, flex: 1 }]}>{goal.objective}</Text>
                  <Text style={[type.note, { color: goal.status === "active" ? c.signal : c.ink2 }]}>
                    {t(`goalStatus_${goal.status}`)}
                  </Text>
                </View>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.s }}>
                  {goal.status === "active" && link.supports("goal/setStatus") ? (
                    <Button icon="pause" label={t("goalPause")} onPress={() => void updateGoalStatus("paused")} style={{ flex: 1 }} />
                  ) : null}
                  {goal.status === "paused" && link.supports("goal/setStatus") ? (
                    <Button icon="play" label={t("goalResume")} kind="primary" onPress={() => void updateGoalStatus("active")} style={{ flex: 1 }} />
                  ) : null}
                  {(goal.status === "active" || goal.status === "paused") && link.supports("goal/setStatus") ? (
                    <Button kind="danger" label={t("goalAbandon")} onPress={() => void updateGoalStatus("abandoned")} style={{ flex: 1 }} />
                  ) : null}
                  {(goal.status === "achieved" || goal.status === "abandoned") && link.supports("goal/clear") ? (
                    <Button label={t("goalClear")} onPress={() => void clearGoal()} style={{ flex: 1 }} />
                  ) : null}
                </View>
              </View>
            </Group>
          ) : modeRun && (modeRun.state === "running" || modeRun.state === "paused" || modeRun.state === "waiting") && link.supports("mode/runControl") ? (
            <Group title={t("goalTitle")}>
              <View style={{ marginHorizontal: space.xl, padding: space.m, borderRadius: radius.m, backgroundColor: c.fill, gap: space.s }}>
                <Text numberOfLines={2} style={[type.label, { color: c.ink }]}>{modeRun.input || modeRun.modeId}</Text>
                <View style={{ flexDirection: "row", gap: space.s }}>
                  {modeRun.state === "paused" ? (
                    <Button icon="play" kind="primary" label={t("goalResume")} onPress={() => void controlModeRun("resume")} style={{ flex: 1 }} />
                  ) : (
                    <Button icon="pause" label={t("goalPause")} onPress={() => void controlModeRun("pause")} style={{ flex: 1 }} />
                  )}
                  <Button kind="danger" label={t("stop")} onPress={() => void controlModeRun("stop")} style={{ flex: 1 }} />
                </View>
              </View>
            </Group>
          ) : null}

          {canSubagents ? (
            <InsetGroup title={t("runningSubagents")}>
              {subagents === null ? (
                <ActivityIndicator color={c.ink3} style={{ padding: space.l }} />
              ) : !subagents.length ? (
                <Text style={[type.note, { color: c.ink3, paddingHorizontal: space.l, paddingVertical: space.m }]}>{t("noSubagents")}</Text>
              ) : (
                subagents.map((sub, idx) => (
                  <Row
                    key={sub.delegationId}
                    icon="agent"
                    title={sub.agentName}
                    note={[sub.status, sub.activeTool || sub.phase || ""].filter(Boolean).join(" · ")}
                    last={idx === subagents.length - 1}
                    right={
                      sub.status === "running" ? (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                          <Running size={13} />
                          {link.supports("subagentRun/stop") ? (
                            <IconButton name="close" label={t("stopSubagent")} size={16} box={36} color={c.danger} onPress={() => void stopSubagent(sub.delegationId)} />
                          ) : null}
                        </View>
                      ) : null
                    }
                  />
                ))
              )}
            </InsetGroup>
          ) : null}

          {canBg ? (
            <InsetGroup title={t("sessionTasks")}>
              {tasks === null ? (
                <ActivityIndicator color={c.ink3} style={{ padding: space.l }} />
              ) : !tasks.length ? (
                <Text style={[type.note, { color: c.ink3, paddingHorizontal: space.l, paddingVertical: space.m }]}>{t("noBackgroundTasks")}</Text>
              ) : (
                tasks.map((task, idx) => (
                  <Row
                    key={task.id}
                    icon="terminal"
                    title={task.command}
                    note={[t(task.state === "running" ? "taskRunning" : task.state === "failed" ? "taskFailed" : task.state === "stopped" ? "taskStopped" : "taskExited"), formatDuration(task.elapsedMs)].filter(Boolean).join(" · ")}
                    last={idx === tasks.length - 1}
                    right={
                      task.state === "running" ? (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                          <Running size={13} />
                          {link.supports("backgroundTask/stop") ? (
                            <IconButton name="close" label={t("stopTask")} size={16} box={36} color={c.danger} onPress={() => void stopTask(task.id)} />
                          ) : null}
                        </View>
                      ) : null
                    }
                  />
                ))
              )}
            </InsetGroup>
          ) : null}

          <View style={{ paddingHorizontal: space.l }}>
            <Button
              compact
              icon="sliders"
              label={t("openDesktopConsole")}
              onPress={() => {
                onClose();
                router.push(`/machine/${encodeURIComponent(machineId)}`);
              }}
            />
          </View>
        </ScrollView>
        </SoftEnter>
      )}
    </Sheet>
  );
}
