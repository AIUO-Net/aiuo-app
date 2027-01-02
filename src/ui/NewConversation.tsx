import { feel } from "./feel";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Text, View } from "react-native";

import { errorText, t } from "@/i18n";
import { handOver } from "@/lib/handoff";
import { newId } from "@/lib/id";
import { useStore } from "@/lib/use-store";
import {
  clearLastRemoteModel,
  fetchAllProjects,
  fetchRemoteModels,
  findModelOption,
  readLastPlace,
  readLastProject,
  readLastRemoteModel,
  remoteModelsVersion,
  resolveInitialRemoteModel,
  sameModelRef,
  writeLastPlace,
  writeLastProject,
  writeLastRemoteModel,
} from "@/machines/catalog-data";
import { links } from "@/machines/registry";
import { errorCode } from "@/machines/remote-conversation";
import { resolvePromptTemplate } from "@/app/prompts";
import { makerOf, type ServiceId } from "@/models/makers";
import { filterPromptTemplates } from "@/models/prompts";
import { defaultModel, ensureModelsDevCatalog, modelsDevStatus, phoneModels, promptTemplates, providers, startChat } from "@/models/registry";
import type { ModelRef } from "@/models/types";
import { LAN_TEMPORARY_PROJECT, type LanModelOption, type LanProject } from "@/racp";
import { space, type, useTheme } from "@/theme";

import { Choice, Composer, Dock, LINE, type ComposerSuggestion } from "./Composer";
import { Button, Empty, HAIR, Row, Search, Skeleton } from "./controls";
import { ModelSheet, useNewSessionModel } from "./ModelSheet";
import type { RemoteModelOption } from "@/machines/remote-models";
import { Places, troubleText } from "./Places";
import { Bar, Body, Screen, column, underBars, useBarInset } from "./Screen";
import { ServiceMark } from "./ServiceMark";
import { toast } from "./toast";
import { PHONE, usePlaces } from "./use-places";

const SEARCH_FROM = 9;

type Line = { id: string; title: string; note?: string; maker?: ServiceId | null };

