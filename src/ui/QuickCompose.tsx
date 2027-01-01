import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Text, View } from "react-native";

import { errorText, joinLabel, t } from "@/i18n";
import { handOver } from "@/lib/handoff";
import { newId } from "@/lib/id";
import { useStore } from "@/lib/use-store";
import {
  fetchAllProjects,
  fetchRemoteModels,
  readLastPlace,
  readLastProject,
  readLastRemoteModel,
  resolveInitialRemoteModel,
  writeLastPlace,
  writeLastProject,
  writeLastRemoteModel,
} from "@/machines/catalog-data";
import { links } from "@/machines/registry";
import { errorCode } from "@/machines/remote-conversation";
import { makerOf } from "@/models/makers";
import { defaultModel, ensureModelsDevCatalog, modelsDevStatus, phoneModels, providers, rememberModel, startChat } from "@/models/registry";
import type { ModelRef } from "@/models/types";
import { LAN_TEMPORARY_PROJECT, type LanModelOption, type LanProject } from "@/racp";
import { radius, space, type, useTheme } from "@/theme";

import { Choice, Composer, LINE } from "./Composer";
import { Button, Empty, Row, Search } from "./controls";
import { GlassPanel } from "./Glass";
import { Icon } from "./Icon";
import { ModelSheet } from "./ModelSheet";
import { ScalePressable } from "./motion";
import { Places, troubleText } from "./Places";
import { ServiceMark } from "./ServiceMark";
import { Sheet } from "./Sheet";
import { toast } from "./toast";
import { PHONE, usePlaces } from "./use-places";

