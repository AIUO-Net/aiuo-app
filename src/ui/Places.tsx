import { feel } from "./feel";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text, View, type ScrollViewInstance } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming, type SharedValue } from "react-native-reanimated";

import { joinLabel, t, type CopyKey } from "@/i18n";
import { dragTarget, moveItem } from "@/lib/place-order";
import type { LinkStatus } from "@/machines/types";
import { space, type, useTheme } from "@/theme";

import { GLASS, Glass } from "./Glass";
import { Icon, type IconName } from "./Icon";
import { Mark } from "./Mark";
import { CRISP_EASE, PRESS_SPRING, usePressScale } from "./motion";
import { GUTTER } from "./Screen";
import { Needed, Running } from "./Signs";
import { toast } from "./toast";

export type Place = { id: string; name: string; icon: IconName; status: LinkStatus; running: number; waiting: number };

export const STATUS_COPY: Record<LinkStatus, CopyKey> = {
  online: "online", connecting: "machineConnecting", offline: "machineOffline", refused: "machineRefused", identity: "machineIdentity", outdated: "machineOutdated",
};
/** The whole sentence, where there is room for it. */
export const troubleText = (status: LinkStatus, name: string): string =>
  t(status === "online" ? "online" : status === "connecting" ? "connectingNotice" : `${status}Notice`, { name });

const SIZE = 40;
const SETTLE = { duration: 120, easing: CRISP_EASE };
const GAP = space.s;
const UNSET = Symbol("unset");

type SlotMetric = { x: number; width: number };

function Chip({ label, hint, selected, onPress, onLongPress, round, children }: {
  label: string; hint?: string | undefined; selected: boolean; onPress(): void; onLongPress?: (() => void) | undefined; round?: boolean; children(ink: string): ReactNode;
}) {
  const { c } = useTheme();
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.95);
  return (
    <Animated.View style={animatedStyle}>
      <Glass interactive low tint={selected ? c.ink : undefined} style={{ minHeight: SIZE, minWidth: SIZE, borderRadius: SIZE / 2 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ selected }} hitSlop={{ top: 4, bottom: 4 }}
          onPressIn={onPressIn}
          onPressOut={onPressOut}
          onLongPress={onLongPress ? () => { feel.hold(); onLongPress(); } : undefined}
          onPress={() => { feel.select(); onPress(); }}
          style={({ pressed }) => ({ flex: 1, minHeight: SIZE, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: round ? 0 : 14, borderRadius: SIZE / 2, backgroundColor: pressed && !GLASS && !selected ? c.fill : undefined })}>
          {children(selected ? c.onInk : c.ink)}
        </Pressable>
      </Glass>
    </Animated.View>
  );
}

/** A place where work runs. Its strokes move with the work; an unreachable one is unplugged and faint. */
function PlaceChip({ place, selected, hint, onPress, onLongPress }: {
  place: Place; selected: boolean; hint?: string | undefined; onPress(): void; onLongPress?: (() => void) | undefined;
}) {
  const { c } = useTheme();
  const { name, icon, status, running, waiting } = place;
  const lost = status !== "online" && status !== "connecting";
  const state = [status === "online" ? null : t(STATUS_COPY[status]), waiting ? `${t("waiting")} ${waiting}` : null, running ? `${t("running")} ${running}` : null];
  return (
    <Chip label={joinLabel(name, ...state)} hint={hint} selected={selected} onPress={onPress} onLongPress={onLongPress}>
      {(ink) => (
        <>
          <Icon name={lost ? "unplug" : icon} size={18} color={selected || !lost ? ink : c.ink3} />
          <Text numberOfLines={1} maxFontSizeMultiplier={1.4} style={[type.label, { color: selected || !lost ? ink : c.ink3, fontSize: 14, maxWidth: 160 }]}>{name}</Text>
          {waiting ? <Count value={waiting} ink={selected ? ink : c.signal}><Needed size={14} color={selected ? ink : c.signal} /></Count> : null}
          {running ? <Count value={running} ink={ink}><Running size={11} color={ink} /></Count> : null}
        </>
      )}
    </Chip>
  );
}
const Count = ({ value, ink, children }: { value: number; ink: string; children: ReactNode }) => (
  <View style={{ flexDirection: "row", alignItems: "center", gap: 3, marginLeft: 1 }}>
    {children}
    {value > 1 ? <Text maxFontSizeMultiplier={1.4} style={[type.label, { color: ink, fontVariant: ["tabular-nums"] }]}>{value}</Text> : null}
  </View>
);

