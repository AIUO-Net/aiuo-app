import { feel } from "../feel";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { FlatList, Pressable, ScrollView, Text, View } from "react-native";

import { errorText, t } from "@/i18n";
import { newId } from "@/lib/id";
import type { MachineLink } from "@/machines/link";
import { errorCode } from "@/machines/remote-conversation";
import type { LanProject, RacpResult } from "@/racp";
import { mono, radius, space, type, useTheme } from "@/theme";
import { AiuoLoadingStage } from "@/ui/AiuoLoader";
import { AiuoRefresh } from "@/ui/AiuoRefresh";
import { Button, Empty, Field, HAIR, IconButton, InsetGroup, Row, Segmented, Skeleton } from "@/ui/controls";
import { Icon } from "@/ui/Icon";
import { RenameSheet } from "@/ui/RenameSheet";
import { column, underBars } from "@/ui/Screen";
import { Confirm, Sheet } from "@/ui/Sheet";
import { toast } from "@/ui/toast";

type BrowseState = { path: string; parent?: string; entries: Array<{ name: string; path: string }> };
type MemoryEntry = NonNullable<RacpResult<"project/memoryGet">["memory"]["entries"]>[number];

function FolderBrowserSheet({
  open,
  title,
  actionLabel,
  link,
  onClose,
  onSelect,
}: {
  open: boolean;
  title: string;
  actionLabel: string;
  link: MachineLink;
  onClose(): void;
  onSelect(path: string): Promise<void> | void;
}) {
  const { c } = useTheme();
  const [dir, setDir] = useState<BrowseState | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (path?: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await link.call("project/browse", path ? { path } : {});
      setDir(res);
    } catch (err) {
      setError(errorText(errorCode(err)));
    } finally {
      setLoading(false);
    }
  }, [link]);

  useEffect(() => {
    if (open) void load();
    else { setDir(null); setError(null); setBusy(false); }
  }, [load, open]);

  const confirm = async () => {
    if (!dir || busy) return;
    setBusy(true);
    try {
      await onSelect(dir.path);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} docked centered title={title} note={dir?.path ?? null} onClose={onClose} tall>
      {dir?.parent ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => void load(dir.parent)}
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
          <Text numberOfLines={1} ellipsizeMode="head" style={[type.codeSmall, { color: c.ink3, flex: 1 }]}>
            {dir.parent}
          </Text>
        </Pressable>
      ) : null}

      {loading && !dir ? (
        <Skeleton rows={6} />
      ) : error ? (
        <Empty text={error} action={<Button compact kind="primary" label={t("retry")} onPress={() => void load(dir?.path)} style={{ width: "100%" }} />} />
      ) : (
        <FlatList
          data={dir?.entries ?? []}
          keyExtractor={({ path }) => path}
          style={{ flex: 1 }}
          ListEmptyComponent={<Empty icon="folder" text={t("emptyFolder")} />}
          renderItem={({ item, index }) => (
            <Row
              icon="folder"
              more
              title={item.name}
              last={index === (dir?.entries.length ?? 0) - 1}
              onPress={() => void load(item.path)}
            />
          )}
        />
      )}

      {dir ? (
        <View style={{ paddingHorizontal: space.xl, paddingTop: space.m, borderTopWidth: HAIR, borderTopColor: c.line }}>
          <Button compact kind="primary" label={actionLabel} busy={busy} disabled={loading || busy} onPress={() => void confirm()} />
        </View>
      ) : null}
    </Sheet>
  );
}

