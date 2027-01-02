import { Text, View } from "react-native";
import Animated, { FadeInUp, FadeOutUp, useReducedMotion } from "react-native-reanimated";

import { t } from "@/i18n";
import { space, type, useTheme } from "@/theme";

import { HAIR, IconButton, Search } from "./controls";
import { feel } from "./feel";
import { GlassPanel } from "./Glass";
import { CRISP_EASE, DURATION } from "./motion";
import { GUTTER, column } from "./Screen";

/** Floating top search bar for jumping through matches inside an active conversation. */
export function ChatSearchBar({
  open,
  top,
  query,
  matchCount,
  matchIndex,
  onChangeQuery,
  onPrev,
  onNext,
  onClose,
}: {
  open: boolean;
  top: number;
  query: string;
  matchCount: number;
  matchIndex: number;
  onChangeQuery(text: string): void;
  onPrev(): void;
  onNext(): void;
  onClose(): void;
}) {
  const { c } = useTheme();
  const still = useReducedMotion();
  if (!open) return null;
  const trimmed = query.trim();
  const counter = !trimmed
    ? ""
    : matchCount > 0
      ? `${matchIndex + 1}/${matchCount}`
      : t("findNoMatches");

  return (
    <Animated.View
      entering={still ? undefined : FadeInUp.duration(DURATION.base).easing(CRISP_EASE)}
      exiting={still ? undefined : FadeOutUp.duration(DURATION.quick)}
      pointerEvents="box-none"
      style={{ position: "absolute", top: top + space.xs, left: 0, right: 0, zIndex: 2, paddingHorizontal: GUTTER }}
    >
      <GlassPanel dense radius={18} style={column} contentStyle={{ flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 4, paddingRight: 6, paddingVertical: 4, borderWidth: HAIR, borderColor: c.line }}>
        <View style={{ flex: 1 }}>
          <Search onGlass autoFocus value={query} onChange={onChangeQuery} placeholder={t("findInChatPlaceholder")} />
        </View>
        {counter ? (
          <>
            <View style={{ width: HAIR, height: 18, backgroundColor: c.line, marginHorizontal: 2 }} />
            <Text style={[type.caption, { color: matchCount > 0 ? c.ink2 : c.ink3, fontVariant: ["tabular-nums"], paddingHorizontal: 4 }]}>
              {counter}
            </Text>
          </>
        ) : null}
        <IconButton
          name="up"
          label={t("moveQueuedUp")}
          size={15}
          box={30}
          disabled={matchCount < 2}
          onPress={() => { feel.select(); onNext(); }}
        />
        <IconButton
          name="down"
          label={t("moveQueuedDown")}
          size={15}
          box={30}
          disabled={matchCount < 2}
          onPress={() => { feel.select(); onPrev(); }}
        />
        <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c.fill, alignItems: "center", justifyContent: "center", marginLeft: 2 }}>
          <IconButton
            name="close"
            label={t("close")}
            size={14}
            box={28}
            color={c.ink2}
            onPress={() => { feel.select(); onClose(); }}
          />
        </View>
      </GlassPanel>
    </Animated.View>
  );
}
