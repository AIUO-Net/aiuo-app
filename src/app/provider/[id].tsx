import { useLocalSearchParams } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { Keyboard, Linking, Pressable, ScrollView, Text, View, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { errorText, t } from "@/i18n";
import { PRIVACY_POLICY_URL } from "@/lib/app-info";
import { newId } from "@/lib/id";
import { useStore } from "@/lib/use-store";
import { makerOf, serviceAt, type ServiceId } from "@/models/makers";
import { formatTokenCount } from "@/models/models-dev";
import { PRESETS, type Preset } from "@/models/presets";
import { ServiceError, readBaseUrl } from "@/models/protocol";
import { ensureModelsDevCatalog, fetchModels, lookupModelMeta, modelsDevStatus, providers, removeProvider, saveProvider } from "@/models/registry";
import type { Protocol, Provider } from "@/models/types";
import { space, type, useTheme } from "@/theme";
import { Foot, LINE } from "@/ui/Composer";
import { Button, Field, HAIR, IconButton, InsetGroup, Row, RowAction, Search, Segmented } from "@/ui/controls";
import { feel } from "@/ui/feel";
import { usePressScale } from "@/ui/motion";
import { Bar, OverForm, Screen, column, underBars, useBarInset, useLeave, useLow } from "@/ui/Screen";
import { ServiceMark } from "@/ui/ServiceMark";
import { Confirm } from "@/ui/Sheet";

const CUSTOM: Preset = { id: "custom", nameKey: "customService", protocol: "openai", baseUrl: "" };
const PROTOCOLS: readonly Protocol[] = ["openai", "anthropic"];
/** Some services list hundreds of models; the rest is one search away. */
const SHOWN = 60;
/** What went wrong stands at the field that can put it right. */
const FIXED_AT: Readonly<Record<string, "key" | "address">> = { KEY_REJECTED: "key", NETWORK: "address", NOT_FOUND: "address" };

function Services({ onChoose }: { onChoose(preset: Preset): void }) {
  const { c } = useTheme();
  const top = useBarInset();
  const insets = useSafeAreaInsets();
  return (
    <Screen bar={<Bar title={t("addProvider")} />}>
      <ScrollView {...underBars(top, insets.bottom)} contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: insets.bottom + space.xxl, gap: space.xl }]}>
        <InsetGroup title={t("providers")}>
          {PRESETS.map((preset, index) => (
            <Row
              key={preset.id}
              more
              last={index === PRESETS.length - 1}
              mark={<ServiceMark id={preset.id as ServiceId} color={c.ink} />}
              title={t(preset.nameKey)}
              onPress={() => onChoose(preset)}
            />
          ))}
        </InsetGroup>
        <InsetGroup>
          <Row last more icon="plus" title={t("customService")} note={t("customNote")} onPress={() => onChoose(CUSTOM)} />
        </InsetGroup>
      </ScrollView>
    </Screen>
  );
}