export function ProjectsTab({ link, top, bottom }: { link: MachineLink; top: number; bottom: number }) {
  const { c } = useTheme();
  const router = useRouter();
  const [archived, setArchived] = useState(false);
  const [projects, setProjects] = useState<LanProject[] | null>(null);
  const [pathsById, setPathsById] = useState<Map<string, string>>(new Map());
  const [pulling, setPulling] = useState(false);
  const [selected, setSelected] = useState<LanProject | null>(null);
  const [sheet, setSheet] = useState<"action" | "rename" | "remove" | "browse" | "clone" | "cloneDir" | "memory" | "instructions" | null>(null);
  const [cloneUrl, setCloneUrl] = useState("");
  const [cloneParent, setCloneParent] = useState("");
  const [cloning, setCloning] = useState(false);

  // Project memory & instructions editor state
  const [memoryEntries, setMemoryEntries] = useState<MemoryEntry[]>([]);
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [memorySaving, setMemorySaving] = useState(false);
  const [instructionsText, setInstructionsText] = useState("");
  const [instructionsPath, setInstructionsPath] = useState<string | null>(null);
  const [instructionsLoading, setInstructionsLoading] = useState(false);
  const [instructionsSaving, setInstructionsSaving] = useState(false);

  const canOrganize = link.supports("project/organize");
  const canBrowse = link.supports("project/browse") && link.supports("project/register");
  const canRemove = link.supports("project/remove");
  const canClone = link.supports("project/clone") && link.supports("project/browse");
  const canMemory = link.supports("project/memoryGet") && link.supports("project/memorySave");
  const canProjectInstructions = link.supports("agent/instructionsGet") && link.supports("agent/instructionsSave");

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setPulling(true);
    try {
      const [page, groupsRes] = await Promise.all([
        link.call("project/catalog", archived ? { archived: true } : {}),
        link.supports("projectGroup/list") ? link.call("projectGroup/list", {}).catch(() => null) : Promise.resolve(null),
      ]);
      setProjects(page.items);
      if (groupsRes?.groups) {
        setPathsById(new Map(groupsRes.groups.filter((g) => g.primaryPath).map((g) => [g.id, g.primaryPath!])));
      }
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setPulling(false);
    }
  }, [archived, link]);

  useEffect(() => { setProjects(null); void load(true); }, [load]);

  const organize = async (project: LanProject, change: { name: string } | { pinned: boolean } | { archived: boolean }) => {
    try {
      await link.call("project/organize", { projectId: project.id, revision: project.revision, ...change }, { idempotencyKey: newId() });
      if ("pinned" in change) toast(t(change.pinned ? "pinnedToast" : "unpinnedToast"));
      else if ("name" in change) toast(t("renamedToast"));
      else toast(t(change.archived ? "archivedToast" : "restoredToast"));
      void load(true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const removeProject = async (project: LanProject) => {
    const path = pathsById.get(project.id);
    if (!path) return;
    try {
      await link.call("project/remove", { path });
      toast(t("projectRemovedToast"));
      void load(true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const registerFolder = async (path: string) => {
    try {
      const { project } = await link.call("project/register", { path });
      setSheet(null);
      toast(t("projectAddedToast", { name: project.label }));
      void load(true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  const runClone = async () => {
    const url = cloneUrl.trim();
    const parentPath = cloneParent.trim();
    if (!url || !parentPath || cloning) return;
    setCloning(true);
    try {
      const res = await link.call("project/clone", { url, parentPath }, { idempotencyKey: newId(), timeoutMs: 120_000 });
      setSheet(null);
      setCloneUrl("");
      toast(t("clonedToast", { name: res.name }));
      void load(true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setCloning(false);
    }
  };

  const selectedPath = selected ? pathsById.get(selected.id) : undefined;

  const openMemoryEditor = async (path: string) => {
    setSheet("memory");
    setMemoryLoading(true);
    try {
      const res = await link.call("project/memoryGet", { projectPath: path });
      const entries = res.memory.entries?.length
        ? res.memory.entries
        : res.memory.content?.trim()
          ? [{ id: newId(), title: selected?.label ?? "Memory", content: res.memory.content.trim() }]
          : [];
      setMemoryEntries(entries);
    } catch (err) {
      toast(errorText(errorCode(err)));
      setMemoryEntries([]);
    } finally {
      setMemoryLoading(false);
    }
  };

  const saveMemory = async () => {
    if (!selectedPath || memorySaving) return;
    setMemorySaving(true);
    try {
      const cleaned = memoryEntries
        .map((e) => ({ id: e.id || newId(), title: e.title.trim(), content: e.content.trim() }))
        .filter((e) => e.title || e.content);
      await link.call("project/memorySave", { projectPath: selectedPath, entries: cleaned });
      toast(t("memorySavedToast"));
      setSheet(null);
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setMemorySaving(false);
    }
  };

  const openInstructionsEditor = async (path: string) => {
    setSheet("instructions");
    setInstructionsLoading(true);
    setInstructionsPath(null);
    try {
      const res = await link.call("agent/instructionsGet", { projectPath: path });
      setInstructionsText(res.project?.content ?? "");
      setInstructionsPath(res.project?.path ?? `${path}/AGENTS.md`);
    } catch (err) {
      toast(errorText(errorCode(err)));
      setInstructionsText("");
    } finally {
      setInstructionsLoading(false);
    }
  };

  const saveInstructions = async () => {
    if (!selectedPath || instructionsSaving) return;
    setInstructionsSaving(true);
    try {
      await link.call("agent/instructionsSave", { scope: "project", projectPath: selectedPath, content: instructionsText });
      toast(t("instructionsSavedToast"));
      setSheet(null);
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setInstructionsSaving(false);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <AiuoRefresh refreshing={pulling} onRefresh={() => void load()} top={top}>
        {(refreshProps) => (
      <ScrollView
        {...underBars(top, bottom)}
        {...refreshProps}
        contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: bottom + space.xxl, gap: space.l }]}
      >
        {(canBrowse || canClone) ? (
          <View style={{ flexDirection: "row", gap: 10, paddingHorizontal: space.l }}>
            {canBrowse ? (
              <Button compact icon="folderPlus" label={t("addProjectFolder")} onPress={() => setSheet("browse")} style={{ flex: 1 }} />
            ) : null}
            {canClone ? (
              <Button compact icon="branch" label={t("cloneRepo")} onPress={() => setSheet("clone")} style={{ flex: 1 }} />
            ) : null}
          </View>
        ) : null}

        <View style={{ paddingHorizontal: space.l }}>
          <Segmented<"active" | "archived">
            label={t("tabProjects")}
            value={archived ? "archived" : "active"}
            onChange={(next) => setArchived(next === "archived")}
            options={[
              { value: "active", label: t("activeProjects") },
              { value: "archived", label: t("archivedProjects") },
            ]}
          />
        </View>

        {projects === null ? (
          <Skeleton rows={4} />
        ) : !projects.length ? (
          <Empty icon="folder" text={t("noProjects")} />
        ) : (
          <InsetGroup>
            {projects.map((project, index) => {
              const path = pathsById.get(project.id);
              return (
                <Row
                  key={project.id}
                  icon="folder"
                  title={project.label}
                  note={path ?? null}
                  last={index === projects.length - 1}
                  right={
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      {project.pinned ? <Icon name="pin" size={14} color={c.ink3} /> : null}
                      {!archived ? (
                        <IconButton
                          name="compose"
                          label={t("startInProject")}
                          size={18}
                          box={36}
                          color={c.ink2}
                          onPress={() => router.push(`/new?on=${encodeURIComponent(link.machine.id)}&project=${encodeURIComponent(project.id)}`)}
                        />
                      ) : null}
                    </View>
                  }
                  onPress={() => {
                    feel.select();
                    setSelected(project);
                    setSheet("action");
                  }}
                />
              );
            })}
          </InsetGroup>
        )}
      </ScrollView>
        )}
      </AiuoRefresh>

      <Sheet open={sheet === "action" && selected !== null} docked centered title={selected?.label ?? ""} note={selectedPath ?? null} onClose={() => setSheet(null)}>
        {selected ? (
          <View style={{ paddingTop: space.xs, gap: space.m }}>
            <InsetGroup>
              {!archived ? (
                <Row icon="compose" title={t("startInProject")} last={!canOrganize} onPress={() => { setSheet(null); router.push(`/new?on=${encodeURIComponent(link.machine.id)}&project=${encodeURIComponent(selected.id)}`); }} />
              ) : null}
              {canOrganize ? (
                <Row icon={selected.pinned ? "unpin" : "pin"} title={t(selected.pinned ? "unpin" : "pin")} onPress={() => { setSheet(null); void organize(selected, { pinned: !selected.pinned }); }} />
              ) : null}
              {canOrganize ? (
                <Row icon="rename" title={t("rename")} onPress={() => setSheet("rename")} />
              ) : null}
              {canOrganize ? (
                <Row
                  last
                  icon={archived ? "restore" : "archive"}
                  title={t(archived ? "restore" : "archive")}
                  onPress={() => { setSheet(null); void organize(selected, { archived: !archived }); }}
                />
              ) : null}
            </InsetGroup>
            {selectedPath && (canMemory || canProjectInstructions) ? (
              <InsetGroup>
                {canMemory ? (
                  <Row
                    icon="layers"
                    more
                    title={t("projectMemory")}
                    note={t("projectMemoryNote")}
                    last={!canProjectInstructions}
                    onPress={() => void openMemoryEditor(selectedPath)}
                  />
                ) : null}
                {canProjectInstructions ? (
                  <Row
                    last
                    icon="file"
                    more
                    title={t("projectInstructions")}
                    note={t("projectInstructionsNote")}
                    onPress={() => void openInstructionsEditor(selectedPath)}
                  />
                ) : null}
              </InsetGroup>
            ) : null}
            {canRemove && selectedPath ? (
              <InsetGroup>
                <Row last danger icon="remove" title={t("removeProject")} onPress={() => setSheet("remove")} />
              </InsetGroup>
            ) : null}
          </View>
        ) : null}
      </Sheet>

      <RenameSheet
        open={sheet === "rename" && selected !== null}
        value={selected?.label ?? ""}
        onClose={() => setSheet(null)}
        onSave={(name) => { if (selected) void organize(selected, { name }); }}
      />

      <Confirm
        open={sheet === "remove" && selected !== null}
        title={t("removeProject")}
        text={t("removeProjectBody")}
        action={t("remove")}
        onClose={() => setSheet(null)}
        onConfirm={() => { if (selected) void removeProject(selected); }}
      />

      <FolderBrowserSheet
        open={sheet === "browse"}
        title={t("addProjectFolder")}
        actionLabel={t("addCurrentFolder")}
        link={link}
        onClose={() => setSheet(null)}
        onSelect={registerFolder}
      />

      <Sheet open={sheet === "clone"} docked centered title={t("cloneRepo")} onClose={() => setSheet(null)} keepKeyboard>
        <View style={{ paddingHorizontal: space.xl, gap: space.l }}>
          <Field
            label={t("repoUrl")}
            value={cloneUrl}
            onChangeText={setCloneUrl}
            placeholder={t("repoUrlHint")}
            monospaced
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => setSheet("cloneDir")}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: space.m,
              minHeight: 48,
              paddingHorizontal: space.m + 2,
              borderRadius: radius.m,
              borderCurve: "continuous",
              borderWidth: HAIR,
              borderColor: c.line,
              backgroundColor: pressed ? c.pressed : c.fill,
            })}
          >
            <Icon name="folder" size={18} color={c.ink2} />
            <Text numberOfLines={1} ellipsizeMode="head" style={[type.code, { color: cloneParent ? c.ink : c.ink2, flex: 1 }]}>
              {cloneParent || t("addProjectFolder")}
            </Text>
            <Icon name="next" size={16} color={c.ink3} />
          </Pressable>
          <Button compact kind="primary" label={cloning ? t("cloning") : t("cloneRepo")} busy={cloning} disabled={!cloneUrl.trim() || !cloneParent.trim() || cloning} onPress={() => void runClone()} />
        </View>
      </Sheet>

      <FolderBrowserSheet
        open={sheet === "cloneDir"}
        title={t("addProjectFolder")}
        actionLabel={t("done")}
        link={link}
        onClose={() => setSheet("clone")}
        onSelect={(path) => { setCloneParent(path); setSheet("clone"); }}
      />

      <Sheet
        open={sheet === "memory" && selected !== null}
        docked
        centered
        tall
        keepKeyboard
        title={t("projectMemory")}
        note={selected?.label ?? null}
        onClose={() => setSheet(null)}
      >
        {memoryLoading ? (
          <AiuoLoadingStage size={24} padding={space.xxl} />
        ) : (
          <View style={{ flex: 1 }}>
            <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.l, paddingBottom: space.l, gap: space.m }}>
              {!memoryEntries.length ? (
                <Empty icon="layers" text={t("noItems")} />
              ) : (
                memoryEntries.map((entry, idx) => (
                  <View
                    key={entry.id}
                    style={{
                      borderRadius: 14,
                      borderCurve: "continuous",
                      borderWidth: HAIR,
                      borderColor: c.line,
                      backgroundColor: c.fill,
                      padding: space.m,
                      gap: space.s,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
                      <View style={{ flex: 1 }}>
                        <Field
                          label={t("memoryTitlePlaceholder")}
                          placeholder={t("memoryTitlePlaceholder")}
                          value={entry.title}
                          onChangeText={(next) => setMemoryEntries((prev) => prev.map((e, i) => (i === idx ? { ...e, title: next } : e)))}
                        />
                      </View>
                      <IconButton
                        name="remove"
                        label={t("remove")}
                        size={16}
                        box={36}
                        color={c.danger}
                        onPress={() => {
                          feel.warn();
                          setMemoryEntries((prev) => prev.filter((_, i) => i !== idx));
                        }}
                      />
                    </View>
                    <Field
                      label={t("memoryBodyPlaceholder")}
                      placeholder={t("memoryBodyPlaceholder")}
                      value={entry.content}
                      multiline
                      numberOfLines={3}
                      onChangeText={(next) => setMemoryEntries((prev) => prev.map((e, i) => (i === idx ? { ...e, content: next } : e)))}
                    />
                  </View>
                ))
              )}
              <Button
                compact
                icon="plus"
                label={t("addMemoryEntry")}
                onPress={() => {
                  feel.select();
                  setMemoryEntries((prev) => [...prev, { id: newId(), title: "", content: "" }]);
                }}
              />
            </ScrollView>
            <View style={{ paddingHorizontal: space.xl, paddingTop: space.m, borderTopWidth: HAIR, borderTopColor: c.line }}>
              <Button compact kind="primary" label={t("save")} busy={memorySaving} disabled={memorySaving} onPress={() => void saveMemory()} />
            </View>
          </View>
        )}
      </Sheet>

      <Sheet
        open={sheet === "instructions" && selected !== null}
        docked
        centered
        tall
        keepKeyboard
        title={t("projectInstructions")}
        note={instructionsPath ?? selectedPath ?? null}
        onClose={() => setSheet(null)}
      >
        {instructionsLoading ? (
          <AiuoLoadingStage size={24} padding={space.xxl} />
        ) : (
          <View style={{ flex: 1, paddingHorizontal: space.xl, gap: space.m }}>
            <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
              <Field
                label={t("projectInstructions")}
                placeholder={t("customInstructionsPlaceholder")}
                value={instructionsText}
                onChangeText={setInstructionsText}
                monospaced
                multiline
                numberOfLines={12}
              />
            </ScrollView>
            <Button compact kind="primary" label={t("save")} busy={instructionsSaving} disabled={instructionsSaving} onPress={() => void saveInstructions()} />
          </View>
        )}
      </Sheet>
    </View>
  );
}
