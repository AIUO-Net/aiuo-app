import { useRouter } from "expo-router";
import { ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { t } from "@/i18n";
import { space, type, useTheme } from "@/theme";

import { Button } from "./controls";
import { Guide } from "./Guide";
import { Mark } from "./Mark";
import { Rise } from "./motion";
import { Screen } from "./Screen";

export function Start() {
  const { c } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Both buttons stay in view on a short phone.
  const compact = useWindowDimensions().height < 700;
  const gap = compact ? space.l : space.xxl;
  return (
    <Screen>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          flexGrow: 1,
          width: "100%",
          maxWidth: 480,
          alignSelf: "center",
          paddingHorizontal: space.xl,
          paddingTop: insets.top + space.l,
          paddingBottom: Math.max(insets.bottom + space.s, space.xl),
        }}
      >
        <Rise order={0} style={{ flexDirection: "row", alignItems: "center", gap: space.s }}>
          <Mark size={28} color={c.ink} />
        </Rise>
        <View style={{ flex: 1, justifyContent: "center", gap, paddingVertical: gap / 2 }}>
          <Rise order={1}><Guide /></Rise>
          <Rise order={2} style={{ gap: space.s }}>
            <Text accessibilityRole="header" style={[type.hero, { color: c.ink }]}>{t("startTitle")}</Text>
            <Text style={[type.body, { color: c.ink2 }]}>{t("startBody")}</Text>
          </Rise>
        </View>
        <Rise order={3} style={{ gap: space.s + 2 }}>
          <Button kind="primary" icon="laptop" label={t("scan")} onPress={() => router.push("/pair")} />
          <Button kind="secondary" icon="phone" label={t("phoneOnly")} onPress={() => router.push("/provider/new")} />
        </Rise>
      </ScrollView>
    </Screen>
  );
}
