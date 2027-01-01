import * as Haptics from "expo-haptics";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, View } from "react-native";

import { errorText, t } from "@/i18n";
import { fetchAllProjects } from "@/machines/catalog-data";
import type { MachineLink } from "@/machines/link";
import { errorCode } from "@/machines/remote-conversation";
import { LAN_TEMPORARY_PROJECT, type LanProject } from "@/racp";
import { space, useTheme } from "@/theme";

import { Button, Empty, Row, Search } from "./controls";
import { Sheet } from "./Sheet";

/** Pick a project (or Temporary) on a paired computer without leaving the current screen. */
export function ProjectPickerSheet({
  open,
  title,
  link,
  currentProjectId,
  onClose,
  onPick,
}: {
  open: boolean;
  title: string;
  link: MachineLink | null;
  currentProjectId: string | null;
  onClose(): void;
  onPick(projectId: string | null, label: string): void;
}) {
  const { c } = useTheme();
  const [projects, setProjects] = useState<LanProject[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) {
      setQuery("");
      setProjects(null);
      return;
    }
    if (!link) return;
    let live = true;
    setProblem(null);
    fetchAllProjects(link).then(
      (items) => { if (live) setProjects(items); },
      (error) => { if (live) setProblem(errorText(errorCode(error))); },
    );
    return () => { live = false; };
  }, [attempt, link, open]);

  const items = useMemo(() => {
    if (!projects) return [];
    const all = [
      { id: LAN_TEMPORARY_PROJECT, label: t("temporary"), note: t("temporaryNote"), isTemp: true },
      ...projects.map(({ id, label }) => ({ id, label, note: null as string | null, isTemp: false })),
    ];
    const text = query.trim().toLowerCase();
    if (!text) return all;
    return all.filter(({ label, note }) => `${label} ${note ?? ""}`.toLowerCase().includes(text));
  }, [projects, query]);

  const selectedKey = currentProjectId ?? LAN_TEMPORARY_PROJECT;

  return (
    <Sheet open={open} title={title} onClose={onClose} tall={(projects?.length ?? 0) > 6}>
      {(projects?.length ?? 0) >= 8 ? (
        <View style={{ flexDirection: "row", paddingHorizontal: space.xl, paddingBottom: space.s }}>
          <Search value={query} onChange={setQuery} placeholder={t("searchProjects")} />
        </View>
      ) : null}
      {problem ? (
        <Empty text={problem} action={<Button label={t("retry")} onPress={() => setAttempt((n) => n + 1)} />} />
      ) : !projects ? (
        <ActivityIndicator accessibilityLabel={t("loading")} color={c.ink3} style={{ padding: space.xxl }} />
      ) : (
        <FlatList
          accessibilityRole="radiogroup"
          data={items}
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
              selected={item.id === selectedKey}
              last={index === items.length - 1}
              onPress={() => {
                void Haptics.selectionAsync();
                onClose();
                onPick(item.isTemp ? null : item.id, item.label);
              }}
            />
          )}
        />
      )}
    </Sheet>
  );
}
