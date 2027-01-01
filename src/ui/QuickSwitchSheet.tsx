import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";

import { t } from "@/i18n";
import { when } from "@/lib/time";
import { useStore } from "@/lib/use-store";
import { mergeRecent } from "@/machines/catalog";
import { needsUser } from "@/machines/types";
import { useLinkStates } from "@/machines/use-links";
import { chats } from "@/models/registry";
import type { LanSession } from "@/racp";
import { radius, space, type, useTheme } from "@/theme";

import { Empty, HAIR, Search } from "./controls";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";
import { Needed, Running } from "./Signs";
import { PHONE, usePlaces } from "./use-places";

const pathOf = (machineId: string, sessionId: string) =>
  machineId === PHONE ? `/chat/${sessionId}` : `/s/${encodeURIComponent(machineId)}/${encodeURIComponent(sessionId)}`;

const localSession = ({ id, title, updatedAt, busy, pinned }: { id: string; title: string; updatedAt: number; busy: boolean; pinned?: boolean }): LanSession => ({
  id, title, projectId: null, pinned: Boolean(pinned), archived: false, revision: "", readOnly: false, status: busy ? "running" : "idle", updatedAt: new Date(updatedAt).toISOString(),
});

/** Check whether any OTHER conversation across paired computers currently needs user approval/input. */
export function useOtherWaitingCount(currentMachineId: string, currentSessionId: string): number {
  const states = useLinkStates();
  let count = 0;
  for (const [machineId, state] of states) {
    if (state.status !== "online") continue;
    for (const sessionId of Object.keys(state.waiting)) {
      if (machineId !== currentMachineId || sessionId !== currentSessionId) count += 1;
    }
  }
  return count;
}

/**
 * In-place conversation switcher opened from the chat header title so switching
 * between active, waiting, or recent conversations takes 1 tap with zero back hops.
 */
export function QuickSwitchSheet({
  open,
  currentMachineId,
  currentSessionId,
  onClose,
  onNew,
}: {
  open: boolean;
  currentMachineId: string;
  currentSessionId: string;
  onClose(): void;
  onNew(): void;
}) {
  const { c } = useTheme();
  const router = useRouter();
  const places = usePlaces();
  const local = useStore(chats);
  const states = useLinkStates();
  const [query, setQuery] = useState("");

  useEffect(() => { if (!open) setQuery(""); }, [open]);

  const { rows } = useMemo(() => mergeRecent([
    ...[...states].filter(([, { status }]) => !needsUser(status)).map(([machineId, { sessions, nextCursor }]) => ({ machineId, sessions, hasMore: nextCursor !== null })),
    { machineId: PHONE, sessions: local.map(localSession), hasMore: false },
  ]), [local, states]);

  const waiting = useMemo(() => {
    const map = new Map<string, string>();
    for (const [machineId, state] of states) {
      if (state.status !== "online") continue;
      for (const [sessionId, item] of Object.entries(state.waiting)) {
        map.set(`${machineId}/${sessionId}`, item.detail || item.title || t("waiting"));
      }
    }
    return map;
  }, [states]);

  const placeName = (id: string) => places.find((p) => p.id === id)?.name ?? "";
  const several = places.length > 1;
  const text = query.trim().toLowerCase();

  const items = useMemo(() => {
    const filtered = !text ? rows : rows.filter(({ machineId, session }) => {
      const hay = `${session.title} ${session.projectLabel ?? ""} ${placeName(machineId)}`.toLowerCase();
      return hay.includes(text);
    });
    // Put waiting conversations right at the top.
    return [...filtered].sort((a, b) => {
      const wa = waiting.has(`${a.machineId}/${a.session.id}`) ? 1 : 0;
      const wb = waiting.has(`${b.machineId}/${b.session.id}`) ? 1 : 0;
      return wb - wa;
    });
  }, [places, rows, text, waiting]);

  const pick = (machineId: string, sessionId: string) => {
    onClose();
    if (machineId === currentMachineId && sessionId === currentSessionId) return;
    void Haptics.selectionAsync();
    router.replace(pathOf(machineId, sessionId));
  };

  return (
    <Sheet open={open} title={t("switchSession")} onClose={onClose} tall={rows.length > 5}>
      <View style={{ paddingHorizontal: space.xl, paddingBottom: space.s, gap: space.s }}>
        {rows.length > 6 ? (
          <View style={{ flexDirection: "row" }}>
            <Search value={query} onChange={setQuery} placeholder={t("search")} />
          </View>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("newTitle")}
          onPress={() => { void Haptics.selectionAsync(); onClose(); onNew(); }}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: space.m,
            minHeight: 44,
            paddingHorizontal: space.m,
            borderRadius: radius.m,
            borderCurve: "continuous",
            backgroundColor: pressed ? c.pressed : c.fill,
          })}
        >
          <Icon name="compose" size={18} color={c.ink} />
          <Text style={[type.row, { color: c.ink, fontSize: 15, flex: 1 }]}>{t("newTitle")}</Text>
          <Icon name="next" size={16} color={c.ink3} />
        </Pressable>
      </View>

      <FlatList
        data={items}
        keyExtractor={({ machineId, session }) => `${machineId}/${session.id}`}
        keyboardShouldPersistTaps="handled"
        style={{ flexGrow: 0, flexShrink: 1 }}
        ListEmptyComponent={<Empty icon="search" text={t("noMatches")} />}
        renderItem={({ item: { machineId, session }, index }) => {
          const active = machineId === currentMachineId && session.id === currentSessionId;
          const waitText = waiting.get(`${machineId}/${session.id}`);
          const running = session.status === "running";
          const note = [several ? placeName(machineId) : "", machineId === PHONE ? "" : session.projectLabel ?? t("temporary")].filter(Boolean).join(" · ");
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => pick(machineId, session.id)}
              style={({ pressed }) => ({
                paddingHorizontal: space.xl,
                backgroundColor: waitText ? c.signalWash : active ? c.pressed : pressed ? c.fill : undefined,
              })}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.m, minHeight: 56, paddingVertical: space.s + 2, borderBottomWidth: index === items.length - 1 ? 0 : HAIR, borderBottomColor: c.line }}>
                {waitText ? <Needed size={18} /> : null}
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
                    <Text numberOfLines={1} style={[type.row, { color: c.ink, flex: 1, fontWeight: active || waitText ? "600" : "500" }]}>
                      {session.title || t("untitled")}
                    </Text>
                    {session.pinned ? <Icon name="pin" size={13} color={c.ink2} /> : null}
                    {running ? <Running size={13} /> : <Text style={[type.note, { color: c.ink2, fontVariant: ["tabular-nums"] }]}>{when(session.updatedAt)}</Text>}
                  </View>
                  {waitText ? (
                    <Text numberOfLines={1} style={[type.note, { color: c.signal }]}>{waitText}</Text>
                  ) : note ? (
                    <Text numberOfLines={1} style={[type.note, { color: c.ink2 }]}>{note}</Text>
                  ) : null}
                </View>
                {active ? <Icon name="check" size={18} color={c.ink} weight={2.2} /> : null}
              </View>
            </Pressable>
          );
        }}
      />
    </Sheet>
  );
}