const EGG_KEYS = ["eggSpin1", "eggSpin2", "eggSpin3", "eggSpin4"] as const;
const EGG_COMBO_MS = 1_500;
const EGG_MILESTONE = 5;

/**
 * The AIUO mark chip:
 * - Tapping while already on All smoothly spins the mark 360° with a subtle pop.
 * - Tapping 5 times in a row unlocks a 720° flourish + a rotating Easter egg toast.
 */
function AllChip({ selected, still, onPress }: { selected: boolean; still: boolean; onPress(): void }) {
  const spin = useSharedValue(0);
  const pop = useSharedValue(1);
  const turns = useRef(0);
  const combo = useRef(0);
  const lastTap = useRef(0);
  const eggIndex = useRef(0);

  const spinStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value}deg` }, { scale: pop.value }],
  }));

  const handlePress = () => {
    if (selected) {
      const now = Date.now();
      combo.current = now - lastTap.current <= EGG_COMBO_MS ? combo.current + 1 : 1;
      lastTap.current = now;

      const milestone = combo.current >= EGG_MILESTONE;
      if (milestone) {
        combo.current = 0;
        const key = EGG_KEYS[eggIndex.current % EGG_KEYS.length]!;
        eggIndex.current += 1;
        feel.tap();
        toast(t(key), { duration: 2_200 });
      }

      if (!still) {
        turns.current += milestone ? 720 : 360;
        spin.value = withTiming(turns.current, { duration: milestone ? 760 : 520, easing: CRISP_EASE });
        pop.value = withSequence(
          withTiming(milestone ? 1.2 : 1.12, { duration: 110, easing: CRISP_EASE }),
          withSpring(1, PRESS_SPRING),
        );
      }
    } else {
      combo.current = 0;
    }
    onPress();
  };
  return (
    <Chip round label={t("everything")} selected={selected} onPress={handlePress}>
      {(ink) => (
        <Animated.View style={spinStyle}>
          <Mark size={20} color={ink} />
        </Animated.View>
      )}
    </Chip>
  );
}

function DraggablePlace({
  place,
  index,
  selected,
  canReorder,
  metrics,
  dragIndex,
  hoverIndex,
  dragX,
  lifting,
  still,
  onSelect,
  onOpen,
  onDragStart,
  onDragEnd,
  onCommitReorder,
  onMeasure,
}: {
  place: Place;
  index: number;
  selected: boolean;
  canReorder: boolean;
  metrics: SharedValue<SlotMetric[]>;
  dragIndex: SharedValue<number>;
  hoverIndex: SharedValue<number>;
  dragX: SharedValue<number>;
  lifting: SharedValue<number>;
  still: boolean;
  onSelect(): void;
  onOpen?: (() => void) | undefined;
  onDragStart(): void;
  onDragEnd(): void;
  onCommitReorder(from: number, to: number): void;
  onMeasure(x: number, width: number): void;
}) {
  const indexSV = useSharedValue(index);
  const tracking = useSharedValue(false);
  const stillSV = useSharedValue(still);
  useLayoutEffect(() => {
    indexSV.value = index;
    stillSV.value = still;
  }, [index, indexSV, still, stillSV]);

  const tickHaptic = useCallback(() => feel.select(), []);

  const drag = usePanGesture({
    enabled: canReorder,
    activateAfterLongPress: 240,
    onActivate: () => {
      "worklet";
      const idx = indexSV.value;
      if (dragIndex.value !== -1 || metrics.value.some(slot => !slot.width)) return;
      tracking.value = true;
      dragIndex.value = idx;
      hoverIndex.value = idx;
      dragX.value = 0;
      lifting.value = stillSV.value ? 1 : withSpring(1, PRESS_SPRING);
      runOnJS(onDragStart)();
    },
    onUpdate: ({ translationX }) => {
      "worklet";
      const idx = indexSV.value;
      if (!tracking.value || dragIndex.value !== idx) return;
      const list = metrics.value;
      const self = list[idx];
      const first = list[0];
      const last = list[list.length - 1];
      if (!self || !first || !last) return;
      const minX = first.x - self.x - 12;
      const maxX = last.x + last.width - (self.x + self.width) + 12;
      const clamped = Math.max(minX, Math.min(maxX, translationX));
      dragX.value = clamped;
      const target = dragTarget(list, idx, hoverIndex.value, clamped);
      if (target !== hoverIndex.value) {
        hoverIndex.value = target;
        runOnJS(tickHaptic)();
      }
    },
    onFinalize: ({ canceled }) => {
      "worklet";
      const idx = indexSV.value;
      if (!tracking.value) return;
      tracking.value = false;
      if (dragIndex.value !== idx) return;
      runOnJS(onDragEnd)();
      if (canceled) hoverIndex.value = idx;
      const target = hoverIndex.value;
      const reduce = stillSV.value;
      lifting.value = reduce ? 0 : withSpring(0, PRESS_SPRING);
      if (target >= 0 && target !== idx) {
        const list = metrics.value;
        const self = list[idx];
        const dest = list[target];
        const destX = self && dest
          ? (target > idx ? dest.x + dest.width - self.width - self.x : dest.x - self.x)
          : 0;
        if (reduce) {
          dragX.value = destX;
          runOnJS(onCommitReorder)(idx, target);
        } else {
          dragX.value = withTiming(destX, SETTLE, (finished) => {
            if (finished && dragIndex.value === idx) runOnJS(onCommitReorder)(idx, target);
          });
        }
      } else if (reduce) {
        dragX.value = 0;
        dragIndex.value = -1;
        hoverIndex.value = -1;
      } else {
        dragX.value = withTiming(0, SETTLE, (finished) => {
          if (finished && dragIndex.value === idx) {
            dragIndex.value = -1;
            hoverIndex.value = -1;
          }
        });
      }
    },
  });

  const animatedStyle = useAnimatedStyle(() => {
    const idx = indexSV.value;
    const active = dragIndex.value;
    if (active === -1) {
      return { transform: [{ translateX: 0 }, { scale: 1 }], zIndex: 0 };
    }
    if (active === idx) {
      return {
        transform: [{ translateX: dragX.value }, { scale: 1 + lifting.value * 0.06 }],
        zIndex: 20,
      };
    }
    const target = hoverIndex.value;
    const draggedSlot = metrics.value[active];
    const shift = draggedSlot ? draggedSlot.width + GAP : 0;
    let offset = 0;
    if (active < target && idx > active && idx <= target) offset = -shift;
    else if (active > target && idx >= target && idx < active) offset = shift;
    return {
      transform: [{ translateX: stillSV.value ? offset : withTiming(offset, SETTLE) }, { scale: 1 }],
      zIndex: 0,
    };
  });

  return (
    <GestureDetector gesture={drag}>
      <Animated.View
        onLayout={({ nativeEvent: { layout } }) => onMeasure(layout.x, layout.width)}
        style={animatedStyle}
      >
        <PlaceChip
          place={place}
          selected={selected}
          hint={canReorder ? t("reorderPlacesHint") : undefined}
          onPress={onSelect}
          onLongPress={!canReorder && onOpen ? onOpen : undefined}
        />
      </Animated.View>
    </GestureDetector>
  );
}

/** Every place in one line, to look at one of them or to choose where work goes. The mark stands for all of them. */
export function Places({ places, selected, onSelect, onAll, onOpen, onAdd, onReorder, after = GUTTER }: {
  places: readonly Place[]; selected: string | null; onSelect(id: string): void; onAll?(): void; onOpen?(id: string): void; onAdd?(): void; onReorder?(ids: readonly string[]): void; /** Room kept free at the end. */ after?: number;
}) {
  const { c } = useTheme();
  const still = useReducedMotion();
  const rail = useRef<ScrollViewInstance>(null);
  const layoutById = useRef(new Map<string, SlotMetric>());
  const placesRef = useRef(places);
  placesRef.current = places;
  const revealed = useRef<string | null | typeof UNSET>(UNSET);
  const [dragging, setDragging] = useState(false);

  const metrics = useSharedValue<SlotMetric[]>([]);
  const dragIndex = useSharedValue(-1);
  const hoverIndex = useSharedValue(-1);
  const dragX = useSharedValue(0);
  const lifting = useSharedValue(0);

  const canReorder = Boolean(onReorder && places.length > 1);
  const orderKey = places.map(({ id }) => id).join("\0");

  const syncMetrics = useCallback(() => {
    metrics.value = placesRef.current.map(({ id }) => layoutById.current.get(id) ?? { x: 0, width: 0 });
  }, [metrics]);

  // Clear drag transforms in the same commit that applies the reordered children so chips never jump back a frame.
  useLayoutEffect(() => {
    setDragging(false);
    dragIndex.value = -1;
    hoverIndex.value = -1;
    dragX.value = 0;
    lifting.value = 0;
    syncMetrics();
  }, [dragIndex, dragX, hoverIndex, lifting, orderKey, syncMetrics]);

  /** The chosen place is always in view, with a piece of the one before it. */
  const reveal = useCallback((animated: boolean) => {
    if (dragging) return;
    const spot = selected === null ? 0 : layoutById.current.get(selected)?.x;
    if (spot === undefined || revealed.current === selected) return;
    revealed.current = selected;
    rail.current?.scrollTo({ x: Math.max(0, spot - SIZE - space.xl), animated });
  }, [dragging, selected]);

  useEffect(() => reveal(true), [reveal]);

  const handleDragStart = useCallback(() => {
    setDragging(true);
    feel.hold();
  }, []);

  const handleDragEnd = useCallback(() => {
    setDragging(false);
  }, []);

  const handleCommitReorder = useCallback((from: number, to: number) => {
    if (!onReorder) return;
    const ids = placesRef.current.map(({ id }) => id);
    onReorder(moveItem(ids, from, to));
  }, [onReorder]);

  return (
    <ScrollView
      ref={rail}
      horizontal
      scrollEnabled={!dragging}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={{ flexGrow: 0, flexShrink: 1 }}
      contentContainerStyle={{ gap: GAP, paddingLeft: GUTTER, paddingRight: after, paddingVertical: space.s }}
    >
      {onAll ? <AllChip selected={selected === null} still={still} onPress={onAll} /> : null}
      {places.map((place, index) => (
        <DraggablePlace
          key={place.id}
          place={place}
          index={index}
          selected={place.id === selected}
          canReorder={canReorder}
          metrics={metrics}
          dragIndex={dragIndex}
          hoverIndex={hoverIndex}
          dragX={dragX}
          lifting={lifting}
          still={still}
          onSelect={() => onSelect(place.id)}
          onOpen={onOpen ? () => onOpen(place.id) : undefined}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onCommitReorder={handleCommitReorder}
          onMeasure={(x, width) => {
            layoutById.current.set(place.id, { x, width });
            syncMetrics();
            if (place.id === selected) reveal(false);
          }}
        />
      ))}
      {onAdd ? <Chip round label={t("addMachine")} selected={false} onPress={onAdd}>{() => <Icon name="plus" size={19} color={c.ink} />}</Chip> : null}
    </ScrollView>
  );
}
