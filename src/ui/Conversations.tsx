import { feel } from "./feel";
import { useFocusEffect, usePathname, useRouter } from "expo-router";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BackHandler, FlatList, Linking, Pressable, Text, View } from "react-native";
import { GestureDetector, ScrollView as GestureScrollView, usePanGesture } from "react-native-gesture-handler";
import Animated, { LinearTransition, ZoomIn, ZoomOut, interpolate, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from "react-native-reanimated";

import { errorText, joinLabel, t } from "@/i18n";
import { stepScope } from "@/lib/place-order";
import { timeBucket, when, type TimeBucket } from "@/lib/time";
import { useStore } from "@/lib/use-store";
import { appendPage, mergeRecent, reconcileProjectSessions, type Row as RecentRow } from "@/machines/catalog";
import { showEndpoint } from "@/machines/pairing";
import { links, machines } from "@/machines/registry";
import { errorCode } from "@/machines/remote-conversation";
import { needsUser, type Waiting } from "@/machines/types";
import { useLinkStates } from "@/machines/use-links";
import { chats, pinChat, providers, removeChat, renameChat, searchLocalChats } from "@/models/registry";
import { LAN_TEMPORARY_PROJECT, type LanSession } from "@/racp";
import { TAP, mono, radius, space, type, useTheme } from "@/theme";

import { AiuoRefresh } from "./AiuoRefresh";
import { ArchivedSheet } from "./ArchivedSheet";
import { Foot, LINE } from "./Composer";
import { Button, Empty, GlassButton, GlassGroup, HAIR, InsetGroup, Row, Search, Tag } from "./controls";
import { Fade, GLASS, Glass, Ground } from "./Glass";
import { Icon, type IconName } from "./Icon";
import { Breathe, CRISP_EASE, DURATION, PRESS_SPRING, SLIDE_SPRING, ScalePressable, SoftEnter } from "./motion";
import { Places, troubleText } from "./Places";
import { ProjectPickerSheet } from "./ProjectPickerSheet";
import { QuickComposeBar, QuickComposeSheets, useQuickCompose } from "./QuickCompose";
import { RenameSheet } from "./RenameSheet";
import { Body, GUTTER, TopEdge, column, underBars, useBarInset, useSides } from "./Screen";
import { Confirm, Sheet } from "./Sheet";
import { Needed, Running } from "./Signs";
import { toast } from "./toast";
import { toolIcon } from "./tool-copy";
import { PHONE, reorderPlaces, usePlaces } from "./use-places";

const DOCK_BUTTON_IN = ZoomIn.duration(DURATION.base).easing(CRISP_EASE);
const DOCK_BUTTON_OUT = ZoomOut.duration(DURATION.quick);
const DOCK_GLIDE = LinearTransition.springify().damping(PRESS_SPRING.damping).stiffness(PRESS_SPRING.stiffness).mass(PRESS_SPRING.mass);

/** A phone conversation in the shape the shared list understands. */
const localSession = ({ id, title, updatedAt, busy, waiting, pinned }: { id: string; title: string; updatedAt: number; busy: boolean; waiting?: boolean; pinned?: boolean }): LanSession => ({
  id, title, projectId: null, pinned: Boolean(pinned), archived: false, revision: "", readOnly: false, status: waiting ? "waiting" : busy ? "running" : "idle", updatedAt: new Date(updatedAt).toISOString(),
});
const pathOf = (machineId: string, sessionId: string) => (machineId === PHONE ? `/chat/${sessionId}` : `/s/${encodeURIComponent(machineId)}/${encodeURIComponent(sessionId)}`);
const rowKey = (machineId: string, sessionId: string) => `${machineId}/${sessionId}`;
const projectKeyOf = (session: LanSession) => session.projectId ?? LAN_TEMPORARY_PROJECT;
const shortModelId = (modelId: string) => {
  const slash = modelId.lastIndexOf("/");
  return slash >= 0 && slash < modelId.length - 1 ? modelId.slice(slash + 1) : modelId;
};

type SearchRow = RecentRow & { snippet?: string };
type ListEntry =
  | { kind: "section"; id: string; title: string; count?: number; tone?: "default" | "live"; first: boolean }
  | { kind: "session"; id: string; item: SearchRow; lastInSection: boolean };

const MODE_COPY = { ptc: "mode_ptc", plan: "mode_plan", goal: "mode_goal", expert: "mode_expert" } as const;
const BUCKET_COPY: Record<TimeBucket, "groupToday" | "groupYesterday" | "groupWeek" | "groupEarlier"> = {
  today: "groupToday",
  yesterday: "groupYesterday",
  week: "groupWeek",
  earlier: "groupEarlier",
};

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

type ProjectPageState = {
  items: readonly LanSession[];
  nextCursor: string | null;
};

/**
 * Loads project-scoped session pages directly via `session/catalog({ projectId })`
 * so filtering by a project gets accurate pagination (`nextCursor`) and never leaves
 * a stale global loading skeleton when the project has fewer sessions than one screen.
 */
function useProjectCatalog(
  projectId: string | null,
  scope: string | null,
  states: ReturnType<typeof useLinkStates>,
  refreshVersion: number,
  disabled: boolean,
): {
  ready: boolean;
  loading: boolean;
  rows: RecentRow[];
  behind: string[];
  cursorKey: string;
  loadMore(): void;
} {
  const current = useStore(links);
  const [loaded, setLoaded] = useState<{ key: string; pages: Record<string, ProjectPageState> } | null>(null);
  const loadingMoreRef = useRef<Set<string>>(new Set());

  const onlineKey = [...states]
    .filter(([id, { status }]) => (!scope || scope === id) && status === "online")
    .map(([id]) => id)
    .join("\0");
  const statesRef = useRef(states);
  statesRef.current = states;
  const key = projectId ? `${scope ?? ""}\n${projectId}\n${onlineKey}` : "";

  useEffect(() => {
    const ids = onlineKey ? onlineKey.split("\0") : [];
    if (!projectId || disabled || !ids.length) return;
    let alive = true;
    loadingMoreRef.current.clear();
    void Promise.all(
      ids.map(async (machineId) => {
        const link = current.get(machineId);
        if (!link) return [machineId, { items: [], nextCursor: null }] as const;
        try {
          const page = await link.call("session/catalog", { projectId });
          return [machineId, { items: page.items, nextCursor: page.nextCursor }] as const;
        } catch {
          const fallback = statesRef.current.get(machineId)?.sessions.filter((s) => projectKeyOf(s) === projectId) ?? [];
          return [machineId, { items: fallback, nextCursor: null }] as const;
        }
      }),
    ).then((entries) => {
      if (!alive) return;
      const pages: Record<string, ProjectPageState> = {};
      for (const [machineId, page] of entries) pages[machineId] = page;
      setLoaded({ key, pages });
    });
    return () => { alive = false; };
  }, [current, disabled, key, onlineKey, projectId, refreshVersion]);

  const ready = Boolean(projectId && !disabled && loaded?.key === key);
  const loading = Boolean(projectId && !disabled && onlineKey.length > 0 && loaded?.key !== key);

  const merged = useMemo(() => {
    if (!ready || !projectId || !loaded) return { rows: [] as RecentRow[], behind: [] as string[] };
    return mergeRecent(
      Object.entries(loaded.pages).map(([machineId, page]) => ({
        machineId,
        sessions: reconcileProjectSessions(
          page.items,
          states.get(machineId)?.sessions ?? [],
          projectId,
          LAN_TEMPORARY_PROJECT,
        ),
        hasMore: page.nextCursor !== null,
      })),
    );
  }, [loaded, projectId, ready, states]);

  const cursorKey = useMemo(() => {
    if (!ready || !loaded) return "";
    return merged.behind.map((id) => `${id}:${loaded.pages[id]?.nextCursor ?? ""}`).join("|");
  }, [loaded, merged.behind, ready]);

  const loadMore = useCallback(() => {
    if (!projectId || !ready || !loaded) return;
    for (const machineId of merged.behind) {
      const page = loaded.pages[machineId];
      const cursor = page?.nextCursor;
      if (!cursor) continue;
      const lock = `${key}\n${machineId}\n${cursor}`;
      if (loadingMoreRef.current.has(lock)) continue;
      const link = current.get(machineId);
      if (!link) continue;
      loadingMoreRef.current.add(lock);
      void link.call("session/catalog", { projectId, cursor })
        .then((nextPage) => {
          setLoaded((prev) => {
            if (!prev || prev.key !== key) return prev;
            const existing = prev.pages[machineId];
            if (!existing || existing.nextCursor !== cursor) return prev;
            return {
              key,
              pages: {
                ...prev.pages,
                [machineId]: {
                  items: appendPage(existing.items, nextPage),
                  nextCursor: nextPage.nextCursor,
                },
              },
            };
          });
        })
        .catch(() => {
          // Stop spinning if this cursor cannot be loaded further.
          setLoaded((prev) => {
            if (!prev || prev.key !== key) return prev;
            const existing = prev.pages[machineId];
            if (!existing || existing.nextCursor !== cursor) return prev;
            return {
              key,
              pages: {
                ...prev.pages,
                [machineId]: { ...existing, nextCursor: null },
              },
            };
          });
        })
        .finally(() => {
          loadingMoreRef.current.delete(lock);
        });
    }
  }, [current, key, loaded, merged.behind, projectId, ready]);

  return { ready, loading, rows: merged.rows, behind: merged.behind, cursorKey, loadMore };
}

const WAIT_COPY = { tool: "waitTool", question: "waitQuestion", plan: "waitPlan", confirm: "waitConfirm" } as const;

/** Something only the user can move on: what it is about, then what exactly is asked. */
function WaitingItem({ title, where, waiting, first, onPress }: { title: string; where: string; waiting: Waiting; first: boolean; onPress(): void }) {
  const { c } = useTheme();
  const { kind, title: subject, detail } = waiting;
  const label = t(WAIT_COPY[kind]);
  const body = kind === "tool" ? detail ?? subject : subject;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={joinLabel(label, title, body, where)}
      onPress={onPress}
      style={({ pressed }) => ({
        opacity: pressed ? 0.65 : 1,
        paddingHorizontal: space.l,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.s, paddingVertical: space.m, borderTopWidth: first ? 0 : HAIR, borderTopColor: `${c.signal}30` }}>
        <View style={{ flex: 1, gap: space.xs + 1 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
            <Text numberOfLines={1} style={[type.row, { color: c.ink, fontWeight: "600", flex: 1 }]}>{title || label}</Text>
            <Tag label={label} tone="signal" />
          </View>
          {body ? (
            <View style={{ flexDirection: "row", gap: 6 }}>
              {kind === "tool" ? <View style={{ paddingTop: 3 }}><Icon name={toolIcon(subject)} size={14} color={c.ink} /></View> : null}
              <Text numberOfLines={2} style={[kind === "tool" ? type.code : type.callout, { color: c.ink, flex: 1 }]}>{body}</Text>
            </View>
          ) : null}
          {where ? <Text numberOfLines={1} style={[type.caption, { color: c.ink2, fontWeight: "400" }]}>{where}</Text> : null}
        </View>
        <Icon name="next" size={14} color={c.signal} weight={1.8} />
      </View>
    </Pressable>
  );
}

function SectionLabel({ title, count, tone = "default", first, aside }: { title: string; count?: number; tone?: "default" | "live"; first: boolean; aside: boolean }) {
  const { c } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: aside ? space.m + space.s : space.xl,
        paddingTop: first ? space.s : space.l,
        paddingBottom: space.xs + 2,
      }}
    >
      <Text accessibilityRole="header" style={[type.caption, { fontWeight: "600", color: tone === "live" ? c.ink : c.ink2 }]}>
        {title}
      </Text>
      {count !== undefined ? (
        <Text style={[type.caption, { color: c.ink3, fontVariant: ["tabular-nums"] }]}>
          {count}
        </Text>
      ) : null}
    </View>
  );
}

