import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { t } from "@/i18n";
import { APP_VERSION } from "@/lib/app-info";
import { LOOKS, chooseLook, look, type Look } from "@/lib/appearance";
import { useStore } from "@/lib/use-store";
import { showEndpoint } from "@/machines/pairing";
import { machines } from "@/machines/registry";
import { needsUser } from "@/machines/types";
import { useLinkStates } from "@/machines/use-links";
import { serviceAt } from "@/models/makers";
import { defaultApprovalPolicy, mcpServers, providers, setDefaultApprovalPolicy, skills, workspaceFiles } from "@/models/registry";
import type { ApprovalPolicy } from "@/models/types";
import { palettes, space, type, useTheme, type Palette } from "@/theme";
import { Group, HAIR, Row, Segmented } from "@/ui/controls";
import { STATUS_COPY } from "@/ui/Places";
import { Bar, Screen, column, underBars, useBarInset } from "@/ui/Screen";
import { ServiceMark } from "@/ui/ServiceMark";

const [WIDTH, HEIGHT] = [88, 132];
const POLICIES: readonly ApprovalPolicy[] = ["ask", "tiered", "auto"];

/** The first screen in miniature, in the colours the choice would give it. */
function Miniature({ p, right }: { p: Palette; right?: boolean }) {
  const line = (width: number, tint: string) => <View style={{ width, height: 4, borderRadius: 2, backgroundColor: tint }} />;
  return (
    <View style={{ width: WIDTH, height: HEIGHT, padding: 9, gap: 9, backgroundColor: p.plate, marginLeft: right ? -WIDTH / 2 : 0 }}>
      <View style={{ flexDirection: "row", gap: 4 }}>
        <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: p.ink }} />
        <View style={{ width: 32, height: 12, borderRadius: 6, backgroundColor: p.fill }} />
        <View style={{ width: 22, height: 12, borderRadius: 6, backgroundColor: p.fill }} />
      </View>
      <View style={{ height: 25, borderRadius: 6, padding: 6, flexDirection: "row", gap: 5, backgroundColor: p.signalWash }}>
        <View style={{ width: 3, height: 11, borderRadius: 1, backgroundColor: p.signal }} />
        <View style={{ gap: 4 }}>{line(36, p.ink)}{line(24, p.ink3)}</View>
      </View>
      <View style={{ gap: 5 }}>{line(48, p.ink)}{line(28, p.pressed)}</View>
      <View style={{ gap: 5 }}>{line(40, p.ink)}{line(32, p.pressed)}</View>
      <View style={{ position: "absolute", left: 8, right: 8, bottom: 8, height: 15, borderRadius: 8, padding: 2.5, alignItems: "flex-end", backgroundColor: p.surface, borderWidth: HAIR, borderColor: p.line }}><View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: p.ink }} /></View>
    </View>
  );
}

function LookOption({ value, selected }: { value: Look; selected: boolean }) {
  const { c } = useTheme();
  const half = { width: WIDTH / 2, height: HEIGHT, overflow: "hidden" } as const;
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={t(`look_${value}`)} onPress={() => { void Haptics.selectionAsync(); chooseLook(value); }} style={({ pressed }) => ({ alignItems: "center", gap: space.s, opacity: pressed ? 0.7 : 1 })}>
      <View style={{ borderRadius: 19, borderCurve: "continuous", padding: 3, borderWidth: 2, borderColor: selected ? c.ink : "transparent" }}>
        <View style={{ borderRadius: 14, borderCurve: "continuous", overflow: "hidden", borderWidth: 1, borderColor: c.line, flexDirection: "row" }}>
          {value === "system" ? <><View style={half}><Miniature p={palettes.light} /></View><View style={half}><Miniature p={palettes.dark} right /></View></> : <Miniature p={palettes[value]} />}
        </View>
      </View>
      <Text style={[type.note, { color: selected ? c.ink : c.ink2, fontWeight: selected ? "600" : "400" }]}>{t(`look_${value}`)}</Text>
    </Pressable>
  );
}

