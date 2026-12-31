import { useMemo, useState } from "react";
import { ActivityIndicator, FlatList, View } from "react-native";

import { t } from "@/i18n";
import { radius, space, useTheme } from "@/theme";

import { Button, Empty, Row, Search } from "./controls";
import { Sheet } from "./Sheet";

export type ModelOption = { providerId: string; modelId: string; label: string; providerLabel: string };
type Selected = { providerId: string; modelId: string } | null;

/** Choose one model from what a computer or this phone offers. */
export function ModelSheet({ open, onClose, options, selected, problem, onRetry, onChoose, empty }: {
  open: boolean; onClose(): void; options: readonly ModelOption[] | null; selected: Selected; problem?: string | null; onRetry?(): void; onChoose(option: ModelOption): void; empty: string;
}) {
  const { c } = useTheme();
  const [query, setQuery] = useState("");
  const found = useMemo(() => {
    const text = query.trim().toLowerCase();
    return (options ?? []).filter(({ label, modelId, providerLabel }) => [label, modelId, providerLabel].some((value) => value.toLowerCase().includes(text)));
  }, [options, query]);
  const services = new Set(options?.map(({ providerId }) => providerId)).size;
  return (
    <Sheet open={open} title={t("chooseModel")} onClose={onClose} tall={(options?.length ?? 0) > 6}>
      {(options?.length ?? 0) > 8 ? <View style={{ flexDirection: "row", paddingHorizontal: space.l, paddingBottom: space.m }}><Search value={query} onChange={setQuery} placeholder={t("searchModels")} /></View> : null}
      {problem ? <Empty text={problem} action={onRetry ? <Button label={t("retry")} onPress={onRetry} /> : null} />
        : !options ? <ActivityIndicator color={c.ink3} style={{ padding: space.xxl }} />
          : (
            <FlatList
              data={found} keyExtractor={({ providerId, modelId }) => `${providerId}/${modelId}`} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 1, marginHorizontal: space.l, borderRadius: radius.l, backgroundColor: c.surface }}
              ListEmptyComponent={<Empty text={options.length ? t("noMatches") : empty} />}
              renderItem={({ item, index }) => (
                <Row title={item.label} note={services > 1 ? item.providerLabel : null} last={index === found.length - 1} selected={selected?.providerId === item.providerId && selected.modelId === item.modelId} onPress={() => onChoose(item)} />
              )}
            />
          )}
    </Sheet>
  );
}
