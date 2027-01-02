import * as Clipboard from "expo-clipboard";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, Keyboard, Share, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { t } from "@/i18n";
import { when } from "@/lib/time";
import { useStore } from "@/lib/use-store";
import { formatBytes } from "@/machines/tool-presentation";
import type { DeviceDirEntry } from "@/models/device-files";
import {
  deleteWorkspaceFile,
  deviceFilesEnabled,
  deviceFilesExecutor,
  deviceFilesStatus,
  refreshDeviceFilesStatus,
  saveWorkspaceFile,
  workspaceFiles,
} from "@/models/registry";
import { normalizeWorkspacePath } from "@/models/tools";
import type { WorkspaceFile } from "@/models/types";
import { space, type, useTheme } from "@/theme";
import { Foot, LINE } from "@/ui/Composer";
import { Button, Empty, Field, GlassButton, GlassGroup, HAIR, InsetGroup, Row, Search, Segmented, Skeleton, Tag } from "@/ui/controls";
import { Bar, OverForm, Screen, column, underBars, useBarInset, useLow } from "@/ui/Screen";
import { Confirm } from "@/ui/Sheet";
import { toast } from "@/ui/toast";

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

type Tab = "sandbox" | "device";
const TABS: readonly Tab[] = ["sandbox", "device"];

function duplicatePathOf(path: string): string {
  const dot = path.lastIndexOf(".");
  const slash = path.lastIndexOf("/");
  if (dot > slash + 1) return `${path.slice(0, dot)}-copy${path.slice(dot)}`;
  return `${path}-copy`;
}

