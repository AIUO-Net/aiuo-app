import { useLocalSearchParams, useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { Linking, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Line } from "react-native-svg";

import { t } from "@/i18n";
import { useStore } from "@/lib/use-store";
import type { MachineLink } from "@/machines/link";
import { readEndpoint, showEndpoint } from "@/machines/pairing";
import { links, machines, moveMachine, removeMachine, updateMachine } from "@/machines/registry";
import { needsUser, type LinkStatus, type Machine } from "@/machines/types";
import { deviceAccessLevel } from "@/racp";
import { mono, space, type, useTheme } from "@/theme";
import { Button, Empty, Field, Row } from "@/ui/controls";
import { Icon, type IconName } from "@/ui/Icon";
import { STATUS_COPY, troubleText } from "@/ui/Places";
import { RenameSheet } from "@/ui/RenameSheet";
import { Bar, Screen, column, underBars, useBarInset, useLeave } from "@/ui/Screen";
import { Confirm, Sheet } from "@/ui/Sheet";

const LEVELS = ["view", "operate", "approve", "full"] as const;

function Address({ value, onSave }: { value: string; onSave(endpoint: string): void }) {
  const [text, setText] = useState(value);
  const [wrong, setWrong] = useState(false);
  const save = () => { const endpoint = readEndpoint(text); if (endpoint) onSave(endpoint); else setWrong(true); };
  return (
    <View style={{ paddingHorizontal: space.xl, paddingTop: space.xs, gap: space.l }}>
      <Field titled label={t("address")} value={text} monospaced autoFocus autoCapitalize="none" autoCorrect={false} keyboardType="url" error={wrong ? t("addressInvalid") : null} onChangeText={(next) => { setText(next); setWrong(false); }} onSubmitEditing={save} />
      <Button kind="primary" label={t("save")} disabled={!text.trim() || text.trim() === value} onPress={save} />
    </View>
  );
}

/** This phone, the computer and what is between them: one encrypted line while they talk, a broken one where they do not. */
function Wire({ machine, status }: { machine: Machine; status: LinkStatus }) {
  const { c } = useTheme();
  const online = status === "online";
  const bad = needsUser(status);
  const ink = bad ? c.danger : online ? c.ink : c.ink3;
  const end = (icon: IconName, solid: boolean) => (
    <View style={{ width: 68, height: 68, borderRadius: 21, borderCurve: "continuous", alignItems: "center", justifyContent: "center", backgroundColor: solid ? c.ink : c.fill }}><Icon name={icon} size={30} color={solid ? c.onInk : c.ink} weight={1.5} /></View>
  );
  return (
    <View accessible accessibilityLabel={[machine.name, troubleText(status, machine.name)].join("，")} style={{ flexDirection: "row", justifyContent: "center", paddingHorizontal: space.xxl, paddingVertical: space.xl }}>
      {end("phone", false)}
      <View style={{ flex: 1, maxWidth: 200, height: 68, marginHorizontal: space.m, alignItems: "center", justifyContent: "center" }}>
        <Svg width="100%" height={2} style={{ position: "absolute" }}><Line x1="0" y1="1" x2="100%" y2="1" stroke={ink} strokeWidth={1.5} strokeLinecap="round" {...(online ? {} : { strokeDasharray: "2 7" })} /></Svg>
        <View style={{ paddingHorizontal: space.s, backgroundColor: c.plate }}><Icon name={online ? "lock" : bad ? "warning" : "unplug"} size={18} color={ink} /></View>
        <Text numberOfLines={1} style={[type.note, { position: "absolute", top: 48, color: bad ? c.danger : c.ink2 }]}>{t(STATUS_COPY[status])}</Text>
      </View>
      {end(machine.kind, true)}
    </View>
  );
}

/** What this phone may do there, out of all a computer can grant. */
function Access({ level }: { level: (typeof LEVELS)[number] }) {
  const { c } = useTheme();
  const at = LEVELS.indexOf(level);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.m }}>
      <Text style={{ fontSize: 15, lineHeight: 21, color: c.ink2 }}>{t(`access_${level}`)}</Text>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 3 }}>
        {LEVELS.map((entry, index) => <View key={entry} style={{ width: 5, height: 7 + index * 3, borderRadius: 1.5, backgroundColor: index <= at ? c.ink : c.pressed }} />)}
      </View>
    </View>
  );
}

