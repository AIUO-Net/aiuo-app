import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from "react-native";

import { t } from "@/i18n";
import { when } from "@/lib/time";
import { useStore } from "@/lib/use-store";
import { mergeRecent, type Row as RecentRow } from "@/machines/catalog";
import { links, machines } from "@/machines/registry";
import { needsUser, type Waiting } from "@/machines/types";
import { useLinkStates } from "@/machines/use-links";
import { chats, providers } from "@/models/registry";
import type { LanSession } from "@/racp";
import { mono, radius, space, type, useTheme } from "@/theme";
import { Dock } from "@/ui/Composer";
import { Button, Empty, IconButton, Search } from "@/ui/controls";
import { Icon } from "@/ui/Icon";
import { Mark } from "@/ui/Mark";
import { Plates, troubleText } from "@/ui/Plate";
import { Screen } from "@/ui/Screen";
import { Needed, Running } from "@/ui/Signs";
import { Start } from "@/ui/Start";
import { PHONE, usePlaces } from "@/ui/use-places";

/** A phone conversation in the shape the shared list understands. */
const localSession = ({ id, title, updatedAt, busy }: { id: string; title: string; updatedAt: number; busy: boolean }): LanSession => ({
  id, title, projectId: null, pinned: false, archived: false, revision: "", readOnly: false, status: busy ? "running" : "idle", updatedAt: new Date(updatedAt).toISOString(),
});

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

function WaitingItem({ title, place, waiting, onPress }: { title: string; place: string; waiting: Waiting; onPress(): void }) {
  const { c } = useTheme();
  const { kind, title: subject, detail } = waiting;
  const headline = kind === "tool" ? (subject ? t("waitTool", { name: subject }) : t("waitToolAny")) : kind === "question" ? t("waitQuestion") : kind === "plan" ? t("waitPlan") : t("waitConfirm");
  const body = kind === "tool" ? detail : subject;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[headline, body, title, place].filter(Boolean).join("，")} onPress={onPress}
      style={({ pressed }) => ({ marginHorizontal: space.l, marginBottom: space.s, padding: space.l, borderRadius: radius.l, backgroundColor: c.signalWash, opacity: pressed ? 0.75 : 1, flexDirection: "row", gap: space.m })}>
      <View style={{ paddingTop: 1 }}><Needed size={20} /></View>
      <View style={{ flex: 1, gap: space.xs + 2 }}>
        <Text numberOfLines={2} style={[type.lead, { color: c.ink }]}>{headline}</Text>
        {body ? <Text numberOfLines={3} style={kind === "tool" ? { fontFamily: mono, fontSize: 13, lineHeight: 19, color: c.ink } : [type.body, { color: c.ink, lineHeight: 22 }]}>{body}</Text> : null}
        <Text numberOfLines={1} style={[type.note, { color: c.ink2 }]}>{[title, place].filter(Boolean).join(" · ")}</Text>
      </View>
      <View style={{ alignSelf: "center" }}><Icon name="next" size={18} color={c.ink3} /></View>
    </Pressable>
  );
}

function SessionItem({ session, note, onPress }: { session: LanSession; note: string; onPress(): void }) {
  const { c } = useTheme();
  const title = session.title || t("untitled");
  const running = session.status === "running";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[title, running ? t("running") : "", session.pinned ? t("pinned") : "", note, when(session.updatedAt)].filter(Boolean).join("，")} onPress={onPress}
      style={({ pressed }) => ({ backgroundColor: pressed ? c.fill : undefined, paddingHorizontal: space.l })}>
      <View style={{ paddingVertical: space.m, gap: 3, borderBottomWidth: 0.5, borderBottomColor: c.line }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
          <Text numberOfLines={1} style={[type.row, { color: c.ink, flex: 1 }]}>{title}</Text>
          {session.pinned ? <Icon name="pin" size={14} color={c.ink3} /> : null}
          {running ? <Running size={13} /> : <Text style={[type.note, { color: c.ink3, fontVariant: ["tabular-nums"] }]}>{when(session.updatedAt)}</Text>}
        </View>
        {note ? <Text numberOfLines={1} style={[type.note, { color: c.ink3 }]}>{note}</Text> : null}
      </View>
    </Pressable>
  );
}

