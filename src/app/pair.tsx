import { CameraView, useCameraPermissions } from "expo-camera";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import Svg, { Path } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { t } from "@/i18n";
import { CLIENT, DEVICE_LABEL } from "@/lib/app-info";
import { forgetPairing, pairingOf } from "@/lib/handoff";
import { isExpired, pairFailure, pairMachine, readPairing, showEndpoint } from "@/machines/pairing";
import { addMachine, machines, updateMachine } from "@/machines/registry";
import { MACHINE_KINDS, type MachineKind } from "@/machines/types";
import type { NativePairing } from "@/racp";
import { radius, space, type, useTheme } from "@/theme";
import { Button, Field, IconButton } from "@/ui/controls";
import { Icon } from "@/ui/Icon";
import { Screen } from "@/ui/Screen";
import { toast } from "@/ui/toast";

type Phase =
  | { kind: "scan"; problem?: string }
  /** A link opened the app; pairing with an unknown computer needs a yes. */
  | { kind: "confirm"; pairing: NativePairing }
  | { kind: "pairing" }
  | { kind: "name"; id: string };

function phaseOf(link: string | undefined): Phase {
  const uri = link ? pairingOf(link) : null;
  if (!uri) return { kind: "scan" };
  const pairing = readPairing(uri);
  return pairing ? { kind: "confirm", pairing } : { kind: "scan", problem: t("notACode") };
}
const addressOf = ({ endpoints }: NativePairing) => showEndpoint(endpoints[0]!);

/** Four corners around what the camera should see. */
function Frame({ size, color }: { size: number; color: string }) {
  const arm = 30;
  const r = 14;
  const [a, b] = [2, size - 2];
  return (
    <Svg width={size} height={size}>
      <Path stroke={color} strokeWidth={4} strokeLinecap="round" fill="none"
        d={`M${a} ${a + arm}V${a + r}A${r} ${r} 0 0 1 ${a + r} ${a}H${a + arm}M${b - arm} ${a}H${b - r}A${r} ${r} 0 0 1 ${b} ${a + r}V${a + arm}M${b} ${b - arm}V${b - r}A${r} ${r} 0 0 1 ${b - r} ${b}H${b - arm}M${a + arm} ${b}H${a + r}A${r} ${r} 0 0 1 ${a} ${b - r}V${b - arm}`} />
    </Svg>
  );
}

function Naming({ id, onDone }: { id: string; onDone(): void }) {
  const { c } = useTheme();
  const [kind, setKind] = useState<MachineKind>("laptop");
  const [name, setName] = useState<string | null>(null);
  const shown = name ?? t(`kind_${kind}`);
  const done = () => { updateMachine(id, { kind, name: shown.trim() || t(`kind_${kind}`) }); onDone(); };
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, padding: space.xl, gap: space.xxl }}>
        <Text accessibilityRole="header" style={[type.hero, { color: c.ink, paddingTop: space.xxl }]}>{t("nameMachine")}</Text>
        <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: space.s }}>
          {MACHINE_KINDS.map((value) => {
            const picked = value === kind;
            return (
              <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: picked }} accessibilityLabel={t(`kind_${value}`)} onPress={() => { setKind(value); void Haptics.selectionAsync(); }}
                style={{ flex: 1, height: 92, borderRadius: radius.l, alignItems: "center", justifyContent: "center", gap: space.s, backgroundColor: picked ? c.ink : c.surface }}>
                <Icon name={value} size={28} color={picked ? c.onInk : c.ink} />
                <Text numberOfLines={1} adjustsFontSizeToFit style={[type.note, { color: picked ? c.onInk : c.ink2, fontWeight: "500" }]}>{t(`kind_${value}`)}</Text>
              </Pressable>
            );
          })}
        </View>
        <Field label={t("machineName")} value={shown} onChangeText={setName} maxLength={40} returnKeyType="done" selectTextOnFocus onSubmitEditing={done} />
        <View style={{ flex: 1 }} />
        <Button kind="primary" label={t("done")} onPress={done} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export default function PairScreen() {
  const { link } = useLocalSearchParams<{ link?: string }>();
  // Another link while this screen is open starts over.
  return <Pair key={link ?? ""} link={link} />;
}

