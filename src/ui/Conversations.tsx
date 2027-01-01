import { useFocusEffect, usePathname, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, BackHandler, FlatList, Linking, Pressable, RefreshControl, Text, View } from "react-native";

import { t } from "@/i18n";
import { when } from "@/lib/time";
import { useStore } from "@/lib/use-store";
import { mergeRecent, type Row as RecentRow } from "@/machines/catalog";
import { links, machines } from "@/machines/registry";
import { needsUser, type Waiting } from "@/machines/types";
import { useLinkStates } from "@/machines/use-links";
import { chats, providers } from "@/models/registry";
import type { LanSession } from "@/racp";
import { TAP, mono, radius, space, type, useTheme } from "@/theme";

import { Foot, LINE } from "./Composer";
import { Button, Empty, GlassButton, HAIR, IconButton, Search } from "./controls";
import { Fade, GLASS, Glass, Ground } from "./Glass";
import { Icon, type IconName } from "./Icon";
import { Places, troubleText } from "./Places";
import { Body, GUTTER, TopEdge, column, underBars, useBarInset, useSides } from "./Screen";
import { Needed, Running } from "./Signs";
import { toolIcon } from "./tool-copy";
import { PHONE, usePlaces } from "./use-places";

/** A phone conversation in the shape the shared list understands. */
const localSession = ({ id, title, updatedAt, busy }: { id: string; title: string; updatedAt: number; busy: boolean }): LanSession => ({
  id, title, projectId: null, pinned: false, archived: false, revision: "", readOnly: false, status: busy ? "running" : "idle", updatedAt: new Date(updatedAt).toISOString(),
});
const pathOf = (machineId: string, sessionId: string) => (machineId === PHONE ? `/chat/${sessionId}` : `/s/${encodeURIComponent(machineId)}/${encodeURIComponent(sessionId)}`);

/** Titles on every reachable computer in view; `null` while they are being asked. */
function useSearch(query: string, scope: string | null): RecentRow[] | null {
  const current = useStore(links);
  const [found, setFound] = useState<{ key: string; rows: RecentRow[] } | null>(null);
  const text = query.trim();
  const key = `${scope ?? ""}\n${text}`;
  useEffect(() => {
    if (!text) return;
    let live = true;
    const timer = setTimeout(async () => {
      const asked = [...current].filter(([id, link]) => (!scope || scope === id) && link.state.get().status === "online");
      const pages = await Promise.all(asked.map(([machineId, link]) => link.call("session/catalog", { query: text })
        .then(({ items }) => items.map((session) => ({ machineId, session })), () => [])));
      if (live) setFound({ key, rows: pages.flat() });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [current, key, scope, text]);
  return found?.key === key ? found.rows : null;
}

const WAIT_COPY = { tool: "waitTool", question: "waitQuestion", plan: "waitPlan", confirm: "waitConfirm" } as const;

/** Something only the user can move on: what it is about, then what exactly is asked. */
function WaitingItem({ title, where, waiting, first, onPress }: { title: string; where: string; waiting: Waiting; first: boolean; onPress(): void }) {
  const { c } = useTheme();
  const { kind, title: subject, detail } = waiting;
  const label = t(WAIT_COPY[kind]);
  const body = kind === "tool" ? detail ?? subject : subject;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[label, title, body, where].filter(Boolean).join("，")} onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, flexDirection: "row", gap: space.m, paddingLeft: space.l })}>
      <View style={{ paddingTop: space.m + 3 }}><Needed size={20} /></View>
      <View style={{ flex: 1, gap: space.xs, paddingVertical: space.m + 2, paddingRight: space.l, borderTopWidth: first ? 0 : HAIR, borderTopColor: `${c.signal}40` }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.m }}>
          <Text numberOfLines={1} style={[type.row, { color: c.ink, fontWeight: "600", flex: 1 }]}>{title || label}</Text>
          {title ? <Text style={[type.label, { color: c.signal }]}>{label}</Text> : null}
        </View>
        {body ? (
          <View style={{ flexDirection: "row", gap: 6 }}>
            {kind === "tool" ? <View style={{ paddingTop: 2 }}><Icon name={toolIcon(subject)} size={15} color={c.ink} /></View> : null}
            <Text numberOfLines={2} style={[kind === "tool" ? { fontFamily: mono, fontSize: 13, lineHeight: 19 } : { fontSize: 15, lineHeight: 21 }, { color: c.ink, flex: 1 }]}>{body}</Text>
          </View>
        ) : null}
        {where ? <Text numberOfLines={1} style={[type.note, { color: c.ink2 }]}>{where}</Text> : null}
      </View>
    </Pressable>
  );
}

