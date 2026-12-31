import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { errorText, t } from "@/i18n";
import { newId } from "@/lib/id";
import { useStore } from "@/lib/use-store";
import { PRESETS, type Preset } from "@/models/presets";
import { ServiceError, readBaseUrl } from "@/models/protocol";
import { fetchModels, providers, removeProvider, saveProvider } from "@/models/registry";
import type { Protocol, Provider } from "@/models/types";
import { radius, space, type, useTheme } from "@/theme";
import { Button, Field, Group, IconButton, Row, Search } from "@/ui/controls";
import { Header, Screen } from "@/ui/Screen";

const CUSTOM: Preset = { id: "custom", name: "", protocol: "openai", baseUrl: "" };
const PROTOCOLS: readonly Protocol[] = ["openai", "anthropic"];
/** Some services list hundreds of models; the rest is one search away. */
const SHOWN = 60;

function Services({ onChoose }: { onChoose(preset: Preset): void }) {
  return (
    <Screen header={<Header title={t("chooseService")} />}>
      <ScrollView contentContainerStyle={{ padding: space.l, paddingTop: space.s, paddingBottom: space.xxl * 2 }}>
        <Group>
          {PRESETS.map((preset) => <Row key={preset.id} title={preset.name} onPress={() => onChoose(preset)} />)}
          <Row last title={t("customService")} onPress={() => onChoose(CUSTOM)} />
        </Group>
      </ScrollView>
    </Screen>
  );
}

function Form({ initial, custom, saved }: { initial: Provider; custom: boolean; saved: boolean }) {
  const { c } = useTheme();
  const router = useRouter();
  const [name, setName] = useState(initial.name);
  const [protocol, setProtocol] = useState(initial.protocol);
  const [address, setAddress] = useState(initial.baseUrl);
  const [key, setKey] = useState("");
  const [models, setModels] = useState(initial.models);
  const [offered, setOffered] = useState<string[] | null>(null);
  const [query, setQuery] = useState("");
  const [manual, setManual] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const read = readBaseUrl(address);
  const url = "url" in read ? read.url : null;
  const addressProblem = address.trim() && "problem" in read && address !== initial.baseUrl ? t(read.problem === "insecure" ? "urlInsecure" : "urlFormat") : null;
  const title = name.trim() || url?.replace(/^https?:\/\//, "").split("/")[0] || "";
  const ready = url !== null && models.length > 0;
  const all = [...models, ...(offered ?? []).filter((id) => !models.includes(id))];
  const text = query.trim().toLowerCase();
  const matching = all.filter((id) => id.toLowerCase().includes(text));
  const toggle = (id: string) => setModels((chosen) => (chosen.includes(id) ? chosen.filter((entry) => entry !== id) : [...chosen, id]));

  const load = async () => {
    if (!url) return;
    setBusy(true);
    setProblem(null);
    try {
      const found = await fetchModels({ id: initial.id, protocol, baseUrl: url }, key.trim() || (saved ? null : ""));
      setOffered(found);
      if (!found.length) setProblem(t("noModelsFound"));
    } catch (error) {
      const known = error instanceof ServiceError ? error : new ServiceError("NETWORK");
      setProblem([errorText(known.code), known.message].filter(Boolean).join("\n"));
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!url) return;
    await saveProvider({ id: initial.id, name: title, protocol, baseUrl: url, models }, key.trim() || (saved ? null : ""));
    router.back();
  };
  const remove = () => Alert.alert(t("removeProvider"), t("removeProviderBody"), [
    { text: t("cancel"), style: "cancel" },
    { text: t("remove"), style: "destructive", onPress: () => { router.back(); void removeProvider(initial.id); } },
  ]);

  return (
    <Screen header={(
      <Header title={initial.name || t("customService")} right={(
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: !ready }} disabled={!ready} onPress={() => void save()} hitSlop={8} style={({ pressed }) => ({ minHeight: 44, justifyContent: "center", paddingHorizontal: space.m, opacity: ready ? (pressed ? 0.6 : 1) : 0.35 })}>
          <Text style={[type.row, { color: c.ink, fontWeight: "700" }]}>{t("save")}</Text>
        </Pressable>
      )} />
    )}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.l, paddingTop: space.s, paddingBottom: space.xxl * 2, gap: space.xl }}>
          {custom ? (
            <View accessibilityRole="radiogroup" style={{ flexDirection: "row", backgroundColor: c.fill, borderRadius: radius.m, padding: 3 }}>
              {PROTOCOLS.map((value) => (
                <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: value === protocol }} onPress={() => { setProtocol(value); setOffered(null); }}
                  style={{ flex: 1, minHeight: 40, borderRadius: radius.m - 3, alignItems: "center", justifyContent: "center", backgroundColor: value === protocol ? c.surface : undefined }}>
                  <Text style={[type.label, { color: value === protocol ? c.ink : c.ink2 }]}>{t(`protocol_${value}`)}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {custom ? <Field label={t("serviceName")} value={name} onChangeText={setName} placeholder={title} maxLength={40} /> : null}
          <Field label={t("baseUrl")} value={address} onChangeText={setAddress} monospaced autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://" error={addressProblem} />
          <Field label={t("apiKey")} value={key} onChangeText={setKey} monospaced secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" textContentType="none" placeholder={saved ? t("keySaved") : ""} />
          <View style={{ gap: space.m }}>
            <Button label={t("fetchModels")} busy={busy} disabled={!url} onPress={() => void load()} />
            {problem ? <Text accessibilityLiveRegion="polite" selectable style={[type.note, { color: c.danger }]}>{problem}</Text> : null}
          </View>
          {all.length > 8 ? <View style={{ flexDirection: "row" }}><Search value={query} onChange={setQuery} placeholder={t("searchModels")} /></View> : null}
          {all.length ? (
            <Group title={models.length ? t("chosenModels", { count: models.length }) : t("chooseModel")}>
              {matching.slice(0, SHOWN).map((id, index, list) => <Row key={id} title={id} selected={models.includes(id)} last={index === list.length - 1} onPress={() => toggle(id)} />)}
            </Group>
          ) : null}
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: space.s }}>
            <View style={{ flex: 1 }}><Field label={t("addModelId")} value={manual} onChangeText={setManual} monospaced autoCapitalize="none" autoCorrect={false} /></View>
            <IconButton name="plus" label={t("addModelId")} disabled={!manual.trim()} style={{ width: 48, height: 48, backgroundColor: c.fill }} onPress={() => { const id = manual.trim(); setModels((chosen) => (chosen.includes(id) ? chosen : [...chosen, id])); setManual(""); }} />
          </View>
          {saved ? <Group><Row danger last icon="remove" title={t("removeProvider")} onPress={remove} /></Group> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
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
  if (!draft) return <Services onChoose={({ name, protocol, baseUrl, id: preset }) => setDraft({ custom: preset === CUSTOM.id, provider: { id: newId(), name, protocol, baseUrl, models: [] } })} />;
  return <Form initial={draft.provider} saved={false} custom={draft.custom} />;
}
