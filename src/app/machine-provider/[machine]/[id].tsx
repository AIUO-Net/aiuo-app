import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Keyboard, Pressable, ScrollView, Text, View, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { errorText, t } from "@/i18n";
import { newId } from "@/lib/id";
import { useStore } from "@/lib/use-store";
import type { MachineLink } from "@/machines/link";
import { links, machines } from "@/machines/registry";
import { errorCode } from "@/machines/remote-conversation";
import { notifyRemoteModelsChanged } from "@/machines/remote-models";
import {
  REMOTE_API_STYLES,
  buildRemoteProviderCreateInput,
  buildRemoteProviderUpdateInput,
  presetApiStyle,
  protocolForApiStyle,
  remoteApiStyleFor,
  remoteProviderModelIds,
  type RemoteApiStyle,
  type RemoteProvider,
} from "@/machines/remote-providers";
import { makerOf, serviceAt, type ServiceId } from "@/models/makers";
import { formatTokenCount } from "@/models/models-dev";
import { PRESETS, type Preset } from "@/models/presets";
import { ServiceError, readBaseUrl } from "@/models/protocol";
import { ensureModelsDevCatalog, fetchModels, lookupModelMeta, modelsDevStatus } from "@/models/registry";
import { space, type, useTheme } from "@/theme";
import { Foot, LINE } from "@/ui/Composer";
import { Button, Empty, Field, HAIR, IconButton, InsetGroup, Row, RowAction, Search, Segmented, Skeleton } from "@/ui/controls";
import { feel } from "@/ui/feel";
import { usePressScale } from "@/ui/motion";
import { Bar, OverForm, Screen, column, underBars, useBarInset, useLeave, useLow } from "@/ui/Screen";
import { ServiceMark } from "@/ui/ServiceMark";
import { Confirm } from "@/ui/Sheet";
import { toast } from "@/ui/toast";

const CUSTOM: Preset = { id: "custom", nameKey: "customService", protocol: "openai", baseUrl: "" };
const SHOWN = 60;
const FIXED_AT: Readonly<Record<string, "key" | "address">> = { KEY_REJECTED: "key", NETWORK: "address", NOT_FOUND: "address" };