function Pair({ link }: { link: string | undefined }) {
  const { c } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [permission, ask] = useCameraPermissions();
  const [phase, setPhase] = useState<Phase>(() => phaseOf(link));
  const working = useRef(false);
  /** The code the camera still points at after it was refused. */
  const refused = useRef<string | null>(null);
  const leave = useCallback(() => (router.canGoBack() ? router.back() : router.replace("/")), [router]);

  // Only someone who came to scan is asked for the camera, once and right away.
  const asked = useRef(link !== undefined);
  useEffect(() => {
    if (!permission || asked.current) return;
    asked.current = true;
    if (!permission.granted && permission.canAskAgain) void ask();
  }, [ask, permission]);

  const pair = async (pairing: NativePairing) => {
    if (working.current) return;
    working.current = true;
    forgetPairing();
    setPhase({ kind: "pairing" });
    try {
      const { machine, token } = await pairMachine(pairing, { label: DEVICE_LABEL, client: CLIENT });
      const known = machines.get().find(({ id }) => id === machine.id);
      await addMachine({ ...machine, name: known?.name ?? t("kind_laptop"), kind: known?.kind ?? "laptop" }, token);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (!known) return setPhase({ kind: "name", id: machine.id });
      toast(`${known.name} · ${t("online")}`);
      leave();
    } catch (error) {
      refused.current = pairing.pairingToken;
      const why = pairFailure(error);
      // The code and the token are never part of these errors.
      if (why === "failed") console.warn("pairing failed", error);
      setPhase({ kind: "scan", problem: why === "unreachable" ? t("pairUnreachable", { address: addressOf(pairing) }) : t(why === "failed" ? "pairFailed" : why === "expired" || isExpired(pairing) ? "pairExpired" : "pairRefused") });
    } finally {
      working.current = false;
    }
  };
  const read = (text: string, scanned: boolean) => {
    if (working.current || phase.kind !== "scan") return;
    const pairing = readPairing(text);
    if (!pairing) return setPhase({ kind: "scan", problem: t("notACode") });
    // Pasting the same code again is a deliberate retry; the camera seeing it again is not.
    if (scanned && refused.current === pairing.pairingToken) return;
    void pair(pairing);
  };
  const paste = async () => read(await Clipboard.getStringAsync(), false);

  if (phase.kind === "name") return <Screen><Naming id={phase.id} onDone={leave} /></Screen>;
  if (phase.kind === "confirm") {
    return (
      <Screen header={<View style={{ alignItems: "flex-start", paddingHorizontal: space.xs }}><IconButton name="close" label={t("cancel")} onPress={leave} /></View>}>
        <View style={{ flex: 1, padding: space.xl, gap: space.m, justifyContent: "center" }}>
          <Text accessibilityRole="header" style={[type.hero, { color: c.ink }]}>{t("confirmTitle")}</Text>
          <Text selectable style={[type.code, { color: c.ink, fontSize: 16, lineHeight: 24 }]}>{addressOf(phase.pairing)}</Text>
          <Text style={[type.body, { color: c.ink2 }]}>{t("confirmBody")}</Text>
        </View>
        <View style={{ paddingHorizontal: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) }}><Button kind="primary" label={t("connect")} onPress={() => void pair(phase.pairing)} /></View>
      </Screen>
    );
  }

  const camera = permission?.granted === true;
  const size = Math.min(width * 0.68, height * 0.4, 300);
  const problem = phase.kind === "scan" ? phase.problem : undefined;
  return (
    <View style={{ flex: 1, backgroundColor: "#0B0B0B" }}>
      {camera ? <CameraView style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={({ data }) => read(data, true)} /> : null}
      <View style={{ position: "absolute", top: insets.top + space.xs, left: space.xs }}>
        <IconButton name="close" label={t("cancel")} color="#FFFFFF" onPress={leave} style={{ backgroundColor: "rgba(0,0,0,0.35)" }} />
      </View>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingTop: insets.top }}>
        <Frame size={size} color="#FFFFFF" />
        <View style={{ position: "absolute" }}>{phase.kind === "pairing" ? <ActivityIndicator color="#FFFFFF" accessibilityLabel={t("pairing")} /> : null}</View>
      </View>
      <View style={{ backgroundColor: c.plate, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, padding: space.xl, paddingBottom: Math.max(insets.bottom, space.xl), gap: space.l }}>
        <View style={{ gap: space.xs }}>
          <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[type.lead, { color: problem ? c.danger : c.ink }]}>
            {problem ?? (phase.kind === "pairing" ? t("pairing") : permission && !camera ? t("cameraDenied") : t("scanHint"))}
          </Text>
          <Text style={[type.note, { color: c.ink2, fontSize: 14, lineHeight: 20 }]}>{t("startBody")}</Text>
        </View>
        {permission && !camera ? <Button kind="primary" label={t(permission.canAskAgain ? "allowCamera" : "openSystemSettings")} onPress={() => void (permission.canAskAgain ? ask() : Linking.openSettings())} /> : null}
        <Button icon="paste" label={t("pasteCode")} disabled={phase.kind === "pairing"} onPress={() => void paste()} />
      </View>
    </View>
  );
}
