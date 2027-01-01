import * as Haptics from "expo-haptics";
import { useFocusEffect, usePathname, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, FlatList, Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import ReanimatedSwipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";

import { errorText, t } from "@/i18n";
import { when } from "@/lib/time";
import { useStore } from "@/lib/use-store";
import { mergeRecent, type Row as RecentRow } from "@/machines/catalog";
import { links, machines } from "@/machines/registry";
import { errorCode } from "@/machines/remote-conversation";
import { needsUser, type Waiting } from "@/machines/types";
import { useLinkStates } from "@/machines/use-links";
import { chats, pinChat, providers, removeChat, renameChat, searchLocalChats } from "@/models/registry";
import { LAN_TEMPORARY_PROJECT, type LanSession } from "@/racp";
import { TAP, mono, radius, space, type, useTheme } from "@/theme";

import { ArchivedSheet } from "./ArchivedSheet";
import { Foot, LINE } from "./Composer";
import { Button, Empty, GlassButton, GlassGroup, HAIR, Row, Search } from "./controls";
import { Fade, GLASS, Glass, Ground } from "./Glass";
import { Icon, type IconName } from "./Icon";
import { ScalePressable, SoftEnter } from "./motion";
import { Places, troubleText } from "./Places";
import { ProjectPickerSheet } from "./ProjectPickerSheet";
import { QuickComposeBar, QuickComposeSheets, useQuickCompose } from "./QuickCompose";
import { RenameSheet } from "./RenameSheet";
import { Body, GUTTER, TopEdge, column, underBars, useBarInset, useSides } from "./Screen";
import { Confirm, Sheet } from "./Sheet";
import { Needed, Running } from "./Signs";
import { toast } from "./toast";
import { toolIcon } from "./tool-copy";
import { PHONE, usePlaces } from "./use-places";

/** A phone conversation in the shape the shared list understands. */
const localSession = ({ id, title, updatedAt, busy, pinned }: { id: string; title: string; updatedAt: number; busy: boolean; pinned?: boolean }): LanSession => ({
  id, title, projectId: null, pinned: Boolean(pinned), archived: false, revision: "", readOnly: false, status: busy ? "running" : "idle", updatedAt: new Date(updatedAt).toISOString(),
});
const pathOf = (machineId: string, sessionId: string) => (machineId === PHONE ? `/chat/${sessionId}` : `/s/${encodeURIComponent(machineId)}/${encodeURIComponent(sessionId)}`);
const rowKey = (machineId: string, sessionId: string) => `${machineId}/${sessionId}`;
const projectKeyOf = (session: LanSession) => session.projectId ?? LAN_TEMPORARY_PROJECT;

type SearchRow = RecentRow & { snippet?: string };

/** Titles and message text on every reachable computer in view; `loading` is false when no online computer needs querying. */
function useSearch(query: string, scope: string | null, states: ReturnType<typeof useLinkStates>): { rows: SearchRow[]; loading: boolean } {
  const current = useStore(links);
  const [found, setFound] = useState<{ key: string; rows: SearchRow[] } | null>(null);
  const text = query.trim();
  const key = `${scope ?? ""}\n${text}`;
  const onlineIds = useMemo(
    () => [...states].filter(([id, { status }]) => (!scope || scope === id) && status === "online").map(([id]) => id),
    [scope, states],
  );
  useEffect(() => {
    if (!text || !onlineIds.length) return;
    let live = true;
    const timer = setTimeout(async () => {
      const asked = onlineIds.flatMap((id) => { const link = current.get(id); return link ? [[id, link] as const] : []; });
      const pages = await Promise.all(asked.map(([machineId, link]) => link.searchSessions(text)
        .then((items) => items.map(({ session, snippet }) => ({ machineId, session, ...(snippet ? { snippet } : {}) })), () => [])));
      if (live) setFound({ key, rows: pages.flat() });
    }, 220);
    return () => { live = false; clearTimeout(timer); };
  }, [current, key, onlineIds, text]);
  if (!text || !onlineIds.length) return { rows: [], loading: false };
  return found?.key === key ? { rows: found.rows, loading: false } : { rows: [], loading: true };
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

function SwipeAction({
  icon,
  label,
  bg,
  fg,
  onPress,
}: {
  icon: IconName;
  label: string;
  bg: string;
  fg: string;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 72,
        backgroundColor: bg,
        alignItems: "center",
        justifyContent: "center",
        gap: 3,
        opacity: pressed ? 0.78 : 1,
      })}
    >
      <Icon name={icon} size={18} color={fg} />
      <Text numberOfLines={1} style={{ fontSize: 11.5, lineHeight: 15, fontWeight: "600", color: fg }}>{label}</Text>
    </Pressable>
  );
}

