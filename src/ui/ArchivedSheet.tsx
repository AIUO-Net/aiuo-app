import { feel } from "./feel";
import { useEffect, useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";

import { errorText, joinLabel, t } from "@/i18n";
import { when } from "@/lib/time";
import { useStore } from "@/lib/use-store";
import type { Row as CatalogRow } from "@/machines/catalog";
import { links, machines } from "@/machines/registry";
import { errorCode } from "@/machines/remote-conversation";
import { archiveChat, archivedChats, removeChat } from "@/models/registry";
import { space, type, useTheme } from "@/theme";

import { AiuoLoader } from "./AiuoLoader";
import { Button, Empty, HAIR, IconButton, Search, Skeleton } from "./controls";
import { Confirm, Sheet } from "./Sheet";
import { toast } from "./toast";
import { PHONE } from "./use-places";

/** Browse, restore, or permanently delete archived sessions on paired computers and this phone. */
export function ArchivedSheet({
  open,
  scope,
  onClose,
  onOpen,
}: {
  open: boolean;
  scope: string | null;
  onClose(): void;
  onOpen(machineId: string, sessionId: string): void;
}) {
  const { c } = useTheme();
  const current = useStore(links);
  const computers = useStore(machines);
  const localArchived = useStore(archivedChats);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<CatalogRow[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<CatalogRow | null>(null);
  const [clearingAll, setClearingAll] = useState(false);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setRows(null);
      setRemoving(null);
      return;
    }
    let live = true;
    const text = query.trim();
    const lower = text.toLowerCase();
    const delay = text ? 220 : 0;
    const timer = setTimeout(async () => {
      const includeLocal = !scope || scope === PHONE;
      const localRows: CatalogRow[] = includeLocal
        ? localArchived
          .filter((chat) => !lower || (chat.title || t("untitled")).toLowerCase().includes(lower))
          .map((chat) => ({
            machineId: PHONE,
            session: {
              id: chat.id,
              title: chat.title,
              projectId: null,
              projectLabel: t("phone"),
              pinned: false,
              archived: true,
              revision: "",
              readOnly: false,
              status: "idle" as const,
              updatedAt: new Date(chat.updatedAt).toISOString(),
            },
          }))
        : [];

      const asked = [...current].filter(([id, link]) => (!scope || scope === id) && link.state.get().status === "online");
      const pages = asked.length
        ? await Promise.all(
          asked.map(([machineId, link]) =>
            link.listArchived(text ? { query: text } : {}).then(
              ({ items }) => items.map((session) => ({ machineId, session })),
              () => [],
            ),
          ),
        )
        : [];
      if (!live) return;
      const merged = [...localRows, ...pages.flat()].sort(
        (a, b) => (Date.parse(b.session.updatedAt) || 0) - (Date.parse(a.session.updatedAt) || 0),
      );
      setRows(merged);
    }, delay);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [current, localArchived, open, query, scope]);

  const machineName = (id: string) => (id === PHONE ? t("phone") : computers.find((m) => m.id === id)?.name ?? "");
  const several = !scope && computers.length > 0;

  const restore = async (row: CatalogRow) => {
    const key = `${row.machineId}/${row.session.id}`;
    if (row.machineId === PHONE) {
      feel.select();
      archiveChat(row.session.id, false);
      setRows((prev) => (prev ? prev.filter((item) => !(item.machineId === PHONE && item.session.id === row.session.id)) : prev));
      toast(t("restoredToast"));
      return;
    }
    const link = current.get(row.machineId);
    if (!link) return;
    setBusyId(key);
    feel.select();
    try {
      await link.organizeSession(row.session.id, row.session.revision, { archived: false });
      setRows((prev) => (prev ? prev.filter((item) => !(item.machineId === row.machineId && item.session.id === row.session.id)) : prev));
      toast(t("restoredToast"));
    } catch (error) {
      toast(errorText(errorCode(error)));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (row: CatalogRow) => {
    const key = `${row.machineId}/${row.session.id}`;
    if (row.machineId === PHONE) {
      removeChat(row.session.id);
      setRows((prev) => (prev ? prev.filter((item) => !(item.machineId === PHONE && item.session.id === row.session.id)) : prev));
      toast(t("deletedToast"));
      return;
    }
    const link = current.get(row.machineId);
    if (!link) return;
    setBusyId(key);
    try {
      await link.deleteSession(row.session.id);
      setRows((prev) => (prev ? prev.filter((item) => !(item.machineId === row.machineId && item.session.id === row.session.id)) : prev));
      toast(t("deletedToast"));
    } catch (error) {
      toast(errorText(errorCode(error)));
    } finally {
      setBusyId(null);
    }
  };

  const showSearch = Boolean(query.trim()) || (rows?.length ?? 0) > 6;
  const localVisible = (rows ?? []).filter((r) => r.machineId === PHONE);
  const showBulkLocal = !query.trim() && localVisible.length >= 2;

  const restoreAllLocalChats = () => {
    feel.select();
    const ids = localVisible.map((r) => r.session.id);
    for (const id of ids) archiveChat(id, false);
    setRows((prev) => (prev ? prev.filter((r) => r.machineId !== PHONE) : prev));
    toast(t("restoredAllToast", { count: ids.length }));
  };

  const clearAllLocalChats = () => {
    const ids = localVisible.map((r) => r.session.id);
    for (const id of ids) removeChat(id);
    setRows((prev) => (prev ? prev.filter((r) => r.machineId !== PHONE) : prev));
    toast(t("deletedToast"));
  };

  return (
    <>
      <Sheet
        open={open && !removing && !clearingAll}
        docked
        centered
        title={t("archivedSessions")}
        note={rows && rows.length > 0 ? t("archivedCount", { count: rows.length }) : undefined}
        onClose={onClose}
        tall={(rows?.length ?? 0) > 4}
      >
        {showSearch ? (
          <View style={{ flexDirection: "row", paddingHorizontal: space.xl, paddingBottom: space.s }}>
            <Search value={query} onChange={setQuery} placeholder={t("search")} />
          </View>
        ) : null}
        {rows === null ? (
          <Skeleton />
        ) : (
          <FlatList
            data={rows}
            keyExtractor={({ machineId, session }) => `${machineId}/${session.id}`}
            keyboardShouldPersistTaps="handled"
            style={{ flexGrow: 0, flexShrink: 1 }}
            ListEmptyComponent={<Empty icon="archive" text={query.trim() ? t("noMatches") : t("noArchived")} />}
            renderItem={({ item, index }) => {
              const { machineId, session } = item;
              const key = `${machineId}/${session.id}`;
              const isLocal = machineId === PHONE;
              const link = isLocal ? null : current.get(machineId);
              const canDelete = isLocal || Boolean(link?.supports("session/delete"));
              const busy = busyId === key;
              const note = [
                several ? machineName(machineId) : "",
                isLocal ? "" : (session.projectLabel ?? t("temporary")),
                when(session.updatedAt),
              ].filter(Boolean).join(" · ");
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={joinLabel(session.title || t("untitled"), note)}
                  onPress={() => { onClose(); onOpen(machineId, session.id); }}
                  style={({ pressed }) => ({ paddingHorizontal: space.xl, backgroundColor: pressed ? c.fill : undefined })}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: space.s, minHeight: 58, paddingVertical: space.s + 2, borderBottomWidth: index === rows.length - 1 ? 0 : HAIR, borderBottomColor: c.line }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text numberOfLines={1} style={[type.row, { color: c.ink }]}>{session.title || t("untitled")}</Text>
                      {note ? <Text numberOfLines={1} style={[type.note, { color: c.ink2 }]}>{note}</Text> : null}
                    </View>
                    {busy ? (
                      <View style={{ paddingHorizontal: space.s }}><AiuoLoader size={15} /></View>
                    ) : (
                      <View style={{ flexDirection: "row", alignItems: "center" }}>
                        {!session.projectArchived ? (
                          <IconButton name="restore" label={t("restore")} size={19} box={40} color={c.ink} onPress={() => void restore(item)} />
                        ) : null}
                        {canDelete ? (
                          <IconButton name="remove" label={t("deleteIt")} size={18} box={40} color={c.danger} onPress={() => setRemoving(item)} />
                        ) : null}
                      </View>
                    )}
                  </View>
                </Pressable>
              );
            }}
          />
        )}
        {showBulkLocal ? (
          <View style={{ flexDirection: "row", gap: space.s, paddingHorizontal: space.xl, paddingTop: space.m, borderTopWidth: HAIR, borderTopColor: c.line }}>
            <Button compact icon="restore" label={t("restoreAllLocal")} onPress={restoreAllLocalChats} style={{ flex: 1 }} />
            <Button compact kind="danger" icon="remove" label={t("clearLocalArchive")} onPress={() => setClearingAll(true)} style={{ flex: 1 }} />
          </View>
        ) : null}
      </Sheet>
      <Confirm
        open={removing !== null}
        title={t("deleteChat")}
        text={t("deleteChatConfirm")}
        action={t("deleteIt")}
        onClose={() => setRemoving(null)}
        onConfirm={() => { if (removing) void remove(removing); }}
      />
      <Confirm
        open={clearingAll}
        title={t("clearLocalArchive")}
        text={t("clearLocalArchiveConfirm", { count: localVisible.length })}
        action={t("deleteIt")}
        onClose={() => setClearingAll(false)}
        onConfirm={clearAllLocalChats}
      />
    </>
  );
}
