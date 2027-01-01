import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";

import { errorText, t } from "@/i18n";
import { newId } from "@/lib/id";
import type { MachineLink } from "@/machines/link";
import { errorCode } from "@/machines/remote-conversation";
import type { LanProject } from "@/racp";
import { mono, radius, space, type, useTheme } from "@/theme";
import { Button, Empty, Field, Group, HAIR, IconButton, Row } from "@/ui/controls";
import { Icon } from "@/ui/Icon";
import { ScalePressable } from "@/ui/motion";
import { RenameSheet } from "@/ui/RenameSheet";
import { column, underBars } from "@/ui/Screen";
import { Confirm, Sheet } from "@/ui/Sheet";
import { toast } from "@/ui/toast";

type BrowseState = { path: string; parent?: string; entries: Array<{ name: string; path: string }> };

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
    <Sheet open={open} title={title} note={dir?.path ?? null} onClose={onClose} tall>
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
          <Text numberOfLines={1} ellipsizeMode="head" style={{ fontFamily: mono, fontSize: 12, color: c.ink3, flex: 1 }}>
            {dir.parent}
          </Text>
        </Pressable>
      ) : null}

      {loading && !dir ? (
        <ActivityIndicator color={c.ink3} style={{ padding: space.xxl }} />
      ) : error ? (
        <Empty text={error} action={<Button label={t("retry")} onPress={() => void load(dir?.path)} />} />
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
          <Button kind="primary" label={actionLabel} busy={busy} disabled={loading || busy} onPress={() => void confirm()} />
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
  const [sheet, setSheet] = useState<"action" | "rename" | "remove" | "browse" | "clone" | "cloneDir" | null>(null);
  const [cloneUrl, setCloneUrl] = useState("");
  const [cloneParent, setCloneParent] = useState("");
  const [cloning, setCloning] = useState(false);

  const canOrganize = link.supports("project/organize");
  const canBrowse = link.supports("project/browse") && link.supports("project/register");
  const canRemove = link.supports("project/remove");
  const canClone = link.supports("project/clone") && link.supports("project/browse");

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

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        {...underBars(top, bottom)}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void load()} progressViewOffset={top} tintColor={c.ink3} />}
        contentContainerStyle={[column, { paddingTop: top + space.s, paddingBottom: bottom + space.xxl, gap: space.l }]}
      >
        {(canBrowse || canClone) ? (
          <View style={{ flexDirection: "row", gap: space.s, paddingHorizontal: space.xl }}>
            {canBrowse ? (
              <Button icon="folderPlus" label={t("addProjectFolder")} onPress={() => setSheet("browse")} style={{ flex: 1 }} />
            ) : null}
            {canClone ? (
              <Button icon="branch" label={t("cloneRepo")} onPress={() => setSheet("clone")} style={{ flex: 1 }} />
            ) : null}
          </View>
        ) : null}

        <View style={{ flexDirection: "row", gap: space.s, paddingHorizontal: space.xl }}>
          {([false, true] as const).map((flag) => {
            const active = archived === flag;
            return (
              <ScalePressable
                key={String(flag)}
                scaleTo={0.95}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => { void Haptics.selectionAsync(); setArchived(flag); }}
                style={{
                  height: 32,
                  paddingHorizontal: 14,
                  borderRadius: 16,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: active ? c.ink : c.fill,
                }}
              >
                <Text style={[type.label, { color: active ? c.onInk : c.ink2 }]}>{t(flag ? "archivedProjects" : "activeProjects")}</Text>
              </ScalePressable>
            );
          })}
        </View>

        {projects === null ? (
          <ActivityIndicator color={c.ink3} style={{ padding: space.xxl }} />
        ) : !projects.length ? (
          <Empty icon="folder" text={t("noProjects")} />
        ) : (
          <Group>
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
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      {project.pinned ? <Icon name="pin" size={14} color={c.ink2} /> : null}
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
                    void Haptics.selectionAsync();
                    setSelected(project);
                    setSheet("action");
                  }}
                />
              );
            })}
          </Group>
        )}
      </ScrollView>

      <Sheet open={sheet === "action" && selected !== null} title={selected?.label ?? ""} note={selectedPath ?? null} onClose={() => setSheet(null)}>
        {selected ? (
          <>
            {!archived ? (
              <Row icon="compose" title={t("startInProject")} onPress={() => { setSheet(null); router.push(`/new?on=${encodeURIComponent(link.machine.id)}&project=${encodeURIComponent(selected.id)}`); }} />
            ) : null}
            {canOrganize ? (
              <Row icon={selected.pinned ? "unpin" : "pin"} title={t(selected.pinned ? "unpin" : "pin")} onPress={() => { setSheet(null); void organize(selected, { pinned: !selected.pinned }); }} />
            ) : null}
            {canOrganize ? (
              <Row icon="rename" title={t("rename")} onPress={() => setSheet("rename")} />
            ) : null}
            {canOrganize ? (
              <Row
                last={!(canRemove && selectedPath)}
                icon={archived ? "restore" : "archive"}
                title={t(archived ? "restore" : "archive")}
                onPress={() => { setSheet(null); void organize(selected, { archived: !archived }); }}
              />
            ) : null}
            {canRemove && selectedPath ? (
              <Row last danger icon="remove" title={t("removeProject")} onPress={() => setSheet("remove")} />
            ) : null}
          </>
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

      <Sheet open={sheet === "clone"} title={t("cloneRepo")} onClose={() => setSheet(null)} keepKeyboard>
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
              paddingHorizontal: space.m,
              borderRadius: radius.m,
              backgroundColor: pressed ? c.pressed : c.fill,
            })}
          >
            <Icon name="folder" size={18} color={c.ink2} />
            <Text numberOfLines={1} ellipsizeMode="head" style={{ fontFamily: mono, fontSize: 13, color: cloneParent ? c.ink : c.ink2, flex: 1 }}>
              {cloneParent || t("addProjectFolder")}
            </Text>
            <Icon name="next" size={16} color={c.ink3} />
          </Pressable>
          <Button kind="primary" label={cloning ? t("cloning") : t("cloneRepo")} busy={cloning} disabled={!cloneUrl.trim() || !cloneParent.trim() || cloning} onPress={() => void runClone()} />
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
    </View>
  );
}