function SessionItem({
  session,
  icon,
  note,
  snippet,
  active,
  aside,
  selecting,
  picked,
  canPin,
  secondaryAction,
  onPress,
  onLongPress,
  onPin,
  onSecondary,
  onWillOpen,
}: {
  session: LanSession;
  icon: IconName | null;
  note: string;
  snippet?: string | undefined;
  active: boolean;
  aside: boolean;
  selecting: boolean;
  picked: boolean;
  canPin: boolean;
  secondaryAction: { icon: IconName; label: string; danger?: boolean } | null;
  onPress(): void;
  onLongPress(): void;
  onPin(): void;
  onSecondary(): void;
  onWillOpen(ref: SwipeableMethods | null): void;
}) {
  const { c } = useTheme();
  const swipeRef = useRef<SwipeableMethods>(null);
  const title = session.title || t("untitled");
  const running = session.status === "running";
  const hasSwipe = !selecting && (canPin || secondaryAction !== null);

  const rowContent = (
    <Pressable
      accessibilityRole={selecting ? "checkbox" : "button"}
      accessibilityState={selecting ? { checked: picked } : { selected: active }}
      accessibilityLabel={[title, running ? t("running") : "", session.pinned ? t("pinned") : "", note, when(session.updatedAt)].filter(Boolean).join("，")}
      onPress={onPress}
      onLongPress={selecting ? undefined : onLongPress}
      delayLongPress={320}
      style={({ pressed }) => ({
        backgroundColor: picked ? c.fill : active ? c.pressed : pressed ? c.fill : aside ? c.rail : c.plate,
        paddingHorizontal: aside ? space.m : space.xl,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.m, paddingVertical: aside ? space.m - 2 : space.m + 1, borderBottomWidth: aside ? 0 : HAIR, borderBottomColor: c.line }}>
        {selecting ? (
          <SoftEnter duration={140}>
            <View
              style={{
                width: 22,
                height: 22,
                borderRadius: 11,
                borderWidth: picked ? 0 : 1.5,
                borderColor: c.ink3,
                backgroundColor: picked ? c.ink : undefined,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {picked ? <Icon name="check" size={14} color={c.onInk} weight={3} /> : null}
            </View>
          </SoftEnter>
        ) : null}
        <View style={{ flex: 1, gap: 3 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
            <Text numberOfLines={1} style={[type.row, { color: c.ink, flex: 1 }]}>{title}</Text>
            {session.pinned ? <Icon name="pin" size={14} color={c.ink2} /> : null}
            {running ? <Running size={14} /> : <Text style={[type.note, { color: c.ink2, fontVariant: ["tabular-nums"] }]}>{when(session.updatedAt)}</Text>}
          </View>
          {snippet ? (
            <Text numberOfLines={1} style={[type.note, { color: c.ink, opacity: 0.78 }]}>{snippet}</Text>
          ) : null}
          {note ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              {icon ? <Icon name={icon} size={14} color={c.ink3} /> : null}
              <Text numberOfLines={1} style={[type.note, { color: c.ink2, flex: 1 }]}>{note}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );

  if (!hasSwipe) {
    return aside ? <View style={{ marginHorizontal: space.s, borderRadius: radius.m, borderCurve: "continuous", overflow: "hidden" }}>{rowContent}</View> : rowContent;
  }

  return (
    <ReanimatedSwipeable
      ref={swipeRef}
      friction={2}
      rightThreshold={38}
      overshootRight={false}
      onSwipeableWillOpen={() => onWillOpen(swipeRef.current)}
      containerStyle={aside ? { marginHorizontal: space.s, borderRadius: radius.m, borderCurve: "continuous", overflow: "hidden" } : undefined}
      renderRightActions={() => (
        <View style={{ flexDirection: "row" }}>
          {canPin ? (
            <SwipeAction
              icon={session.pinned ? "unpin" : "pin"}
              label={t(session.pinned ? "unpin" : "pin")}
              bg={c.pressed}
              fg={c.ink}
              onPress={() => { swipeRef.current?.close(); onPin(); }}
            />
          ) : null}
          {secondaryAction ? (
            <SwipeAction
              icon={secondaryAction.icon}
              label={secondaryAction.label}
              bg={secondaryAction.danger ? c.danger : c.ink}
              fg={c.onInk}
              onPress={() => { swipeRef.current?.close(); onSecondary(); }}
            />
          ) : null}
        </View>
      )}
    >
      {rowContent}
    </ReanimatedSwipeable>
  );
}

type ProjectOption = { id: string; label: string; isTemp: boolean };

/** Compact project filter pills when multiple projects exist in view. */
function ProjectStrip({
  projects,
  selected,
  onSelect,
  consoleTarget,
  onOpenConsole,
  aside,
}: {
  projects: readonly ProjectOption[];
  selected: string | null;
  onSelect(id: string | null): void;
  consoleTarget?: { id: string; name: string } | null;
  onOpenConsole?(id: string): void;
  aside: boolean;
}) {
  const { c } = useTheme();
  const pill = (id: string | null, label: string, isTemp?: boolean) => {
    const active = selected === id;
    return (
      <ScalePressable
        key={id ?? "__all__"}
        scaleTo={0.95}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        onPress={() => { void Haptics.selectionAsync(); onSelect(active && id !== null ? null : id); }}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          height: 30,
          paddingHorizontal: 11,
          borderRadius: 15,
          backgroundColor: active ? c.ink : pressed ? c.pressed : c.fill,
        })}
      >
        {id !== null ? <Icon name={isTemp ? "temporary" : "folder"} size={13} color={active ? c.onInk : c.ink2} /> : null}
        <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[type.note, { fontSize: 13, fontWeight: active ? "600" : "500", color: active ? c.onInk : c.ink2, maxWidth: 150 }]}>
          {label}
        </Text>
      </ScalePressable>
    );
  };
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: space.s, paddingHorizontal: aside ? space.m : space.xl, paddingTop: space.xs, paddingBottom: space.s }}
    >
      {consoleTarget && onOpenConsole ? (
        <ScalePressable
          scaleTo={0.95}
          accessibilityRole="button"
          accessibilityLabel={t("manageComputer", { name: consoleTarget.name })}
          onPress={() => { void Haptics.selectionAsync(); onOpenConsole(consoleTarget.id); }}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            height: 30,
            paddingHorizontal: 11,
            borderRadius: 15,
            borderWidth: HAIR,
            borderColor: c.line,
            backgroundColor: pressed ? c.pressed : c.surface,
          })}
        >
          <Icon name="sliders" size={13} color={c.ink} />
          <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[type.note, { fontSize: 13, fontWeight: "600", color: c.ink }]}>
            {t("desktopConsole")}
          </Text>
        </ScalePressable>
      ) : null}
      {projects.length >= 2 ? pill(null, t("allProjects")) : null}
      {projects.length >= 2 ? projects.map((p) => pill(p.id, p.label, p.isTemp)) : null}
    </ScrollView>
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
  const computers = useStore(machines);
  const services = useStore(providers);
  const local = useStore(chats);
  const current = useStore(links);
  const states = useLinkStates();
  const [chosen, setScope] = useState<string | null>(null);
  const [projectFilter, setProjectFilter] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [pulling, setPulling] = useState(false);
  const [foot, setFoot] = useState(LINE + space.xxl);

  // Session management states
  const [selecting, setSelecting] = useState(false);
  const [pickedKeys, setPickedKeys] = useState<ReadonlySet<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [sheet, setSheet] = useState<"manage" | "archived" | "action" | "rename" | "moveProject" | "removeOne" | "removeBatch" | null>(null);
  const [activeRow, setActiveRow] = useState<RecentRow | null>(null);
  const openSwipeRef = useRef<SwipeableMethods | null>(null);

  const closeSwipe = useCallback(() => {
    openSwipeRef.current?.close();
    openSwipeRef.current = null;
  }, []);

  // A removed computer cannot stay selected.
  const scope = places.some(({ id }) => id === chosen) ? chosen : null;
  const search = useSearch(query, scope, states);

  const watch = useCallback(() => {
    for (const link of current.values()) link.watchWaiting(true);
    return () => { for (const link of current.values()) link.watchWaiting(false); };
  }, [current]);
  // Beside a conversation the list is always in view; on a phone only while its screen is.
  useFocusEffect(useCallback(() => (aside ? undefined : watch()), [aside, watch]));
  useEffect(() => (aside ? watch() : undefined), [aside, watch]);

  const stopSearch = useCallback(() => { setSearching(false); setQuery(""); }, []);
  const exitSelect = useCallback(() => { setSelecting(false); setPickedKeys(new Set()); }, []);
  useFocusEffect(useCallback(() => {
    if (!searching && !selecting) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (selecting) exitSelect();
      else stopSearch();
      return true;
    });
    return () => back.remove();
  }, [exitSelect, searching, selecting, stopSearch]));

  const inScope = useCallback((id: string) => !scope || scope === id, [scope]);
  const { rows, behind } = useMemo(() => mergeRecent([
    ...[...states].filter(([id, { status }]) => inScope(id) && !needsUser(status)).map(([machineId, { sessions, nextCursor }]) => ({ machineId, sessions, hasMore: nextCursor !== null })),
    ...(inScope(PHONE) ? [{ machineId: PHONE, sessions: local.map(localSession), hasMore: false }] : []),
  ]), [inScope, local, states]);

  // Distinct project buckets available in current remote sessions.
  const projects = useMemo((): ProjectOption[] => {
    if (scope === PHONE) return [];
    const seen = new Map<string, ProjectOption>();
    for (const { machineId, session } of rows) {
      if (machineId === PHONE) continue;
      const key = projectKeyOf(session);
      if (!seen.has(key)) {
        seen.set(key, { id: key, label: session.projectLabel ?? t("temporary"), isTemp: key === LAN_TEMPORARY_PROJECT });
      }
    }
    const list = [...seen.values()];
    // Put temporary first if present, then the rest in recency order.
    list.sort((a, b) => Number(b.isTemp) - Number(a.isTemp));
    return list;
  }, [rows, scope]);

  const activeProject = projectFilter && projects.some((p) => p.id === projectFilter) ? projectFilter : null;
  useEffect(() => {
    if (projectFilter && !projects.some((p) => p.id === projectFilter)) setProjectFilter(null);
  }, [projectFilter, projects]);

  const placeOf = (id: string) => places.find((place) => place.id === id);
  /** Beside it, the list replaces what is open; on a phone it stays underneath. */
  const show = (path: string) => {
    closeSwipe();
    if (!aside) return router.push(path);
    if (router.canDismiss()) router.dismissAll();
    router.replace(path);
  };
  const leaveIfActive = (machineId: string, sessionId: string) => {
    if (aside && pathname === decodeURIComponent(pathOf(machineId, sessionId))) {
      router.replace("/");
    }
  };

  const text = query.trim().toLowerCase();
  const shown: SearchRow[] = !text ? rows : [
    ...search.rows,
    ...(inScope(PHONE) ? searchLocalChats(query).map(({ chat, snippet }) => ({ machineId: PHONE, session: localSession(chat), ...(snippet ? { snippet } : {}) })) : []),
  ].sort((a, b) => Number(b.session.pinned) - Number(a.session.pinned) || (Date.parse(b.session.updatedAt) || 0) - (Date.parse(a.session.updatedAt) || 0));

  const waiting = text ? [] : [...states].filter(([id, { status }]) => inScope(id) && status === "online").flatMap(([machineId, state]) =>
    Object.entries(state.waiting).map(([sessionId, what]) => ({ machineId, what, sessionId, session: state.sessions.find(({ id }) => id === sessionId) })))
    .filter(({ session }) => !activeProject || (session && projectKeyOf(session) === activeProject));

  const waitingIds = new Set(waiting.map(({ sessionId }) => sessionId));
  const list = shown.filter(({ machineId, session }) => {
    if (waitingIds.has(session.id)) return false;
    if (activeProject) return machineId !== PHONE && projectKeyOf(session) === activeProject;
    return true;
  });

  const loading = text ? search.loading && shown.length === 0 : [...states].some(([id, { status, loaded }]) => inScope(id) && !loaded && (status === "connecting" || status === "online"));
  const several = !scope && places.length > 1;
  const noteOf = (machineId: string, session: LanSession | undefined) => [several ? placeOf(machineId)?.name : "", machineId === PHONE ? "" : session ? session.projectLabel ?? t("temporary") : ""].filter(Boolean).join(" · ");
  const target = scope ? placeOf(scope) : undefined;
  const trouble = target && target.status !== "online" && target.status !== "connecting" ? target : null;

  const canOrganize = (machineId: string) => {
    if (machineId === PHONE) return true;
    const link = current.get(machineId);
    return Boolean(link && link.state.get().status === "online" && link.supports("session/organize"));
  };
  const canDelete = (machineId: string) => {
    if (machineId === PHONE) return true;
    const link = current.get(machineId);
    return Boolean(link && link.state.get().status === "online" && link.supports("session/delete"));
  };
  const canMoveProject = (machineId: string) => {
    if (machineId === PHONE) return false;
    const link = current.get(machineId);
    return Boolean(link && link.state.get().status === "online" && link.supports("session/moveProject"));
  };
  const canFork = (machineId: string) => {
    if (machineId === PHONE) return false;
    const link = current.get(machineId);
    return Boolean(link && link.state.get().status === "online" && link.supports("session/fork"));
  };

  const inferredMachineId = useMemo(() => {
    if (scope || !activeProject) return null;
    const machinesInProject = new Set(list.map(({ machineId }) => machineId));
    return machinesInProject.size === 1 ? [...machinesInProject][0]! : null;
  }, [activeProject, list, scope]);

  const quickCompose = useQuickCompose({ enabled: !aside, scope, projectFilter: activeProject, inferredMachineId });

  // --- Single session management actions ---
  const handlePin = async (row: RecentRow) => {
    void Haptics.selectionAsync();
    const next = !row.session.pinned;
    if (row.machineId === PHONE) {
      pinChat(row.session.id, next);
      toast(t(next ? "pinnedToast" : "unpinnedToast"));
      return;
    }
    const link = current.get(row.machineId);
    if (!link) return;
    try {
      await link.organizeSession(row.session.id, row.session.revision, { pinned: next });
      toast(t(next ? "pinnedToast" : "unpinnedToast"));
    } catch (error) {
      toast(errorText(errorCode(error)));
    }
  };

  const handleRename = async (row: RecentRow, name: string) => {
    if (row.machineId === PHONE) {
      renameChat(row.session.id, name);
      toast(t("renamedToast"));
      return;
    }
    const link = current.get(row.machineId);
    if (!link) return;
    try {
      await link.organizeSession(row.session.id, row.session.revision, { name });
      toast(t("renamedToast"));
    } catch (error) {
      toast(errorText(errorCode(error)));
    }
  };

  const handleArchive = async (row: RecentRow) => {
    if (row.machineId === PHONE) return;
    const link = current.get(row.machineId);
    if (!link) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      await link.organizeSession(row.session.id, row.session.revision, { archived: true });
      toast(t("archivedToast"), {
        action: {
          label: t("undo"),
          onPress: () => {
            void link.call("session/conversation", { sessionId: row.session.id })
              .then(({ session }) => link.organizeSession(session.id, session.revision, { archived: false }))
              .then(() => toast(t("restoredToast")))
              .catch((error) => toast(errorText(errorCode(error))));
          },
        },
      });
    } catch (error) {
      toast(errorText(errorCode(error)));
    }
  };

  const handleDelete = async (row: RecentRow) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (row.machineId === PHONE) {
      leaveIfActive(row.machineId, row.session.id);
      removeChat(row.session.id);
      toast(t("deletedToast"));
      return;
    }
    const link = current.get(row.machineId);
    if (!link) return;
    try {
      await link.deleteSession(row.session.id);
      leaveIfActive(row.machineId, row.session.id);
      toast(t("deletedToast"));
    } catch (error) {
      toast(errorText(errorCode(error)));
    }
  };

  const handleMoveProject = async (row: RecentRow, projectId: string | null, label: string) => {
    const link = current.get(row.machineId);
    if (!link) return;
    try {
      await link.moveSessionProject(row.session.id, projectId, projectId ? label : null);
      toast(t("movedProjectToast", { name: label }));
    } catch (error) {
      toast(errorText(errorCode(error)));
    }
  };

  const handleFork = async (row: RecentRow) => {
    const link = current.get(row.machineId);
    if (!link) return;
    void Haptics.selectionAsync();
    try {
      const nextId = await link.forkSession(row.session.id);
      toast(t("forkedToast"));
      show(pathOf(row.machineId, nextId));
    } catch (error) {
      toast(errorText(errorCode(error)));
    }
  };

  // --- Batch selection helpers ---
  const selectedRows = useMemo(
    () => list.filter(({ machineId, session }) => pickedKeys.has(rowKey(machineId, session.id))),
    [list, pickedKeys],
  );
  const archivableSelected = selectedRows.filter(({ machineId }) => machineId !== PHONE && canOrganize(machineId));
  const deletableSelected = selectedRows.filter(({ machineId }) => canDelete(machineId));
  const allPicked = list.length > 0 && selectedRows.length === list.length;

  const togglePick = (key: string) => {
    void Haptics.selectionAsync();
    setPickedKeys((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };

  const toggleAll = () => {
    void Haptics.selectionAsync();
    if (allPicked) setPickedKeys(new Set());
    else setPickedKeys(new Set(list.map(({ machineId, session }) => rowKey(machineId, session.id))));
  };

  const enterSelect = (initial?: RecentRow) => {
    closeSwipe();
    setSheet(null);
    setSelecting(true);
    setPickedKeys(initial ? new Set([rowKey(initial.machineId, initial.session.id)]) : new Set());
  };

  const runBatchArchive = async () => {
    if (!archivableSelected.length || batchBusy) return;
    setBatchBusy(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const archived: Array<{ machineId: string; sessionId: string }> = [];
    let failed = 0;
    await Promise.all(archivableSelected.map(async ({ machineId, session }) => {
      const link = current.get(machineId);
      if (!link) return;
      try {
        await link.organizeSession(session.id, session.revision, { archived: true });
        archived.push({ machineId, sessionId: session.id });
      } catch {
        failed += 1;
      }
    }));
    setBatchBusy(false);
    exitSelect();
    if (archived.length) {
      toast(t("archivedManyToast", { count: archived.length }), {
        action: {
          label: t("undo"),
          onPress: () => {
            void Promise.all(archived.map(async ({ machineId, sessionId }) => {
              const link = current.get(machineId);
              if (!link) return;
              const { session } = await link.call("session/conversation", { sessionId });
              await link.organizeSession(session.id, session.revision, { archived: false });
            })).then(() => toast(t("restoredToast"))).catch((error) => toast(errorText(errorCode(error))));
          },
        },
      });
    } else if (failed) {
      toast(t("err_FAILED"));
    }
  };

  const runBatchDelete = async () => {
    if (!deletableSelected.length || batchBusy) return;
    setBatchBusy(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    let deleted = 0;
    let failed = 0;
    await Promise.all(deletableSelected.map(async ({ machineId, session }) => {
      if (machineId === PHONE) {
        leaveIfActive(machineId, session.id);
        removeChat(session.id);
        deleted += 1;
        return;
      }
      const link = current.get(machineId);
      if (!link) return;
      try {
        await link.deleteSession(session.id);
        leaveIfActive(machineId, session.id);
        deleted += 1;
      } catch {
        failed += 1;
      }
    }));
    setBatchBusy(false);
    exitSelect();
    if (deleted) toast(t("deletedManyToast", { count: deleted }));
    else if (failed) toast(t("err_FAILED"));
  };

  const refresh = async () => {
    setPulling(true);
    for (const link of current.values()) link.wake();
    await Promise.all([...current.values()].map((link) => link.refresh()));
    setPulling(false);
  };

  const begin = () => {
    closeSwipe();
    // Infer target machine if filtered to a single project from one machine.
    let targetScope = scope;
    if (!targetScope && activeProject) {
      const machinesInProject = new Set(list.map(({ machineId }) => machineId));
      if (machinesInProject.size === 1) targetScope = [...machinesInProject][0]!;
    }
    const params = [
      targetScope ? `on=${encodeURIComponent(targetScope)}` : "",
      activeProject ? `project=${encodeURIComponent(activeProject)}` : "",
    ].filter(Boolean);
    if (aside) show(`/?${[`write=${Date.now()}`, ...params].join("&")}`);
    else router.push(params.length ? `/new?${params.join("&")}` : "/new");
  };

  const activeProjectOption = activeProject ? projects.find((p) => p.id === activeProject) : null;
  const compose = activeProjectOption && !activeProjectOption.isTemp
    ? t("taskIn", { name: activeProjectOption.label })
    : target && target.id !== PHONE ? t("composeOn", { name: target.name })
      : target ? t("askHint")
        : t("composeAny");

  const empty = waiting.length ? null
    : loading ? <Placeholder />
      : text ? <Empty icon="search" text={t("noMatches")} />
        : trouble ? (
          <Empty icon="unplug" text={troubleText(trouble.status, trouble.name)} {...(trouble.status === "offline" ? { note: t("offlineHint") } : {})} action={trouble.status === "refused" || trouble.status === "identity"
            ? <Button label={t("pairAgain")} onPress={() => router.push("/pair")} />
            : trouble.status === "offline" ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: space.s }}>
                <Button kind="primary" icon="retry" label={t("reconnect")} onPress={() => { void Haptics.selectionAsync(); current.get(trouble.id)?.wake(); toast(t("reconnectingToast")); }} />
                <Button label={t("changeAddress")} onPress={() => router.push(`/machine/${encodeURIComponent(trouble.id)}?address=1`)} />
                <Button label={t("openSystemSettings")} onPress={() => void Linking.openSettings()} />
              </View>
            ) : null} />
        )
          : scope === PHONE && !services.length ? <Empty icon="agent" text={t("noModels")} action={<Button label={t("addProvider")} icon="plus" onPress={() => router.push("/provider/new")} />} />
            : <Empty text={t("noSessions")} />;

  const hasManageMenu = computers.length > 0 || list.length > 0;
  const rightControls = hasManageMenu
    ? [{ name: "more" as const, label: t("manageSessions"), onPress: () => { closeSwipe(); setSheet("manage"); } }, { name: "settings" as const, label: t("settings"), onPress: () => router.push("/settings") }]
    : [{ name: "settings" as const, label: t("settings"), onPress: () => router.push("/settings") }];

  const actionNote = activeRow
    ? [noteOf(activeRow.machineId, activeRow.session), when(activeRow.session.updatedAt)].filter(Boolean).join(" · ")
    : null;
  const actionCanOrganize = activeRow ? canOrganize(activeRow.machineId) : false;
  const actionCanDelete = activeRow ? canDelete(activeRow.machineId) : false;
  const actionCanMove = activeRow ? canMoveProject(activeRow.machineId) : false;
  const actionCanFork = activeRow ? canFork(activeRow.machineId) : false;

  const consoleTarget = target && target.id !== PHONE
    ? { id: target.id, name: target.name }
    : !scope && computers.length === 1
      ? { id: computers[0]!.id, name: computers[0]!.name }
      : null;

  return (
    <Ground value={aside ? "rail" : "plate"}>
      <View style={{ flex: 1 }}>
        <View style={{ flex: 1, backgroundColor: aside ? c.rail : c.plate, paddingLeft: left, paddingRight: right }}>
        <TopEdge aside={aside} words={selecting}>
          {selecting ? (
            <SoftEnter key="select-bar" style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: space.m, paddingHorizontal: GUTTER }}>
              <GlassButton name="close" label={t("cancel")} onPress={exitSelect} />
              <Text numberOfLines={1} style={[type.lead, { color: c.ink, flex: 1 }]}>{t("selectedCount", { count: selectedRows.length })}</Text>
              {list.length > 0 ? (
                <Glass interactive low style={{ height: TAP, borderRadius: TAP / 2 }}>
                  <ScalePressable scaleTo={0.95} accessibilityRole="button" onPress={toggleAll} style={({ pressed }) => ({ height: TAP, paddingHorizontal: space.l, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.78 : 1 })}>
                    <Text style={[type.label, { color: c.ink }]}>{t(allPicked ? "deselectAll" : "selectAll")}</Text>
                  </ScalePressable>
                </Glass>
              ) : null}
            </SoftEnter>
          ) : (
            <>
              <Places
                places={places}
                selected={scope}
                after={GUTTER + TAP * rightControls.length + space.l}
                onAll={() => { closeSwipe(); setScope(null); }}
                onSelect={(id) => { closeSwipe(); setScope(id === scope ? null : id); }}
                onOpen={(id) => { if (id !== PHONE) router.push(`/machine/${encodeURIComponent(id)}`); }}
                onAdd={() => router.push("/pair")}
              />
              <View pointerEvents="box-none" style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: TAP * rightControls.length + space.xxl, alignItems: "flex-end", justifyContent: "center", paddingRight: GUTTER }}>
                <Fade edge="right" size={TAP * rightControls.length + space.xxl} solid={0.6} />
                <GlassGroup controls={rightControls} />
              </View>
            </>
          )}
        </TopEdge>
        <Body>
          <FlatList
            data={list}
            keyExtractor={({ machineId, session }) => rowKey(machineId, session.id)}
            extraData={selecting ? pickedKeys : undefined}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            onScrollBeginDrag={closeSwipe}
            {...underBars(top, foot)}
            refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void refresh()} progressViewOffset={top} tintColor={c.ink3} colors={[c.ink]} progressBackgroundColor={c.surface} />}
            onEndReachedThreshold={0.5}
            onEndReached={() => { if (!text) for (const id of behind) void current.get(id)?.loadMore(); }}
            style={{ flex: 1 }}
            contentContainerStyle={[column, { paddingTop: top + space.xs, paddingBottom: foot + space.l }]}
            ListHeaderComponent={(
              <>
                {!text && !selecting && (projects.length >= 2 || (target && target.id !== PHONE)) ? (
                  <ProjectStrip
                    projects={projects}
                    selected={activeProject}
                    onSelect={(id) => { closeSwipe(); setProjectFilter(id); }}
                    consoleTarget={target && target.id !== PHONE ? { id: target.id, name: target.name } : null}
                    onOpenConsole={(id) => router.push(`/machine/${encodeURIComponent(id)}`)}
                    aside={aside}
                  />
                ) : null}
                {waiting.length && !selecting ? (
                  <SoftEnter duration={180}>
                    <View style={{ marginHorizontal: aside ? space.s : GUTTER, marginTop: space.xs, marginBottom: space.m, borderRadius: radius.l, borderCurve: "continuous", overflow: "hidden", backgroundColor: c.signalWash }}>
                      {waiting.map(({ machineId, sessionId, session, what }, index) => (
                        <WaitingItem key={sessionId} first={index === 0} title={session?.title ?? ""} where={noteOf(machineId, session)} waiting={what} onPress={() => show(pathOf(machineId, sessionId))} />
                      ))}
                    </View>
                  </SoftEnter>
                ) : null}
              </>
            )}
            ListEmptyComponent={empty ?? undefined}
            ListFooterComponent={list.length && !text && behind.length ? <ActivityIndicator accessibilityLabel={t("loading")} color={c.ink3} style={{ padding: space.xl }} /> : undefined}
            renderItem={({ item }) => {
              const { machineId, session, snippet } = item;
              const key = rowKey(machineId, session.id);
              const isPhone = machineId === PHONE;
              const allowOrg = canOrganize(machineId);
              const allowDel = canDelete(machineId);
              const secondaryAction = isPhone
                ? { icon: "remove" as const, label: t("deleteIt"), danger: true }
                : allowOrg
                  ? { icon: "archive" as const, label: t("archive") }
                  : allowDel
                    ? { icon: "remove" as const, label: t("deleteIt"), danger: true }
                    : null;
              return (
                <SessionItem
                  session={session}
                  aside={aside}
                  active={aside && !selecting && pathname === decodeURIComponent(pathOf(machineId, session.id))}
                  selecting={selecting}
                  picked={pickedKeys.has(key)}
                  canPin={allowOrg}
                  secondaryAction={secondaryAction}
                  icon={several ? placeOf(machineId)?.icon ?? null : isPhone ? null : session.projectId ? "folder" : "temporary"}
                  note={noteOf(machineId, session)}
                  snippet={snippet}
                  onWillOpen={(ref) => {
                    if (openSwipeRef.current && openSwipeRef.current !== ref) openSwipeRef.current.close();
                    openSwipeRef.current = ref;
                  }}
                  onPress={() => {
                    if (selecting) return togglePick(key);
                    show(pathOf(machineId, session.id));
                  }}
                  onLongPress={() => {
                    closeSwipe();
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                    setActiveRow(item);
                    setSheet("action");
                  }}
                  onPin={() => void handlePin(item)}
                  onSecondary={() => {
                    if (isPhone || (!allowOrg && allowDel)) {
                      setActiveRow(item);
                      setSheet("removeOne");
                    } else {
                      void handleArchive(item);
                    }
                  }}
                />
              );
            }}
          />
          <Foot onSize={setFoot}>
            {selecting ? (
              <SoftEnter key="batch-foot" style={{ flexDirection: "row", gap: space.s }}>
                {archivableSelected.length > 0 ? (
                  <Button
                    icon="archive"
                    label={`${t("archive")} (${archivableSelected.length})`}
                    busy={batchBusy}
                    disabled={batchBusy}
                    onPress={() => void runBatchArchive()}
                    style={{ flex: 1 }}
                  />
                ) : null}
                <Button
                  kind="danger"
                  icon="remove"
                  label={deletableSelected.length ? `${t("deleteIt")} (${deletableSelected.length})` : t("deleteIt")}
                  busy={batchBusy}
                  disabled={!deletableSelected.length || batchBusy}
                  onPress={() => setSheet("removeBatch")}
                  style={{ flex: 1 }}
                />
              </SoftEnter>
            ) : (
              <View style={{ flexDirection: "row", gap: space.s + 2 }}>
                {searching ? (
                  <Glass style={{ flex: 1, flexDirection: "row", alignItems: "center", borderRadius: LINE / 2, paddingRight: space.xs }}>
                    <Search onGlass autoFocus value={query} onChange={setQuery} placeholder={target ? t("searchIn", { name: target.name }) : t("search")} />
                    <Pressable accessibilityRole="button" accessibilityLabel={t("cancel")} onPress={stopSearch} hitSlop={6} style={({ pressed }) => ({ paddingHorizontal: space.m, height: 38, justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
                      <Text style={[type.label, { color: c.ink }]}>{t("cancel")}</Text>
                    </Pressable>
                  </Glass>
                ) : aside ? (
                  <>
                    <GlassButton size={LINE} name="search" label={t("search")} onPress={() => { closeSwipe(); setSearching(true); }} />
                    <Glass interactive style={{ flex: 1, borderRadius: LINE / 2 }}>
                      <Pressable accessibilityRole="button" accessibilityLabel={t("newTitle")} onPress={begin}
                        style={({ pressed }) => ({ minHeight: LINE, paddingLeft: space.xl, paddingRight: space.s, borderRadius: LINE / 2, flexDirection: "row", alignItems: "center", gap: space.m, backgroundColor: pressed && !GLASS ? c.fill : undefined })}>
                        <Text numberOfLines={1} style={{ color: c.ink2, flex: 1, fontSize: 16, lineHeight: 22 }}>{compose}</Text>
                        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}><Icon name="compose" size={18} color={c.onInk} weight={2} /></View>
                      </Pressable>
                    </Glass>
                  </>
                ) : (
                  <>
                    {!quickCompose.active && quickCompose.sheet === null ? (
                      <GlassButton size={LINE} name="search" label={t("search")} onPress={() => { closeSwipe(); setSearching(true); }} />
                    ) : null}
                    <QuickComposeBar state={quickCompose} />
                  </>
                )}
              </View>
            )}
          </Foot>
        </Body>
      </View>

      {/* Top-right session management sheet */}
      <Sheet open={sheet === "manage"} title={t("manageSessions")} onClose={() => setSheet(null)}>
        {consoleTarget ? (
          <Row
            icon="sliders"
            more
            title={t("manageComputer", { name: consoleTarget.name })}
            last={list.length === 0 && !computers.length}
            onPress={() => { setSheet(null); router.push(`/machine/${encodeURIComponent(consoleTarget.id)}`); }}
          />
        ) : null}
        {list.length > 0 ? <Row icon="list" title={t("batchManage")} last={!computers.length} onPress={() => enterSelect()} /> : null}
        {computers.length > 0 ? <Row icon="archive" title={t("archivedSessions")} last onPress={() => setSheet("archived")} /> : null}
      </Sheet>

      {/* Long-press session action sheet */}
      <Sheet open={sheet === "action" && activeRow !== null} title={activeRow?.session.title || t("untitled")} note={actionNote} onClose={() => setSheet(null)}>
        {activeRow ? (
          <>
            {actionCanOrganize ? (
              <Row icon={activeRow.session.pinned ? "unpin" : "pin"} title={t(activeRow.session.pinned ? "unpin" : "pin")} onPress={() => { setSheet(null); void handlePin(activeRow); }} />
            ) : null}
            {actionCanOrganize ? (
              <Row icon="rename" title={t("rename")} onPress={() => setSheet("rename")} />
            ) : null}
            {actionCanMove ? (
              <Row icon="folderMove" title={t("moveProject")} onPress={() => setSheet("moveProject")} />
            ) : null}
            {actionCanFork ? (
              <Row icon="branch" title={t("forkSession")} onPress={() => { setSheet(null); void handleFork(activeRow); }} />
            ) : null}
            {activeRow.machineId !== PHONE && actionCanOrganize ? (
              <Row icon="archive" title={t("archive")} onPress={() => { setSheet(null); void handleArchive(activeRow); }} />
            ) : null}
            <Row icon="list" title={t("batchManage")} last={!actionCanDelete} onPress={() => enterSelect(activeRow)} />
            {actionCanDelete ? (
              <Row last danger icon="remove" title={t("deleteChat")} onPress={() => setSheet("removeOne")} />
            ) : null}
          </>
        ) : null}
      </Sheet>

      {/* Inline rename sheet */}
      <RenameSheet
        open={sheet === "rename" && activeRow !== null}
        value={activeRow?.session.title ?? ""}
        onClose={() => setSheet(null)}
        onSave={(name) => { if (activeRow) void handleRename(activeRow, name); }}
      />

      {/* Delete single session confirm */}
      <Confirm
        open={sheet === "removeOne" && activeRow !== null}
        title={t("deleteChat")}
        text={t("deleteChatConfirm")}
        action={t("deleteIt")}
        onClose={() => setSheet(null)}
        onConfirm={() => { if (activeRow) void handleDelete(activeRow); }}
      />

      {/* Delete batch sessions confirm */}
      <Confirm
        open={sheet === "removeBatch"}
        title={t("deleteSessions")}
        text={t("deleteSessionsConfirm", { count: deletableSelected.length })}
        action={t("deleteIt")}
        onClose={() => setSheet(null)}
        onConfirm={() => void runBatchDelete()}
      />

      {/* Move session to another project */}
      <ProjectPickerSheet
        open={sheet === "moveProject" && activeRow !== null}
        title={t("moveProject")}
        link={activeRow ? current.get(activeRow.machineId) ?? null : null}
        currentProjectId={activeRow?.session.projectId ?? null}
        onClose={() => setSheet(null)}
        onPick={(projectId, label) => { if (activeRow) void handleMoveProject(activeRow, projectId, label); }}
      />

      {/* Archived sessions browser */}
      <ArchivedSheet
        open={sheet === "archived"}
        scope={scope === PHONE ? null : scope}
        onClose={() => setSheet(null)}
        onOpen={(machineId, sessionId) => show(pathOf(machineId, sessionId))}
      />

      {/* Inline quick-compose sheets (phone mode) */}
      {!aside ? <QuickComposeSheets state={quickCompose} /> : null}
      </View>
    </Ground>
  );
}