export default function Settings() {
  const { c } = useTheme();
  const router = useRouter();
  const top = useBarInset();
  const insets = useSafeAreaInsets();
  const computers = useStore(machines);
  const services = useStore(providers);
  const mcps = useStore(mcpServers);
  const skillList = useStore(skills);
  const wsFiles = useStore(workspaceFiles);
  const policy = useStore(defaultApprovalPolicy);
  const states = useLinkStates();
  const current = useStore(look);
  return (
    <Screen bar={<Bar title={t("settings")} />}>
      <ScrollView {...underBars(top, insets.bottom)} contentContainerStyle={[column, { paddingTop: top + space.s, paddingBottom: insets.bottom + space.xxl, gap: space.xxl }]}>
        <Group title={t("machines")}>
          {computers.map(({ id, name, kind, endpoints }) => {
            const status = states.get(id)?.status ?? "connecting";
            return <Row key={id} more icon={kind} title={name} note={showEndpoint(endpoints[0] ?? "")} right={status === "online" ? null : <Text style={[type.note, { color: needsUser(status) ? c.danger : c.ink2 }]}>{t(STATUS_COPY[status])}</Text>} label={`${name}，${t(STATUS_COPY[status])}`} onPress={() => router.push(`/machine/${encodeURIComponent(id)}`)} />;
          })}
          <Row last icon="plus" title={t("addMachine")} onPress={() => router.push("/pair")} />
        </Group>
        <Group title={t("providers")}>
          {services.map(({ id, name, models, baseUrl }) => <Row key={id} more mark={<ServiceMark id={serviceAt(baseUrl)} color={c.ink} />} title={name} note={t("modelCount", { count: models.length })} onPress={() => router.push(`/provider/${id}`)} />)}
          <Row last icon="plus" title={t("addProvider")} onPress={() => router.push("/provider/new")} />
        </Group>
        <Group title={t("mcpServers")}>
          {mcps.map(({ id, name, enabled, tools, lastSyncedAt }) => (
            <Row
              key={id}
              more
              icon="server"
              title={name}
              note={!enabled ? t("mcpDisabled") : lastSyncedAt ? t("mcpTools", { count: tools.length }) : t("mcpNotSynced")}
              onPress={() => router.push(`/mcp/${encodeURIComponent(id)}`)}
            />
          ))}
          <Row last icon="plus" title={t("addMcpServer")} onPress={() => router.push("/mcp/new")} />
        </Group>
        <Group title={t("localSkills")}>
          {skillList.map(({ id, name, description, enabled }) => (
            <Row
              key={id}
              more
              icon="sparkles"
              title={name}
              note={!enabled ? t("mcpDisabled") : description || `/${name}`}
              onPress={() => router.push(`/skill/${encodeURIComponent(id)}`)}
            />
          ))}
          <Row last icon="plus" title={t("addSkill")} onPress={() => router.push("/skill/new")} />
        </Group>
        <Group title={t("localApproval")}>
          <View style={{ paddingHorizontal: space.xl, paddingTop: space.xs, gap: space.s }}>
            <Segmented
              label={t("localApproval")}
              value={policy}
              onChange={(next) => setDefaultApprovalPolicy(next)}
              options={POLICIES.map((value) => ({ value, label: t(`approval_${value}`) }))}
            />
            <Text style={[type.note, { color: c.ink2 }]}>{t("localApprovalNote")}</Text>
          </View>
        </Group>
        <Group title={t("localStorageAndWorkspace")}>
          <Row
            more
            icon="folder"
            title={t("localWorkspace")}
            note={t("chipFiles", { count: wsFiles.length })}
            onPress={() => router.push("/workspace")}
          />
          <Row
            last
            more
            icon="hardDrive"
            title={t("localStorage")}
            note={t("localStorageNote")}
            onPress={() => router.push("/storage")}
          />
        </Group>
        <Group title={t("appearance")}>
          <View accessibilityRole="radiogroup" accessibilityLabel={t("appearance")} style={{ flexDirection: "row", gap: space.l, paddingTop: space.xs, paddingHorizontal: space.xl - 5 }}>
            {LOOKS.map((value) => <LookOption key={value} value={value} selected={value === current} />)}
          </View>
        </Group>
        <Text style={[type.note, { color: c.ink2, paddingHorizontal: space.xl }]}>AIUO {APP_VERSION}</Text>
      </ScrollView>
    </Screen>
  );
}
