import { feel } from "./feel";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FlatList, PanResponder, Text, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, withSpring, withTiming } from "react-native-reanimated";

import { t } from "@/i18n";
import { sameModelRef } from "@/machines/remote-models";
import { makerOf } from "@/models/makers";
import { formatTokenCount } from "@/models/models-dev";
import { radius, space, type, useTheme } from "@/theme";

import { Button, Empty, HAIR, Row, Search, Skeleton, Tag } from "./controls";
import { SLIDE_SPRING } from "./motion";
import { ServiceMark } from "./ServiceMark";
import { Sheet } from "./Sheet";

export type ModelOption = {
  providerId: string;
  modelId: string;
  label: string;
  providerLabel: string;
  contextWindow?: number;
  maxOutputTokens?: number;
};
type Selected = { providerId: string; modelId: string } | null;

/** Matches PI-Desktop: reasoning levels display their canonical names (`omit`, `off`, `low`, `medium`, `high`, `xhigh`, `max`). */
export const levelName = (level: string): string => level;

export function useNewSessionModel(machine: string, option: import("@/machines/remote-models").RemoteModelOption | null) {
  const [pick, setPick] = useState<{ key: string; level: string } | null>(null);
  const key = JSON.stringify([machine, option?.providerId, option?.modelId]);
  const thinking = option?.thinking;
  const level = pick?.key === key && thinking?.levels.includes(pick.level) ? pick.level : undefined;
  return {
    chosenModel: option ? {
      providerId: option.providerId, modelId: option.modelId,
      ...(level ? { thinkingLevel: level } : {}),
    } : null,
    slider: thinking ? <Levels key={key} levels={thinking.levels} value={level ?? thinking.level} onChange={(level) => setPick({ key, level })} /> : null,
  };
}

/**
 * Segmented reasoning slider, 1:1 with PI-Desktop `ThinkingLevelSlider`:
 * all levels share one horizontal track with a raised sliding pill that responds
 * to both tap and horizontal drag.
 */
