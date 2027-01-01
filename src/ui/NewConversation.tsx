import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, View } from "react-native";

import { errorText, t } from "@/i18n";
import { handOver } from "@/lib/handoff";
import { newId } from "@/lib/id";
import { readJson, writeJson } from "@/lib/storage";
import { useStore } from "@/lib/use-store";
import type { MachineLink } from "@/machines/link";
import { links } from "@/machines/registry";
import { errorCode } from "@/machines/remote-conversation";
import { makerOf, type ServiceId } from "@/models/makers";
import { defaultModel, phoneModels, providers, startChat } from "@/models/registry";
import type { ModelRef } from "@/models/types";
import { LAN_TEMPORARY_PROJECT, type LanModelOption, type LanProject } from "@/racp";
import { space, useTheme } from "@/theme";

import { Choice, Composer, Dock, LINE } from "./Composer";
import { Button, Empty, Row, Search } from "./controls";
import { ModelSheet } from "./ModelSheet";
import { Places, troubleText } from "./Places";
import { Bar, Body, Screen, column, underBars, useBarInset } from "./Screen";
import { ServiceMark } from "./ServiceMark";
import { toast } from "./toast";
import { PHONE, usePlaces } from "./use-places";

const LAST_PLACE = "last-place";
const lastProject = (machineId: string) => `last-project.${machineId}`;
const lastRemoteModel = (machineId: string) => `last-model.${machineId}`;
const SEARCH_FROM = 9;

async function allProjects(link: MachineLink): Promise<LanProject[]> {
  const items: LanProject[] = [];
  let cursor: string | null = null;
  do {
    const page: { items: LanProject[]; nextCursor: string | null } = await link.call("project/catalog", cursor ? { cursor } : {});
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor && items.length < 1_000);
  return items;
}

async function fetchRemoteModels(link: MachineLink): Promise<{ items: LanModelOption[]; defaultRef: ModelRef | null }> {
  if (!link.supports("provider/list")) return { items: [], defaultRef: null };
  const [listRes, settingsRes] = await Promise.all([
    link.call("provider/list", {}),
    link.supports("setting/get") ? link.call("setting/get", {}).catch(() => null) : Promise.resolve(null),
  ]);
  const settings = settingsRes?.settings;
  const imageModels = new Set<string>();
  const bindings = [...(settings?.imageGenerationModels ?? []), ...(settings?.imageGeneration ? [settings.imageGeneration] : [])];
  for (const b of bindings) {
    if (b?.providerId && b?.modelId) imageModels.add(`${b.providerId}\0${b.modelId}`);
  }
  const items: LanModelOption[] = [];
  for (const provider of listRes.providers ?? []) {
    if (!provider.enabled) continue;
    if (provider.authKind !== "none" && !provider.hasSecret && !provider.hasOauth) continue;
    if (provider.id.startsWith("ext:")) continue;
    for (const binding of provider.models ?? []) {
      if (!binding?.id || imageModels.has(`${provider.id}\0${binding.id}`)) continue;
      items.push({
        providerId: provider.id,
        modelId: binding.id,
        label: binding.alias?.trim() || binding.id,
        providerLabel: provider.name,
      });
    }
  }
  const defaultRef = settings?.defaultProviderId && settings?.defaultModelId
    ? { providerId: settings.defaultProviderId, modelId: settings.defaultModelId }
    : null;
  return { items, defaultRef };
}

type Line = { id: string; title: string; note?: string; maker?: ServiceId | null };

