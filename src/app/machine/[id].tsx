import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";

import { t } from "@/i18n";
import { useStore } from "@/lib/use-store";
import type { MachineLink } from "@/machines/link";
import { readEndpoint, showEndpoint } from "@/machines/pairing";
import { links, machines, moveMachine, removeMachine, updateMachine } from "@/machines/registry";
import { needsUser, type Machine } from "@/machines/types";
import { deviceAccessLevel } from "@/racp";
import { radius, space, type, useTheme } from "@/theme";
import { Button, Empty, Field, Group, Row } from "@/ui/controls";
import { Icon } from "@/ui/Icon";
import { troubleText } from "@/ui/Plate";
import { RenameSheet } from "@/ui/RenameSheet";
import { Header, Screen } from "@/ui/Screen";
import { Sheet } from "@/ui/Sheet";

function Address({ value, onSave }: { value: string; onSave(endpoint: string): void }) {
  const [text, setText] = useState(value);
  const [wrong, setWrong] = useState(false);
  const save = () => { const endpoint = readEndpoint(text); if (endpoint) onSave(endpoint); else setWrong(true); };
  return (
    <View style={{ padding: space.l, paddingTop: space.s, gap: space.l }}>
      <Field label={t("address")} value={text} monospaced autoFocus autoCapitalize="none" autoCorrect={false} keyboardType="url" error={wrong ? t("addressInvalid") : null} onChangeText={(next) => { setText(next); setWrong(false); }} onSubmitEditing={save} />
      <Button kind="primary" label={t("save")} disabled={!text.trim() || text.trim() === value} onPress={save} />
    </View>
  );
}

function Details({ machine, link }: { machine: Machine; link: MachineLink }) {
  const { c } = useTheme();
  const router = useRouter();
  const { status, version, roles } = useStore(link.state);
  const [sheet, setSheet] = useState<"rename" | "address" | null>(null);
  const close = () => setSheet(null);
  const value = (text: string) => <Text numberOfLines={1} style={[type.row, { color: c.ink2, fontWeight: "400", flexShrink: 1 }]}>{text}</Text>;
  const remove = () => Alert.alert(t("removeMachine"), t(status === "online" ? "removeMachineBody" : "removeOffline"), [
    { text: t("cancel"), style: "cancel" },
    { text: t("remove"), style: "destructive", onPress: () => { router.back(); void removeMachine(machine.id); } },
  ]);
  return (
    <View style={{ flex: 1 }}>
      <Screen header={<Header title="" />}>
        <ScrollView contentContainerStyle={{ padding: space.l, paddingTop: 0, gap: space.xxl }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.l, paddingHorizontal: space.xs }}>
            <View style={{ width: 60, height: 60, borderRadius: radius.l, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}><Icon name={machine.kind} size={30} color={c.onInk} /></View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>{machine.name}</Text>
              <Text style={[type.note, { color: needsUser(status) ? c.danger : c.ink2 }]}>{troubleText(status, machine.name)}</Text>
            </View>
          </View>
          {status === "refused" || status === "identity" ? <Button kind="primary" label={t("pairAgain")} onPress={() => router.push("/pair")} /> : null}
          <Group>
            <Row title={t("rename")} onPress={() => setSheet("rename")} right={value(machine.name)} />
            <Row title={t("address")} onPress={() => setSheet("address")} right={value(showEndpoint(machine.endpoints[0] ?? ""))} last={!roles.length} />
            {roles.length ? <Row title={t("access")} right={value(t(`access_${deviceAccessLevel(roles)}`))} last={!version} /> : null}
            {version ? <Row title={t("version")} right={value(version)} last /> : null}
          </Group>
          <Group><Row danger last icon="remove" title={t("removeMachine")} onPress={remove} /></Group>
        </ScrollView>
      </Screen>
      <RenameSheet open={sheet === "rename"} value={machine.name} onClose={close} onSave={(name) => updateMachine(machine.id, { name })} />
      <Sheet open={sheet === "address"} title={t("changeAddress")} onClose={close}><Address value={showEndpoint(machine.endpoints[0] ?? "")} onSave={(endpoint) => { close(); moveMachine(machine.id, endpoint); }} /></Sheet>
    </View>
  );
}

export default function MachineScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const machine = useStore(machines).find((entry) => entry.id === id);
  const link = useStore(links).get(id);
  return machine && link ? <Details machine={machine} link={link} /> : <Screen header={<Header title="" />}><Empty text={t("err_offline")} /></Screen>;
}
