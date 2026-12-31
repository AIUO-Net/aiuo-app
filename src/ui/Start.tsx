import { useRouter } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import Svg, { G, Path, Rect } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { t } from "@/i18n";
import { space, type, useTheme } from "@/theme";

import { Button } from "./controls";
import { Mark } from "./Mark";
import { Screen } from "./Screen";

/** What the first step looks like: the phone's finder around the code on a computer's screen. */
function Finder() {
  const { c } = useTheme();
  const corner = "M0 22V10A10 10 0 0 1 10 0H22";
  return (
    <View style={{ width: 280, height: 190, alignSelf: "center" }}>
      <Svg width={280} height={190} viewBox="0 0 280 190">
        <Rect x={41} y={9} width={198} height={136} rx={12} fill={c.surface} stroke={c.ink} strokeWidth={2.5} />
        <Path d="M12 157H268L261 171A8 8 0 0 1 254 175H26A8 8 0 0 1 19 171Z" fill={c.ink} />
        <G stroke={c.signal} strokeWidth={4} strokeLinecap="round" fill="none">
          {[[92, 29, 0], [188, 29, 90], [188, 125, 180], [92, 125, 270]].map(([x, y, turn]) => <Path key={turn} d={corner} transform={`translate(${x} ${y}) rotate(${turn})`} />)}
        </G>
      </Svg>
      <View style={{ position: "absolute", left: 113, top: 50 }}><Mark size={54} color={c.ink} /></View>
    </View>
  );
}

export function Start() {
  const { c } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space.xl, paddingBottom: Math.max(insets.bottom, space.xl) }}>
        <View style={{ flex: 1, justifyContent: "center", paddingVertical: space.xxl, gap: space.xxl }}>
          <Finder />
          <View style={{ gap: space.m }}>
            <Text accessibilityRole="header" style={[type.hero, { color: c.ink }]}>{t("startTitle")}</Text>
            <Text style={[type.body, { color: c.ink2 }]}>{t("startBody")}</Text>
          </View>
        </View>
        <View style={{ gap: space.s }}>
          <Button kind="primary" label={t("scan")} onPress={() => router.push("/pair")} />
          <Button label={t("phoneOnly")} onPress={() => router.push("/provider/new")} />
        </View>
      </ScrollView>
    </Screen>
  );
}
