import { useRouter } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";

import { t } from "@/i18n";
import { APP_VERSION } from "@/lib/app-info";
import { LOOKS, chooseLook, look, type Look } from "@/lib/appearance";
import { useStore } from "@/lib/use-store";
import { showEndpoint } from "@/machines/pairing";
import { machines } from "@/machines/registry";
import { useLinkStates } from "@/machines/use-links";
import { providers } from "@/models/registry";
import { palettes, radius, space, type, useTheme, type Palette } from "@/theme";
import { Group, Row } from "@/ui/controls";
import { Icon } from "@/ui/Icon";
import { STATUS_COPY } from "@/ui/Plate";
import { Header, Screen } from "@/ui/Screen";

/** The app in miniature, in the colours the choice would give it. */
function Miniature({ p, half }: { p: Palette; half?: "left" | "right" }) {
  return (
    <View style={{ width: 72, height: 104, backgroundColor: p.plate, padding: 8, gap: 6, position: half ? "absolute" : "relative", left: half === "right" ? -36 : 0 }}>
      <View style={{ flexDirection: "row", gap: 4 }}>
        <View style={{ width: 25, height: 19, borderRadius: 4, backgroundColor: p.ink }} />
        <View style={{ width: 25, height: 19, borderRadius: 4, backgroundColor: p.surface }} />
      </View>
      <View style={{ height: 15, borderRadius: 4, backgroundColor: p.signalWash, justifyContent: "center", paddingLeft: 5 }}><View style={{ width: 4, height: 7, borderRadius: 1, backgroundColor: p.signal }} /></View>
      <View style={{ width: 44, height: 4, borderRadius: 2, backgroundColor: p.ink3 }} />
      <View style={{ width: 30, height: 4, borderRadius: 2, backgroundColor: p.line }} />
      <View style={{ position: "absolute", left: 8, right: 8, bottom: 8, height: 13, borderRadius: 4, backgroundColor: p.surface }} />
    </View>
  );
}

function LookOption({ value, selected }: { value: Look; selected: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={t(`look_${value}`)} onPress={() => chooseLook(value)} style={{ alignItems: "center", gap: space.s, flex: 1 }}>
      <View style={{ borderRadius: radius.m + 3, padding: 3, borderWidth: 2, borderColor: selected ? c.ink : c.surface }}>
        <View style={{ width: 72, height: 104, borderRadius: radius.m - 2, overflow: "hidden", borderWidth: 0.5, borderColor: c.line, flexDirection: "row" }}>
          {value === "system" ? (
            <>
              <View style={{ width: 36, height: 104, overflow: "hidden" }}><Miniature p={palettes.light} half="left" /></View>
              <View style={{ width: 36, height: 104, overflow: "hidden" }}><Miniature p={palettes.dark} half="right" /></View>
            </>
          ) : <Miniature p={palettes[value]} />}
        </View>
      </View>
      <Text style={[type.note, { color: selected ? c.ink : c.ink2, fontWeight: selected ? "600" : "400" }]}>{t(`look_${value}`)}</Text>
    </Pressable>
  );
}

export default function Settings() {
  const { c } = useTheme();
  const router = useRouter();
  const computers = useStore(machines);
  const services = useStore(providers);
  const states = useLinkStates();
  const current = useStore(look);
  const next = <Icon name="next" size={17} color={c.ink3} />;
  return (
    <Screen header={<Header title={t("settings")} />}>
      <ScrollView contentContainerStyle={{ padding: space.l, paddingTop: space.s, paddingBottom: space.xxl * 2, gap: space.xxl }}>
        <Group title={t("machines")}>
          {computers.map(({ id, name, kind, endpoints }) => {
            const status = states.get(id)?.status ?? "connecting";
            return <Row key={id} icon={kind} title={name} note={status === "online" ? showEndpoint(endpoints[0] ?? "") : t(STATUS_COPY[status])} right={next} onPress={() => router.push(`/machine/${encodeURIComponent(id)}`)} />;
          })}
          <Row last icon="plus" title={t("addMachine")} onPress={() => router.push("/pair")} />
        </Group>
        <Group title={t("providers")}>
          {services.map(({ id, name, models }) => <Row key={id} icon="key" title={name} note={t("modelCount", { count: models.length })} right={next} onPress={() => router.push(`/provider/${id}`)} />)}
          <Row last icon="plus" title={t("addProvider")} onPress={() => router.push("/provider/new")} />
        </Group>
        <Group title={t("appearance")}>
          <View accessibilityRole="radiogroup" style={{ flexDirection: "row", paddingVertical: space.l, paddingHorizontal: space.s }}>
            {LOOKS.map((value) => <LookOption key={value} value={value} selected={value === current} />)}
          </View>
        </Group>
        <Text style={[type.note, { color: c.ink3, textAlign: "center" }]}>AIUO {APP_VERSION}</Text>
      </ScrollView>
    </Screen>
  );
}
