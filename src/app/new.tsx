import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

import { errorText, t } from "@/i18n";
import { handOver } from "@/lib/handoff";
import { newId } from "@/lib/id";
import { readJson, writeJson } from "@/lib/storage";
import { useStore } from "@/lib/use-store";
import type { MachineLink } from "@/machines/link";
import { links } from "@/machines/registry";
import { errorCode } from "@/machines/remote-conversation";
import { defaultModel, phoneModels, providers, startChat } from "@/models/registry";
import type { ModelRef } from "@/models/types";
import { LAN_TEMPORARY_PROJECT, type LanProject } from "@/racp";
import { radius, space, useTheme } from "@/theme";
import { Composer } from "@/ui/Composer";
import { Button, Empty, Row, Search } from "@/ui/controls";
import { Plates, troubleText } from "@/ui/Plate";
import { Header, Screen } from "@/ui/Screen";
import { toast } from "@/ui/toast";
import { PHONE, usePlaces } from "@/ui/use-places";

const LAST_PLACE = "last-place";
const lastProject = (machineId: string) => `last-project.${machineId}`;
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

type Line = { id: string; title: string; note?: string; icon?: "temporary" };

export default function New() {
  const { c } = useTheme();
  const router = useRouter();
  const { on } = useLocalSearchParams<{ on?: string }>();
  const places = usePlaces();
  const services = useStore(providers);
  const [chosen, setChosen] = useState(() => on ?? readJson(LAST_PLACE, ""));
  const place = places.find(({ id }) => id === chosen) ?? places.find(({ id, status }) => id !== PHONE && status === "online") ?? places[0]!;
  const link = useStore(links).get(place.id);
  const online = place.status === "online";

  const [projects, setProjects] = useState<{ machineId: string; items: LanProject[] } | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [model, setModel] = useState<ModelRef | null>(defaultModel);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  /** One key per place and project, so asking again after a lost answer does not make a second conversation. */
  const request = useRef<{ scope: string; key: string } | null>(null);

  useEffect(() => {
    if (!link || !online) return;
    let live = true;
    allProjects(link).then((items) => {
      if (!live) return;
      const last = readJson<string | null>(lastProject(link.machine.id), null);
      setProjects({ machineId: link.machine.id, items });
      setProjectId(last === LAN_TEMPORARY_PROJECT || items.some(({ id }) => id === last) ? last : items[0]?.id ?? LAN_TEMPORARY_PROJECT);
    }, (error) => { if (live) toast(errorText(errorCode(error))); });
    return () => { live = false; };
  }, [link, online]);
  // A service added from here offers its model right away.
  const usable = model && services.some(({ id, models }) => id === model.providerId && models.includes(model.modelId)) ? model : defaultModel();

  const phone = place.id === PHONE;
  const own = projects?.machineId === place.id ? projects.items : null;
  const lines = useMemo((): Line[] | null => {
    if (phone) return phoneModels(services).map(({ providerId, modelId, providerLabel }) => ({ id: `${providerId}\n${modelId}`, title: modelId, ...(services.length > 1 ? { note: providerLabel } : {}) }));
    return own && [{ id: LAN_TEMPORARY_PROJECT, title: t("temporary"), icon: "temporary" }, ...own.map(({ id, label }) => ({ id, title: label }))];
  }, [own, phone, services]);
  const text = query.trim().toLowerCase();
  const shown = lines?.filter(({ title, note }) => `${title} ${note ?? ""}`.toLowerCase().includes(text)) ?? [];
  const selected = phone ? usable && `${usable.providerId}\n${usable.modelId}` : projectId;
  const ready = phone ? usable !== null : online && own !== null && projectId !== null;

  const pick = (id: string) => {
    if (!phone) return setProjectId(id);
    const [providerId, modelId] = id.split("\n") as [string, string];
    setModel({ providerId, modelId });
  };
  const send = async (message: string): Promise<boolean> => {
    writeJson(LAST_PLACE, place.id);
    if (phone) {
      if (!usable) return false;
      router.replace(`/chat/${startChat(usable, message)}`);
      return true;
    }
    if (!link || !projectId) return false;
    const scope = `${place.id}/${projectId}`;
    if (request.current?.scope !== scope) request.current = { scope, key: newId() };
    setCreating(true);
    try {
      const sessionId = await link.createSession(projectId === LAN_TEMPORARY_PROJECT ? null : projectId, request.current.key);
      writeJson(lastProject(place.id), projectId);
      handOver(sessionId, message);
      router.replace(`/s/${encodeURIComponent(place.id)}/${encodeURIComponent(sessionId)}`);
      return true;
    } catch (error) {
      toast(errorText(errorCode(error)));
      setCreating(false);
      return false;
    }
  };

  return (
    <Screen header={<Header close title={t("newTitle")} />}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={{ paddingVertical: space.s }}>
          <Plates places={places} selected={place.id} onSelect={(id) => { setChosen(id); setQuery(""); }} />
        </View>
        {(lines?.length ?? 0) >= SEARCH_FROM ? (
          <View style={{ flexDirection: "row", paddingHorizontal: space.l, paddingTop: space.s }}><Search value={query} onChange={setQuery} placeholder={t(phone ? "searchModels" : "searchProjects")} /></View>
        ) : null}
        <View style={{ flex: 1, paddingTop: space.m }}>
          {phone && !lines?.length ? <Empty text={t("noModels")} action={<Button icon="plus" label={t("addProvider")} onPress={() => router.push("/provider/new")} />} />
            : !phone && !online ? <Empty text={troubleText(place.status, place.name)} />
              : !lines ? <ActivityIndicator accessibilityLabel={t("loading")} color={c.ink3} style={{ padding: space.xxl }} />
                : (
                  <FlatList
                    data={shown} keyExtractor={({ id }) => id} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" style={{ flexGrow: 0, marginHorizontal: space.l, borderRadius: radius.l, backgroundColor: c.surface }}
                    ListEmptyComponent={<Empty text={t("noMatches")} />}
                    renderItem={({ item, index }) => <Row title={item.title} note={item.note ?? null} {...(item.icon ? { icon: item.icon } : phone ? {} : { icon: "folder" as const })} selected={item.id === selected} last={index === shown.length - 1} onPress={() => pick(item.id)} />}
                  />
                )}
        </View>
        <View style={{ height: space.m }} />
        <Composer id="new" autoFocus placeholder={t(phone ? "askHint" : "taskHint")} disabled={!ready || creating} onSend={send} />
      </KeyboardAvoidingView>
    </Screen>
  );
}