function FileEditor({
  mode,
  initialPath,
  initialContent,
  isNew,
  onSave,
  onDuplicate,
  onDelete,
  onClose,
}: {
  mode: Tab;
  initialPath: string;
  initialContent: string;
  isNew: boolean;
  onSave(path: string, content: string): Promise<boolean> | boolean;
  onDuplicate?(targetPath: string, content: string): void;
  onDelete?(path: string): Promise<void> | void;
  onClose(): void;
}) {
  const { c } = useTheme();
  const top = useBarInset();
  const low = useLow();
  const [foot, setFoot] = useState(LINE);
  const [pathInput, setPathInput] = useState(initialPath);
  const [content, setContent] = useState(initialContent);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [discarding, setDiscarding] = useState(false);

  const normalizedSandbox = mode === "sandbox" ? normalizeWorkspacePath(pathInput) : pathInput.trim() || null;
  const pathError = mode === "sandbox" && pathInput.trim() && !normalizedSandbox ? t("workspaceInvalidPath") : null;
  const dirty = pathInput !== initialPath || content !== initialContent;
  const canSave = Boolean(normalizedSandbox && !saving);
  const lineCount = content ? content.split("\n").length : 0;
  const metaText = t("workspaceEditorMeta", {
    lines: lineCount,
    chars: content.length,
    size: formatBytes(byteLength(content)) || "0 B",
  });

  const handleClose = () => {
    if (dirty) {
      setDiscarding(true);
    } else {
      onClose();
    }
  };

  const save = async () => {
    if (!normalizedSandbox) return;
    Keyboard.dismiss();
    setSaving(true);
    try {
      const ok = await onSave(normalizedSandbox, content);
      if (ok) {
        toast(t("workspaceSavedToast"));
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  const copyContent = () => {
    void Clipboard.setStringAsync(content);
    toast(t("copied"));
  };

  const shareContent = async () => {
    if (!content) return;
    try {
      await Share.share({ message: content, title: initialPath.split("/").at(-1) || initialPath });
    } catch {
      copyContent();
    }
  };

  return (
    <Screen
      bar={(
        <Bar
          title={isNew ? t("workspaceNewFile") : initialPath.split("/").at(-1) || initialPath}
          note={isNew ? metaText : initialPath}
          leave={handleClose}
          right={content ? (
            <GlassGroup
              controls={[
                { name: "copy", label: t("copy"), onPress: copyContent },
                { name: "download", label: t("workspaceShareFile"), onPress: () => void shareContent() },
              ]}
            />
          ) : null}
        />
      )}
    >
      <KeyboardAwareScrollView
        bottomOffset={low ? space.xs : foot + space.l}
        {...underBars(top, foot)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        style={{ flex: 1 }}
        contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: foot + space.xxl, gap: space.xl }]}
      >
        <InsetGroup>
          <View style={{ padding: space.l, gap: space.l }}>
            <Field
              label={t("workspaceFilePath")}
              value={pathInput}
              onChangeText={setPathInput}
              monospaced
              autoCapitalize="none"
              autoCorrect={false}
              editable={mode === "sandbox" || isNew}
              placeholder={mode === "sandbox" ? "notes/todo.md" : "device://Documents/note.md"}
              error={pathError}
            />
            <Field
              label={t("workspaceFileContent")}
              value={content}
              onChangeText={setContent}
              monospaced
              multiline
              placeholder={t("workspaceContentHint")}
              style={{ minHeight: 280, textAlignVertical: "top" }}
            />
            <Text style={[type.caption, { color: c.ink3, fontVariant: ["tabular-nums"] }]}>{metaText}</Text>
          </View>
        </InsetGroup>
        {!isNew && onDuplicate ? (
          <InsetGroup>
            <Row
              icon="copy"
              last
              title={t("workspaceDuplicateFile")}
              onPress={() => onDuplicate(duplicatePathOf(initialPath), content)}
            />
          </InsetGroup>
        ) : null}
        {!isNew && onDelete ? (
          <InsetGroup>
            <Row icon="remove" danger last title={t("workspaceDeleteFile")} onPress={() => setRemoving(true)} />
          </InsetGroup>
        ) : null}
      </KeyboardAwareScrollView>
      <OverForm>
        <Foot onSize={setFoot}>
          <Button kind="primary" label={t("save")} busy={saving} disabled={!canSave} onPress={() => void save()} />
        </Foot>
      </OverForm>
      <Confirm
        open={discarding}
        title={t("unsavedChangesTitle")}
        text={t("unsavedChangesBody")}
        action={t("unsavedDiscard")}
        onClose={() => setDiscarding(false)}
        onConfirm={() => { setDiscarding(false); onClose(); }}
      />
      {!isNew && onDelete ? (
        <Confirm
          open={removing}
          title={t("workspaceDeleteFile")}
          text={t("deleteChatConfirm")}
          action={t("deleteIt")}
          onClose={() => setRemoving(false)}
          onConfirm={() => {
            void Promise.resolve(onDelete(initialPath)).then(() => {
              toast(t("deletedToast"));
              onClose();
            });
          }}
        />
      ) : null}
    </Screen>
  );
}

export default function WorkspaceScreen() {
  const { c, dark } = useTheme();
  const cardBorder = dark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.055)";
  const top = useBarInset();
  const insets = useSafeAreaInsets();
  const files = useStore(workspaceFiles);
  const realEnabled = useStore(deviceFilesEnabled);
  const realStatus = useStore(deviceFilesStatus);
  const showTabs = realEnabled && deviceFilesExecutor.supported;

  const [tab, setTab] = useState<Tab>("sandbox");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{ mode: Tab; path: string; content: string; isNew: boolean } | null>(null);

  // Device file browser state
  const [dirPath, setDirPath] = useState<string | null>(null);
  const [dirStack, setDirStack] = useState<string[]>([]);
  const [entries, setEntries] = useState<DeviceDirEntry[]>([]);
  const [loadingDir, setLoadingDir] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);

  const loadDir = useCallback(async (targetPath: string) => {
    setLoadingDir(true);
    setDirError(null);
    try {
      const res = await deviceFilesExecutor.listDir(targetPath);
      if (res.ok) {
        setDirPath(res.path ?? targetPath);
        setEntries(res.entries);
      } else {
        setDirError(res.error ?? t("err_FAILED"));
        setEntries([]);
      }
    } finally {
      setLoadingDir(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "device") {
      void refreshDeviceFilesStatus();
    }
  }, [tab]);

  const filteredSandbox = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return files;
    return files.filter((file) => file.path.toLowerCase().includes(q) || file.content.toLowerCase().includes(q));
  }, [files, query]);

  const totalSandboxBytes = useMemo(() => files.reduce((sum, f) => sum + byteLength(f.content), 0), [files]);

  const openDeviceFile = async (entry: DeviceDirEntry) => {
    if (entry.isDirectory) {
      if (dirPath) setDirStack((prev) => [...prev, dirPath]);
      await loadDir(entry.path);
      return;
    }
    const res = await deviceFilesExecutor.readFile(entry.path);
    if (!res.ok || res.content === undefined) {
      toast(res.error ?? t("err_FAILED"));
      return;
    }
    setEditing({ mode: "device", path: res.path ?? entry.path, content: res.content, isNew: false });
  };

  if (editing) {
    return (
      <FileEditor
        mode={editing.mode}
        initialPath={editing.path}
        initialContent={editing.content}
        isNew={editing.isNew}
        onSave={async (targetPath, nextContent) => {
          if (editing.mode === "sandbox") {
            if (!editing.isNew && editing.path !== targetPath) deleteWorkspaceFile(editing.path);
            return Boolean(saveWorkspaceFile(targetPath, nextContent));
          }
          const res = await deviceFilesExecutor.writeFile(targetPath, nextContent);
          if (!res.ok) {
            toast(res.error ?? t("err_FAILED"));
            return false;
          }
          if (dirPath) void loadDir(dirPath);
          return true;
        }}
        onDuplicate={editing.mode === "sandbox" ? (dupPath, dupContent) => {
          const normalized = normalizeWorkspacePath(dupPath);
          if (!normalized) return;
          saveWorkspaceFile(normalized, dupContent);
          toast(t("workspaceDuplicatedToast", { path: normalized }));
          setEditing({ mode: "sandbox", path: normalized, content: dupContent, isNew: false });
        } : undefined}
        onDelete={async (targetPath) => {
          if (editing.mode === "sandbox") {
            deleteWorkspaceFile(targetPath);
          } else {
            await deviceFilesExecutor.deleteFile(targetPath);
            if (dirPath) void loadDir(dirPath);
          }
        }}
        onClose={() => setEditing(null)}
      />
    );
  }

  const createFile = () => {
    if (tab === "sandbox") {
      setEditing({ mode: "sandbox", path: "", content: "", isNew: true });
    } else {
      const base = dirPath ?? realStatus?.documentsPath ?? "device://Documents";
      const sep = base.endsWith("/") ? "" : "/";
      setEditing({ mode: "device", path: `${base}${sep}untitled.md`, content: "", isNew: true });
    }
  };

  const tabSwitcher = showTabs ? (
    <View style={{ paddingHorizontal: space.l, paddingBottom: space.m }}>
      <Segmented<Tab>
        label={t("localWorkspace")}
        value={tab}
        onChange={(next) => { setTab(next); setQuery(""); }}
        options={TABS.map((value) => ({ value, label: t(value === "sandbox" ? "workspaceTabSandbox" : "workspaceTabDevice") }))}
      />
    </View>
  ) : undefined;

  const cardShell = (first: boolean, last: boolean) => ({
    marginHorizontal: space.l,
    backgroundColor: dark ? c.fill : c.rail,
    borderLeftWidth: HAIR,
    borderRightWidth: HAIR,
    borderTopWidth: first ? HAIR : 0,
    borderBottomWidth: last ? HAIR : 0,
    borderColor: cardBorder,
    borderTopLeftRadius: first ? 18 : 0,
    borderTopRightRadius: first ? 18 : 0,
    borderBottomLeftRadius: last ? 18 : 0,
    borderBottomRightRadius: last ? 18 : 0,
    borderCurve: "continuous" as const,
    overflow: "hidden" as const,
  });

  return (
    <Screen
      bar={(
        <Bar
          title={t("localWorkspace")}
          note={tab === "sandbox"
            ? (files.length ? `${t("chipFiles", { count: files.length })} · ${formatBytes(totalSandboxBytes) || "0 B"}` : undefined)
            : (dirPath ?? t("workspaceReadOnlyBanner"))}
          right={<GlassButton name="plus" label={t("workspaceNewFile")} onPress={createFile} />}
        />
      )}
    >
      {tab === "sandbox" ? (
        <FlatList<WorkspaceFile>
          data={filteredSandbox}
          keyExtractor={(item) => item.path}
          {...underBars(top, insets.bottom)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: insets.bottom + space.xxl, flexGrow: filteredSandbox.length ? 0 : 1 }]}
          ListHeaderComponent={(
            <View>
              {tabSwitcher}
              {files.length > 4 || query.trim() ? (
                <View style={{ flexDirection: "row", paddingHorizontal: space.l, paddingBottom: space.m }}>
                  <Search value={query} onChange={setQuery} placeholder={t("workspaceSearch")} />
                </View>
              ) : null}
            </View>
          )}
          ListEmptyComponent={(
            <View style={{ flex: 1, justifyContent: "center" }}>
              <Empty
                icon="folder"
                text={query.trim() ? t("noMatches") : t("workspaceEmpty")}
                note={query.trim() ? undefined : t("workspaceEmptyNote")}
                action={!query.trim() ? <Button compact kind="primary" icon="plus" label={t("workspaceNewFile")} onPress={createFile} style={{ width: "100%" }} /> : undefined}
              />
            </View>
          )}
          renderItem={({ item, index }) => (
            <View style={cardShell(index === 0, index === filteredSandbox.length - 1)}>
              <Row
                icon="file"
                more
                title={item.path}
                note={`${formatBytes(byteLength(item.content)) || "0 B"} · ${when(new Date(item.updatedAt).toISOString())}`}
                right={<Tag label={`${item.content.split("\n").length}L`} />}
                last={index === filteredSandbox.length - 1}
                onPress={() => setEditing({ mode: "sandbox", path: item.path, content: item.content, isNew: false })}
              />
            </View>
          )}
        />
      ) : dirPath === null ? (
        <FlatList
          data={realStatus?.authorizedFolders ?? []}
          keyExtractor={(item) => item.id}
          {...underBars(top, insets.bottom)}
          contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: insets.bottom + space.xxl, flexGrow: (realStatus?.authorizedFolders.length ?? 0) ? 0 : 1 }]}
          ListHeaderComponent={tabSwitcher}
          ListEmptyComponent={<View style={{ flex: 1, justifyContent: "center" }}><Empty icon="folder" text={t("noItems")} /></View>}
          renderItem={({ item, index }) => (
            <View style={cardShell(index === 0, index === (realStatus?.authorizedFolders.length ?? 0) - 1)}>
              <Row
                icon="folder"
                more
                title={item.name}
                note={item.path}
                last={index === (realStatus?.authorizedFolders.length ?? 0) - 1}
                onPress={() => {
                  setDirStack([]);
                  void loadDir(item.path);
                }}
              />
            </View>
          )}
        />
      ) : (
        <FlatList
          data={entries}
          keyExtractor={(item) => item.path}
          {...underBars(top, insets.bottom)}
          contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: insets.bottom + space.xxl, flexGrow: entries.length ? 0 : 1 }]}
          ListHeaderComponent={(
            <View style={{ paddingBottom: space.m }}>
              {tabSwitcher}
              <InsetGroup>
                <Row
                  last
                  icon="back"
                  title={t("workspaceParentDir")}
                  note={dirPath}
                  onPress={() => {
                    const prev = dirStack.at(-1);
                    if (prev) {
                      setDirStack((stack) => stack.slice(0, -1));
                      void loadDir(prev);
                    } else {
                      setDirPath(null);
                      setEntries([]);
                    }
                  }}
                />
              </InsetGroup>
            </View>
          )}
          ListEmptyComponent={loadingDir
            ? <Skeleton />
            : <View style={{ flex: 1, justifyContent: "center" }}><Empty icon="folder" text={dirError ?? t("emptyFolder")} /></View>}
          renderItem={({ item, index }) => (
            <View style={cardShell(index === 0, index === entries.length - 1)}>
              <Row
                icon={item.isDirectory ? "folder" : "file"}
                more={item.isDirectory}
                title={item.name}
                note={item.isDirectory ? undefined : `${formatBytes(item.size) || "0 B"}`}
                last={index === entries.length - 1}
                onPress={() => void openDeviceFile(item)}
              />
            </View>
          )}
        />
      )}
    </Screen>
  );
}