function SessionItem({ session, icon, note, active, aside, onPress }: { session: LanSession; icon: IconName | null; note: string; active: boolean; aside: boolean; onPress(): void }) {
  const { c } = useTheme();
  const title = session.title || t("untitled");
  const running = session.status === "running";
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} accessibilityLabel={[title, running ? t("running") : "", session.pinned ? t("pinned") : "", note, when(session.updatedAt)].filter(Boolean).join("，")} onPress={onPress}
      style={({ pressed }) => ({ backgroundColor: active ? c.pressed : pressed ? c.fill : undefined, ...(aside ? { marginHorizontal: space.s, paddingHorizontal: space.m, borderRadius: radius.m, borderCurve: "continuous" } : { paddingHorizontal: space.xl }) })}>
      <View style={{ paddingVertical: aside ? space.m - 2 : space.m + 1, gap: 3, borderBottomWidth: aside ? 0 : HAIR, borderBottomColor: c.line }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
          <Text numberOfLines={1} style={[type.row, { color: c.ink, flex: 1 }]}>{title}</Text>
          {session.pinned ? <Icon name="pin" size={14} color={c.ink2} /> : null}
          {running ? <Running size={14} /> : <Text style={[type.note, { color: c.ink2, fontVariant: ["tabular-nums"] }]}>{when(session.updatedAt)}</Text>}
        </View>
        {note ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            {icon ? <Icon name={icon} size={14} color={c.ink3} /> : null}
            <Text numberOfLines={1} style={[type.note, { color: c.ink2, flex: 1 }]}>{note}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

/** The shape of what is coming, while computers answer. */
function Placeholder() {
  const { c } = useTheme();
  return (
    <View accessible accessibilityLabel={t("loading")} accessibilityState={{ busy: true }} style={{ paddingHorizontal: space.xl }}>
      {[0.62, 0.44, 0.7, 0.52].map((share) => (
        <View key={share} style={{ height: 67, justifyContent: "center", gap: 9, borderBottomWidth: HAIR, borderBottomColor: c.line }}>
          <View style={{ width: `${share * 100}%`, height: 14, borderRadius: 5, backgroundColor: c.fill }} />
          <View style={{ width: "30%", height: 10, borderRadius: 4, backgroundColor: c.fill }} />
        </View>
      ))}
    </View>
  );
}

/** Whether there is anything to list yet: a computer, a model service or a conversation. */
export function useStarted(): boolean {
  return [useStore(machines).length, useStore(providers).length, useStore(chats).length].some(Boolean);
}

/** Every conversation of every place. It is the first screen of a phone, and stands beside the open one where there is room (`aside`). */
export function Conversations({ aside = false }: { aside?: boolean }) {
  const { c } = useTheme();
  const router = useRouter();
  const pathname = decodeURIComponent(usePathname());
  const { left, right } = useSides(aside);
  const top = useBarInset();
  const places = usePlaces();
  const services = useStore(providers);
  const local = useStore(chats);
  const current = useStore(links);
  const states = useLinkStates();
  const [chosen, setScope] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [pulling, setPulling] = useState(false);
  const [foot, setFoot] = useState(LINE + space.xxl);
  // A removed computer cannot stay selected.
  const scope = places.some(({ id }) => id === chosen) ? chosen : null;
  const found = useSearch(query, scope);

  const watch = useCallback(() => {
    for (const link of current.values()) link.watchWaiting(true);
    return () => { for (const link of current.values()) link.watchWaiting(false); };
  }, [current]);
  // Beside a conversation the list is always in view; on a phone only while its screen is.
  useFocusEffect(useCallback(() => (aside ? undefined : watch()), [aside, watch]));
  useEffect(() => (aside ? watch() : undefined), [aside, watch]);

  const stopSearch = useCallback(() => { setSearching(false); setQuery(""); }, []);
  useFocusEffect(useCallback(() => {
    if (!searching) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => { stopSearch(); return true; });
    return () => back.remove();
  }, [searching, stopSearch]));

  const inScope = useCallback((id: string) => !scope || scope === id, [scope]);
  const { rows, behind } = useMemo(() => mergeRecent([
    ...[...states].filter(([id, { status }]) => inScope(id) && !needsUser(status)).map(([machineId, { sessions, nextCursor }]) => ({ machineId, sessions, hasMore: nextCursor !== null })),
    ...(inScope(PHONE) ? [{ machineId: PHONE, sessions: local.map(localSession), hasMore: false }] : []),
  ]), [inScope, local, states]);

  const placeOf = (id: string) => places.find((place) => place.id === id);
  /** Beside it, the list replaces what is open; on a phone it stays underneath. */
  const show = (path: string) => {
    if (!aside) return router.push(path);
    if (router.canDismiss()) router.dismissAll();
    router.replace(path);
  };
  const text = query.trim().toLowerCase();
  const shown = !text ? rows : [
    ...(found ?? []), ...(inScope(PHONE) ? local.filter(({ title }) => title.toLowerCase().includes(text)).map((chat) => ({ machineId: PHONE, session: localSession(chat) })) : []),
  ].sort((a, b) => Date.parse(b.session.updatedAt) - Date.parse(a.session.updatedAt));
  const waiting = text ? [] : [...states].filter(([id, { status }]) => inScope(id) && status === "online").flatMap(([machineId, state]) =>
    Object.entries(state.waiting).map(([sessionId, what]) => ({ machineId, what, sessionId, session: state.sessions.find(({ id }) => id === sessionId) })));
  const waitingIds = new Set(waiting.map(({ sessionId }) => sessionId));
  const list = shown.filter(({ session }) => !waitingIds.has(session.id));
  const loading = text ? !found : [...states].some(([id, { status, loaded }]) => inScope(id) && !loaded && (status === "connecting" || status === "online"));
  const several = !scope && places.length > 1;
  const noteOf = (machineId: string, session: LanSession | undefined) => [several ? placeOf(machineId)?.name : "", machineId === PHONE ? "" : session ? session.projectLabel ?? t("temporary") : ""].filter(Boolean).join(" · ");
  const target = scope ? placeOf(scope) : undefined;
  const trouble = target && target.status !== "online" && target.status !== "connecting" ? target : null;

  const refresh = async () => {
    setPulling(true);
    for (const link of current.values()) link.wake();
    await Promise.all([...current.values()].map((link) => link.refresh()));
    setPulling(false);
  };
  const begin = () => {
    const on = scope ? `on=${encodeURIComponent(scope)}` : "";
    // Beside the list the page may be open already; a new `write` starts it over, ready to type.
    if (aside) show(`/?${[`write=${Date.now()}`, on].filter(Boolean).join("&")}`);
    else router.push(`/new?${on}`);
  };
  const compose = target && target.id !== PHONE ? t("composeOn", { name: target.name }) : target ? t("askHint") : t("composeAny");

  const empty = waiting.length ? null
    : loading ? <Placeholder />
      : text ? <Empty icon="search" text={t("noMatches")} />
        : trouble ? (
          <Empty icon="unplug" text={troubleText(trouble.status, trouble.name)} {...(trouble.status === "offline" ? { note: t("offlineHint") } : {})} action={trouble.status === "refused" || trouble.status === "identity"
            ? <Button label={t("pairAgain")} onPress={() => router.push("/pair")} />
            : trouble.status === "offline" ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: space.s }}>
                <Button kind="primary" label={t("openSystemSettings")} onPress={() => void Linking.openSettings()} />
                <Button label={t("changeAddress")} onPress={() => router.push(`/machine/${encodeURIComponent(trouble.id)}?address=1`)} />
              </View>
            ) : null} />
        )
          : scope === PHONE && !services.length ? <Empty icon="agent" text={t("noModels")} action={<Button label={t("addProvider")} icon="plus" onPress={() => router.push("/provider/new")} />} />
            : <Empty text={t("noSessions")} />;

  return (
    <Ground value={aside ? "rail" : "plate"}>
      <View style={{ flex: 1, backgroundColor: aside ? c.rail : c.plate, paddingLeft: left, paddingRight: right }}>
        <TopEdge aside={aside}>
          <Places places={places} selected={scope} after={GUTTER + TAP + space.l} onAll={() => setScope(null)} onSelect={(id) => setScope(id === scope ? null : id)} onOpen={(id) => { if (id !== PHONE) router.push(`/machine/${encodeURIComponent(id)}`); }} onAdd={() => router.push("/pair")} />
          <View pointerEvents="box-none" style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: TAP + space.xxl, alignItems: "flex-end", justifyContent: "center", paddingRight: GUTTER }}>
            <Fade edge="right" size={TAP + space.xxl} solid={0.6} />
            <GlassButton name="settings" label={t("settings")} onPress={() => router.push("/settings")} />
          </View>
        </TopEdge>
        <Body>
          <FlatList
            data={list} keyExtractor={({ machineId, session }) => `${machineId}/${session.id}`} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" {...underBars(top, foot)}
            refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void refresh()} progressViewOffset={top} tintColor={c.ink3} colors={[c.ink]} progressBackgroundColor={c.surface} />}
            onEndReachedThreshold={0.5} onEndReached={() => { if (!text) for (const id of behind) void current.get(id)?.loadMore(); }}
            style={{ flex: 1 }} contentContainerStyle={[column, { paddingTop: top + space.xs, paddingBottom: foot + space.l }]}
            ListHeaderComponent={waiting.length ? (
              <View style={{ marginHorizontal: aside ? space.s : GUTTER, marginTop: space.xs, marginBottom: space.m, borderRadius: radius.l, borderCurve: "continuous", overflow: "hidden", backgroundColor: c.signalWash }}>
                {waiting.map(({ machineId, sessionId, session, what }, index) => (
                  <WaitingItem key={sessionId} first={index === 0} title={session?.title ?? ""} where={noteOf(machineId, session)} waiting={what} onPress={() => show(pathOf(machineId, sessionId))} />
                ))}
              </View>
            ) : undefined}
            ListEmptyComponent={empty ?? undefined}
            ListFooterComponent={list.length && !text && behind.length ? <ActivityIndicator accessibilityLabel={t("loading")} color={c.ink3} style={{ padding: space.xl }} /> : undefined}
            renderItem={({ item: { machineId, session } }) => (
              <SessionItem session={session} aside={aside} active={aside && pathname === decodeURIComponent(pathOf(machineId, session.id))} icon={several ? placeOf(machineId)?.icon ?? null : machineId === PHONE ? null : "folder"} note={noteOf(machineId, session)} onPress={() => show(pathOf(machineId, session.id))} />
            )}
          />
          <Foot onSize={setFoot}>
            <View style={{ flexDirection: "row", gap: space.s + 2 }}>
              {searching ? (
                <Glass style={{ flex: 1, flexDirection: "row", alignItems: "center", borderRadius: LINE / 2, paddingRight: space.xs }}>
                  <Search onGlass autoFocus value={query} onChange={setQuery} placeholder={target ? t("searchIn", { name: target.name }) : t("search")} />
                  <IconButton name="close" label={t("cancel")} size={20} onPress={stopSearch} />
                </Glass>
              ) : (
                <>
                  <GlassButton size={LINE} name="search" label={t("search")} onPress={() => setSearching(true)} />
                  <Glass interactive style={{ flex: 1, borderRadius: LINE / 2 }}>
                    <Pressable accessibilityRole="button" accessibilityLabel={t("newTitle")} onPress={begin}
                      style={({ pressed }) => ({ minHeight: LINE, paddingLeft: space.xl, paddingRight: space.s, borderRadius: LINE / 2, flexDirection: "row", alignItems: "center", gap: space.m, backgroundColor: pressed && !GLASS ? c.fill : undefined })}>
                      <Text numberOfLines={1} style={{ color: c.ink2, flex: 1, fontSize: 16, lineHeight: 22 }}>{compose}</Text>
                      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}><Icon name="compose" size={18} color={c.onInk} weight={2} /></View>
                    </Pressable>
                  </Glass>
                </>
              )}
            </View>
          </Foot>
        </Body>
      </View>
    </Ground>
  );
}
