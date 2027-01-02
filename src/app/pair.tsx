import { CameraView, useCameraPermissions } from "expo-camera";
import * as Clipboard from "expo-clipboard";
import { feel } from "@/ui/feel";
import { useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { AppState, Linking, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import Svg, { Defs, Mask, Path, Rect } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { t } from "@/i18n";
import { CLIENT, DEVICE_LABEL } from "@/lib/app-info";
import { forgetPairing, pairingOf } from "@/lib/handoff";
import { isExpired, pairFailure, pairMachine, readPairing, showEndpoint } from "@/machines/pairing";
import { addMachine, machines, updateMachine } from "@/machines/registry";
import { MACHINE_KINDS, type MachineKind } from "@/machines/types";
import type { NativePairing } from "@/racp";
import { radius, space, type, useTheme } from "@/theme";
import { AiuoLoader } from "@/ui/AiuoLoader";
import { Button, Field, GlassButton, HAIR } from "@/ui/controls";
import { GlassPanel } from "@/ui/Glass";
import { Guide } from "@/ui/Guide";
import { Icon } from "@/ui/Icon";
import { Bar, GUTTER, Screen, column, useLeave, useRest } from "@/ui/Screen";
import { toast } from "@/ui/toast";

type Phase =
  | { kind: "scan"; problem?: string; unreachable?: boolean }
  /** A link opened the app; pairing with an unknown computer needs a yes. `busy` once it was given. */
  | { kind: "confirm"; pairing: NativePairing; busy?: boolean }
  | { kind: "pairing" }
  | { kind: "name"; id: string };

function phaseOf(link: string | undefined): Phase {
  const uri = link ? pairingOf(link) : null;
  if (!uri) return { kind: "scan" };
  const pairing = readPairing(uri);
  return pairing ? { kind: "confirm", pairing } : { kind: "scan", problem: t("notACode") };
}
const addressOf = ({ endpoints }: NativePairing) => showEndpoint(endpoints[0]!);

/** The camera's view, dimmed except where the code belongs. */
function Finder({ width, height, size, top }: { width: number; height: number; size: number; top: number }) {
  const [x, arm, r] = [(width - size) / 2, 34, 26];
  const corner = `M0 ${arm}V${r}A${r} ${r} 0 0 1 ${r} 0H${arm}`;
  return (
    <Svg width={width} height={height} style={{ position: "absolute" }}>
      <Defs><Mask id="hole"><Rect width={width} height={height} fill="#FFFFFF" /><Rect x={x} y={top} width={size} height={size} rx={r} fill="#000000" /></Mask></Defs>
      <Rect width={width} height={height} fill="#000000" fillOpacity={0.5} mask="url(#hole)" />
      {[[x, top, 0], [x + size, top, 90], [x + size, top + size, 180], [x, top + size, 270]].map(([left, down, turn]) => (
        <Path key={turn} d={corner} transform={`translate(${left} ${down}) rotate(${turn})`} stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round" fill="none" />
      ))}
    </Svg>
  );
}

function Naming({ id, onDone }: { id: string; onDone(): void }) {
  const { c, dark } = useTheme();
  const insets = useSafeAreaInsets();
  const [kind, setKind] = useState<MachineKind>("laptop");
  const [name, setName] = useState<string | null>(null);
  const shown = name ?? t(`kind_${kind}`);
  const cardBorder = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const done = () => { updateMachine(id, { kind, name: shown.trim() || t(`kind_${kind}`) }); onDone(); };
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, width: "100%", maxWidth: 520, alignSelf: "center", paddingHorizontal: space.xl, paddingTop: insets.top + space.xxl, paddingBottom: Math.max(insets.bottom, space.xl), gap: space.xl }}>
        <Text accessibilityRole="header" style={[type.hero, { color: c.ink }]}>{t("nameMachine")}</Text>
        <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: space.s + 2 }}>
          {MACHINE_KINDS.map((value) => {
            const picked = value === kind;
            return (
              <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: picked }} accessibilityLabel={t(`kind_${value}`)} onPress={() => { setKind(value); feel.select(); }}
                style={({ pressed }) => ({
                  width: "48%",
                  flexGrow: 1,
                  minHeight: 88,
                  paddingHorizontal: space.m,
                  borderRadius: 18,
                  borderCurve: "continuous",
                  borderWidth: picked ? 0 : HAIR,
                  borderColor: cardBorder,
                  alignItems: "center",
                  justifyContent: "center",
                  gap: space.s,
                  backgroundColor: picked ? c.ink : pressed ? c.pressed : c.fill,
                })}>
                <Icon name={value} size={28} color={picked ? c.onInk : c.ink2} weight={1.5} />
                <Text numberOfLines={1} style={[type.callout, { color: picked ? c.onInk : c.ink, fontWeight: "600" }]}>{t(`kind_${value}`)}</Text>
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
  const { c, dark } = useTheme();
  const cardBorder = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const insets = useSafeAreaInsets();
  const rest = useRest();
  const window = useWindowDimensions();
  const [area, setArea] = useState({ width: window.width, height: window.height });
  const [panel, setPanel] = useState(200);
  const [permission, ask] = useCameraPermissions();
  const [phase, setPhase] = useState<Phase>(() => phaseOf(link));
  const working = useRef(false);
  /** The code the camera still points at after it was refused. */
  const refused = useRef<string | null>(null);
  const leave = useLeave();

  // Only someone who came to scan is asked for the camera, once and right away.
  const asked = useRef(link !== undefined);
  useEffect(() => {
    if (!permission || asked.current) return;
    asked.current = true;
    if (!permission.granted && permission.canAskAgain) void ask();
  }, [ask, permission]);

  // Returning from system settings after granting network access lets the camera retry the same code.
  const unreachable = phase.kind === "scan" && Boolean(phase.unreachable);
  useEffect(() => {
    if (!unreachable) return;
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") refused.current = null;
    });
    return () => sub.remove();
  }, [unreachable]);

  const pair = async (pairing: NativePairing) => {
    if (working.current) return;
    working.current = true;
    forgetPairing();
    setPhase((now) => (now.kind === "confirm" ? { ...now, busy: true } : { kind: "pairing" }));
    try {
      const { machine, token } = await pairMachine(pairing, { label: DEVICE_LABEL, client: CLIENT });
      const known = machines.get().find(({ id }) => id === machine.id);
      await addMachine({ ...machine, name: known?.name ?? t("kind_laptop"), kind: known?.kind ?? "laptop" }, token);
      feel.success();
      if (!known) return setPhase({ kind: "name", id: machine.id });
      toast(`${known.name} · ${t("online")}`);
      leave();
    } catch (error) {
      refused.current = pairing.pairingToken;
      const why = pairFailure(error);
      // The code and the token are never part of these errors.
      if (why === "failed") console.warn("pairing failed", error);
      setPhase({
        kind: "scan",
        problem: why === "unreachable" ? t("pairUnreachable", { address: addressOf(pairing) }) : t(why === "failed" ? "pairFailed" : why === "expired" || isExpired(pairing) ? "pairExpired" : "pairRefused"),
        ...(why === "unreachable" ? { unreachable: true } : {}),
      });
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
      <Screen bar={<Bar close title="" leave={leave} />}>
        <View style={[column, { flex: 1, maxWidth: 480, paddingHorizontal: space.xl, gap: space.l, justifyContent: "center", alignItems: "center" }]}>
          <View style={{ width: 60, height: 60, borderRadius: 18, borderCurve: "continuous", backgroundColor: c.fill, borderWidth: HAIR, borderColor: cardBorder, alignItems: "center", justifyContent: "center" }}>
            <Icon name="laptop" size={26} color={c.ink2} weight={1.55} />
          </View>
          <View style={{ alignItems: "center", gap: space.s }}>
            <Text accessibilityRole="header" style={[type.title, { color: c.ink, textAlign: "center" }]}>{t("confirmTitle")}</Text>
            <View style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: c.fill, borderWidth: HAIR, borderColor: cardBorder }}>
              <Text selectable style={[type.codeSmall, { color: c.ink }]}>{addressOf(phase.pairing)}</Text>
            </View>
            <Text style={[type.callout, { color: c.ink2, textAlign: "center", maxWidth: 320, lineHeight: 21, paddingTop: 4 }]}>{t("confirmBody")}</Text>
          </View>
        </View>
        <View style={[column, { maxWidth: 480, paddingHorizontal: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) }]}>
          <Button kind="primary" label={t(phase.busy ? "pairing" : "connect")} busy={phase.busy ?? false} onPress={() => void pair(phase.pairing)} />
        </View>
      </Screen>
    );
  }

  const camera = permission?.granted === true;
  const off = permission !== null && !camera;
  // Not asked yet is not a refusal.
  const denied = off && permission.status === "denied";
  const pairing = phase.kind === "pairing";
  const problem = phase.kind === "scan" ? phase.problem : undefined;
  // What the panel at the bottom leaves free.
  const room = area.height - panel - insets.top;
  const size = Math.min(area.width * 0.7, room * 0.72, 300);
  const middle = insets.top + (room - size) / 2;
  return (
    <View style={{ flex: 1, backgroundColor: off ? c.plate : "#0B0B0B" }} onLayout={({ nativeEvent: { layout } }) => setArea({ width: layout.width, height: layout.height })}>
      {off ? null : <StatusBar style="light" />}
      {camera ? <CameraView style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={({ data }) => read(data, true)} /> : null}
      {off ? <View style={{ height: area.height - panel, paddingTop: insets.top + space.xxl, justifyContent: "center" }}><Guide /></View> : <Finder width={area.width} height={area.height} size={size} top={middle} />}
      {pairing ? <View style={{ position: "absolute", left: 0, right: 0, top: middle, height: size, alignItems: "center", justifyContent: "center" }}><AiuoLoader size={34} glow tone={off ? "brand" : "mono"} color="#FFFFFF" /></View> : null}
      <View style={{ position: "absolute", top: insets.top + space.xs, left: GUTTER + insets.left }}><GlassButton name="close" label={t("cancel")} night={!off} onPress={leave} /></View>
      <View onLayout={({ nativeEvent }) => setPanel(nativeEvent.layout.height)} style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: GUTTER, paddingBottom: rest }}>
        <GlassPanel dense radius={radius.panel} style={[column, { maxWidth: 520 }]} contentStyle={{ padding: space.l, gap: space.l }}>
          <View style={{ gap: space.xs }}>
            <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[type.lead, { color: problem ? c.danger : c.ink }]}>
              {problem ?? t(pairing ? "pairing" : denied ? "cameraDenied" : "scanHint")}
            </Text>
            <Text style={[type.callout, { color: c.ink2 }]}>{t(unreachable ? "pairNetworkHint" : "pairPath")}</Text>
          </View>
          <View style={{ gap: space.s }}>
            {off ? <Button compact kind="primary" label={t(permission.canAskAgain ? "allowCamera" : "openSystemSettings")} onPress={() => void (permission.canAskAgain ? ask() : Linking.openSettings())} /> : unreachable ? <Button compact kind="primary" label={t("openSystemSettings")} onPress={() => void Linking.openSettings()} /> : null}
            <Button compact icon="paste" label={t("pasteCode")} disabled={pairing} onPress={() => void paste()} />
          </View>
        </GlassPanel>
      </View>
    </View>
  );
}