export function useQuickCompose({
  enabled = true,
  scope,
  projectFilter,
  inferredMachineId,
}: {
  enabled?: boolean;
  scope: string | null;
  projectFilter: string | null;
  inferredMachineId: string | null;
}) {
  const router = useRouter();
  const places = usePlaces();
  const services = useStore(providers);
  useStore(modelsDevStatus);
  useEffect(() => { ensureModelsDevCatalog(); }, []);
  const currentLinks = useStore(links);

  // User manual override inside QuickCompose sheets; resets when top-level scope/project changes.
  const [overridePlace, setOverridePlace] = useState<string | null>(null);
  const [overrideProject, setOverrideProject] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"target" | "model" | null>(null);
  const [projects, setProjects] = useState<{ machineId: string; items: LanProject[] } | null>(null);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [remoteCatalog, setRemoteCatalog] = useState<{ machineId: string; items: LanModelOption[] } | null>(null);
  const [remoteModel, setRemoteModel] = useState<ModelRef | null>(null);
  const [localModel, setLocalModel] = useState<ModelRef | null>(defaultModel);
  const [creating, setCreating] = useState(false);
  const [active, setActive] = useState(false);
  const request = useRef<{ scope: string; key: string } | null>(null);

  useEffect(() => { setOverridePlace(null); setOverrideProject(null); }, [scope, projectFilter]);

  const preferredPlaceId = overridePlace ?? scope ?? inferredMachineId ?? readLastPlace();
  const place = places.find(({ id }) => id === preferredPlaceId)
    ?? places.find(({ id, status }) => id !== PHONE && status === "online")
    ?? places[0]!;
  const phone = place.id === PHONE;
  const link = currentLinks.get(place.id);
  const online = place.status === "online";

  useEffect(() => {
    if (!enabled || !link || !online) return;
    let live = true;
    setProjectsError(null);
    fetchAllProjects(link).then(
      (items) => { if (live) setProjects({ machineId: link.machine.id, items }); },
      (error) => { if (live) setProjectsError(errorText(errorCode(error))); },
    );
    fetchRemoteModels(link).then(
      ({ items, defaultRef }) => {
        if (!live) return;
        setRemoteCatalog({ machineId: link.machine.id, items });
        setRemoteModel(resolveInitialRemoteModel(items, readLastRemoteModel(link.machine.id), defaultRef));
      },
      () => { if (live) setRemoteCatalog({ machineId: link.machine.id, items: [] }); },
    );
    return () => { live = false; };
  }, [attempt, enabled, link, online]);

  const ownProjects = projects?.machineId === place.id ? projects.items : null;
  const savedProject = phone ? null : readLastProject(place.id);
  const rawProjectId = phone
    ? null
    : overrideProject ?? projectFilter ?? (savedProject && (!ownProjects || savedProject === LAN_TEMPORARY_PROJECT || ownProjects.some((p) => p.id === savedProject)) ? savedProject : LAN_TEMPORARY_PROJECT);
  const projectId = phone ? null : rawProjectId ?? LAN_TEMPORARY_PROJECT;
  const projectLabel = projectId && projectId !== LAN_TEMPORARY_PROJECT
    ? ownProjects?.find((p) => p.id === projectId)?.label ?? null
    : null;

  const usableLocalModel = localModel && services.some(({ id, models }) => id === localModel.providerId && models.includes(localModel.modelId))
    ? localModel
    : defaultModel();
  const remoteOptions = !phone && remoteCatalog?.machineId === place.id ? remoteCatalog.items : null;
  const activeRemoteOption = remoteOptions?.find((m) => remoteModel && m.providerId === remoteModel.providerId && m.modelId === remoteModel.modelId)
    ?? remoteOptions?.[0]
    ?? null;

  const ready = phone ? usableLocalModel !== null : online && Boolean(link);
  const placeholder = phone
    ? t("askHint")
    : projectLabel
      ? t("taskIn", { name: projectLabel })
      : scope
        ? t("composeOn", { name: place.name })
        : t("composeAny");

  const targetLabel = phone
    ? t("phone")
    : places.length > 2 || !scope
      ? [place.name, projectLabel ?? t("temporary")].join(" · ")
      : projectLabel ?? t("temporary");

  const send = async (message: string): Promise<boolean> => {
    writeLastPlace(place.id);
    if (phone) {
      if (!usableLocalModel) {
        router.push("/provider/new");
        return false;
      }
      router.push(`/chat/${startChat(usableLocalModel, message)}`);
      return true;
    }
    if (!link || !online || !projectId) return false;
    const chosenModel = activeRemoteOption ? { providerId: activeRemoteOption.providerId, modelId: activeRemoteOption.modelId } : null;
    const reqScope = `${place.id}/${projectId}/${chosenModel?.providerId ?? ""}/${chosenModel?.modelId ?? ""}`;
    if (request.current?.scope !== reqScope) request.current = { scope: reqScope, key: newId() };
    setCreating(true);
    try {
      const sessionId = await link.createSession(projectId === LAN_TEMPORARY_PROJECT ? null : projectId, request.current.key, chosenModel);
      writeLastProject(place.id, projectId);
      if (chosenModel) writeLastRemoteModel(place.id, chosenModel);
      handOver(sessionId, message);
      router.push(`/s/${encodeURIComponent(place.id)}/${encodeURIComponent(sessionId)}`);
      return true;
    } catch (error) {
      toast(errorText(errorCode(error)));
      return false;
    } finally {
      setCreating(false);
    }
  };

  return {
    places,
    place,
    phone,
    online,
    services,
    ownProjects,
    projectsError,
    projectId,
    projectLabel,
    usableLocalModel,
    remoteOptions,
    activeRemoteOption,
    ready,
    creating,
    active,
    setActive,
    sheet,
    setSheet,
    placeholder,
    targetLabel,
    retryProjects: () => setAttempt((n) => n + 1),
    pickPlace: (id: string) => {
      setOverridePlace(id);
      setOverrideProject(null);
    },
    pickProject: (id: string) => {
      setOverrideProject(id);
      if (!phone) writeLastProject(place.id, id);
    },
    chooseLocalModel: (ref: ModelRef) => {
      setLocalModel(ref);
      rememberModel(ref);
      setSheet(null);
    },
    chooseRemoteModel: (option: LanModelOption) => {
      const ref = { providerId: option.providerId, modelId: option.modelId };
      setRemoteModel(ref);
      writeLastRemoteModel(place.id, ref);
      setSheet(null);
    },
    send,
  };
}

