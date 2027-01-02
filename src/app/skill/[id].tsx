import { useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { Keyboard, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { t } from "@/i18n";
import { useStore } from "@/lib/use-store";
import { importSkillUrl, removeSkill, saveSkill, skills } from "@/models/registry";
import { parseSkillMarkdown } from "@/models/skills";
import type { SkillRecord } from "@/models/types";
import { space, type, useTheme } from "@/theme";
import { Foot, LINE } from "@/ui/Composer";
import { Button, Field, InsetGroup, Row, Tag, Toggle } from "@/ui/controls";
import { Icon } from "@/ui/Icon";
import { Bar, OverForm, Screen, column, underBars, useBarInset, useLeave, useLow } from "@/ui/Screen";
import { Confirm } from "@/ui/Sheet";
import { toast } from "@/ui/toast";

const SAMPLE_SKILL = `---
name: my-skill
description: Describe when the agent should load and apply this skill
---

# Instructions

Write step-by-step guidance here.
`;

function SkillForm({ initial, saved }: { initial: SkillRecord | null; saved: boolean }) {
  const { c } = useTheme();
  const leave = useLeave();
  const top = useBarInset();
  const low = useLow();
  const [foot, setFoot] = useState(LINE);

  const [urlInput, setUrlInput] = useState(initial?.sourceUrl ?? "");
  const [raw, setRaw] = useState(initial?.raw ?? "");
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  const parsed = useMemo(() => (raw.trim() ? parseSkillMarkdown(raw) : null), [raw]);
  const canSave = Boolean(raw.trim());

  const doImport = async () => {
    if (!urlInput.trim()) return;
    Keyboard.dismiss();
    setImporting(true);
    setImportError(null);
    try {
      const loaded = await importSkillUrl(urlInput.trim());
      setRaw(loaded.raw);
      setUrlInput(loaded.url);
      toast(t("skillImportedToast", { name: loaded.name }));
    } catch (failure) {
      setImportError(failure instanceof Error ? failure.message : t("err_FAILED"));
    } finally {
      setImporting(false);
    }
  };

  const save = () => {
    if (!raw.trim()) return;
    saveSkill({
      ...(initial ? { id: initial.id } : {}),
      raw,
      ...(urlInput.trim() ? { sourceUrl: urlInput.trim() } : {}),
      enabled,
    });
    leave();
  };

  return (
    <Screen bar={<Bar title={saved && initial ? initial.name : t("addSkill")} />}>
      <KeyboardAwareScrollView
        bottomOffset={low ? space.xs : foot + space.l}
        {...underBars(top, foot)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        style={{ flex: 1 }}
        contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: foot + space.xxl, gap: space.xl }]}
      >
        <InsetGroup>
          <View style={{ padding: space.l, gap: space.m }}>
            <Field
              label={t("skillUrl")}
              value={urlInput}
              onChangeText={(next) => { setUrlInput(next); setImportError(null); }}
              monospaced
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="https://github.com/.../SKILL.md"
              error={importError}
            />
            <Button compact icon="download" label={t("skillImport")} busy={importing} disabled={!urlInput.trim()} onPress={() => void doImport()} />
          </View>
        </InsetGroup>

        {parsed ? (
          <InsetGroup>
            <View style={{ padding: space.l, gap: space.s }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
                <Icon name="sparkles" size={16} color={c.ink} />
                <Text style={[type.row, { color: c.ink, fontWeight: "600", flex: 1 }]} numberOfLines={1}>{parsed.name}</Text>
                <Tag label={`/${parsed.name}`} />
              </View>
              {parsed.description ? <Text style={[type.note, { color: c.ink2, lineHeight: 19 }]}>{parsed.description}</Text> : null}
              <Text style={[type.caption, { color: c.ink3, fontWeight: "400" }]}>{t("skillHint", { name: parsed.name })}</Text>
            </View>
          </InsetGroup>
        ) : null}

        <InsetGroup>
          <View style={{ padding: space.l }}>
            <Field
              label={t("skillContent")}
              value={raw}
              onChangeText={setRaw}
              monospaced
              multiline
              placeholder={SAMPLE_SKILL}
              style={{ minHeight: 220, textAlignVertical: "top" }}
            />
          </View>
        </InsetGroup>

        <InsetGroup>
          <Row
            last
            icon="sparkles"
            title={t("skillEnabled")}
            right={<Toggle label={t("skillEnabled")} value={enabled} onChange={setEnabled} />}
          />
        </InsetGroup>

        {saved && initial ? (
          <InsetGroup>
            <Row icon="remove" danger last title={t("removeSkill")} onPress={() => setRemoving(true)} />
          </InsetGroup>
        ) : null}
      </KeyboardAwareScrollView>
      <OverForm>
        <Foot onSize={setFoot}>
          <Button kind="primary" label={t("save")} disabled={!canSave} onPress={save} />
        </Foot>
      </OverForm>
      {initial ? (
        <Confirm
          open={removing}
          title={t("removeSkill")}
          text={t("removeSkillBody")}
          action={t("remove")}
          onClose={() => setRemoving(false)}
          onConfirm={() => { leave(); removeSkill(initial.id); }}
        />
      ) : null}
    </Screen>
  );
}

export default function SkillScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const existing = useStore(skills).find((entry) => entry.id === id) ?? null;
  const [first] = useState(existing);
  const target = existing ?? first;
  return <SkillForm initial={target} saved={Boolean(target)} />;
}
