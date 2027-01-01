import * as Haptics from "expo-haptics";
import { useMemo, useState, type ReactNode } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";

import { has, t } from "@/i18n";
import { makerOf } from "@/models/makers";
import { space, type, useTheme } from "@/theme";

import { Button, Empty, Row, Search } from "./controls";
import { ServiceMark } from "./ServiceMark";
import { Sheet } from "./Sheet";

export type ModelOption = { providerId: string; modelId: string; label: string; providerLabel: string };
type Selected = { providerId: string; modelId: string } | null;

export const levelName = (level: string): string => { const key = `thinking_${level}`; return has(key) ? t(key) : level; };

/** Not a step but the absence of one: the service decides by itself. */
export const UNSAID = "omit";

/** How hard the model thinks, as steps that can be compared: each one stands higher than the last. */
export function Levels({ levels, value, onChange }: { levels: readonly string[]; value: string; onChange(level: string): void }) {
  const { c } = useTheme();
  const steps = levels.filter((level) => level !== UNSAID);
  const at = steps.indexOf(value);
  const unsaid = value === UNSAID;
  const choose = (level: string) => { if (level === value) return; void Haptics.selectionAsync(); onChange(level); };
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t("thinking")} style={{ paddingHorizontal: space.xl, paddingBottom: space.l }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 30 }}>
        <Text style={[type.label, { color: c.ink2 }]}>{t("thinking")}</Text>
        {steps.length < levels.length ? (
          <Pressable accessibilityRole="radio" accessibilityState={{ checked: unsaid }} onPress={() => choose(UNSAID)} hitSlop={{ top: 8, bottom: 8 }}
            style={({ pressed }) => ({ minHeight: 30, justifyContent: "center", paddingHorizontal: space.m, borderRadius: 15, backgroundColor: unsaid ? c.ink : `${c.ink}12`, opacity: pressed ? 0.6 : 1 })}>
            <Text style={[type.label, { color: unsaid ? c.onInk : c.ink2 }]}>{levelName(UNSAID)}</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={{ flexDirection: "row", gap: space.xs }}>
        {steps.map((level, index) => (
          <Pressable key={level} accessibilityRole="radio" accessibilityLabel={levelName(level)} accessibilityState={{ checked: index === at }} onPress={() => choose(level)}
            style={({ pressed }) => ({ flex: 1, minHeight: 76, justifyContent: "flex-end", gap: 6, opacity: pressed ? 0.6 : 1 })}>
            <View style={{ height: 8 + (index * 34) / Math.max(1, steps.length - 1), borderRadius: 4, backgroundColor: index <= at ? c.ink : `${c.ink}24` }} />
            <Text numberOfLines={1} adjustsFontSizeToFit style={[type.note, { color: index === at ? c.ink : c.ink2, fontWeight: index === at ? "600" : "400", textAlign: "center" }]}>{levelName(level)}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** Choose one model from what a computer or this phone offers. */
export function ModelSheet({ open, onClose, options, selected, problem, onRetry, onChoose, empty, children }: {
  open: boolean; onClose(): void; options: readonly ModelOption[] | null; selected: Selected; problem?: string | null; onRetry?(): void; onChoose(option: ModelOption): void; empty: string; children?: ReactNode;
}) {
  const { c } = useTheme();
  const [query, setQuery] = useState("");
  const found = useMemo(() => {
    const text = query.trim().toLowerCase();
    return (options ?? []).filter(({ label, modelId, providerLabel }) => [label, modelId, providerLabel].some((value) => value.toLowerCase().includes(text)));
  }, [options, query]);
  const services = new Set(options?.map(({ providerId }) => providerId)).size;
  // Marks tell makers apart; one repeated on every line says nothing.
  const makers = new Set(options?.map(({ modelId }) => makerOf(modelId))).size;
  return (
    <Sheet open={open} title={t("model")} onClose={onClose} tall={(options?.length ?? 0) > 6}>
      {children}
      {(options?.length ?? 0) > 8 ? <View style={{ flexDirection: "row", paddingHorizontal: space.xl, paddingBottom: space.s }}><Search value={query} onChange={setQuery} placeholder={t("searchModels")} /></View> : null}
      {problem ? <Empty text={problem} action={onRetry ? <Button label={t("retry")} onPress={onRetry} /> : null} />
        : !options ? <ActivityIndicator accessibilityLabel={t("loading")} color={c.ink3} style={{ padding: space.xxl }} />
          : (
            <FlatList
              accessibilityRole="radiogroup" data={found} keyExtractor={({ providerId, modelId }) => `${providerId}/${modelId}`} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 1 }}
              ListEmptyComponent={<Empty text={options.length ? t("noMatches") : empty} />}
              renderItem={({ item, index }) => (
                <Row role="radio" mark={makers > 1 ? <ServiceMark id={makerOf(item.modelId)} size={20} color={c.ink} fallback="agent" /> : undefined} title={item.label} note={services > 1 ? item.providerLabel : null} last={index === found.length - 1} selected={selected?.providerId === item.providerId && selected.modelId === item.modelId} onPress={() => onChoose(item)} />
              )}
            />
          )}
    </Sheet>
  );
}
