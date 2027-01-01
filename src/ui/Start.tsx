import { useRouter } from "expo-router";
import { ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { t } from "@/i18n";
import { space, type, useTheme } from "@/theme";

import { Button } from "./controls";
import { Guide } from "./Guide";
import { Mark } from "./Mark";
import { Screen } from "./Screen";

export function Start() {
  const { c } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Both buttons stay in view on a short phone.
  const gap = useWindowDimensions().height < 700 ? space.l : space.xxl;
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ flexGrow: 1, width: "100%", maxWidth: 480, alignSelf: "center", paddingHorizontal: space.xl, paddingTop: insets.top + space.l, paddingBottom: Math.max(insets.bottom, space.xl) }}>
        <Mark size={30} color={c.ink} />
        <View style={{ flex: 1, justifyContent: "center", gap, paddingVertical: gap / 2 }}>
          <Guide />
          <View style={{ gap: space.s }}>
            <Text accessibilityRole="header" style={[type.hero, { color: c.ink }]}>{t("startTitle")}</Text>
            <Text style={[type.body, { color: c.ink2 }]}>{t("startBody")}</Text>
          </View>
        </View>
        <View style={{ gap: space.xs }}>
          <Button kind="primary" label={t("scan")} onPress={() => router.push("/pair")} />
          <Button kind="plain" label={t("phoneOnly")} onPress={() => router.push("/provider/new")} />
        </View>
      </ScrollView>
    </Screen>
  );
}