export default function Home() {
  const { c } = useTheme();
  const router = useRouter();
  const places = usePlaces();
  const computers = useStore(machines);
  const services = useStore(providers);
  const local = useStore(chats);
  const current = useStore(links);
  const states = useLinkStates();
  const [chosen, setScope] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [pulling, setPulling] = useState(false);
  // A removed computer cannot stay selected.
  const scope = places.some(({ id }) => id === chosen) ? chosen : null;
  const found = useSearch(query, scope);

  useFocusEffect(useCallback(() => {
    for (const link of current.values()) link.watchWaiting(true);
    return () => { for (const link of current.values()) link.watchWaiting(false); };
  }, [current]));

  const inScope = useCallback((id: string) => !scope || scope === id, [scope]);
  const { rows, behind } = useMemo(() => mergeRecent([
    ...[...states].filter(([id, { status }]) => inScope(id) && !needsUser(status)).map(([machineId, { sessions, nextCursor }]) => ({ machineId, sessions, hasMore: nextCursor !== null })),
    ...(inScope(PHONE) ? [{ machineId: PHONE, sessions: local.map(localSession), hasMore: false }] : []),
  ]), [inScope, local, states]);

  if (!computers.length && !services.length && !local.length) return <Start />;

  const nameOf = (id: string) => places.find((place) => place.id === id)?.name ?? "";
  const open = ({ machineId, session }: RecentRow) => router.push(machineId === PHONE ? `/chat/${session.id}` : `/s/${encodeURIComponent(machineId)}/${encodeURIComponent(session.id)}`);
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
  const noteOf = ({ machineId, session }: RecentRow) => [several ? nameOf(machineId) : "", machineId === PHONE ? "" : session.projectLabel ?? t("temporary")].filter(Boolean).join(" · ");
  const target = scope ? places.find(({ id }) => id === scope) : null;
  const trouble = target && target.status !== "online" && target.status !== "connecting" ? target : null;

  const refresh = async () => {
    setPulling(true);
    for (const link of current.values()) link.wake();
    await Promise.all([...current.values()].map((link) => link.refresh()));
    setPulling(false);
  };

  return (
    <Screen header={(
      <View style={{ flexDirection: "row", alignItems: "center", minHeight: 52, paddingLeft: space.l, paddingRight: space.xs, gap: space.s }}>
        {searching ? (
          <>
            <Search autoFocus value={query} onChange={setQuery} placeholder={t("search")} />
            <IconButton name="close" label={t("cancel")} onPress={() => { setSearching(false); setQuery(""); }} />
          </>
        ) : (
          <>
            <Mark size={27} color={c.ink} />
            <View style={{ flex: 1 }} />
            <IconButton name="search" label={t("search")} onPress={() => setSearching(true)} />
            <IconButton name="settings" label={t("settings")} onPress={() => router.push("/settings")} />
          </>
        )}
      </View>
    )}>
      <View style={{ paddingTop: space.xs, paddingBottom: space.l }}>
        <Plates places={places} selected={scope} onSelect={(id) => setScope(id === scope ? null : id)} onOpen={(id) => { if (id !== PHONE) router.push(`/machine/${encodeURIComponent(id)}`); }} onAdd={() => router.push("/pair")} />
      </View>
      <FlatList
        data={list} keyExtractor={({ machineId, session }) => `${machineId}/${session.id}`} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void refresh()} tintColor={c.ink3} colors={[c.ink]} progressBackgroundColor={c.surface} />}
        onEndReachedThreshold={0.5} onEndReached={() => { if (!text) for (const id of behind) void current.get(id)?.loadMore(); }}
        style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: space.xl }}
        ListHeaderComponent={waiting.length ? (
          <View style={{ paddingBottom: space.m }}>
            {waiting.map(({ machineId, sessionId, session, what }) => (
              <WaitingItem key={sessionId} title={session?.title ?? ""} place={several ? nameOf(machineId) : ""} waiting={what} onPress={() => router.push(`/s/${encodeURIComponent(machineId)}/${encodeURIComponent(sessionId)}`)} />
            ))}
          </View>
        ) : undefined}
        ListEmptyComponent={waiting.length ? undefined
          : loading ? <ActivityIndicator color={c.ink3} style={{ padding: space.xxl }} />
            : text ? <Empty text={t("noMatches")} />
              : trouble ? <Empty text={troubleText(trouble.status, trouble.name)} action={trouble.status === "refused" || trouble.status === "identity" ? <Button label={t("pairAgain")} onPress={() => router.push("/pair")} /> : null} />
                : scope === PHONE && !services.length ? <Empty text={t("noModels")} action={<Button label={t("addProvider")} icon="plus" onPress={() => router.push("/provider/new")} />} />
                  : <Empty text={t("noSessions")} />}
        renderItem={({ item }) => <SessionItem session={item.session} note={noteOf(item)} onPress={() => open(item)} />}
      />
      <Dock>
        <Pressable accessibilityRole="button" accessibilityLabel={t("newTitle")} onPress={() => router.push(scope ? `/new?on=${encodeURIComponent(scope)}` : "/new")}
          style={({ pressed }) => ({ minHeight: 62, paddingLeft: space.l, paddingRight: space.m, flexDirection: "row", alignItems: "center", gap: space.m, opacity: pressed ? 0.6 : 1 })}>
          <Text numberOfLines={1} style={[type.body, { color: c.ink3, flex: 1 }]}>{target && target.id !== PHONE ? t("composeOn", { name: target.name }) : target ? t("askHint") : t("composeAny")}</Text>
          <View style={{ width: 38, height: 38, borderRadius: radius.m, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}><Icon name="plus" size={20} color={c.onInk} weight={2.2} /></View>
        </Pressable>
      </Dock>
    </Screen>
  );
}