function SessionItem({
  session,
  leadIcon,
  context,
  preview,
  snippet,
  active,
  aside,
  lastInSection,
  selecting,
  picked,
  onPress,
  onLongPress,
}: {
  session: LanSession;
  leadIcon: IconName;
  context: string;
  preview?: string | undefined;
  snippet?: string | undefined;
  active: boolean;
  aside: boolean;
  lastInSection: boolean;
  selecting: boolean;
  picked: boolean;
  onPress(): void;
  onLongPress(): void;
}) {
  const { c } = useTheme();
  const title = session.title || t("untitled");
  const running = session.status === "running";
  const isWaiting = session.status === "waiting";
  const modeLabel = session.mode ? t(MODE_COPY[session.mode]) : null;
  const timestamp = when(session.updatedAt);
  const subtitle = snippet ?? preview;
  const hasMeta = running || isWaiting || Boolean(modeLabel) || Boolean(context) || Boolean(session.isolated) || session.readOnly || Boolean(session.projectArchived);
  const badgeSize = aside ? 30 : 34;

  const row = (
    <Pressable
      accessibilityRole={selecting ? "checkbox" : "button"}
      accessibilityState={selecting ? { checked: picked } : { selected: active }}
      accessibilityLabel={joinLabel(title, isWaiting ? t("waiting") : running ? t("running") : "", session.pinned ? t("pinned") : "", modeLabel, context, subtitle, timestamp)}
      onPress={onPress}
      onLongPress={selecting ? undefined : onLongPress}
      delayLongPress={320}
      style={({ pressed }) => ({
        backgroundColor: picked ? c.fill : active ? c.pressed : pressed ? c.fill : aside ? c.rail : c.plate,
        paddingLeft: aside ? space.m : space.xl,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "stretch", gap: space.m }}>
        <View style={{ width: selecting ? 22 : badgeSize, alignItems: "center", justifyContent: "flex-start", paddingTop: aside ? space.s + 3 : space.m + 2 }}>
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
          ) : (
            <View
              style={{
                width: badgeSize,
                height: badgeSize,
                borderRadius: aside ? 9 : 10,
                borderCurve: "continuous",
                backgroundColor: isWaiting ? c.signalWash : active ? c.surface : c.fill,
                borderWidth: running ? HAIR : 0,
                borderColor: c.line,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {isWaiting ? (
                <Needed size={aside ? 14 : 15} />
              ) : running ? (
                <Running size={aside ? 12 : 13} color={c.ink} />
              ) : (
                <Icon name={leadIcon} size={aside ? 15 : 16} color={c.ink2} />
              )}
            </View>
          )}
        </View>
        <View
          style={{
            flex: 1,
            gap: 4,
            paddingVertical: aside ? space.s + 2 : space.m,
            paddingRight: aside ? space.m : space.xl,
            borderBottomWidth: aside || lastInSection ? 0 : HAIR,
            borderBottomColor: c.line,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
            <Text
              numberOfLines={1}
              style={[
                type.row,
                {
                  color: c.ink,
                  fontWeight: running || isWaiting || active ? "600" : "500",
                  flex: 1,
                },
              ]}
            >
              {title}
            </Text>
            {session.pinned ? <Icon name="pin" size={12.5} color={c.ink3} /> : null}
            {timestamp ? (
              <Text style={[type.caption, { fontWeight: "400", color: running ? c.ink : c.ink3, fontVariant: ["tabular-nums"] }]}>
                {timestamp}
              </Text>
            ) : null}
          </View>
          {subtitle ? (
            <Text numberOfLines={snippet ? 2 : 1} style={[type.note, { color: c.ink2 }]}>
              {subtitle}
            </Text>
          ) : null}
          {hasMeta ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              {isWaiting ? <Tag label={t("waiting")} tone="signal" /> : running ? <Tag label={t("running")} tone="ink" /> : null}
              {modeLabel ? <Tag label={modeLabel} /> : null}
              {context ? (
                <Text numberOfLines={1} style={[type.caption, { color: c.ink3, fontWeight: "400", flex: 1 }]}>
                  {context}
                </Text>
              ) : <View style={{ flex: 1 }} />}
              {session.isolated ? <Icon name="branch" size={12.5} color={c.ink3} /> : null}
              {session.readOnly ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                  <Icon name="lock" size={11.5} color={c.ink3} />
                  <Text style={[type.caption, { fontWeight: "400", color: c.ink3 }]}>{t("readOnlyShort")}</Text>
                </View>
              ) : null}
              {session.projectArchived ? (
                <Text style={[type.caption, { fontWeight: "400", color: c.ink3 }]}>{t("archivedNotice")}</Text>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );

  return aside
    ? <View style={{ marginHorizontal: space.s, borderRadius: radius.m, borderCurve: "continuous", overflow: "hidden" }}>{row}</View>
    : row;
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
        onPress={() => { feel.select(); onSelect(active && id !== null ? null : id); }}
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
        <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[type.note, { fontWeight: active ? "600" : "500", color: active ? c.onInk : c.ink2, maxWidth: 150 }]}>
          {label}
        </Text>
      </ScalePressable>
    );
  };
  return (
    <GestureScrollView
      horizontal
      directionalLockEnabled
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: space.s, paddingHorizontal: aside ? space.m : space.xl, paddingTop: space.xs, paddingBottom: space.s }}
    >
      {consoleTarget && onOpenConsole ? (
        <ScalePressable
          scaleTo={0.95}
          accessibilityRole="button"
          accessibilityLabel={t("manageComputer", { name: consoleTarget.name })}
          onPress={() => { feel.select(); onOpenConsole(consoleTarget.id); }}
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
          <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[type.note, { fontWeight: "600", color: c.ink }]}>
            {t("desktopConsole")}
          </Text>
        </ScalePressable>
      ) : null}
      {projects.length >= 2 ? pill(null, t("allProjects")) : null}
      {projects.length >= 2 ? projects.map((p) => pill(p.id, p.label, p.isTemp)) : null}
    </GestureScrollView>
  );
}

