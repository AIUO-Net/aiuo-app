import { useLocales } from "expo-localization";
import { NavigationBar } from "expo-navigation-bar";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useEffect } from "react";
import { Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { syncSystemLocale, useLocale } from "@/i18n";
import { startAppearance } from "@/lib/appearance";
import { startMachines } from "@/machines/registry";
import { useTheme } from "@/theme";
import { Conversations, useStarted } from "@/ui/Conversations";
import { useWide } from "@/ui/Screen";
import { ToastHost } from "@/ui/toast";

startAppearance();

export default function Layout() {
  const { c, dark } = useTheme();
  const wide = useWide();
  const started = useStarted();
  const locales = useLocales();
  const activeLocale = useLocale();
  useEffect(() => startMachines(), []);
  useEffect(() => syncSystemLocale(locales[0]?.languageCode ?? null), [locales]);
  useEffect(() => void SystemUI.setBackgroundColorAsync(c.plate), [c.plate]);
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.plate }}>
      <KeyboardProvider>
        <StatusBar style={dark ? "light" : "dark"} />
        <NavigationBar style={dark ? "light" : "dark"} />
        <View key={activeLocale} style={{ flex: 1, flexDirection: "row" }}>
          {wide && started ? <View style={{ width: 348 }}><Conversations aside /></View> : null}
          <View style={{ flex: 1 }}>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: c.plate },
                gestureEnabled: !wide,
                ...(Platform.OS === "ios" ? { fullScreenGestureEnabled: !wide } : {}),
                animation: wide ? (Platform.OS === "ios" ? "none" : "fade") : Platform.OS === "android" ? "ios_from_right" : "default",
                animationDuration: wide ? 140 : 280,
              }}
            >
              {/* Both slide: a screen that fades in would arrive without its glass on iOS. */}
              <Stack.Screen name="new" options={{ animation: "slide_from_bottom", animationDuration: 260 }} />
              <Stack.Screen name="pair" options={{ animation: "slide_from_bottom", animationDuration: 260 }} />
            </Stack>
          </View>
        </View>
        <ToastHost />
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