export type QuickComposeState = ReturnType<typeof useQuickCompose>;

/** Inline home composer: starts a new conversation directly on `/` without a `/new` screen hop. */
export function QuickComposeBar({ state }: { state: QuickComposeState }) {
  const { c } = useTheme();
  const { place, phone, online, activeRemoteOption, usableLocalModel, ready, creating, sheet, setSheet, placeholder, targetLabel, setActive, send } = state;
  const activeModelLabel = phone ? usableLocalModel?.modelId ?? null : activeRemoteOption?.label ?? null;
  const activeMaker = activeModelLabel ? makerOf(phone ? usableLocalModel!.modelId : activeRemoteOption!.modelId) : null;
  const expanded = sheet !== null;

  return (
    <GlassPanel radius={expanded || state.active ? radius.panel : LINE / 2} style={{ flex: 1, flexShrink: 1 }} contentStyle={{ flexShrink: 1 }}>
      <Composer
        id="home-quick"
        placeholder={placeholder}
        disabled={!ready || creating}
        expanded={expanded}
        onOpenChange={setActive}
        onSend={send}
      >
        {() => (
          <>
            <ScalePressable
              scaleTo={0.96}
              containerStyle={{ flexShrink: 1 }}
              accessibilityRole="button"
              accessibilityLabel={joinLabel(t("chooseTarget"), targetLabel)}
              onPress={() => { void Haptics.selectionAsync(); setSheet("target"); }}
              hitSlop={{ top: 6, bottom: 6 }}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                height: 34,
                paddingLeft: 10,
                paddingRight: 8,
                borderRadius: 17,
                flexShrink: 1,
                backgroundColor: c.fill,
                opacity: pressed ? 0.78 : 1,
              })}
            >
              <Icon name={phone ? "phone" : state.projectId === LAN_TEMPORARY_PROJECT ? "temporary" : "folder"} size={14} color={c.ink2} />
              <Text numberOfLines={1} ellipsizeMode="middle" maxFontSizeMultiplier={1.3} style={[type.note, { color: c.ink, fontSize: 13, fontWeight: "500", flexShrink: 1 }]}>
                {targetLabel}
              </Text>
              <Icon name="down" size={12} color={c.ink3} />
            </ScalePressable>
            {activeModelLabel ? (
              <Choice
                short
                mark={activeMaker ? <ServiceMark id={activeMaker} size={14} color={c.ink2} /> : null}
                name={t("model")}
                label={activeModelLabel}
                disabled={(!phone && !online) || creating}
                onPress={() => { void Haptics.selectionAsync(); setSheet("model"); }}
              />
            ) : null}
          </>
        )}
      </Composer>
    </GlassPanel>
  );
}

