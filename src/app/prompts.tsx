import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { t } from "@/i18n";
import { useStore } from "@/lib/use-store";
import { STARTER_PROMPT_TEMPLATES, type PromptTemplate } from "@/models/prompts";
import { promptTemplates, removePromptTemplate, restoreStarterPromptTemplates, savePromptTemplate } from "@/models/registry";
import { space } from "@/theme";
import { Button, Empty, Field, GlassGroup, InsetGroup, Row } from "@/ui/controls";
import { feel } from "@/ui/feel";
import { Bar, Screen, column, underBars, useBarInset } from "@/ui/Screen";
import { Confirm, Sheet } from "@/ui/Sheet";
import { toast } from "@/ui/toast";

export function resolvePromptTemplate(item: PromptTemplate): { title: string; body: string } {
  if (!item.presetKey) return { title: item.title, body: item.body };
  const titleKey = `preset${item.presetKey}Title` as "presetSummarizeTitle";
  const bodyKey = `preset${item.presetKey}Body` as "presetSummarizeBody";
  return { title: t(titleKey), body: t(bodyKey) };
}

export default function PromptsScreen() {
  const top = useBarInset();
  const insets = useSafeAreaInsets();
  const list = useStore(promptTemplates);

  const [sheet, setSheet] = useState<"edit" | "delete" | null>(null);
  const [editing, setEditing] = useState<PromptTemplate | null>(null);
  const [title, setTitle] = useState("");
  const [shortcut, setShortcut] = useState("");
  const [body, setBody] = useState("");

  const openNew = () => {
    feel.select();
    setEditing(null);
    setTitle("");
    setShortcut("");
    setBody("");
    setSheet("edit");
  };

  const openEdit = (item: PromptTemplate) => {
    feel.select();
    const resolved = resolvePromptTemplate(item);
    setEditing(item);
    setTitle(resolved.title);
    setShortcut(item.shortcut);
    setBody(resolved.body);
    setSheet("edit");
  };

  const save = () => {
    if (!body.trim()) return;
    feel.select();
    savePromptTemplate({
      ...(editing ? { id: editing.id } : {}),
      title: title.trim() || shortcut.trim(),
      shortcut,
      body,
    });
    setSheet(null);
    toast(t("promptTemplateSavedToast"));
  };

  const remove = () => {
    if (!editing) return;
    removePromptTemplate(editing.id);
    setSheet(null);
    toast(t("promptTemplateRemovedToast"));
  };

  const missingStarters = STARTER_PROMPT_TEMPLATES.filter((s) => !list.some((item) => item.id === s.id)).length;

  const restoreStarters = () => {
    feel.select();
    const restored = restoreStarterPromptTemplates();
    if (restored > 0) toast(t("restoredStarterTemplatesToast", { count: restored }));
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen
        bar={(
          <Bar
            title={t("promptTemplatesTitle")}
            note={t("promptTemplatesNote")}
            right={<GlassGroup controls={[{ name: "plus", label: t("addPromptTemplate"), onPress: openNew }]} />}
          />
        )}
      >
        <ScrollView
          {...underBars(top, insets.bottom)}
          contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: insets.bottom + space.xxl, gap: space.l }]}
        >
          {!list.length ? (
            <Empty
              icon="zap"
              text={t("noItems")}
              action={<Button compact kind="primary" icon="plus" label={t("addPromptTemplate")} onPress={openNew} style={{ width: "100%" }} />}
            />
          ) : (
            <InsetGroup>
              {list.map((item) => {
                const resolved = resolvePromptTemplate(item);
                const preview = resolved.body.trim().replace(/\s+/g, " ");
                return (
                  <Row
                    key={item.id}
                    icon="zap"
                    more
                    title={resolved.title}
                    note={`/${item.shortcut} · ${preview}`}
                    onPress={() => openEdit(item)}
                  />
                );
              })}
              <Row last={!missingStarters} icon="plus" title={t("addPromptTemplate")} onPress={openNew} />
              {missingStarters > 0 ? (
                <Row last icon="restore" title={t("restoreStarterTemplates")} onPress={restoreStarters} />
              ) : null}
            </InsetGroup>
          )}
        </ScrollView>
      </Screen>

      <Sheet
        open={sheet === "edit"}
        docked
        centered
        tall
        keepKeyboard
        title={editing ? t("editPromptTemplate") : t("addPromptTemplate")}
        onClose={() => setSheet(null)}
      >
        <View style={{ flex: 1, paddingHorizontal: space.xl, gap: space.m }}>
          <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.m, paddingBottom: space.m }}>
            <Field
              label={t("promptTemplateName")}
              value={title}
              onChangeText={setTitle}
              maxLength={60}
            />
            <Field
              label={t("promptTemplateShortcut")}
              placeholder={t("promptTemplateShortcutHint")}
              value={shortcut}
              onChangeText={setShortcut}
              monospaced
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={32}
            />
            <Field
              label={t("promptTemplateBody")}
              placeholder={t("promptTemplateBodyHint")}
              value={body}
              onChangeText={setBody}
              multiline
              numberOfLines={8}
            />
          </ScrollView>
          <View style={{ flexDirection: "row", gap: space.s }}>
            {editing ? (
              <Button compact kind="danger" icon="remove" label={t("remove")} onPress={() => setSheet("delete")} />
            ) : null}
            {body.trim() ? (
              <Button
                compact
                icon="copy"
                label={t("copy")}
                onPress={() => {
                  feel.select();
                  void Clipboard.setStringAsync(body);
                  toast(t("copied"));
                }}
              />
            ) : null}
            <Button
              compact
              kind="primary"
              label={t("save")}
              disabled={!body.trim()}
              onPress={save}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </Sheet>

      <Confirm
        open={sheet === "delete" && editing !== null}
        title={t("remove")}
        text={editing ? resolvePromptTemplate(editing).title : ""}
        action={t("remove")}
        onClose={() => setSheet(null)}
        onConfirm={remove}
      />
    </View>
  );
}