/** Where the work goes, then what it is. `on` names a place to begin with; `pane` stands beside the list and is never left. */
export function NewConversation({ on, initialProject, pane = false, focus = true }: { on: string | undefined; initialProject?: string | undefined; pane?: boolean; focus?: boolean }) {
  const { c, dark } = useTheme();
  const router = useRouter();
  const top = useBarInset();
  const places = usePlaces();
  const services = useStore(providers);
  const savedPrompts = useStore(promptTemplates);
  useStore(modelsDevStatus);
  useEffect(() => { ensureModelsDevCatalog(); }, []);
  const [chosen, setChosen] = useState(() => on ?? readLastPlace());
  const place = places.find(({ id }) => id === chosen) ?? places.find(({ id, status }) => id !== PHONE && status === "online") ?? places[0]!;
  const link = useStore(links).get(place.id);
  const modelVersions = useStore(remoteModelsVersion);
  const online = place.status === "online";
  const machineModelVersion = place.id === PHONE ? 0 : (modelVersions[place.id] ?? 0);

  const [projects, setProjects] = useState<{ machineId: string; items: LanProject[] } | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [remoteByMachine, setRemoteByMachine] = useState<
    Record<string, { items: RemoteModelOption[]; defaultRef: ModelRef | null; selected: ModelRef | null }>
  >({});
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
    fetchAllProjects(link).then((items) => {
      if (!live) return;
      const requested = on && link.machine.id === on ? initialProject : undefined;
      const preferred = requested ?? readLastProject(link.machine.id);
      setProjects({ machineId: link.machine.id, items });
      setProjectId(preferred === LAN_TEMPORARY_PROJECT || items.some(({ id }) => id === preferred) ? preferred : LAN_TEMPORARY_PROJECT);
    }, (error) => { if (live) setProblem(errorText(errorCode(error))); });
    return () => { live = false; };
  }, [attempt, initialProject, link, on, online]);

  useEffect(() => {
    if (!link || !online) return;
    let live = true;
    const machineId = link.machine.id;
    fetchRemoteModels(link).then(({ items, defaultRef }) => {
      if (!live) return;
      const selected = resolveInitialRemoteModel(items, readLastRemoteModel(machineId), defaultRef);
      setRemoteByMachine((prev) => ({ ...prev, [machineId]: { items, defaultRef, selected } }));
    }, () => {
      if (live) setRemoteByMachine((prev) => ({ ...prev, [machineId]: { items: [], defaultRef: null, selected: null } }));
    });
    return () => { live = false; };
  }, [attempt, link, machineModelVersion, online]);
  // A service added from here offers its model right away.
  const usable = model && services.some(({ id, models }) => id === model.providerId && models.includes(model.modelId)) ? model : defaultModel();

  const phone = place.id === PHONE;
  const own = projects?.machineId === place.id ? projects.items : null;
  const remoteState = !phone ? (remoteByMachine[place.id] ?? null) : null;
  const remoteOptions = remoteState ? remoteState.items : null;
  const activeRemoteOption = findModelOption(remoteOptions, remoteState?.selected)
    ?? findModelOption(remoteOptions, remoteState?.defaultRef)
    ?? remoteOptions?.[0]
    ?? null;
  const remoteMaker = activeRemoteOption ? makerOf(activeRemoteOption.modelId) : null;
  const lines = useMemo((): Line[] | null => {
    if (phone) return phoneModels(services).map(({ providerId, modelId, providerLabel }) => ({ id: `${providerId}\n${modelId}`, title: modelId, maker: makerOf(modelId), ...(services.length > 1 ? { note: providerLabel } : {}) }));
    return own && [{ id: LAN_TEMPORARY_PROJECT, title: t("temporary"), note: t("temporaryNote") }, ...own.map(({ id, label }) => ({ id, title: label }))];
  }, [own, phone, services]);
  const text = query.trim().toLowerCase();
  const shown = lines?.filter(({ title, note }) => `${title} ${note ?? ""}`.toLowerCase().includes(text)) ?? [];
  const selected = phone ? usable && `${usable.providerId}\n${usable.modelId}` : projectId;
  const { chosenModel, slider } = useNewSessionModel(place.id, activeRemoteOption);
  const ready = phone ? usable !== null : online && own !== null && projectId !== null;
  const makers = new Set(lines?.map(({ maker }) => maker)).size;
  const project = own?.find(({ id }) => id === projectId)?.label;

  const pick = (id: string) => {
    feel.select();
    if (!phone) return setProjectId(id);
    const [providerId, modelId] = id.split("\n") as [string, string];
    setModel({ providerId, modelId });
  };
  const chooseRemoteModel = (option: LanModelOption) => {
    const machineId = place.id;
    const ref = { providerId: option.providerId, modelId: option.modelId };
    const hostDefault = remoteByMachine[machineId]?.defaultRef ?? null;
    if (hostDefault && sameModelRef(ref, hostDefault)) {
      clearLastRemoteModel(machineId);
    } else {
      writeLastRemoteModel(machineId, ref, hostDefault);
    }
    setRemoteByMachine((prev) => {
      const cur = prev[machineId];
      return cur ? { ...prev, [machineId]: { ...cur, selected: ref } } : prev;
    });
    if (!findModelOption(remoteOptions, ref)?.thinking || sameModelRef(activeRemoteOption, ref)) setModelSheet(false);
  };
  const promptSuggestions = useCallback((trigger: "/" | "@", q: string): ComposerSuggestion[] => {
    if (trigger !== "/") return [];
    const resolved = savedPrompts.map((p) => ({ ...p, ...resolvePromptTemplate(p) }));
    return filterPromptTemplates(resolved, q).map((p) => ({
      id: `prompt:${p.id}`,
      label: `/${p.shortcut}`,
      description: p.title,
      insertText: p.body,
      icon: "zap" as const,
    }));
  }, [savedPrompts]);

  const send = async (message: string): Promise<boolean> => {
    writeLastPlace(place.id);
    if (phone) {
      if (!usable) return false;
      router.replace(`/chat/${startChat(usable, message)}`);
      return true;
    }
    if (!link || !projectId) return false;
    const scope = JSON.stringify([place.id, projectId, chosenModel]);
    if (request.current?.scope !== scope) request.current = { scope, key: newId() };
    setCreating(true);
    try {
      const sessionId = await link.createSession(projectId === LAN_TEMPORARY_PROJECT ? null : projectId, request.current.key, chosenModel);
      writeLastProject(place.id, projectId);
      handOver(sessionId, message);
      router.replace(`/s/${encodeURIComponent(place.id)}/${encodeURIComponent(sessionId)}`);
      return true;
    } catch (error) {
      toast(errorText(errorCode(error)));
      setCreating(false);
      return false;
    }
  };

  const missing = phone && !lines?.length ? <Empty icon="agent" text={t("noModels")} action={<Button compact kind="primary" icon="plus" label={t("addProvider")} onPress={() => router.push("/provider/new")} style={{ width: "100%" }} />} />
    : !phone && !online ? (
      <Empty
        icon={place.status === "connecting" ? "retry" : place.status === "refused" || place.status === "identity" ? "warning" : "unplug"}
        text={troubleText(place.status, place.name)}
        {...(place.status === "offline" ? { note: t("offlineHint") } : {})}
        action={place.status === "refused" || place.status === "identity" ? (
          <Button compact kind="primary" label={t("pairAgain")} onPress={() => router.push("/pair")} style={{ width: "100%" }} />
        ) : place.status === "offline" ? (
          <View style={{ width: "100%", flexDirection: "row", gap: 10 }}>
            <Button compact kind="primary" icon="retry" label={t("reconnect")} onPress={() => { feel.select(); link?.wake(); toast(t("reconnectingToast")); }} style={{ flex: 1 }} />
            <Button compact label={t("changeAddress")} onPress={() => router.push(`/machine/${encodeURIComponent(place.id)}?address=1`)} style={{ flex: 1 }} />
          </View>
        ) : undefined}
      />
    )
      : !lines && problem ? <Empty text={problem} action={<Button compact kind="primary" label={t("retry")} onPress={() => setAttempt((count) => count + 1)} style={{ width: "100%" }} />} />
        : !lines ? <Skeleton />
          : <Empty icon="search" text={t("noMatches")} />;
  const barNote = phone
    ? usable?.modelId ?? t("phone")
    : [place.name, projectId ? (project ?? t("temporary")) : ""].filter(Boolean).join(" · ");
  const cardBorder = dark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.055)";
  const hasList = (phone || online) && shown.length > 0;
  return (
    <View style={{ flex: 1 }}>
      <Screen bar={<Bar close title={t("newTitle")} note={barNote} {...(pane ? { leave: null } : {})} />}>
        <Body>
          <FlatList
            accessibilityRole="radiogroup" data={!phone && !online ? [] : shown} keyExtractor={({ id }) => id} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" {...underBars(top, foot)}
            style={{ flex: 1 }} contentContainerStyle={[column, { paddingTop: top + space.xs, paddingBottom: foot + space.l, flexGrow: hasList ? 0 : 1 }]}
            ListHeaderComponent={(
              <View style={{ paddingBottom: space.s, gap: space.xs }}>
                <Places places={places} selected={place.id} onSelect={(id) => { setChosen(id); setProjectId(null); setQuery(""); setModelSheet(false); }} />
                {(lines?.length ?? 0) >= SEARCH_FROM ? <View style={{ flexDirection: "row", paddingHorizontal: space.l, paddingTop: space.xs }}><Search value={query} onChange={setQuery} placeholder={t(phone ? "searchModels" : "searchProjects")} /></View> : null}
                {hasList ? (
                  <View style={{ paddingHorizontal: space.xl, paddingTop: space.s }}>
                    <Text accessibilityRole="header" style={[type.caption, { fontSize: 12.5, fontWeight: "600", color: c.ink3 }]}>
                      {phone ? t("model") : t("tabProjects")}
                    </Text>
                  </View>
                ) : null}
              </View>
            )}
            ListEmptyComponent={<View style={{ flex: 1, justifyContent: "center" }}>{missing}</View>}
            renderItem={({ item, index }) => {
              const first = index === 0;
              const last = index === shown.length - 1;
              return (
                <View
                  style={{
                    marginHorizontal: space.l,
                    backgroundColor: dark ? c.fill : c.rail,
                    borderLeftWidth: HAIR,
                    borderRightWidth: HAIR,
                    borderTopWidth: first ? HAIR : 0,
                    borderBottomWidth: last ? HAIR : 0,
                    borderColor: cardBorder,
                    borderTopLeftRadius: first ? 18 : 0,
                    borderTopRightRadius: first ? 18 : 0,
                    borderBottomLeftRadius: last ? 18 : 0,
                    borderBottomRightRadius: last ? 18 : 0,
                    borderCurve: "continuous",
                    overflow: "hidden",
                  }}
                >
                  <Row
                    role="radio"
                    title={item.title}
                    note={item.note ?? null}
                    {...(phone ? makers > 1 ? { mark: <ServiceMark id={item.maker ?? null} size={20} color={c.ink} fallback="agent" /> } : {} : { icon: item.id === LAN_TEMPORARY_PROJECT ? "temporary" as const : "folder" as const })}
                    selected={item.id === selected}
                    last={last}
                    onPress={() => pick(item.id)}
                  />
                </View>
              );
            }}
          />
          {ready || creating ? (
            <Dock onSize={setFoot}>
              <Composer id="new" autoFocus={focus && ready} expanded={modelSheet} placeholder={phone ? t("askHint") : project ? t("taskIn", { name: project }) : t("taskHint")} disabled={!ready || creating} suggestions={promptSuggestions} onSend={send}>
                {(short) => (!phone && activeRemoteOption ? (
                  <Choice short={short} mark={remoteMaker ? <ServiceMark id={remoteMaker} size={15} color={c.ink2} /> : null} name={t("model")} label={activeRemoteOption.label} disabled={!online || creating} onPress={() => setModelSheet(true)} />
                ) : null)}
              </Composer>
            </Dock>
          ) : null}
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
        >
          {slider}
        </ModelSheet>
      ) : null}
    </View>
  );
}
