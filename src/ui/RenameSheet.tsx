import { useState } from "react";
import { View } from "react-native";

import { t } from "@/i18n";
import { space } from "@/theme";

import { Button, Field } from "./controls";
import { Sheet } from "./Sheet";

function Form({ value, onSave }: { value: string; onSave(name: string): void }) {
  const [name, setName] = useState(value);
  const ready = name.trim() !== "" && name.trim() !== value;
  return (
    <View style={{ paddingHorizontal: space.xl, paddingTop: space.xs, gap: space.l }}>
      <Field titled label={t("machineName")} value={name} onChangeText={setName} autoFocus selectTextOnFocus maxLength={120} returnKeyType="done" onSubmitEditing={() => { if (ready) onSave(name.trim()); }} />
      <Button kind="primary" label={t("save")} disabled={!ready} onPress={() => onSave(name.trim())} />
    </View>
  );
}

export function RenameSheet({ open, value, onClose, onSave }: { open: boolean; value: string; onClose(): void; onSave(name: string): void }) {
  return <Sheet open={open} title={t("rename")} onClose={onClose}><Form value={value} onSave={(name) => { onClose(); onSave(name); }} /></Sheet>;
}