function Details({ machine, link, first }: { machine: Machine; link: MachineLink; first: "address" | null }) {
  const { c } = useTheme();
  const router = useRouter();
  const leave = useLeave();
  const top = useBarInset();
  const insets = useSafeAreaInsets();
  const { status, version, roles } = useStore(link.state);
  const [sheet, setSheet] = useState<"rename" | "address" | "remove" | null>(first);
  const close = () => setSheet(null);
  const address = showEndpoint(machine.endpoints[0] ?? "");
  const value = (text: string, plain?: boolean): ReactNode => <Text numberOfLines={1} ellipsizeMode="middle" style={[{ color: c.ink2, flexShrink: 1, maxWidth: "66%" }, plain ? { fontSize: 15, lineHeight: 21 } : { fontFamily: mono, fontSize: 14, lineHeight: 20 }]}>{text}</Text>;
  return (
    <View style={{ flex: 1 }}>
      <Screen bar={<Bar title={machine.name} />}>
        <ScrollView {...underBars(top, insets.bottom)} contentContainerStyle={[column, { paddingTop: top, paddingBottom: insets.bottom + space.xxl, gap: space.l }]}>
          <Wire machine={machine} status={status} />
          {needsUser(status) ? (
            <View style={{ paddingHorizontal: space.xl, gap: space.l }}>
              <Text style={[type.body, { color: c.ink2, lineHeight: 24, textAlign: "center" }]}>{troubleText(status, machine.name)}</Text>
              {status === "outdated" ? null : <Button kind="primary" label={t("pairAgain")} onPress={() => router.push("/pair")} />}
            </View>
          ) : status === "offline" ? (
            <View style={{ paddingHorizontal: space.xl, gap: space.l }}>
              <Text style={[type.note, { color: c.ink2, fontSize: 14, lineHeight: 20, textAlign: "center" }]}>{t("offlineHint")}</Text>
              <Button label={t("openSystemSettings")} onPress={() => void Linking.openSettings()} />
            </View>
          ) : null}
          <View>
            <Row title={t("machineName")} more onPress={() => setSheet("rename")} right={value(machine.name, true)} />
            <Row title={t("address")} more onPress={() => setSheet("address")} right={value(address)} />
            {roles.length ? <Row title={t("access")} right={<Access level={deviceAccessLevel(roles)} />} /> : null}
            {version ? <Row title={t("version")} right={value(version)} /> : null}
            <Row danger last title={t("removeMachine")} onPress={() => setSheet("remove")} />
          </View>
        </ScrollView>
      </Screen>
      <RenameSheet open={sheet === "rename"} value={machine.name} onClose={close} onSave={(name) => updateMachine(machine.id, { name })} />
      <Confirm open={sheet === "remove"} title={t("removeMachine")} text={t(status === "online" ? "removeMachineBody" : "removeOffline")} action={t("remove")} onClose={close} onConfirm={() => { leave(); void removeMachine(machine.id); }} />
      <Sheet open={sheet === "address"} title={t("changeAddress")} onClose={close}><Address value={address} onSave={(endpoint) => { close(); moveMachine(machine.id, endpoint); }} /></Sheet>
    </View>
  );
}

export default function MachineScreen() {
  const { id, address } = useLocalSearchParams<{ id: string; address?: string }>();
  const top = useBarInset();
  const machine = useStore(machines).find((entry) => entry.id === id);
  const link = useStore(links).get(id);
  return machine && link ? <Details machine={machine} link={link} first={address ? "address" : null} /> : <Screen bar={<Bar title="" />}><View style={{ paddingTop: top }}><Empty text={t("err_offline")} /></View></Screen>;
}