export function Levels({ levels, value, onChange }: { levels: readonly string[]; value: string; onChange(level: string): void }) {
  const { c, dark } = useTheme();
  const still = useReducedMotion();
  const [width, setWidth] = useState(0);
  const [pressed, setPressed] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const widthRef = useRef(0);
  const startXRef = useRef(0);
  const levelsRef = useRef(levels);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const dragRef = useRef<number | null>(null);
  levelsRef.current = levels;
  valueRef.current = value;
  onChangeRef.current = onChange;

  const confirmedIndex = Math.max(0, levels.indexOf(value));
  const activeIndex = dragIndex ?? confirmedIndex;
  const count = Math.max(1, levels.length);
  const gutter = 3;
  const stepWidth = width > gutter * 2 ? (width - gutter * 2) / count : 0;

  const indexForX = (x: number): number => {
    const w = widthRef.current;
    const n = levelsRef.current.length;
    if (w <= 0 || n <= 1) return 0;
    const ratio = Math.max(0, Math.min(0.9999, x / w));
    return Math.floor(ratio * n);
  };

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (event) => {
      setPressed(true);
      startXRef.current = event.nativeEvent.locationX;
      const next = indexForX(startXRef.current);
      dragRef.current = next;
      setDragIndex(next);
      if (levelsRef.current[next] !== valueRef.current) {
        feel.select();
      }
    },
    onPanResponderMove: (_event, gesture) => {
      const next = indexForX(startXRef.current + gesture.dx);
      if (next !== dragRef.current) {
        dragRef.current = next;
        setDragIndex(next);
        feel.select();
      }
    },
    onPanResponderRelease: () => {
      setPressed(false);
      const finalIndex = dragRef.current;
      dragRef.current = null;
      setDragIndex(null);
      if (finalIndex !== null) {
        const target = levelsRef.current[finalIndex];
        if (target && target !== valueRef.current) onChangeRef.current(target);
      }
    },
    onPanResponderTerminate: () => {
      setPressed(false);
      dragRef.current = null;
      setDragIndex(null);
    },
  }), []);

  const dragging = dragIndex !== null;
  const thumb = useAnimatedStyle(() => {
    const x = activeIndex * stepWidth;
    const scale = pressed && !dragging ? 0.96 : 1;
    return {
      transform: [
        { translateX: still || dragging ? x : withSpring(x, SLIDE_SPRING) },
        { scale: still ? 1 : withTiming(scale, { duration: 100 }) },
      ],
    };
  }, [activeIndex, dragging, pressed, stepWidth, still]);

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: space.m,
        paddingHorizontal: space.xl,
        paddingTop: space.m,
        paddingBottom: space.xs,
        borderTopWidth: HAIR,
        borderTopColor: c.line,
      }}
    >
      <Text style={[type.caption, { color: c.ink2 }]}>{t("reasoningShort")}</Text>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t("thinking")}
        accessibilityValue={{ text: levels[activeIndex] ?? value }}
        onLayout={({ nativeEvent }) => {
          widthRef.current = nativeEvent.layout.width;
          setWidth(nativeEvent.layout.width);
        }}
        {...pan.panHandlers}
        style={{
          flex: 1,
          height: 36,
          borderRadius: radius.s + 4,
          borderCurve: "continuous",
          backgroundColor: c.fill,
          padding: gutter,
          justifyContent: "center",
        }}
      >
        {stepWidth > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              {
                position: "absolute",
                left: gutter,
                top: gutter,
                bottom: gutter,
                width: stepWidth,
                borderRadius: radius.s + 1,
                borderCurve: "continuous",
                backgroundColor: dark ? c.pressed : c.surface,
                boxShadow: "0 1px 3px rgba(0,0,0,0.12)",
              },
              thumb,
            ]}
          />
        ) : null}
        <View pointerEvents="none" style={{ flexDirection: "row", alignItems: "center", height: "100%" }}>
          {levels.map((level, index) => {
            const active = index === activeIndex;
            return (
              <View key={level} style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 2 }}>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.72}
                  style={{
                    fontSize: 12,
                    lineHeight: 16,
                    color: active ? c.ink : c.ink2,
                    fontWeight: active ? "600" : "400",
                    textAlign: "center",
                    includeFontPadding: false,
                  }}
                >
                  {levelName(level)}
                </Text>
              </View>
            );
          })}
        </View>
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
  useEffect(() => { if (!open) setQuery(""); }, [open]);
  const found = useMemo(() => {
    const text = query.trim().toLowerCase();
    return (options ?? []).filter(({ label, modelId, providerLabel }) => [label, modelId, providerLabel].some((value) => value.toLowerCase().includes(text)));
  }, [options, query]);
  const services = new Set(options?.map(({ providerId }) => providerId)).size;
  // Marks tell makers apart; one repeated on every line says nothing.
  const makers = new Set(options?.map(({ modelId }) => makerOf(modelId))).size;
  return (
    <Sheet
      open={open}
      docked
      centered
      title={t("model")}
      note={options && options.length > 0 ? t("modelCount", { count: options.length }) : undefined}
      onClose={onClose}
      tall={(options?.length ?? 0) > 6}
    >
      {(options?.length ?? 0) > 8 ? <View style={{ flexDirection: "row", paddingHorizontal: space.xl, paddingBottom: space.s }}><Search value={query} onChange={setQuery} placeholder={t("searchModels")} /></View> : null}
      {problem ? <Empty text={problem} action={onRetry ? <Button label={t("retry")} onPress={onRetry} /> : null} />
        : !options ? <Skeleton />
          : (
            <FlatList
              accessibilityRole="radiogroup" data={found} keyExtractor={({ providerId, modelId }) => `${providerId}/${modelId}`} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 1 }}
              ListEmptyComponent={<Empty text={options.length ? t("noMatches") : empty} />}
              renderItem={({ item, index }) => {
                const note = [
                  services > 1 ? item.providerLabel : "",
                  item.maxOutputTokens ? `${formatTokenCount(item.maxOutputTokens)} ${t("modelOutShort")}` : "",
                ].filter(Boolean).join(" · ") || null;
                return (
                  <Row
                    role="radio"
                    mark={makers > 1 ? <ServiceMark id={makerOf(item.modelId)} size={20} color={c.ink} fallback="agent" /> : undefined}
                    title={item.label}
                    note={note}
                    right={item.contextWindow ? <Tag label={`${formatTokenCount(item.contextWindow)} ${t("modelCtxShort")}`} /> : undefined}
                    last={index === found.length - 1}
                    selected={sameModelRef(selected, item)}
                    onPress={() => onChoose(item)}
                  />
                );
              }}
            />
          )}
      {children}
    </Sheet>
  );
}
