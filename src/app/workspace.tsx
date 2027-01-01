import * as Clipboard from "expo-clipboard";
import { useMemo, useState } from "react";
import { FlatList, Keyboard, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { t } from "@/i18n";
import { when } from "@/lib/time";
import { useStore } from "@/lib/use-store";
import { formatBytes } from "@/machines/tool-presentation";
import { deleteWorkspaceFile, saveWorkspaceFile, workspaceFiles } from "@/models/registry";
import { normalizeWorkspacePath } from "@/models/tools";
import type { WorkspaceFile } from "@/models/types";
import { space, type, useTheme } from "@/theme";
import { Foot, LINE } from "@/ui/Composer";
import { Button, Empty, Field, GlassButton, Row, Search } from "@/ui/controls";
import { Bar, OverForm, Screen, column, underBars, useBarInset, useLow } from "@/ui/Screen";
import { Confirm } from "@/ui/Sheet";
import { toast } from "@/ui/toast";

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

function FileEditor({
  initial,
  onClose,
}: {
  initial: WorkspaceFile | null;
  onClose(): void;
}) {
  const top = useBarInset();
  const low = useLow();
  const [foot, setFoot] = useState(LINE);
  const [pathInput, setPathInput] = useState(initial?.path ?? "");
  const [content, setContent] = useState(initial?.content ?? "");
  const [removing, setRemoving] = useState(false);

  const normalized = normalizeWorkspacePath(pathInput);
  const pathError = pathInput.trim() && !normalized ? t("workspaceInvalidPath") : null;
  const canSave = Boolean(normalized);

  const save = () => {
    if (!normalized) return;
    Keyboard.dismiss();
    if (initial && initial.path !== normalized) {
      deleteWorkspaceFile(initial.path);
    }
    saveWorkspaceFile(normalized, content);
    toast(t("workspaceSavedToast"));
    onClose();
  };

  const copyContent = () => {
    void Clipboard.setStringAsync(content);
    toast(t("copied"));
  };

  return (
    <Screen
      bar={(
        <Bar
          title={initial ? initial.path : t("workspaceNewFile")}
          leave={onClose}
          right={content ? <GlassButton name="copy" label={t("copy")} onPress={copyContent} /> : null}
        />
      )}
    >
      <KeyboardAwareScrollView
        bottomOffset={low ? space.xs : foot + space.l}
        {...underBars(top, foot)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        style={{ flex: 1 }}
        contentContainerStyle={[column, { paddingTop: top + space.s, paddingBottom: foot + space.xl, gap: space.xl }]}
      >
        <View style={{ paddingHorizontal: space.xl, gap: space.xl }}>
          <Field
            label={t("workspaceFilePath")}
            value={pathInput}
            onChangeText={setPathInput}
            monospaced
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="notes/todo.md"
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
        </View>
        {initial ? <Row danger last title={t("workspaceDeleteFile")} onPress={() => setRemoving(true)} /> : null}
      </KeyboardAwareScrollView>
      <OverForm>
        <Foot onSize={setFoot}>
          <Button kind="primary" label={t("save")} disabled={!canSave} onPress={save} />
        </Foot>
      </OverForm>
      {initial ? (
        <Confirm
          open={removing}
          title={t("workspaceDeleteFile")}
          text={t("deleteChatConfirm")}
          action={t("deleteIt")}
          onClose={() => setRemoving(false)}
          onConfirm={() => {
            deleteWorkspaceFile(initial.path);
            toast(t("deletedToast"));
            onClose();
          }}
        />
      ) : null}
    </Screen>
  );
}

export default function WorkspaceScreen() {
  const { c } = useTheme();
  const top = useBarInset();
  const insets = useSafeAreaInsets();
  const files = useStore(workspaceFiles);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{ mode: "new" } | { mode: "edit"; file: WorkspaceFile } | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return files;
    return files.filter((file) => file.path.toLowerCase().includes(q) || file.content.toLowerCase().includes(q));
  }, [files, query]);

  const totalBytes = useMemo(() => files.reduce((sum, f) => sum + byteLength(f.content), 0), [files]);

  if (editing) {
    return <FileEditor initial={editing.mode === "edit" ? editing.file : null} onClose={() => setEditing(null)} />;
  }

  return (
    <Screen
      bar={(
        <Bar
          title={t("localWorkspace")}
          note={files.length ? `${t("chipFiles", { count: files.length })} · ${formatBytes(totalBytes) || "0 B"}` : undefined}
          right={<GlassButton name="plus" label={t("workspaceNewFile")} onPress={() => setEditing({ mode: "new" })} />}
        />
      )}
    >
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.path}
        {...underBars(top, insets.bottom)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[column, { paddingTop: top + space.s, paddingBottom: insets.bottom + space.xxl }]}
        ListHeaderComponent={files.length > 4 || query.trim() ? (
          <View style={{ flexDirection: "row", paddingHorizontal: space.xl, paddingBottom: space.m }}>
            <Search value={query} onChange={setQuery} placeholder={t("workspaceSearch")} />
          </View>
        ) : undefined}
        ListEmptyComponent={(
          <Empty
            icon="folder"
            text={query.trim() ? t("noMatches") : t("workspaceEmpty")}
            note={query.trim() ? undefined : t("workspaceEmptyNote")}
            action={!query.trim() ? <Button kind="primary" icon="plus" label={t("workspaceNewFile")} onPress={() => setEditing({ mode: "new" })} /> : undefined}
          />
        )}
        renderItem={({ item, index }) => (
          <Row
            icon="file"
            more
            title={item.path}
            note={`${formatBytes(byteLength(item.content)) || "0 B"} · ${when(new Date(item.updatedAt).toISOString())}`}
            right={<Text style={[type.note, { color: c.ink3 }]}>{`${item.content.split("\n").length}L`}</Text>}
            last={index === filtered.length - 1}
            onPress={() => setEditing({ mode: "edit", file: item })}
          />
        )}
      />
    </Screen>
  );
}
