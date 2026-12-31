import { Pressable, ScrollView, Text, View } from "react-native";

import { t, type CopyKey } from "@/i18n";
import type { LinkStatus } from "@/machines/types";
import { radius, space, type, useTheme } from "@/theme";

import { Icon, type IconName } from "./Icon";
import { Needed, Running } from "./Signs";

export type Place = { id: string; name: string; icon: IconName; status: LinkStatus; running: number; waiting: number };

export const STATUS_COPY: Record<LinkStatus, CopyKey> = {
  online: "online", connecting: "machineConnecting", offline: "machineOffline", refused: "machineRefused", identity: "machineIdentity", outdated: "machineOutdated",
};
/** The whole sentence, where there is room for it. */
export const troubleText = (status: LinkStatus, name: string): string =>
  t(status === "online" ? "online" : status === "connecting" ? "connectingNotice" : `${status}Notice`, { name });

/** A place where work runs. Its strokes move with the work; words appear only when something is off. */
function Plate({ place, selected, onPress, onLongPress }: { place: Place; selected: boolean; onPress(): void; onLongPress?(): void }) {
  const { c } = useTheme();
  const { name, icon, status, running, waiting } = place;
  const ink = selected ? c.onInk : c.ink;
  const soft = selected ? c.onInk : c.ink3;
  const count = waiting || running;
  const trouble = status === "online" ? null : t(STATUS_COPY[status]);
  const state = [trouble, waiting ? `${t("waiting")} ${waiting}` : null, running ? `${t("running")} ${running}` : null].filter(Boolean).join("，");
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={[name, state].filter(Boolean).join("，")} accessibilityState={{ selected }} onPress={onPress} onLongPress={onLongPress}
      style={({ pressed }) => ({
        width: 124, height: 88, padding: space.m, borderRadius: radius.l, justifyContent: "space-between", backgroundColor: selected ? c.ink : pressed ? c.fill : c.surface,
      })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", height: 22 }}>
        <Icon name={icon} size={22} color={trouble && !selected ? c.ink3 : ink} />
        <View style={{ flex: 1 }} />
        {count > 1 ? <Text style={[type.label, { color: waiting && !selected ? c.signal : ink, marginRight: 5, fontVariant: ["tabular-nums"] }]}>{count}</Text> : null}
        {waiting ? <Needed size={17} /> : running ? <Running size={14} color={ink} /> : null}
      </View>
      <View>
        <Text numberOfLines={1} style={[type.label, { color: trouble && !selected ? c.ink2 : ink, fontSize: 14 }]}>{name}</Text>
        {trouble ? <Text numberOfLines={1} style={[type.note, { color: soft, fontSize: 12, lineHeight: 16 }]}>{trouble}</Text> : null}
      </View>
    </Pressable>
  );
}

export function Plates({ places, selected, onSelect, onOpen, onAdd }: {
  places: readonly Place[]; selected: string | null; onSelect(id: string): void; onOpen?(id: string): void; onAdd?(): void;
}) {
  const { c } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ gap: space.s, paddingHorizontal: space.l }}>
      {places.map((place) => (
        <Plate key={place.id} place={place} selected={place.id === selected} onPress={() => onSelect(place.id)} {...(onOpen ? { onLongPress: () => onOpen(place.id) } : {})} />
      ))}
      {onAdd ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t("addMachine")} onPress={onAdd}
          style={({ pressed }) => ({ width: 56, height: 88, borderRadius: radius.l, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? c.pressed : c.fill })}>
          <Icon name="plus" color={c.ink2} />
        </Pressable>
      ) : null}
    </ScrollView>
  );
}