function Services({ machineName, onChoose }: { machineName: string; onChoose(preset: Preset): void }) {
  const { c } = useTheme();
  const top = useBarInset();
  const insets = useSafeAreaInsets();
  return (
    <Screen bar={<Bar title={t("addProvider")} note={machineName} />}>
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

type FormInitial = {
  existing: RemoteProvider | null;
  name: string;
  vendorKey: string;
  baseUrl: string;
  apiStyle: RemoteApiStyle;
  models: string[];
  hasSecret: boolean;
  custom: boolean;
};

function RemoteProviderForm({ link, initial }: { link: MachineLink; initial: FormInitial }) {
  const { c, dark } = useTheme();
  const leave = useLeave();
  const top = useBarInset();
  const low = useLow();
  useStore(modelsDevStatus);
  useEffect(() => { ensureModelsDevCatalog(); }, []);

  const saved = initial.existing !== null;
  const [foot, setFoot] = useState(LINE);
  const [name, setName] = useState(initial.name);
  const [apiStyle, setApiStyle] = useState<RemoteApiStyle>(initial.apiStyle);
  const [address, setAddress] = useState(initial.baseUrl);
  const [key, setKey] = useState("");
  const [models, setModels] = useState<string[]>(initial.models);
  const [offered, setOffered] = useState<string[] | null>(null);
  const [query, setQuery] = useState("");
  const [manual, setManual] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<{ text: string; at?: "key" | "address" | undefined } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [createKey] = useState(() => newId());

  const read = readBaseUrl(address);
  const url = "url" in read ? read.url : null;
  const addressProblem = address.trim() && "problem" in read && address !== initial.baseUrl
    ? t(read.problem === "insecure" ? "urlInsecure" : "urlFormat")
    : null;
  const title = name.trim() || url?.replace(/^https?:\/\//, "").split("/")[0] || "";
  const protocol = protocolForApiStyle(apiStyle);
  const ready = url !== null && title.length > 0 && models.length > 0 && !saving;
  const all = [...models, ...(offered ?? []).filter((id) => !models.includes(id))];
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
      let found: string[];
      if (link.supports("provider/listModels")) {
        const res = await link.call("provider/listModels", {
          ...(initial.existing ? { providerId: initial.existing.id } : {}),
          baseUrl: url,
          ...(key.trim() ? { apiKey: key.trim() } : {}),
          apiStyle,
          source: "refresh",
        });
        found = (res.models ?? []).map((entry) => entry.modelId).filter(Boolean);
      } else {
        found = await fetchModels({ id: initial.existing?.id ?? "remote-draft", protocol, baseUrl: url }, key.trim());
      }
      setOffered(found);
      if (!found.length) setProblem({ text: t("noModelsFound") });
    } catch (error) {
      if (error instanceof ServiceError) {
        setProblem({
          text: [errorText(error.code), error.message].filter(Boolean).join("\n"),
          at: FIXED_AT[error.code],
        });
      } else {
        setProblem({ text: errorText(errorCode(error)) });
      }
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!url || !title || !models.length || saving) return;
    Keyboard.dismiss();
    setSaving(true);
    setProblem(null);
    try {
      const draft = {
        name: title,
        vendorKey: initial.vendorKey,
        baseUrl: url,
        apiStyle,
        models,
        ...(key.trim() ? { apiKey: key.trim() } : {}),
        lookupMeta: (id: string) => lookupModelMeta(id, { baseUrl: url, protocol, name: title }),
      };
      if (initial.existing) {
        await link.call("provider/update", buildRemoteProviderUpdateInput(initial.existing, draft));
      } else {
        await link.call("provider/create", buildRemoteProviderCreateInput(draft), { idempotencyKey: createKey });
      }
      notifyRemoteModelsChanged(link.machine.id);
      toast(t("providerSavedToast"));
      leave();
    } catch (error) {
      setProblem({ text: errorText(errorCode(error)) });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!initial.existing || saving) return;
    setSaving(true);
    try {
      await link.call("provider/delete", { id: initial.existing.id });
      notifyRemoteModelsChanged(link.machine.id);
      toast(t("providerRemovedToast"));
      leave();
    } catch (error) {
      setRemoving(false);
      toast(errorText(errorCode(error)));
    } finally {
      setSaving(false);
    }
  };

  const writeKey = (next: string) => { setKey(next); setProblem(null); };
  const add = () => {
    const id = manual.trim();
    if (!id) return;
    setModels((chosen) => (chosen.includes(id) ? chosen : [...chosen, id]));
    setManual("");
  };
  const wrong = (at: "key" | "address") => (problem?.at === at ? problem.text : null);
  const secret = {
    error: wrong("key"),
    monospaced: true,
    secureTextEntry: true,
    autoCapitalize: "none",
    autoCorrect: false,
    autoComplete: "off",
    textContentType: "none",
    placeholder: initial.hasSecret ? t("keySaved") : "",
  } as const;

  const canDelete = saved && link.supports("provider/delete");
  const canEdit = saved ? link.supports("provider/update") : link.supports("provider/create");
  const fetching = <Button kind="primary" label={t("fetchModels")} busy={busy} disabled={!url || saving} onPress={() => void load()} />;
  const divider = dark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.055)";

  return (
    <Screen
      bar={
        <Bar
          title={initial.name || t("customService")}
          note={link.machine.name}
          right={initial.custom ? null : <View style={{ paddingRight: space.s }}><ServiceMark id={serviceAt(initial.baseUrl)} size={24} color={c.ink} /></View>}
        />
      }
    >
      <KeyboardAwareScrollView
        bottomOffset={low ? space.xs : foot + space.l}
        {...underBars(top, foot)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        style={{ flex: 1 }}
        contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: foot + space.xxl, gap: space.xl }]}
      >
        <InsetGroup note={t("remoteProviderPrivacyNote", { machine: link.machine.name })}>
          <View style={{ padding: space.l, gap: space.l }}>
            {initial.custom || saved ? (
              <Segmented
                label={t("protocol")}
                value={apiStyle}
                onChange={(value) => { setApiStyle(value); setOffered(null); }}
                options={REMOTE_API_STYLES.map((value) => ({ value, label: t(`apiStyle_${value}`) }))}
              />
            ) : null}
            {initial.custom || saved ? <Field label={t("serviceName")} value={name} onChangeText={setName} placeholder={title} maxLength={40} /> : null}
            {initial.custom ? null : <Field label={t("apiKey")} value={key} onChangeText={writeKey} {...secret} />}
            <Field
              label={t("baseUrl")}
              value={address}
              onChangeText={(next) => { setAddress(next); setProblem(null); }}
              monospaced
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="https://"
              error={addressProblem ?? wrong("address")}
            />
            {initial.custom ? <Field label={t("apiKey")} value={key} onChangeText={writeKey} {...secret} /> : null}
          </View>
        </InsetGroup>
        {problem && !problem.at ? (
          <Text accessibilityLiveRegion="polite" selectable style={[type.callout, { color: c.danger, paddingHorizontal: space.xl }]}>
            {problem.text}
          </Text>
        ) : null}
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
            <Field
              label={t("addModelId")}
              value={manual}
              onChangeText={setManual}
              monospaced
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              submitBehavior="submit"
              onSubmitEditing={add}
              right={<IconButton name="plus" label={t("addModelId")} disabled={!manual.trim()} onPress={add} />}
            />
          </View>
        </InsetGroup>
        {canDelete ? (
          <InsetGroup>
            <Row icon="remove" danger last title={t("removeProvider")} onPress={() => setRemoving(true)} />
          </InsetGroup>
        ) : null}
      </KeyboardAwareScrollView>
      {canEdit ? (
        <OverForm>
          <Foot onSize={setFoot}>
            {listed
              ? <Button kind="primary" label={t("save")} busy={saving} disabled={!ready} onPress={() => void save()} />
              : fetching}
          </Foot>
        </OverForm>
      ) : null}
      <Confirm
        open={removing}
        title={t("removeProvider")}
        text={t("removeRemoteProviderBody", { machine: link.machine.name })}
        action={t("remove")}
        onClose={() => setRemoving(false)}
        onConfirm={() => void remove()}
      />
    </Screen>
  );
}

