import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import { errorText, t } from "@/i18n";
import type { MachineLink } from "@/machines/link";
import { errorCode } from "@/machines/remote-conversation";
import { formatBytes, formatDuration } from "@/machines/tool-presentation";
import type { RacpResult } from "@/racp";
import { mono, radius, space, type, useTheme } from "@/theme";

import { Button, Empty, Group, HAIR, IconButton, Row, Segmented } from "./controls";
import { Icon } from "./Icon";
import { CopyButton } from "./Markdown";
import { RotatingChevron, SoftEnter } from "./motion";
import { Sheet } from "./Sheet";
import { Running } from "./Signs";
import { toast } from "./toast";

type SubTab = "changes" | "files" | "control";
const PERM_MODES = ["ask", "accept-edits", "auto"] as const;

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

/**
 * In-place workspace inspector & runtime control panel opened directly over a remote conversation:
 * - Changes: Git branch, checklist progress, and expandable file diffs (`workspace/diff` + `session/context`)
 * - Files: In-place project file browser & text preview (`workspace/list` + `workspace/read`)
 * - Controls: Session permission mode (`session/configure`), session background tasks, and 1-tap Desktop Console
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
  const { c } = useTheme();
  const router = useRouter();
  const [tab, setTab] = useState<SubTab>("changes");

  // Changes + context state
  const [context, setContext] = useState<RacpResult<"session/context"> | null>(null);
  const [diff, setDiff] = useState<{ repo: boolean; clean: boolean; files: DiffFile[] } | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [expandedFile, setExpandedFile] = useState<string | null>(null);

  // Files state
  const [relPath, setRelPath] = useState("");
  const [entries, setEntries] = useState<FsEntry[] | null>(null);
  const [filesLoading, setFilesLoading] = useState(false);
  const [preview, setPreview] = useState<{ path: string; kind: string; content?: string; loading: boolean } | null>(null);

  // Control state
  const [permMode, setPermMode] = useState<(typeof PERM_MODES)[number]>("ask");
  const [tasks, setTasks] = useState<BgTask[] | null>(null);

  const canDiff = link.supports("workspace/diff");
  const canFiles = link.supports("workspace/list") && link.supports("workspace/read");
  const canConfigure = link.supports("session/configure");
  const canBg = link.supports("backgroundTask/list");

  const loadChanges = useCallback(async () => {
    setDiffLoading(true);
    try {
      const [ctxRes, diffRes] = await Promise.all([
        link.supports("session/context") ? link.call("session/context", { sessionId }).catch(() => null) : Promise.resolve(null),
        canDiff ? link.call("workspace/diff", { sessionId }).catch(() => null) : Promise.resolve(null),
      ]);
      if (ctxRes) setContext(ctxRes);
      if (diffRes) setDiff(diffRes as { repo: boolean; clean: boolean; files: DiffFile[] });
    } finally {
      setDiffLoading(false);
    }
  }, [canDiff, link, sessionId]);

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
      const [sessRes, bgRes] = await Promise.all([
        link.supports("session/get") ? link.call("session/get", { sessionId }).catch(() => null) : Promise.resolve(null),
        canBg ? link.call("backgroundTask/list", {}).catch(() => null) : Promise.resolve(null),
      ]);
      if (sessRes?.session?.permissionMode) setPermMode(sessRes.session.permissionMode);
      if (bgRes) setTasks((bgRes.tasks as BgTask[]).filter((item) => item.sessionId === sessionId));
    } catch {
      // ignore transient error
    }
  }, [canBg, link, sessionId]);

  useEffect(() => {
    if (!open) {
      setExpandedFile(null);
      setPreview(null);
      return;
    }
    if (tab === "changes") void loadChanges();
    else if (tab === "files") void loadDir(relPath);
    else void loadControls();
  }, [loadChanges, loadControls, loadDir, open, relPath, tab]);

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

  const stopTask = async (id: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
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

  return (
    <Sheet open={open} title={t("workspaceTitle")} note={context?.branch ? `${t("gitBranch")}: ${context.branch}` : machineName} onClose={onClose} tall>
      <View style={{ paddingHorizontal: space.xl, paddingBottom: space.m }}>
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
                  <View key={file.path} style={{ borderRadius: radius.m, borderCurve: "continuous", borderWidth: HAIR, borderColor: c.line, backgroundColor: c.fill, overflow: "hidden" }}>
                    <Pressable
                      disabled={!expandable}
                      onPress={() => { void Haptics.selectionAsync(); setExpandedFile(isOpen ? null : file.path); }}
                      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: space.m, paddingVertical: space.m, opacity: pressed && expandable ? 0.65 : 1 })}
                    >
                      <Icon name="file" size={15} color={c.ink2} />
                      <Text numberOfLines={1} ellipsizeMode="middle" style={{ fontFamily: mono, fontSize: 12.5, color: c.ink, flex: 1 }}>
                        {file.path}
                      </Text>
                      <View style={{ flexDirection: "row", gap: 4 }}>
                        {file.additions > 0 ? <Text style={{ fontFamily: mono, fontSize: 11.5, fontWeight: "600", color: "#1B7F3A" }}>{`+${file.additions}`}</Text> : null}
                        {file.deletions > 0 ? <Text style={{ fontFamily: mono, fontSize: 11.5, fontWeight: "600", color: c.danger }}>{`−${file.deletions}`}</Text> : null}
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
                              <Text style={{ fontFamily: mono, fontSize: 11, color: c.ink3, paddingHorizontal: space.m, paddingVertical: 2 }}>{hunk.header}</Text>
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
                                  <Text style={{ fontFamily: mono, fontSize: 11.5, width: 14, color: line.type === "add" ? "#1B7F3A" : line.type === "delete" ? c.danger : c.ink3 }}>
                                    {line.type === "add" ? "+" : line.type === "delete" ? "−" : " "}
                                  </Text>
                                  <Text selectable style={{ fontFamily: mono, fontSize: 11.5, color: c.ink }}>{line.text}</Text>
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
          <View style={{ flex: 1, paddingHorizontal: space.xl, gap: space.s }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
              <IconButton name="back" label={t("back")} size={18} box={36} onPress={() => setPreview(null)} />
              <Text numberOfLines={1} ellipsizeMode="middle" style={{ fontFamily: mono, fontSize: 12.5, color: c.ink, flex: 1 }}>{preview.path}</Text>
              {preview.content ? <CopyButton text={preview.content} size={15} /> : null}
            </View>
            <ScrollView style={{ flex: 1, borderRadius: radius.m, backgroundColor: c.fill }} contentContainerStyle={{ padding: space.m }}>
              {preview.loading ? (
                <ActivityIndicator color={c.ink3} style={{ padding: space.xl }} />
              ) : preview.kind === "text" && preview.content !== undefined ? (
                <Text selectable style={{ fontFamily: mono, fontSize: 12, lineHeight: 18, color: c.ink }}>{preview.content}</Text>
              ) : (
                <Text style={[type.note, { color: c.ink2 }]}>{t(preview.kind === "tooLarge" ? "fileTooLarge" : "fileBinary")}</Text>
              )}
            </ScrollView>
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
                <Text numberOfLines={1} ellipsizeMode="head" style={{ fontFamily: mono, fontSize: 12, color: c.ink3, flex: 1 }}>{relPath}</Text>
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
            <View style={{ paddingHorizontal: space.xl, gap: space.s }}>
              <Text style={[type.label, { color: c.ink2 }]}>{t("sessionPermission")}</Text>
              <Segmented
                label={t("sessionPermission")}
                value={permMode}
                onChange={(m) => void setPermission(m)}
                options={PERM_MODES.map((m) => ({ value: m, label: t(`mode_${m}`) }))}
              />
            </View>
          ) : null}

          {canBg ? (
            <Group title={t("sessionTasks")}>
              {tasks === null ? (
                <ActivityIndicator color={c.ink3} style={{ padding: space.l }} />
              ) : !tasks.length ? (
                <Text style={[type.note, { color: c.ink2, paddingHorizontal: space.xl }]}>{t("noBackgroundTasks")}</Text>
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
            </Group>
          ) : null}

          <View style={{ paddingHorizontal: space.xl }}>
            <Button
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
