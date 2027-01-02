import { feel } from "@/ui/feel";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, Platform, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LANGUAGES, chooseLanguage, joinLabel, language, t } from "@/i18n";
import { APP_VERSION, PRIVACY_POLICY_URL, SUPPORT_URL, TERMS_URL } from "@/lib/app-info";
import { LOOKS, chooseLook, look, type Look } from "@/lib/appearance";
import { manageChatAlerts } from "@/lib/notifications";
import { useStore } from "@/lib/use-store";
import { showEndpoint } from "@/machines/pairing";
import { machines } from "@/machines/registry";
import { needsUser } from "@/machines/types";
import { useLinkStates } from "@/machines/use-links";
import { serviceAt } from "@/models/makers";
import {
  androidA11yEnabled,
  androidA11yStatus,
  androidRootEnabled,
  androidRootStatus,
  checkAndroidRoot,
  defaultApprovalPolicy,
  deviceFilesEnabled,
  deviceFilesStatus,
  localGlobalInstructions,
  mcpServers,
  openAndroidA11ySettings,
  pickIosAuthorizedFolder,
  promptTemplates,
  providers,
  refreshAndroidA11yStatus,
  refreshDeviceFilesStatus,
  removeIosAuthorizedFolder,
  requestAndroidAllFilesAccess,
  setAndroidA11yEnabled,
  setAndroidRootEnabled,
  setDefaultApprovalPolicy,
  setDeviceFilesEnabled,
  setLocalGlobalInstructions,
  skills,
  workspaceFiles,
} from "@/models/registry";
import type { ApprovalPolicy } from "@/models/types";
import { palettes, space, type, useTheme, type Palette } from "@/theme";
import { Button, Field, HAIR, IconButton, InsetGroup, LinkState, Row, RowAction, Segmented, Toggle } from "@/ui/controls";
import { Mark } from "@/ui/Mark";
import { ScalePressable } from "@/ui/motion";
import { STATUS_COPY } from "@/ui/Places";
import { Bar, Screen, column, underBars, useBarInset } from "@/ui/Screen";
import { ServiceMark } from "@/ui/ServiceMark";
import { Sheet } from "@/ui/Sheet";
import { toast } from "@/ui/toast";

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
    <ScalePressable scaleTo={0.96} accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={t(`look_${value}`)} onPress={() => { feel.select(); chooseLook(value); }} style={({ pressed }) => ({ alignItems: "center", gap: space.s, opacity: pressed ? 0.85 : 1 })}>
      <View style={{ borderRadius: 19, borderCurve: "continuous", padding: 3, borderWidth: 2, borderColor: selected ? c.ink : "transparent" }}>
        <View style={{ borderRadius: 14, borderCurve: "continuous", overflow: "hidden", borderWidth: 1, borderColor: c.line, flexDirection: "row" }}>
          {value === "system" ? <><View style={half}><Miniature p={palettes.light} /></View><View style={half}><Miniature p={palettes.dark} right /></View></> : <Miniature p={palettes[value]} />}
        </View>
      </View>
      <Text style={[type.note, { color: selected ? c.ink : c.ink2, fontWeight: selected ? "600" : "400" }]}>{t(`look_${value}`)}</Text>
    </ScalePressable>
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
  const prompts = useStore(promptTemplates);
  const globalInstructions = useStore(localGlobalInstructions);
  const wsFiles = useStore(workspaceFiles);
  const policy = useStore(defaultApprovalPolicy);
  const [globalPromptOpen, setGlobalPromptOpen] = useState(false);
  const [globalPromptDraft, setGlobalPromptDraft] = useState("");
  const rootOn = useStore(androidRootEnabled);
  const rootStatus = useStore(androidRootStatus);
  const a11yOn = useStore(androidA11yEnabled);
  const a11yStatus = useStore(androidA11yStatus);
  const realFilesOn = useStore(deviceFilesEnabled);
  const realFilesStatus = useStore(deviceFilesStatus);
  const [checkingRoot, setCheckingRoot] = useState(false);
  const states = useLinkStates();
  const current = useStore(look);
  const currentLang = useStore(language);

  useFocusEffect(useCallback(() => {
    void refreshDeviceFilesStatus();
    if (Platform.OS === "android") void refreshAndroidA11yStatus();
  }, []));

  const pickFolder = async () => {
    const res = await pickIosAuthorizedFolder();
    if (res.ok && res.folder) {
      toast(t("deviceFolderAddedToast", { name: res.folder.name }));
    } else if (!res.cancelled && res.error) {
      toast(res.error);
    }
  };

  const toggleA11y = async (next: boolean) => {
    if (!next) {
      setAndroidA11yEnabled(false);
      return;
    }
    const status = await refreshAndroidA11yStatus();
    setAndroidA11yEnabled(true);
    if (!status.connected) {
      toast(t("androidA11yOpenPrompt"));
      void openAndroidA11ySettings();
    }
  };

  const probeRoot = async (enableIfGranted = false) => {
    setCheckingRoot(true);
    try {
      const res = await checkAndroidRoot();
      if (res.granted) {
        if (enableIfGranted) setAndroidRootEnabled(true);
        toast(t("androidRootGrantedToast"));
      } else {
        toast(t("androidRootDeniedToast"));
      }
    } finally {
      setCheckingRoot(false);
    }
  };

  const toggleRoot = (next: boolean) => {
    if (!next) {
      setAndroidRootEnabled(false);
      return;
    }
    if (rootStatus?.granted) {
      setAndroidRootEnabled(true);
    } else {
      void probeRoot(true);
    }
  };
  return (
    <Screen bar={<Bar title={t("settings")} />}>
      <ScrollView {...underBars(top, insets.bottom)} contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: insets.bottom + space.xxl, gap: space.xl }]}>
        <InsetGroup title={t("machines")}>
          {computers.map(({ id, name, kind, endpoints }) => {
            const status = states.get(id)?.status ?? "connecting";
            const tone = status === "online" ? "online" : needsUser(status) ? "needs" : "waiting";
            return <Row key={id} more icon={kind} title={name} note={showEndpoint(endpoints[0] ?? "")} right={<LinkState tone={tone} label={t(STATUS_COPY[status])} />} label={joinLabel(name, t(STATUS_COPY[status]))} onPress={() => router.push(`/machine/${encodeURIComponent(id)}`)} />;
          })}
          <Row last icon="plus" title={t("addMachine")} onPress={() => router.push("/pair")} />
        </InsetGroup>

        <InsetGroup title={t("providers")}>
          {services.map(({ id, name, models, baseUrl }) => <Row key={id} more mark={<ServiceMark id={serviceAt(baseUrl)} color={c.ink} />} title={name} note={t("modelCount", { count: models.length })} onPress={() => router.push(`/provider/${id}`)} />)}
          <Row last icon="plus" title={t("addProvider")} onPress={() => router.push("/provider/new")} />
        </InsetGroup>

        <InsetGroup title={t("mcpServers")}>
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
        </InsetGroup>

        <InsetGroup title={t("localSkills")}>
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
        </InsetGroup>

        <InsetGroup title={t("promptsAndInstructions")}>
          <Row
            more
            icon="zap"
            title={t("promptTemplatesTitle")}
            note={t("promptTemplatesCount", { count: prompts.length })}
            onPress={() => router.push("/prompts")}
          />
          <Row
            last
            more
            icon="sparkles"
            title={t("localGlobalInstructions")}
            note={globalInstructions || t("localGlobalInstructionsEmpty")}
            onPress={() => {
              setGlobalPromptDraft(globalInstructions);
              setGlobalPromptOpen(true);
            }}
          />
        </InsetGroup>

        <InsetGroup title={t("localApproval")} note={Platform.OS === "ios" ? t("localApprovalNoteIos") : t("localApprovalNote")}>
          <View style={{ padding: space.m }}>
            <Segmented
              label={t("localApproval")}
              value={policy}
              onChange={(next) => setDefaultApprovalPolicy(next)}
              options={POLICIES.map((value) => ({ value, label: t(`approval_${value}`) }))}
            />
          </View>
        </InsetGroup>

        <InsetGroup title={t("deviceFilesGroup")}>
          <Row
            icon="folder"
            title={t("deviceFilesEnable")}
            note={Platform.OS === "android" ? t("deviceFilesAndroidNote") : t("deviceFilesIosNote")}
            right={<Toggle label={t("deviceFilesEnable")} value={realFilesOn} onChange={setDeviceFilesEnabled} />}
          />
          {Platform.OS === "android" ? (
            <Row
              last
              icon="hardDrive"
              title={t("deviceFilesAllAccess")}
              note={realFilesStatus?.allFilesGranted ? t("deviceFilesAllGranted") : t("deviceFilesAllNotGranted")}
              right={<RowAction label={realFilesStatus?.allFilesGranted ? t("androidA11yRefreshBtn") : t("deviceFilesGrantBtn")} />}
              onPress={() => {
                if (realFilesStatus?.allFilesGranted) void refreshDeviceFilesStatus();
                else void requestAndroidAllFilesAccess();
              }}
            />
          ) : (
            <>
              {(realFilesStatus?.authorizedFolders ?? []).filter((f) => f.id !== "documents").map((folder) => (
                <Row
                  key={folder.id}
                  icon="folder"
                  title={folder.name}
                  note={folder.path}
                  right={<IconButton name="remove" label={t("remove")} size={17} color={c.danger} onPress={() => { feel.warn(); void removeIosAuthorizedFolder(folder.id); toast(t("deletedToast")); }} />}
                />
              ))}
              <Row
                last
                icon="folderPlus"
                title={t("deviceFilesPickFolder")}
                note={t("deviceFilesPickFolderNote")}
                onPress={() => void pickFolder()}
              />
            </>
          )}
        </InsetGroup>

        {Platform.OS === "android" ? (
          <InsetGroup title={t("androidA11yGroup")}>
            <Row
              icon="agent"
              title={t("androidA11yService")}
              note={a11yStatus?.connected
                ? (a11yStatus.canTakeScreenshot ? t("androidA11yConnectedShot") : t("androidA11yConnected"))
                : t("androidA11yNotConnected")}
              right={<RowAction label={a11yStatus?.connected ? t("androidA11yRefreshBtn") : t("androidA11yOpenBtn")} />}
              onPress={() => {
                if (a11yStatus?.connected) void refreshAndroidA11yStatus();
                else void openAndroidA11ySettings();
              }}
            />
            <Row
              last
              icon="play"
              title={t("androidA11yEnable")}
              note={t("androidA11yEnableNote")}
              right={<Toggle label={t("androidA11yEnable")} value={a11yOn} onChange={(next) => void toggleA11y(next)} />}
            />
          </InsetGroup>
        ) : null}

        {Platform.OS === "android" ? (
          <InsetGroup title={t("androidRootGroup")}>
            <Row
              icon="shield"
              title={t("androidRootCheck")}
              note={rootStatus ? (rootStatus.granted ? `${t("androidRootGranted")} · ${rootStatus.detail}` : t("androidRootUnavailable")) : t("androidRootUnchecked")}
              right={<RowAction busy={checkingRoot} label={checkingRoot ? t("testing") : t("androidRootTestBtn")} />}
              onPress={checkingRoot ? undefined : () => void probeRoot(false)}
            />
            <Row
              last
              icon="terminal"
              title={t("androidRootEnable")}
              note={t("androidRootEnableNote")}
              right={<Toggle label={t("androidRootEnable")} value={rootOn} disabled={checkingRoot} onChange={toggleRoot} />}
            />
          </InsetGroup>
        ) : null}

        <InsetGroup title={t("localStorageAndWorkspace")}>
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
        </InsetGroup>

        <InsetGroup title={t("chatAlerts")}>
          <Row last more icon="bell" title={t("manageChatAlerts")} note={t("chatAlertsNote")} onPress={manageChatAlerts} />
        </InsetGroup>

        <InsetGroup title={t("appearance")}>
          <View accessibilityRole="radiogroup" accessibilityLabel={t("appearance")} style={{ flexDirection: "row", justifyContent: "space-around", alignItems: "center", paddingVertical: space.l, paddingHorizontal: space.m }}>
            {LOOKS.map((value) => <LookOption key={value} value={value} selected={value === current} />)}
          </View>
        </InsetGroup>

        <InsetGroup title={t("language")}>
          <View style={{ padding: space.m }}>
            <Segmented
              label={t("language")}
              value={currentLang}
              onChange={(next) => chooseLanguage(next)}
              options={LANGUAGES.map((value) => ({ value, label: t(`lang_${value}`) }))}
            />
          </View>
        </InsetGroup>

        <InsetGroup title={t("aboutGroup")}>
          <Row
            more
            icon="shield"
            title={t("privacyPolicy")}
            note={t("privacyPolicyNote")}
            onPress={() => void Linking.openURL(PRIVACY_POLICY_URL).catch(() => undefined)}
          />
          <Row
            more
            icon="file"
            title={t("termsOfUse")}
            note={t("termsOfUseNote")}
            onPress={() => void Linking.openURL(TERMS_URL).catch(() => undefined)}
          />
          <Row
            last
            more
            icon="question"
            title={t("supportLink")}
            note={t("supportLinkNote")}
            onPress={() => void Linking.openURL(SUPPORT_URL).catch(() => undefined)}
          />
        </InsetGroup>

        <View accessible accessibilityLabel={`AIUO ${APP_VERSION}`} style={{ alignItems: "center", gap: space.s, paddingTop: space.xs }}>
          <Mark size={20} color={c.ink3} />
          <Text style={[type.caption, { color: c.ink3, fontWeight: "400", fontVariant: ["tabular-nums"] }]}>AIUO {APP_VERSION}</Text>
        </View>
      </ScrollView>

      <Sheet
        open={globalPromptOpen}
        docked
        centered
        keepKeyboard
        title={t("localGlobalInstructions")}
        note={t("localGlobalInstructionsNote")}
        onClose={() => setGlobalPromptOpen(false)}
      >
        <View style={{ paddingHorizontal: space.xl, gap: space.m }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
            {(["Concise", "Reviewer", "Translator"] as const).map((preset) => (
              <ScalePressable
                key={preset}
                scaleTo={0.96}
                onPress={() => {
                  feel.select();
                  setGlobalPromptDraft(t(`preset${preset}Body` as "presetConciseBody"));
                }}
                style={{
                  paddingHorizontal: 11,
                  paddingVertical: 6,
                  borderRadius: 999,
                  backgroundColor: c.fill,
                  borderWidth: HAIR,
                  borderColor: c.line,
                }}
              >
                <Text style={[type.caption, { color: c.ink2, fontWeight: "500" }]}>
                  {t(`preset${preset}` as "presetConcise")}
                </Text>
              </ScalePressable>
            ))}
          </View>
          <Field
            label={t("localGlobalInstructions")}
            placeholder={t("customInstructionsPlaceholder")}
            value={globalPromptDraft}
            onChangeText={setGlobalPromptDraft}
            multiline
            numberOfLines={5}
          />
          <View style={{ flexDirection: "row", gap: space.s }}>
            {globalPromptDraft.trim() ? (
              <Button compact label={t("clear")} onPress={() => { feel.select(); setGlobalPromptDraft(""); }} />
            ) : null}
            <Button
              compact
              kind="primary"
              label={t("save")}
              onPress={() => {
                setLocalGlobalInstructions(globalPromptDraft);
                setGlobalPromptOpen(false);
                toast(t("customInstructionsSaved"));
              }}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </Sheet>
    </Screen>
  );
}