/** The shape of what is coming, while computers answer. */
function Placeholder() {
  const { c } = useTheme();
  return (
    <View accessible accessibilityLabel={t("loading")} accessibilityState={{ busy: true }} style={{ paddingLeft: space.xl }}>
      {[0.62, 0.44, 0.7, 0.52].map((share, index) => (
        <View key={share} style={{ flexDirection: "row", alignItems: "center", gap: space.m }}>
          <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: c.fill }} />
          <View style={{ flex: 1, height: 68, justifyContent: "center", gap: 8, paddingRight: space.xl, borderBottomWidth: index === 3 ? 0 : HAIR, borderBottomColor: c.line }}>
            <View style={{ width: `${share * 100}%`, height: 14, borderRadius: 5, backgroundColor: c.fill }} />
            <View style={{ width: "36%", height: 11, borderRadius: 4, backgroundColor: c.fill }} />
          </View>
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
  const still = useReducedMotion();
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
  const [projectRefresh, setProjectRefresh] = useState(0);
  const listRef = useRef<FlatList<ListEntry>>(null);
  const [listViewportH, setListViewportH] = useState(0);
  const [listContentH, setListContentH] = useState(0);
  const autoLoadKeyRef = useRef("");

  // Session management states
  const [selecting, setSelecting] = useState(false);
  const [pickedKeys, setPickedKeys] = useState<ReadonlySet<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [sheet, setSheet] = useState<"manage" | "archived" | "action" | "rename" | "moveProject" | "removeOne" | "removeBatch" | null>(null);
  const [activeRow, setActiveRow] = useState<RecentRow | null>(null);

  const localById = useMemo(() => new Map(local.map((chat) => [chat.id, chat])), [local]);

  // A removed computer cannot stay selected.
  const scope = places.some(({ id }) => id === chosen) ? chosen : null;
  const search = useSearch(query, scope, states);

  const scopes = useMemo<(string | null)[]>(() => [null, ...places.map(({ id }) => id)], [places]);
  const scopeIndex = Math.max(0, scopes.indexOf(scope));
  const hasPrevScope = scopeIndex > 0;
  const hasNextScope = scopeIndex < scopes.length - 1;
  const swipeX = useSharedValue(0);
  const swipeAlpha = useSharedValue(1);
  const swipeArmed = useSharedValue(0);
  const hasPrevSV = useSharedValue(hasPrevScope);
  const hasNextSV = useSharedValue(hasNextScope);
  const stillSV = useSharedValue(still);
  useLayoutEffect(() => {
    hasPrevSV.value = hasPrevScope;
    hasNextSV.value = hasNextScope;
    stillSV.value = still;
  }, [hasNextSV, hasNextScope, hasPrevSV, hasPrevScope, still, stillSV]);

  const edgeHaptic = useCallback(() => feel.edge(), []);
  const commitScopeStep = useCallback((delta: -1 | 1) => {
    const next = stepScope(scopes, scope, delta);
    if (next === undefined) return;
    feel.select();
    setScope(next);
    setProjectFilter(null);
  }, [scope, scopes]);

  // Horizontal swipe switches machines along the top strip; failOffsetY yields immediately to vertical scrolling and pull-to-refresh.
  const switchPlace = usePanGesture({
    enabled: !selecting && !searching && scopes.length > 1,
    activeOffsetX: [-24, 24],
    failOffsetY: [-12, 12],
    onBegin: () => {
      "worklet";
      swipeArmed.value = 0;
    },
    onUpdate: ({ translationX }) => {
      "worklet";
      const goingNext = translationX < 0;
      const canMove = goingNext ? hasNextSV.value : hasPrevSV.value;
      if (!canMove) {
        swipeX.value = Math.max(-18, Math.min(18, translationX * 0.14));
        swipeAlpha.value = 1;
        swipeArmed.value = 0;
        return;
      }
      const damped = Math.max(-72, Math.min(72, translationX * 0.45));
      swipeX.value = damped;
      swipeAlpha.value = interpolate(Math.abs(damped), [0, 72], [1, 0.72]);
      const nextArmed = Math.abs(translationX) >= 56 ? (goingNext ? -1 : 1) : 0;
      if (nextArmed !== 0 && nextArmed !== swipeArmed.value) {
        swipeArmed.value = nextArmed;
        runOnJS(edgeHaptic)();
      } else if (nextArmed === 0) {
        swipeArmed.value = 0;
      }
    },
    onDeactivate: ({ translationX, velocityX, canceled }) => {
      "worklet";
      swipeArmed.value = 0;
      const goingNext = translationX < 0 || (translationX === 0 && velocityX < 0);
      const canMove = goingNext ? hasNextSV.value : hasPrevSV.value;
      const shouldSwitch = !canceled && canMove && (Math.abs(translationX) >= 56 || Math.abs(velocityX) >= 500);
      const reduce = stillSV.value;
      if (shouldSwitch) {
        const delta: -1 | 1 = goingNext ? 1 : -1;
        runOnJS(commitScopeStep)(delta);
        if (reduce) {
          swipeX.value = 0;
          swipeAlpha.value = 1;
        } else {
          swipeX.value = delta * 28;
          swipeAlpha.value = 0.65;
          swipeX.value = withSpring(0, SLIDE_SPRING);
          swipeAlpha.value = withTiming(1, { duration: 180, easing: CRISP_EASE });
        }
      } else if (reduce) {
        swipeX.value = 0;
        swipeAlpha.value = 1;
      } else {
        swipeX.value = withSpring(0, PRESS_SPRING);
        swipeAlpha.value = withTiming(1, { duration: 150, easing: CRISP_EASE });
      }
    },
  });

  const listMotion = useAnimatedStyle(() => ({
    transform: [{ translateX: swipeX.value }],
    opacity: swipeAlpha.value,
  }));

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

  const text = query.trim().toLowerCase();
  const projectCatalog = useProjectCatalog(activeProject, scope, states, projectRefresh, Boolean(text));

  const placeOf = (id: string) => places.find((place) => place.id === id);
  /** Beside it, the list replaces what is open; on a phone it stays underneath. */
  const show = (path: string) => {
    if (!aside) return router.push(path);
    if (router.canDismiss()) router.dismissAll();
    router.replace(path);
  };
  const leaveIfActive = (machineId: string, sessionId: string) => {
    if (aside && pathname === decodeURIComponent(pathOf(machineId, sessionId))) {
      router.replace("/");
    }
  };

  const shown: SearchRow[] = !text
    ? (activeProject && projectCatalog.ready ? projectCatalog.rows : rows)
    : [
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

  const activeBehind = activeProject ? (projectCatalog.ready ? projectCatalog.behind : []) : behind;
  const activeCursorKey = activeProject
    ? `p:${activeProject}:${projectCatalog.cursorKey}`
    : `g:${scope ?? ""}:${behind.map((id) => `${id}:${states.get(id)?.nextCursor ?? ""}`).join("|")}`;
  const loadMoreActive = useCallback(() => {
    if (text) return;
    if (activeProject) {
      projectCatalog.loadMore();
      return;
    }
    for (const id of behind) void current.get(id)?.loadMore();
  }, [activeProject, behind, current, projectCatalog, text]);

  // If a paginated list has more pages but doesn't fill the viewport yet, FlatList won't fire onEndReached on its own.
  useEffect(() => {
    if (text || !activeBehind.length || !activeCursorKey) return;
    if (listViewportH <= 0 || listContentH <= 0 || listContentH > listViewportH + 48) return;
    if (autoLoadKeyRef.current === activeCursorKey) return;
    autoLoadKeyRef.current = activeCursorKey;
    loadMoreActive();
  }, [activeBehind.length, activeCursorKey, listContentH, listViewportH, loadMoreActive, text]);

  const loading = text ? search.loading && shown.length === 0 : [...states].some(([id, { status, loaded }]) => inScope(id) && !loaded && (status === "connecting" || status === "online"));
  const several = !scope && places.length > 1;
  const noteOf = (machineId: string, session: LanSession | undefined) => {
    if (machineId === PHONE) {
      const chat = session ? localById.get(session.id) : undefined;
      const model = chat?.model.modelId ? shortModelId(chat.model.modelId) : "";
      return [several ? placeOf(machineId)?.name : "", model].filter(Boolean).join(" · ");
    }
    const project = session ? session.projectLabel ?? t("temporary") : "";
    const hideProject = Boolean(activeProject && !several);
    return [several ? placeOf(machineId)?.name : "", hideProject ? "" : project].filter(Boolean).join(" · ");
  };

  const entries = useMemo((): ListEntry[] => {
    if (!list.length) return [];
    if (text) {
      return [
        { kind: "section", id: "sec:search", title: t("searchResults", { count: list.length }), first: true },
        ...list.map((item, index): ListEntry => ({
          kind: "session",
          id: rowKey(item.machineId, item.session.id),
          item,
          lastInSection: index === list.length - 1,
        })),
      ];
    }

    const groups: Array<{ id: string; title: string; count?: number; tone?: "default" | "live"; items: SearchRow[] }> = [];
    const live: SearchRow[] = [];
    const pinned: SearchRow[] = [];
    const timed = new Map<TimeBucket, SearchRow[]>();

    for (const item of list) {
      if (item.session.status === "running" || item.session.status === "waiting") {
        live.push(item);
      } else if (item.session.pinned) {
        pinned.push(item);
      } else {
        const bucket = timeBucket(item.session.updatedAt);
        const existing = timed.get(bucket);
        if (existing) existing.push(item);
        else timed.set(bucket, [item]);
      }
    }

    if (live.length) {
      const liveTitle = live.some(({ session }) => session.status === "running") ? t("running") : t("waiting");
      groups.push({ id: "live", title: liveTitle, count: live.length, tone: "live", items: live });
    }
    if (pinned.length) groups.push({ id: "pinned", title: t("pinned"), count: pinned.length, items: pinned });
    for (const bucket of ["today", "yesterday", "week", "earlier"] as const) {
      const items = timed.get(bucket);
      if (items?.length) groups.push({ id: bucket, title: t(BUCKET_COPY[bucket]), items });
    }

    const showHeaders = groups.length > 1 || live.length > 0 || pinned.length > 0;
    const result: ListEntry[] = [];
    groups.forEach((group, groupIndex) => {
      if (showHeaders) {
        result.push({
          kind: "section",
          id: `sec:${group.id}`,
          title: group.title,
          ...(group.count !== undefined ? { count: group.count } : {}),
          ...(group.tone ? { tone: group.tone } : {}),
          first: groupIndex === 0,
        });
      }
      group.items.forEach((item, index) => {
        result.push({
          kind: "session",
          id: rowKey(item.machineId, item.session.id),
          item,
          lastInSection: index === group.items.length - 1,
        });
      });
    });
    return result;
  }, [list, text]);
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
    feel.select();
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
    feel.tap();
    try {
      await link.organizeSession(row.session.id, row.session.revision, { archived: true });
      if (activeProject) setProjectRefresh((n) => n + 1);
      toast(t("archivedToast"), {
        action: {
          label: t("undo"),
          onPress: () => {
            void link.call("session/conversation", { sessionId: row.session.id })
              .then(({ session }) => link.organizeSession(session.id, session.revision, { archived: false }))
              .then(() => {
                if (activeProject) setProjectRefresh((n) => n + 1);
                toast(t("restoredToast"));
              })
              .catch((error) => toast(errorText(errorCode(error))));
          },
        },
      });
    } catch (error) {
      toast(errorText(errorCode(error)));
    }
  };

  const handleDelete = async (row: RecentRow) => {
    feel.hold();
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
      if (activeProject) setProjectRefresh((n) => n + 1);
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
      if (activeProject) setProjectRefresh((n) => n + 1);
      toast(t("movedProjectToast", { name: label }));
    } catch (error) {
      toast(errorText(errorCode(error)));
    }
  };

  const handleFork = async (row: RecentRow) => {
    const link = current.get(row.machineId);
    if (!link) return;
    feel.select();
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
    feel.select();
    setPickedKeys((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };

  const toggleAll = () => {
    feel.select();
    if (allPicked) setPickedKeys(new Set());
    else setPickedKeys(new Set(list.map(({ machineId, session }) => rowKey(machineId, session.id))));
  };

  const enterSelect = (initial?: RecentRow) => {
    setSheet(null);
    setSelecting(true);
    setPickedKeys(initial ? new Set([rowKey(initial.machineId, initial.session.id)]) : new Set());
  };

  const runBatchArchive = async () => {
    if (!archivableSelected.length || batchBusy) return;
    setBatchBusy(true);
    feel.tap();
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
      if (activeProject) setProjectRefresh((n) => n + 1);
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
    feel.hold();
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
    if (deleted) {
      if (activeProject) setProjectRefresh((n) => n + 1);
      toast(t("deletedManyToast", { count: deleted }));
    }
    else if (failed) toast(t("err_FAILED"));
  };

  const refresh = async () => {
    setPulling(true);
    for (const link of current.values()) link.wake();
    await Promise.all([...current.values()].map((link) => link.refresh()));
    if (activeProject) setProjectRefresh((n) => n + 1);
    setPulling(false);
  };

  const begin = () => {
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

  const troubleMachine = trouble ? computers.find((m) => m.id === trouble.id) ?? null : null;
  const troubleEndpoint = troubleMachine?.endpoints[0] ? showEndpoint(troubleMachine.endpoints[0]) : "";
  const troubleExtraCount = Math.max(0, (troubleMachine?.endpoints.length ?? 0) - 1);

  const empty = waiting.length ? null
    : loading ? <Placeholder />
      : text ? <Empty icon="search" text={t("noMatches")} />
        : trouble ? (
          <Empty
            icon={needsUser(trouble.status) ? "warning" : "unplug"}
            text={troubleText(trouble.status, trouble.name)}
            {...(trouble.status === "offline" ? { note: t("offlineHint") } : {})}
            meta={trouble.status === "offline" && troubleEndpoint ? (
              <ScalePressable
                scaleTo={0.97}
                accessibilityRole="button"
                accessibilityLabel={joinLabel(t("changeAddress"), troubleEndpoint)}
                onPress={() => { feel.select(); router.push(`/machine/${encodeURIComponent(trouble.id)}?address=1`); }}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 999,
                  backgroundColor: c.fill,
                  borderWidth: HAIR,
                  borderColor: c.line,
                  opacity: pressed ? 0.65 : 1,
                })}
              >
                <Text numberOfLines={1} ellipsizeMode="middle" style={[type.codeSmall, { color: c.ink2, maxWidth: 210 }]}>
                  {troubleEndpoint}
                </Text>
                {troubleExtraCount > 0 ? (
                  <Text style={[type.count, { color: c.ink3 }]}>{`+${troubleExtraCount}`}</Text>
                ) : null}
                <Icon name="next" size={12} color={c.ink3} />
              </ScalePressable>
            ) : undefined}
            action={trouble.status === "refused" || trouble.status === "identity" ? (
              <Button compact kind="primary" label={t("pairAgain")} onPress={() => router.push("/pair")} style={{ width: "100%" }} />
            ) : trouble.status === "offline" ? (
              <View style={{ width: "100%", gap: 10 }}>
                <Button
                  compact
                  kind="primary"
                  icon="retry"
                  label={t("reconnect")}
                  onPress={() => { feel.select(); current.get(trouble.id)?.wake(); toast(t("reconnectingToast")); }}
                  style={{ width: "100%" }}
                />
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <Button
                    compact
                    label={t("changeAddress")}
                    onPress={() => router.push(`/machine/${encodeURIComponent(trouble.id)}?address=1`)}
                    style={{ flex: 1 }}
                  />
                  <Button
                    compact
                    label={t("systemSettings")}
                    onPress={() => void Linking.openSettings()}
                    style={{ flex: 1 }}
                  />
                </View>
              </View>
            ) : null}
          />
        )
          : scope === PHONE && !services.length ? <Empty icon="agent" text={t("noModels")} action={<Button compact kind="primary" label={t("addProvider")} icon="plus" onPress={() => router.push("/provider/new")} style={{ width: "100%" }} />} />
            : <Empty icon="sparkles" text={t("noSessions")} note={t("noSessionsNote")} />;

  const hasManageMenu = computers.length > 0 || list.length > 0;
  const rightControls = hasManageMenu
    ? [{ name: "more" as const, label: t("manageSessions"), onPress: () => setSheet("manage") }, { name: "settings" as const, label: t("settings"), onPress: () => router.push("/settings") }]
    : [{ name: "settings" as const, label: t("settings"), onPress: () => router.push("/settings") }];
  const rightBarWidth = TAP * rightControls.length + GUTTER;
  const rightFadeWidth = rightBarWidth + 44;
  const showProjectStrip = !text && !selecting && !trouble && (projects.length >= 2 || Boolean(target && target.id !== PHONE));
  const hideDock = !aside && !selecting && !searching && Boolean(trouble && entries.length === 0 && waiting.length === 0);
  const centerEmpty = entries.length === 0 && !waiting.length && !loading;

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
                after={rightBarWidth + space.l}
                onAll={() => setScope(null)}
                onSelect={(id) => setScope(id === scope ? null : id)}
                onOpen={(id) => { if (id !== PHONE) router.push(`/machine/${encodeURIComponent(id)}`); }}
                onAdd={() => router.push("/pair")}
                onReorder={reorderPlaces}
              />
              <View pointerEvents="box-none" style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: rightFadeWidth, alignItems: "flex-end", justifyContent: "center", paddingRight: GUTTER }}>
                <Fade edge="right" size={rightFadeWidth} solid={(rightBarWidth + 4) / rightFadeWidth} peak={1} />
                <GlassGroup controls={rightControls} />
              </View>
            </>
          )}
        </TopEdge>
        <Body>
          <GestureDetector gesture={switchPlace}>
            <Animated.View style={[{ flex: 1 }, listMotion]}>
              <AiuoRefresh refreshing={pulling} onRefresh={() => void refresh()} top={top}>
                {(refreshProps) => (
              <FlatList<ListEntry>
            ref={listRef}
            data={entries}
            keyExtractor={(entry) => entry.id}
            extraData={selecting ? pickedKeys : undefined}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            {...underBars(top, foot)}
            {...refreshProps}
            onLayout={({ nativeEvent: { layout } }) => setListViewportH(layout.height)}
            onContentSizeChange={(_, h) => setListContentH(h)}
            onEndReachedThreshold={0.5}
            onEndReached={loadMoreActive}
            style={{ flex: 1 }}
            contentContainerStyle={[
              column,
              {
                paddingTop: top + space.xs,
                paddingBottom: hideDock ? space.xxl * 2 : foot + space.l,
                ...(centerEmpty ? { flexGrow: 1, justifyContent: "center" } : {}),
              },
            ]}
            ListHeaderComponent={(
              <>
                {showProjectStrip ? (
                  <ProjectStrip
                    projects={projects}
                    selected={activeProject}
                    onSelect={(id) => {
                      setProjectFilter(id);
                      listRef.current?.scrollToOffset({ offset: 0, animated: false });
                    }}
                    consoleTarget={target && target.id !== PHONE ? { id: target.id, name: target.name } : null}
                    onOpenConsole={(id) => router.push(`/machine/${encodeURIComponent(id)}`)}
                    aside={aside}
                  />
                ) : null}
                {waiting.length && !selecting ? (
                  <SoftEnter duration={180}>
                    <View style={{ marginHorizontal: aside ? space.s : GUTTER, marginTop: space.xs, marginBottom: space.m, borderRadius: 18, borderCurve: "continuous", overflow: "hidden", backgroundColor: c.signalWash, borderWidth: HAIR, borderColor: `${c.signal}28` }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: space.l, paddingVertical: space.s + 1, borderBottomWidth: HAIR, borderBottomColor: `${c.signal}30` }}>
                        <Needed size={13} />
                  <Text accessibilityRole="header" style={[type.caption, { fontWeight: "600", color: c.signal, flex: 1 }]}>{t("waiting")}</Text>
                  <Text style={[type.caption, { fontWeight: "700", color: c.signal, fontVariant: ["tabular-nums"] }]}>{waiting.length}</Text>
                      </View>
                      {waiting.map(({ machineId, sessionId, session, what }, index) => (
                        <WaitingItem key={sessionId} first={index === 0} title={session?.title ?? ""} where={noteOf(machineId, session)} waiting={what} onPress={() => show(pathOf(machineId, sessionId))} />
                      ))}
                    </View>
                  </SoftEnter>
                ) : null}
              </>
            )}
            ListEmptyComponent={empty ?? undefined}
            ListFooterComponent={list.length && !text && (activeBehind.length > 0 || (activeProject !== null && projectCatalog.loading)) ? (
              <Breathe style={{ paddingHorizontal: aside ? space.m : space.xl, paddingVertical: space.l, gap: space.s }}>
                <View accessibilityLabel={t("loading")} accessible style={{ height: 12, width: "58%", borderRadius: 6, backgroundColor: c.fill }} />
                <View style={{ height: 10, width: "36%", borderRadius: 5, backgroundColor: c.fill }} />
              </Breathe>
            ) : undefined}
            renderItem={({ item: entry }) => {
              if (entry.kind === "section") {
                return (
                  <SectionLabel
                    title={entry.title}
                    {...(entry.count !== undefined ? { count: entry.count } : {})}
                    {...(entry.tone ? { tone: entry.tone } : {})}
                    first={entry.first}
                    aside={aside}
                  />
                );
              }
              const { item, lastInSection } = entry;
              const { machineId, session, snippet } = item;
              const key = rowKey(machineId, session.id);
              const isPhone = machineId === PHONE;
              const localChat = isPhone ? localById.get(session.id) : undefined;
              const leadIcon: IconName = several
                ? placeOf(machineId)?.icon ?? (isPhone ? "phone" : "laptop")
                : isPhone
                  ? "agent"
                  : session.isolated
                    ? "branch"
                    : session.projectId
                      ? "folder"
                      : "temporary";
              return (
                <SessionItem
                  session={session}
                  aside={aside}
                  lastInSection={lastInSection}
                  active={aside && !selecting && pathname === decodeURIComponent(pathOf(machineId, session.id))}
                  selecting={selecting}
                  picked={pickedKeys.has(key)}
                  leadIcon={leadIcon}
                  context={noteOf(machineId, session)}
                  preview={localChat?.preview}
                  snippet={snippet}
                  onPress={() => {
                    if (selecting) return togglePick(key);
                    show(pathOf(machineId, session.id));
                  }}
                  onLongPress={() => {
                    feel.hold();
                    setActiveRow(item);
                    setSheet("action");
                  }}
                />
              );
            }}
          />
                )}
              </AiuoRefresh>
            </Animated.View>
          </GestureDetector>
          {hideDock ? null : (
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
            ) : searching ? (
              <View key="dock-search" style={{ flexDirection: "row" }}>
                <Glass style={{ flex: 1, minHeight: LINE, flexDirection: "row", alignItems: "center", borderRadius: LINE / 2, paddingRight: space.xs }}>
                  <Search onGlass autoFocus value={query} onChange={setQuery} placeholder={target ? t("searchIn", { name: target.name }) : t("search")} />
                  <ScalePressable scaleTo={0.94} accessibilityRole="button" accessibilityLabel={t("cancel")} onPress={() => { feel.tap(); stopSearch(); }} hitSlop={6} style={({ pressed }) => ({ paddingHorizontal: space.m, height: 38, justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
                    <Text style={[type.label, { color: c.ink }]}>{t("cancel")}</Text>
                  </ScalePressable>
                </Glass>
              </View>
            ) : (
              <View key="dock-compose" style={{ flexDirection: "row", gap: space.s + 2 }}>
                {aside ? (
                  <>
                    <GlassButton size={LINE} name="search" label={t("search")} onPress={() => { feel.tap(); setSearching(true); }} />
                    <Glass interactive style={{ flex: 1, borderRadius: LINE / 2 }}>
                      <ScalePressable scaleTo={0.98} accessibilityRole="button" accessibilityLabel={t("newTitle")} onPress={() => { feel.tap(); begin(); }}
                        style={({ pressed }) => ({ width: "100%", minHeight: LINE, paddingLeft: space.xl, paddingRight: space.s, borderRadius: LINE / 2, flexDirection: "row", alignItems: "center", gap: space.m, backgroundColor: pressed && !GLASS ? c.fill : undefined })}>
                        <Text numberOfLines={1} style={[type.row, { color: c.ink2, flex: 1, fontWeight: "400" }]}>{compose}</Text>
                        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}><Icon name="compose" size={18} color={c.onInk} weight={2} /></View>
                      </ScalePressable>
                    </Glass>
                  </>
                ) : (
                  <>
                    {!quickCompose.active && quickCompose.sheet === null ? (
                      <Animated.View key="dock-search-button" entering={still ? undefined : DOCK_BUTTON_IN} exiting={still ? undefined : DOCK_BUTTON_OUT}>
                        <GlassButton size={LINE} name="search" label={t("search")} onPress={() => { feel.tap(); setSearching(true); }} />
                      </Animated.View>
                    ) : null}
                    <Animated.View layout={still ? undefined : DOCK_GLIDE} style={{ flex: 1, flexDirection: "row" }}>
                      <QuickComposeBar state={quickCompose} />
                    </Animated.View>
                  </>
                )}
              </View>
            )}
          </Foot>
          )}
        </Body>
      </View>

      {/* Top-right session management sheet */}
      <Sheet open={sheet === "manage"} docked centered title={t("manageSessions")} onClose={() => setSheet(null)}>
        <View style={{ paddingTop: space.xs }}>
          <InsetGroup>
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
            {computers.length > 0 ? <Row icon="archive" more title={t("archivedSessions")} last onPress={() => setSheet("archived")} /> : null}
          </InsetGroup>
        </View>
      </Sheet>

      {/* Long-press session action sheet */}
      <Sheet open={sheet === "action" && activeRow !== null} docked centered title={activeRow?.session.title || t("untitled")} note={actionNote} onClose={() => setSheet(null)}>
        {activeRow ? (
          <View style={{ paddingTop: space.xs, gap: space.m }}>
            <InsetGroup>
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
              <Row icon="list" title={t("batchManage")} last onPress={() => enterSelect(activeRow)} />
            </InsetGroup>
            {actionCanDelete ? (
              <InsetGroup>
                <Row last danger icon="remove" title={t("deleteChat")} onPress={() => setSheet("removeOne")} />
              </InsetGroup>
            ) : null}
          </View>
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
