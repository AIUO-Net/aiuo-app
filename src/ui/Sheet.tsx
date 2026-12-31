import { useEffect, useState, type ReactNode } from "react";
import { BackHandler, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { KeyboardAvoidingView, useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { Easing, interpolate, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { t } from "@/i18n";
import { radius, space, type, useTheme } from "@/theme";

import { IconButton } from "./controls";

/**
 * Choices and short forms over the current screen. It is part of the screen,
 * not a window of its own, so it follows the keyboard like everything else.
 */
export function Sheet({ open, title, onClose, children, tall }: { open: boolean; title: string; onClose(): void; children: ReactNode; tall?: boolean }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const still = useReducedMotion();
  const [shown, setShown] = useState(open);
  const progress = useSharedValue(0);
  const keyboard = useReanimatedKeyboardAnimation();
  const rest = Math.max(insets.bottom, space.l);
  if (open && !shown) setShown(true);

  useEffect(() => {
    if (open) progress.value = withTiming(1, { duration: still ? 0 : 240, easing: Easing.out(Easing.cubic) });
    else progress.value = withTiming(0, { duration: still ? 0 : 170, easing: Easing.in(Easing.quad) }, (finished) => { if (finished) runOnJS(setShown)(false); });
  }, [open, progress, still]);
  useEffect(() => {
    if (!open) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => { onClose(); return true; });
    return () => back.remove();
  }, [open, onClose]);

  const scrim = useAnimatedStyle(() => ({ opacity: progress.value }));
  const panel = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * 420 }], opacity: Math.min(1, progress.value * 2), paddingBottom: interpolate(keyboard.progress.value, [0, 1], [rest, 0]),
  }));
  if (!shown) return null;
  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal importantForAccessibility="yes">
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }, scrim]}>
        <Pressable accessibilityLabel={t("close")} accessibilityRole="button" style={{ flex: 1 }} onPress={onClose} />
      </Animated.View>
      <KeyboardAvoidingView behavior="padding" pointerEvents="box-none" style={{ flex: 1, justifyContent: "flex-end" }}>
        <Animated.View style={[{
          width: "100%", maxWidth: 560, alignSelf: "center", maxHeight: (height - insets.top) * 0.86, ...(tall ? { height: (height - insets.top) * 0.72, flexShrink: 1 } : {}),
          backgroundColor: c.plate, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, overflow: "hidden",
        }, panel]}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: space.l, paddingRight: space.xs, paddingTop: space.s }}>
            <Text accessibilityRole="header" numberOfLines={1} style={[type.lead, { color: c.ink, flex: 1 }]}>{title}</Text>
            <IconButton name="close" label={t("close")} onPress={onClose} />
          </View>
          {children}
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}
