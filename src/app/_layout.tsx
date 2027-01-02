import { useLocales } from "expo-localization";
import { NavigationBar } from "expo-navigation-bar";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type Theme } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useEffect, useMemo } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { syncSystemLocale, useLocale } from "@/i18n";
import { startAppearance } from "@/lib/appearance";
import { startLocalBackgroundGuard } from "@/lib/background-session";
import { useConversationNotifications } from "@/lib/notifications";
import { startMachines } from "@/machines/registry";
import { chats } from "@/models/registry";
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
  // Match the native navigation controller container to the active theme so pop transitions never flash DefaultTheme's light background along the edge.
  const navTheme = useMemo<Theme>(() => {
    const base = dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      dark,
      colors: {
        ...base.colors,
        primary: c.ink,
        background: c.plate,
        card: c.surface,
        text: c.ink,
        border: c.line,
        notification: c.signal,
      },
    };
  }, [c, dark]);
  useEffect(() => startMachines(), []);
  useEffect(() => startLocalBackgroundGuard(chats), []);
  useConversationNotifications();
  useEffect(() => syncSystemLocale(locales[0]?.languageCode ?? null), [locales]);
  useEffect(() => void SystemUI.setBackgroundColorAsync(c.plate), [c.plate]);
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.plate }}>
      <ThemeProvider value={navTheme}>
        <KeyboardProvider>
          <StatusBar style={dark ? "light" : "dark"} />
          <NavigationBar style={dark ? "light" : "dark"} />
          <View key={activeLocale} style={{ flex: 1, flexDirection: "row", backgroundColor: c.plate }}>
            {wide && started ? <View style={{ width: 348, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: c.line }}><Conversations aside /></View> : null}
            <View style={{ flex: 1, backgroundColor: c.plate }}>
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
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
