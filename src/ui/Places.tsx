import * as Haptics from "expo-haptics";
import { useEffect, useRef, type ReactNode } from "react";
import { Pressable, ScrollView, Text, View, type ScrollViewInstance } from "react-native";
import Animated from "react-native-reanimated";

import { t, type CopyKey } from "@/i18n";
import type { LinkStatus } from "@/machines/types";
import { space, type, useTheme } from "@/theme";

import { GLASS, Glass } from "./Glass";
import { Icon, type IconName } from "./Icon";
import { Mark } from "./Mark";
import { usePressScale } from "./motion";
import { GUTTER } from "./Screen";
import { Needed, Running } from "./Signs";

export type Place = { id: string; name: string; icon: IconName; status: LinkStatus; running: number; waiting: number };

export const STATUS_COPY: Record<LinkStatus, CopyKey> = {
  online: "online", connecting: "machineConnecting", offline: "machineOffline", refused: "machineRefused", identity: "machineIdentity", outdated: "machineOutdated",
};
/** The whole sentence, where there is room for it. */
export const troubleText = (status: LinkStatus, name: string): string =>
  t(status === "online" ? "online" : status === "connecting" ? "connectingNotice" : `${status}Notice`, { name });

const SIZE = 40;

function Chip({ label, selected, onPress, onLongPress, round, children }: { label: string; selected: boolean; onPress(): void; onLongPress?: (() => void) | undefined; round?: boolean; children(ink: string): ReactNode }) {
  const { c } = useTheme();
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.95);
  return (
    <Animated.View style={animatedStyle}>
      <Glass interactive low tint={selected ? c.ink : undefined} style={{ minHeight: SIZE, minWidth: SIZE, borderRadius: SIZE / 2 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} hitSlop={{ top: 4, bottom: 4 }}
          onPressIn={onPressIn}
          onPressOut={onPressOut}
          onLongPress={onLongPress ? () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onLongPress(); } : undefined}
          onPress={() => { void Haptics.selectionAsync(); onPress(); }}
          style={({ pressed }) => ({ flex: 1, minHeight: SIZE, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: round ? 0 : 14, borderRadius: SIZE / 2, backgroundColor: pressed && !GLASS && !selected ? c.fill : undefined })}>
          {children(selected ? c.onInk : c.ink)}
        </Pressable>
      </Glass>
    </Animated.View>
  );
}

/** A place where work runs. Its strokes move with the work; an unreachable one is unplugged and faint. */
function PlaceChip({ place, selected, onPress, onLongPress }: { place: Place; selected: boolean; onPress(): void; onLongPress?: (() => void) | undefined }) {
  const { c } = useTheme();
  const { name, icon, status, running, waiting } = place;
  const lost = status !== "online" && status !== "connecting";
  const state = [status === "online" ? null : t(STATUS_COPY[status]), waiting ? `${t("waiting")} ${waiting}` : null, running ? `${t("running")} ${running}` : null];
  return (
    <Chip label={[name, ...state].filter(Boolean).join("，")} selected={selected} onPress={onPress} onLongPress={onLongPress}>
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

/** Every place in one line, to look at one of them or to choose where work goes. The mark stands for all of them. */
export function Places({ places, selected, onSelect, onAll, onOpen, onAdd, after = GUTTER }: {
  places: readonly Place[]; selected: string | null; onSelect(id: string): void; onAll?(): void; onOpen?(id: string): void; onAdd?(): void; /** Room kept free at the end. */ after?: number;
}) {
  const { c } = useTheme();
  const rail = useRef<ScrollViewInstance>(null);
  const spots = useRef(new Map<string, number>());
  const revealed = useRef<string | null>(null);
  /** The chosen place is always in view, with a piece of the one before it. */
  const reveal = (animated: boolean) => {
    const spot = selected === null ? 0 : spots.current.get(selected);
    if (spot === undefined || revealed.current === selected) return;
    revealed.current = selected;
    rail.current?.scrollTo({ x: Math.max(0, spot - SIZE - space.xl), animated });
  };
  useEffect(() => reveal(true), [selected]);
  return (
    <ScrollView ref={rail} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: space.s, paddingLeft: GUTTER, paddingRight: after, paddingVertical: space.s }}>
      {onAll ? <Chip round label={t("everything")} selected={selected === null} onPress={onAll}>{(ink) => <Mark size={20} color={ink} />}</Chip> : null}
      {places.map((place) => (
        <View key={place.id} onLayout={({ nativeEvent }) => { spots.current.set(place.id, nativeEvent.layout.x); if (place.id === selected) reveal(false); }}>
          <PlaceChip place={place} selected={place.id === selected} onPress={() => onSelect(place.id)} onLongPress={onOpen ? () => onOpen(place.id) : undefined} />
        </View>
      ))}
      {onAdd ? <Chip round label={t("addMachine")} selected={false} onPress={onAdd}>{() => <Icon name="plus" size={19} color={c.ink} />}</Chip> : null}
    </ScrollView>
  );
}
