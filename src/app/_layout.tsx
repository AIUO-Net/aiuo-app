import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { startAppearance } from "@/lib/appearance";
import { startMachines } from "@/machines/registry";
import { useTheme } from "@/theme";
import { ToastHost } from "@/ui/toast";

startAppearance();

export default function Layout() {
  const { c, dark } = useTheme();
  useEffect(() => startMachines(), []);
  useEffect(() => void SystemUI.setBackgroundColorAsync(c.plate), [c.plate]);
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.plate }}>
      <KeyboardProvider>
        <StatusBar style={dark ? "light" : "dark"} />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.plate } }}>
          <Stack.Screen name="new" options={{ animation: "slide_from_bottom" }} />
          <Stack.Screen name="pair" options={{ animation: "slide_from_bottom" }} />
        </Stack>
        <ToastHost />
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