/** The key is all a known service needs; its address is only shown. The button at the bottom is always the next step. */
function Form({ initial, custom, saved }: { initial: Provider; custom: boolean; saved: boolean }) {
  const { c, dark } = useTheme();
  const leave = useLeave();
  const top = useBarInset();
  const low = useLow();
  useStore(modelsDevStatus);
  useEffect(() => { ensureModelsDevCatalog(); }, []);
  const [foot, setFoot] = useState(LINE);
  const [name, setName] = useState(initial.name);
  const [protocol, setProtocol] = useState(initial.protocol);
  const [address, setAddress] = useState(initial.baseUrl);
  const [key, setKey] = useState("");
  const [models, setModels] = useState(initial.models);
  const [offered, setOffered] = useState<string[] | null>(null);
  const [query, setQuery] = useState("");
  const [manual, setManual] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; at?: "key" | "address" | undefined; network?: boolean } | null>(null);
  const [removing, setRemoving] = useState(false);

  const read = readBaseUrl(address);
  const url = "url" in read ? read.url : null;
  const addressProblem = address.trim() && "problem" in read && address !== initial.baseUrl ? t(read.problem === "insecure" ? "urlInsecure" : "urlFormat") : null;
  const title = name.trim() || url?.replace(/^https?:\/\//, "").split("/")[0] || "";
  const ready = url !== null && models.length > 0;
  const all = [...models, ...(offered ?? []).filter((id) => !models.includes(id))];
  /** With models to choose from, choosing is the next step and saving the last. */
  const listed = models.length > 0 || Boolean(offered?.length);
  const text = query.trim().toLowerCase();
  const makers = new Set(all.map(makerOf)).size;
  const matching = all.filter((id) => id.toLowerCase().includes(text));
  const toggle = (id: string) => setModels((chosen) => (chosen.includes(id) ? chosen.filter((entry) => entry !== id) : [...chosen, id]));

  const load = async () => {
    if (!url) return;
    Keyboard.dismiss();
    ensureModelsDevCatalog();
    setBusy(true);
    setProblem(null);
    try {
      const found = await fetchModels({ id: initial.id, protocol, baseUrl: url }, key.trim() || (saved ? null : ""));
      setOffered(found);
      if (!found.length) setProblem({ text: t("noModelsFound") });
    } catch (error) {
      const known = error instanceof ServiceError ? error : new ServiceError("NETWORK");
      const network = known.code === "NETWORK";
      setProblem({ text: [errorText(known.code), known.message || (network ? t("networkHint") : "")].filter(Boolean).join("\n"), at: FIXED_AT[known.code], ...(network ? { network: true } : {}) });
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!url) return;
    await saveProvider({ id: initial.id, name: title, protocol, baseUrl: url, models }, key.trim() || (saved ? null : ""));
    leave();
  };
  const writeKey = (next: string) => { setKey(next); setProblem(null); };
  const add = () => { const id = manual.trim(); if (!id) return; setModels((chosen) => (chosen.includes(id) ? chosen : [...chosen, id])); setManual(""); };
  const wrong = (at: "key" | "address") => (problem?.at === at ? problem.text : null);
  const secret = { error: wrong("key"), monospaced: true, secureTextEntry: true, autoCapitalize: "none", autoCorrect: false, autoComplete: "off", textContentType: "none", placeholder: saved ? t("keySaved") : "" } as const;

  const fetching = <Button kind="primary" label={t("fetchModels")} busy={busy} disabled={!url} onPress={() => void load()} />;
  const divider = dark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.055)";
  return (
    <Screen bar={<Bar title={initial.name || t("customService")} right={custom ? null : <View style={{ paddingRight: space.s }}><ServiceMark id={serviceAt(initial.baseUrl)} size={24} color={c.ink} /></View>} />}>
      <KeyboardAwareScrollView bottomOffset={low ? space.xs : foot + space.l} {...underBars(top, foot)} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" style={{ flex: 1 }} contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: foot + space.xxl, gap: space.xl }]}>
        <View style={{ gap: space.s }}>
          <InsetGroup>
            <View style={{ padding: space.l, gap: space.l }}>
              {custom ? <Segmented label={t("protocol")} value={protocol} onChange={(value) => { setProtocol(value); setOffered(null); }} options={PROTOCOLS.map((value) => ({ value, label: t(`protocol_${value}`) }))} /> : null}
              {custom ? <Field label={t("serviceName")} value={name} onChangeText={setName} placeholder={title} maxLength={40} /> : null}
              {custom ? null : <Field label={t("apiKey")} value={key} onChangeText={writeKey} {...secret} />}
              <Field label={t("baseUrl")} value={address} onChangeText={(next) => { setAddress(next); setProblem(null); }} monospaced autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://" error={addressProblem ?? wrong("address")} />
              {custom ? <Field label={t("apiKey")} value={key} onChangeText={writeKey} {...secret} /> : null}
              {problem?.network ? <Button compact label={t("openSystemSettings")} onPress={() => void Linking.openSettings()} /> : null}
            </View>
          </InsetGroup>
          <View style={{ paddingHorizontal: space.xl, gap: space.xs }}>
            <Text style={[type.note, { color: c.ink3, lineHeight: 19 }]}>{t("providerPrivacyNote")}</Text>
            <PressText role="link" hitSlop={8} onPress={() => void Linking.openURL(PRIVACY_POLICY_URL).catch(() => undefined)} style={{ alignSelf: "flex-start" }}>
              <Text style={[type.note, { color: c.ink2, fontWeight: "500" }]}>{t("privacyPolicy")} ›</Text>
            </PressText>
          </View>
        </View>
        {problem && !problem.at ? <Text accessibilityLiveRegion="polite" selectable style={[type.callout, { color: c.danger, paddingHorizontal: space.xl }]}>{problem.text}</Text> : null}
        <InsetGroup
          title={all.length ? (models.length ? t("chosenModels", { count: models.length }) : t("model")) : t("model")}
          {...(listed ? { action: <Again busy={busy} onPress={() => void load()} /> } : {})}
        >
          {all.length > 8 ? (
            <View style={{ flexDirection: "row", paddingHorizontal: space.l, paddingTop: space.m, paddingBottom: space.s, borderBottomWidth: HAIR, borderBottomColor: divider }}>
              <Search value={query} onChange={setQuery} placeholder={t("searchModels")} />
            </View>
          ) : null}
          {matching.slice(0, SHOWN).map((id, index) => {
            const meta = lookupModelMeta(id, { baseUrl: url ?? initial.baseUrl, protocol, name: title });
            const spec = meta.source !== "default"
              ? [
                `${formatTokenCount(meta.contextWindow)} ${t("modelCtxShort")}`,
                `${formatTokenCount(meta.maxOutputTokens)} ${t("modelOutShort")}`,
                meta.reasoning ? t("modelCapReasoning") : "",
                meta.modalities.input.includes("image") ? t("modelCapVision") : "",
              ].filter(Boolean).join(" · ")
              : undefined;
            return (
              <Row
                key={id}
                role="checkbox"
                mark={makers > 1 ? <ServiceMark id={makerOf(id)} size={20} color={c.ink} fallback="agent" /> : undefined}
                title={id}
                note={spec}
                selected={models.includes(id)}
                last={index === Math.min(matching.length, SHOWN) - 1}
                onPress={() => toggle(id)}
              />
            );
          })}
          <View style={{ padding: space.l, borderTopWidth: matching.length ? HAIR : 0, borderTopColor: divider }}>
            <Field label={t("addModelId")} value={manual} onChangeText={setManual} monospaced autoCapitalize="none" autoCorrect={false} returnKeyType="done" submitBehavior="submit" onSubmitEditing={add} right={<IconButton name="plus" label={t("addModelId")} disabled={!manual.trim()} onPress={add} />} />
          </View>
        </InsetGroup>
        {saved ? (
          <InsetGroup>
            <Row icon="remove" danger last title={t("removeProvider")} onPress={() => setRemoving(true)} />
          </InsetGroup>
        ) : null}
      </KeyboardAwareScrollView>
      <OverForm><Foot onSize={setFoot}>{listed ? <Button kind="primary" label={t("save")} disabled={!ready} onPress={() => void save()} /> : fetching}</Foot></OverForm>
      <Confirm open={removing} title={t("removeProvider")} text={t("removeProviderBody")} action={t("remove")} onClose={() => setRemoving(false)} onConfirm={() => { leave(); void removeProvider(initial.id); }} />
    </Screen>
  );
}