/** Where the work goes, then what it is. `on` names a place to begin with; `pane` stands beside the list and is never left. */
export function NewConversation({ on, pane = false, focus = true }: { on: string | undefined; pane?: boolean; focus?: boolean }) {
  const { c } = useTheme();
  const router = useRouter();
  const top = useBarInset();
  const places = usePlaces();
  const services = useStore(providers);
  const [chosen, setChosen] = useState(() => on ?? readJson(LAST_PLACE, ""));
  const place = places.find(({ id }) => id === chosen) ?? places.find(({ id, status }) => id !== PHONE && status === "online") ?? places[0]!;
  const link = useStore(links).get(place.id);
  const online = place.status === "online";

  const [projects, setProjects] = useState<{ machineId: string; items: LanProject[] } | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [remoteCatalog, setRemoteCatalog] = useState<{ machineId: string; items: LanModelOption[] } | null>(null);
  const [remoteModel, setRemoteModel] = useState<ModelRef | null>(null);
  const [modelSheet, setModelSheet] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [model, setModel] = useState<ModelRef | null>(defaultModel);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [foot, setFoot] = useState(LINE * 2);
  /** One key per place and project, so asking again after a lost answer does not make a second conversation. */
  const request = useRef<{ scope: string; key: string } | null>(null);

  useEffect(() => {
    if (!link || !online) return;
    let live = true;
    setProblem(null);
    allProjects(link).then((items) => {
      if (!live) return;
      const last = readJson<string | null>(lastProject(link.machine.id), null);
      setProjects({ machineId: link.machine.id, items });
      setProjectId(last === LAN_TEMPORARY_PROJECT || items.some(({ id }) => id === last) ? last : LAN_TEMPORARY_PROJECT);
    }, (error) => { if (live) setProblem(errorText(errorCode(error))); });
    fetchRemoteModels(link).then(({ items, defaultRef }) => {
      if (!live) return;
      setRemoteCatalog({ machineId: link.machine.id, items });
      const saved = readJson<ModelRef | null>(lastRemoteModel(link.machine.id), null);
      const has = (ref: ModelRef | null) => ref !== null && items.some((m) => m.providerId === ref.providerId && m.modelId === ref.modelId);
      const initial = has(saved) ? saved : has(defaultRef) ? defaultRef : items[0] ? { providerId: items[0].providerId, modelId: items[0].modelId } : null;
      setRemoteModel(initial);
    }, () => {
      if (live) setRemoteCatalog({ machineId: link.machine.id, items: [] });
    });
    return () => { live = false; };
  }, [attempt, link, online]);
  // A service added from here offers its model right away.
  const usable = model && services.some(({ id, models }) => id === model.providerId && models.includes(model.modelId)) ? model : defaultModel();

  const phone = place.id === PHONE;
  const own = projects?.machineId === place.id ? projects.items : null;
  const remoteOptions = !phone && remoteCatalog?.machineId === place.id ? remoteCatalog.items : null;
  const activeRemoteOption = remoteOptions?.find((m) => remoteModel && m.providerId === remoteModel.providerId && m.modelId === remoteModel.modelId) ?? remoteOptions?.[0] ?? null;
  const remoteMaker = activeRemoteOption ? makerOf(activeRemoteOption.modelId) : null;
  const lines = useMemo((): Line[] | null => {
    if (phone) return phoneModels(services).map(({ providerId, modelId, providerLabel }) => ({ id: `${providerId}\n${modelId}`, title: modelId, maker: makerOf(modelId), ...(services.length > 1 ? { note: providerLabel } : {}) }));
    return own && [{ id: LAN_TEMPORARY_PROJECT, title: t("temporary"), note: t("temporaryNote") }, ...own.map(({ id, label }) => ({ id, title: label }))];
  }, [own, phone, services]);
  const text = query.trim().toLowerCase();
  const shown = lines?.filter(({ title, note }) => `${title} ${note ?? ""}`.toLowerCase().includes(text)) ?? [];
  const selected = phone ? usable && `${usable.providerId}\n${usable.modelId}` : projectId;
  const ready = phone ? usable !== null : online && own !== null && projectId !== null;
  const makers = new Set(lines?.map(({ maker }) => maker)).size;
  const project = own?.find(({ id }) => id === projectId)?.label;

  const pick = (id: string) => {
    if (!phone) return setProjectId(id);
    const [providerId, modelId] = id.split("\n") as [string, string];
    setModel({ providerId, modelId });
  };
  const chooseRemoteModel = (option: LanModelOption) => {
    const ref = { providerId: option.providerId, modelId: option.modelId };
    setRemoteModel(ref);
    writeJson(lastRemoteModel(place.id), ref);
    setModelSheet(false);
  };
  const send = async (message: string): Promise<boolean> => {
    writeJson(LAST_PLACE, place.id);
    if (phone) {
      if (!usable) return false;
      router.replace(`/chat/${startChat(usable, message)}`);
      return true;
    }
    if (!link || !projectId) return false;
    const chosenModel = activeRemoteOption ? { providerId: activeRemoteOption.providerId, modelId: activeRemoteOption.modelId } : null;
    const scope = `${place.id}/${projectId}/${chosenModel?.providerId ?? ""}/${chosenModel?.modelId ?? ""}`;
    if (request.current?.scope !== scope) request.current = { scope, key: newId() };
    setCreating(true);
    try {
      const sessionId = await link.createSession(projectId === LAN_TEMPORARY_PROJECT ? null : projectId, request.current.key, chosenModel);
      writeJson(lastProject(place.id), projectId);
      if (chosenModel) writeJson(lastRemoteModel(place.id), chosenModel);
      handOver(sessionId, message);
      router.replace(`/s/${encodeURIComponent(place.id)}/${encodeURIComponent(sessionId)}`);
      return true;
    } catch (error) {
      toast(errorText(errorCode(error)));
      setCreating(false);
      return false;
    }
  };

  const missing = phone && !lines?.length ? <Empty icon="agent" text={t("noModels")} action={<Button icon="plus" label={t("addProvider")} onPress={() => router.push("/provider/new")} />} />
    : !phone && !online ? <Empty icon={place.status === "connecting" ? "retry" : "unplug"} text={troubleText(place.status, place.name)} />
      : !lines && problem ? <Empty text={problem} action={<Button label={t("retry")} onPress={() => setAttempt((count) => count + 1)} />} />
        : !lines ? <ActivityIndicator accessibilityLabel={t("loading")} color={c.ink3} style={{ padding: space.xxl }} />
          : <Empty icon="search" text={t("noMatches")} />;
  return (
    <View style={{ flex: 1 }}>
      <Screen bar={<Bar close title={t("newTitle")} {...(pane ? { leave: null } : {})} />}>
        <Body>
          <FlatList
            accessibilityRole="radiogroup" data={!phone && !online ? [] : shown} keyExtractor={({ id }) => id} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" {...underBars(top, foot)}
            style={{ flex: 1 }} contentContainerStyle={[column, { paddingTop: top + space.xs, paddingBottom: foot + space.l }]}
            ListHeaderComponent={(
              <View style={{ paddingBottom: space.s }}>
                <Places places={places} selected={place.id} onSelect={(id) => { setChosen(id); setQuery(""); setModelSheet(false); }} />
                {(lines?.length ?? 0) >= SEARCH_FROM ? <View style={{ flexDirection: "row", paddingHorizontal: space.xl, paddingTop: space.xs }}><Search value={query} onChange={setQuery} placeholder={t(phone ? "searchModels" : "searchProjects")} /></View> : null}
              </View>
            )}
            ListEmptyComponent={missing}
            renderItem={({ item, index }) => (
              <Row role="radio" title={item.title} note={item.note ?? null} {...(phone ? makers > 1 ? { mark: <ServiceMark id={item.maker ?? null} size={20} color={c.ink} fallback="agent" /> } : {} : { icon: item.id === LAN_TEMPORARY_PROJECT ? "temporary" as const : "folder" as const })}
                selected={item.id === selected} last={index === shown.length - 1} onPress={() => pick(item.id)} />
            )}
          />
          <Dock onSize={setFoot}>
            <Composer id="new" autoFocus={focus} expanded={modelSheet} placeholder={phone ? t("askHint") : project ? t("taskIn", { name: project }) : t("taskHint")} disabled={!ready || creating} onSend={send}>
              {(short) => (!phone && activeRemoteOption ? (
                <Choice short={short} mark={remoteMaker ? <ServiceMark id={remoteMaker} size={15} color={c.ink2} /> : null} name={t("model")} label={activeRemoteOption.label} disabled={!online || creating} onPress={() => setModelSheet(true)} />
              ) : null)}
            </Composer>
          </Dock>
        </Body>
      </Screen>
      {!phone ? (
        <ModelSheet
          open={modelSheet}
          onClose={() => setModelSheet(false)}
          options={remoteOptions}
          selected={activeRemoteOption ? { providerId: activeRemoteOption.providerId, modelId: activeRemoteOption.modelId } : null}
          empty={t("err_MODEL_NOT_CONFIGURED")}
          onChoose={chooseRemoteModel}
        />
      ) : null}
    </View>
  );
}
