import { useState } from "react";
import { View } from "react-native";

import { t } from "@/i18n";
import { space, useTheme } from "@/theme";

import { Button, Field, IconButton } from "./controls";
import { Sheet } from "./Sheet";

function Form({ value, onSave }: { value: string; onSave(name: string): void }) {
  const { c } = useTheme();
  const [name, setName] = useState(value);
  const trimmed = name.trim();
  const ready = trimmed !== "" && trimmed !== value.trim();
  return (
    <View style={{ paddingHorizontal: space.xl, paddingTop: space.xs, gap: space.l }}>
      <Field
        titled
        label={t("machineName")}
        value={name}
        onChangeText={setName}
        autoFocus
        selectTextOnFocus
        maxLength={120}
        returnKeyType="done"
        onSubmitEditing={() => { if (ready) onSave(trimmed); }}
        right={name ? <IconButton name="close" label={t("clear")} size={16} color={c.ink3} onPress={() => setName("")} /> : null}
      />
      <Button compact kind="primary" label={t("save")} disabled={!ready} onPress={() => onSave(trimmed)} />
    </View>
  );
}

export function RenameSheet({ open, value, onClose, onSave }: { open: boolean; value: string; onClose(): void; onSave(name: string): void }) {
  return (
    <Sheet open={open} docked centered title={t("rename")} onClose={onClose} keepKeyboard>
      <Form key={open ? `open:${value}` : "closed"} value={value} onSave={(name) => { onClose(); onSave(name); }} />
    </Sheet>
  );
}