/** Ask for the list once more, where one was chosen already. */
function Again({ busy, onPress }: { busy: boolean; onPress(): void }) {
  return (
    <PressText role="button" hitSlop={8} onPress={busy ? () => undefined : onPress}>
      <RowAction busy={busy} label={busy ? t("testing") : t("fetchModels")} />
    </PressText>
  );
}

/** Text that acts, answering the finger like every other control. */
function PressText({ role, hitSlop, onPress, style, children }: { role: "button" | "link"; hitSlop: number; onPress(): void; style?: ViewStyle; children: ReactNode }) {
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.95);
  return (
    <Pressable accessibilityRole={role} hitSlop={hitSlop} onPress={() => { feel.tap(); onPress(); }} onPressIn={onPressIn} onPressOut={onPressOut} style={style}>
      {({ pressed }) => <Animated.View style={[{ opacity: pressed ? 0.7 : 1 }, animatedStyle]}>{children}</Animated.View>}
    </Pressable>
  );
}

export default function ProviderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const existing = useStore(providers).find((provider) => provider.id === id);
  const [draft, setDraft] = useState<{ provider: Provider; custom: boolean } | null>(null);
  // Leaving after "Remove" shows the form a moment longer, never the list of services.
  const [first] = useState(existing);
  const provider = existing ?? first;
  if (provider) return <Form initial={provider} saved custom={!PRESETS.some(({ baseUrl }) => baseUrl === provider.baseUrl)} />;
  if (!draft) return <Services onChoose={(preset) => setDraft({ custom: preset.id === CUSTOM.id, provider: { id: newId(), name: preset.id === CUSTOM.id ? "" : t(preset.nameKey), protocol: preset.protocol, baseUrl: preset.baseUrl, models: [] } })} />;
  return <Form initial={draft.provider} saved={false} custom={draft.custom} />;
}