/** Destination (computer/phone + project) and Model sheets for the inline home composer. */
export function QuickComposeSheets({ state }: { state: QuickComposeState }) {
  const { c } = useTheme();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const {
    places, place, phone, online, services, ownProjects, projectsError, projectId,
    usableLocalModel, remoteOptions, activeRemoteOption, sheet, setSheet,
    retryProjects, pickPlace, pickProject, chooseLocalModel, chooseRemoteModel,
  } = state;

  useEffect(() => { if (sheet !== "target") setQuery(""); }, [sheet]);

  const projectRows = useMemo(() => {
    if (phone || !ownProjects) return [];
    const all = [
      { id: LAN_TEMPORARY_PROJECT, label: t("temporary"), note: t("temporaryNote"), isTemp: true },
      ...ownProjects.map(({ id, label }) => ({ id, label, note: null as string | null, isTemp: false })),
    ];
    const text = query.trim().toLowerCase();
    if (!text) return all;
    return all.filter(({ label, note }) => `${label} ${note ?? ""}`.toLowerCase().includes(text));
  }, [ownProjects, phone, query]);

  return (
    <>
      <Sheet open={sheet === "target"} title={t("chooseTarget")} onClose={() => setSheet(null)} tall={!phone && (ownProjects?.length ?? 0) > 5}>
        <View style={{ paddingBottom: space.xs }}>
          <Places places={places} selected={place.id} onSelect={(id) => { pickPlace(id); setQuery(""); }} />
          {!phone && (ownProjects?.length ?? 0) >= 8 ? (
            <View style={{ flexDirection: "row", paddingHorizontal: space.xl, paddingTop: space.xs }}>
              <Search value={query} onChange={setQuery} placeholder={t("searchProjects")} />
            </View>
          ) : null}
        </View>
        {phone ? (
          services.length ? (
            <FlatList
              accessibilityRole="radiogroup"
              data={phoneModels(services)}
              keyExtractor={({ providerId, modelId }) => `${providerId}/${modelId}`}
              keyboardShouldPersistTaps="handled"
              style={{ flexGrow: 0, flexShrink: 1 }}
              renderItem={({ item, index }) => (
                <Row
                  role="radio"
                  mark={<ServiceMark id={makerOf(item.modelId)} size={20} color={c.ink} fallback="agent" />}
                  title={item.label}
                  note={services.length > 1 ? item.providerLabel : null}
                  selected={usableLocalModel?.providerId === item.providerId && usableLocalModel?.modelId === item.modelId}
                  last={index === phoneModels(services).length - 1}
                  onPress={() => { void Haptics.selectionAsync(); chooseLocalModel({ providerId: item.providerId, modelId: item.modelId }); }}
                />
              )}
            />
          ) : (
            <Empty icon="agent" text={t("noModels")} action={<Button icon="plus" label={t("addProvider")} onPress={() => { setSheet(null); router.push("/provider/new"); }} />} />
          )
        ) : !online ? (
          <Empty icon={place.status === "connecting" ? "retry" : "unplug"} text={troubleText(place.status, place.name)} />
        ) : !ownProjects && projectsError ? (
          <Empty text={projectsError} action={<Button label={t("retry")} onPress={retryProjects} />} />
        ) : !ownProjects ? (
          <ActivityIndicator accessibilityLabel={t("loading")} color={c.ink3} style={{ padding: space.xxl }} />
        ) : (
          <FlatList
            accessibilityRole="radiogroup"
            data={projectRows}
            keyExtractor={({ id }) => id}
            keyboardShouldPersistTaps="handled"
            style={{ flexGrow: 0, flexShrink: 1 }}
            ListEmptyComponent={<Empty icon="search" text={t("noMatches")} />}
            renderItem={({ item, index }) => (
              <Row
                role="radio"
                icon={item.isTemp ? "temporary" : "folder"}
                title={item.label}
                note={item.note}
                selected={item.id === projectId}
                last={index === projectRows.length - 1}
                onPress={() => { void Haptics.selectionAsync(); pickProject(item.id); setSheet(null); }}
              />
            )}
          />
        )}
      </Sheet>

      <ModelSheet
        open={sheet === "model"}
        onClose={() => setSheet(null)}
        options={phone ? phoneModels(services) : remoteOptions}
        selected={phone ? usableLocalModel : activeRemoteOption ? { providerId: activeRemoteOption.providerId, modelId: activeRemoteOption.modelId } : null}
        empty={phone ? t("noModels") : t("err_MODEL_NOT_CONFIGURED")}
        onChoose={(option) => {
          if (phone) chooseLocalModel({ providerId: option.providerId, modelId: option.modelId });
          else chooseRemoteModel(option);
        }}
      />
    </>
  );
}