function Again({ busy, onPress }: { busy: boolean; onPress(): void }) {
  return (
    <PressText role="button" hitSlop={8} onPress={busy ? () => undefined : onPress}>
      <RowAction busy={busy} label={busy ? t("testing") : t("fetchModels")} />
    </PressText>
  );
}

function PressText({ role, hitSlop, onPress, style, children }: { role: "button" | "link"; hitSlop: number; onPress(): void; style?: ViewStyle; children: ReactNode }) {
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.95);
  return (
    <Pressable accessibilityRole={role} hitSlop={hitSlop} onPress={() => { feel.tap(); onPress(); }} onPressIn={onPressIn} onPressOut={onPressOut} style={style}>
      {({ pressed }) => <Animated.View style={[{ opacity: pressed ? 0.7 : 1 }, animatedStyle]}>{children}</Animated.View>}
    </Pressable>
  );
}

function ExistingRemoteProvider({ link, providerId }: { link: MachineLink; providerId: string }) {
  const top = useBarInset();
  const [loading, setLoading] = useState(true);
  const [provider, setProvider] = useState<RemoteProvider | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await link.call("provider/list", {});
      const found = (res.providers ?? []).find((entry) => entry.id === providerId) ?? null;
      setProvider(found);
      if (!found) setErr(errorText("GONE"));
    } catch (error) {
      setErr(errorText(errorCode(error)));
    } finally {
      setLoading(false);
    }
  }, [link, providerId]);

  useEffect(() => { void load(); }, [load]);

  if (loading) {
    return (
      <Screen bar={<Bar title={t("capProviders")} note={link.machine.name} />}>
        <View style={[column, { paddingTop: top + space.l }]}><Skeleton rows={4} /></View>
      </Screen>
    );
  }
  if (!provider) {
    return (
      <Screen bar={<Bar title={t("capProviders")} note={link.machine.name} />}>
        <View style={[column, { paddingTop: top + space.xl }]}><Empty icon="agent" text={err ?? errorText("GONE")} /></View>
      </Screen>
    );
  }

  return (
    <RemoteProviderForm
      link={link}
      initial={{
        existing: provider,
        name: provider.name,
        vendorKey: provider.vendorKey || "custom",
        baseUrl: provider.baseUrl ?? "",
        apiStyle: remoteApiStyleFor(provider),
        models: remoteProviderModelIds(provider),
        hasSecret: Boolean(provider.hasSecret),
        custom: !PRESETS.some(({ baseUrl }) => baseUrl === provider.baseUrl),
      }}
    />
  );
}

export default function MachineProviderScreen() {
  const { machine: machineParam, id } = useLocalSearchParams<{ machine: string; id: string }>();
  const machineId = decodeURIComponent(machineParam ?? "");
  const providerId = decodeURIComponent(id ?? "");
  const machine = useStore(machines).find((entry) => entry.id === machineId);
  const link = useStore(links).get(machineId);
  const top = useBarInset();
  const [draft, setDraft] = useState<FormInitial | null>(null);

  if (!machine || !link) {
    return (
      <Screen bar={<Bar title={t("capProviders")} />}>
        <View style={[column, { paddingTop: top + space.xl }]}><Empty icon="server" text={t("err_offline")} /></View>
      </Screen>
    );
  }

  if (providerId !== "new") {
    return <ExistingRemoteProvider link={link} providerId={providerId} />;
  }

  if (!draft) {
    return (
      <Services
        machineName={machine.name}
        onChoose={(preset) => {
          const isCustom = preset.id === CUSTOM.id;
          setDraft({
            existing: null,
            name: isCustom ? "" : t(preset.nameKey),
            vendorKey: isCustom ? "custom" : preset.id,
            baseUrl: preset.baseUrl,
            apiStyle: presetApiStyle(preset.id, preset.protocol),
            models: [],
            hasSecret: false,
            custom: isCustom,
          });
        }}
      />
    );
  }

  return <RemoteProviderForm link={link} initial={draft} />;
}
