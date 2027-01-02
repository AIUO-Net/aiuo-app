import { useNavigation } from "expo-router";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { BackHandler, Keyboard, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { KeyboardAvoidingView, useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { Easing, interpolate, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { t } from "@/i18n";
import { space, type, useTheme } from "@/theme";

import { Button, HAIR, IconButton } from "./controls";
import { feel } from "./feel";
import { GlassPanel } from "./Glass";
import { SHEET_SPRING } from "./motion";

const EDGE = space.s;
/** How far down a pull has to go before letting go closes the sheet. */
const LET_GO = 90;
/** The most a sheet gives when pulled the wrong way. */
const STRETCH = 28;

/**
 * Choices and short forms over the current screen: a panel of glass that hangs
 * free of the edges and is pulled down to leave. It is part of the screen, not
 * a window of its own, so it follows the keyboard like everything else.
 */
export function Sheet({ open, title, note, onClose, onBack, centered, docked, minHeight, children, tall, keepKeyboard }: {
  open: boolean;
  title: string;
  note?: string | null;
  onClose(): void;
  onBack?: (() => void) | undefined;
  centered?: boolean;
  /** Flush edge-to-edge bottom drawer with rounded top corners only (Antigravity-style). */
  docked?: boolean;
  minHeight?: number;
  children: ReactNode;
  tall?: boolean;
  keepKeyboard?: boolean;
}) {
  const { c, dark } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { height } = useWindowDimensions();
  const still = useReducedMotion();
  const [shown, setShown] = useState(open);
  const away = useSharedValue(1);
  const pulled = useSharedValue(0);
  const pullOrigin = useSharedValue(0);
  const armed = useSharedValue(false);
  const size = useSharedValue(height * 0.6);
  const keyboard = useReanimatedKeyboardAnimation();
  // Rounder where the screen itself is round.
  const corner = docked ? 32 : insets.bottom ? 36 : 28;
  const room = height - insets.top - (docked ? 0 : EDGE * 2);
  // Three buttons at the bottom of Android need their own room; a gesture bar or home indicator can lie over the glass.
  const lift = Platform.OS === "android" && insets.bottom > 32 ? insets.bottom : 0;
  if (open && !shown) setShown(true);

  useEffect(() => {
    if (open) {
      pulled.value = 0;
      away.value = still ? 0 : withSpring(0, SHEET_SPRING);
    } else {
      away.value = withTiming(1, { duration: still ? 0 : 190, easing: Easing.in(Easing.cubic) }, (finished) => { if (finished) runOnJS(setShown)(false); });
    }
  }, [away, open, pulled, still]);
  // The field behind it no longer needs the keyboard, unless this sheet opens one of its own.
  useLayoutEffect(() => { if (open && !keepKeyboard) Keyboard.dismiss(); }, [keepKeyboard, open]);
  useEffect(() => {
    if (!open) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (onBack) onBack();
      else onClose();
      return true;
    });
    return () => back.remove();
  }, [open, onBack, onClose]);
  // Swiping back on iOS would take the whole screen along.
  useEffect(() => {
    if (!open) return;
    navigation.setOptions({ gestureEnabled: false });
    return () => navigation.setOptions({ gestureEnabled: true });
  }, [navigation, open]);
  const pull = usePanGesture({
    activeOffsetY: 8,
    failOffsetY: -10,
    failOffsetX: [-12, 12],
    onActivate: ({ translationY }) => { "worklet"; pullOrigin.value = translationY; armed.value = false; },
    onUpdate: ({ translationY }) => {
      "worklet";
      const delta = translationY - pullOrigin.value;
      // Upwards it gives a little and resists more the further it goes, as glass on a spring would.
      pulled.value = delta >= 0 ? delta : -STRETCH * (1 - 1 / ((-delta * 0.55) / STRETCH + 1));
      const over = delta > LET_GO;
      if (over !== armed.value) {
        armed.value = over;
        if (over) runOnJS(feel.edge)();
      }
    },
    onDeactivate: ({ translationY, velocityY }) => {
      "worklet";
      const delta = translationY - pullOrigin.value;
      if (delta > LET_GO || velocityY > 800) runOnJS(onClose)();
      else pulled.value = withSpring(0, SHEET_SPRING);
    },
  });

  const scrim = useAnimatedStyle(() => {
    const dragFade = size.value > 0 ? Math.max(0.15, 1 - (pulled.value / size.value) * 0.85) : 1;
    return { opacity: (1 - away.value) * dragFade };
  });
  const panel = useAnimatedStyle(() => ({ transform: [{ translateY: pulled.value + away.value * size.value }] }));
  const hang = useAnimatedStyle(() => ({ paddingBottom: docked ? interpolate(keyboard.progress.value, [0, 1], [lift, 0]) : EDGE + interpolate(keyboard.progress.value, [0, 1], [lift, 0]) }));
  const rest = useAnimatedStyle(() => ({
    height: interpolate(
      keyboard.progress.value,
      [0, 1],
      [
        docked
          ? (lift ? space.l : Math.max(insets.bottom, space.l))
          : (lift ? space.m : Math.max(insets.bottom - EDGE, space.m)),
        space.s,
      ],
    ),
  }));
  const circleBorder = dark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.08)";
  const circleSurface = dark ? c.fill : c.surface;
  const header = (
    <GestureDetector gesture={pull}>
      <View style={{ paddingHorizontal: centered ? space.xl : undefined, paddingLeft: centered ? space.xl : space.xl, paddingRight: centered ? space.xl : space.m, paddingBottom: centered ? space.m : space.xs }}>
        <View style={{ width: 36, height: docked ? 4 : 5, borderRadius: 3, backgroundColor: c.ink3, opacity: docked ? 0.24 : 0.45, alignSelf: "center", marginTop: docked ? 10 : 7 }} />
        {centered ? (
          <View style={{ flexDirection: "row", alignItems: "center", minHeight: 52, gap: space.s, paddingTop: 6 }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, borderWidth: HAIR, borderColor: circleBorder, backgroundColor: circleSurface, alignItems: "center", justifyContent: "center", boxShadow: dark ? undefined : "0 1px 4px rgba(0,0,0,0.05)" }}>
              {onBack ? (
                <IconButton name="back" label={t("back")} size={17} box={40} onPress={onBack} />
              ) : (
                <IconButton name="close" label={t("close")} size={16} box={40} onPress={onClose} />
              )}
            </View>
            <View style={{ flex: 1, alignItems: "center", gap: 2 }}>
              <Text accessibilityRole="header" numberOfLines={1} style={[type.lead, { color: c.ink, textAlign: "center", letterSpacing: -0.3 }]}>{title}</Text>
              {note ? <Text numberOfLines={1} style={[type.caption, { color: c.ink3, textAlign: "center", fontWeight: "400" }]}>{note}</Text> : null}
            </View>
            {onBack ? (
              <View style={{ width: 40, height: 40, borderRadius: 20, borderWidth: HAIR, borderColor: circleBorder, backgroundColor: circleSurface, alignItems: "center", justifyContent: "center", boxShadow: dark ? undefined : "0 1px 4px rgba(0,0,0,0.05)" }}>
                <IconButton name="close" label={t("close")} size={16} box={40} onPress={onClose} />
              </View>
            ) : (
              <View style={{ width: 40, height: 40 }} />
            )}
          </View>
        ) : (
          <View style={{ flexDirection: "row", alignItems: "center", minHeight: 48, gap: space.s }}>
            <View style={{ flex: 1, gap: 1 }}>
              <Text accessibilityRole="header" numberOfLines={2} style={[type.lead, { color: c.ink }]}>{title}</Text>
              {note ? <Text numberOfLines={1} style={[type.note, { color: c.ink2 }]}>{note}</Text> : null}
            </View>
            <IconButton name="close" label={t("close")} size={20} onPress={onClose} />
          </View>
        )}
      </View>
    </GestureDetector>
  );
  if (!shown) return null;
  return (
    <View pointerEvents={open ? "auto" : "none"} style={[StyleSheet.absoluteFill, { zIndex: open ? 3 : 2 }]} accessibilityViewIsModal importantForAccessibility="yes" onAccessibilityEscape={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }, scrim]}>
        <Pressable accessibilityLabel={t("close")} accessibilityRole="button" style={{ flex: 1 }} onPress={onClose} />
      </Animated.View>
      <KeyboardAvoidingView behavior="padding" pointerEvents="box-none" style={{ flex: 1, justifyContent: "flex-end", paddingTop: insets.top }}>
        <Animated.View
          onLayout={({ nativeEvent }) => { size.value = nativeEvent.layout.height; }}
          style={[
            {
              width: "100%",
              maxWidth: docked ? 560 : 520,
              alignSelf: "center",
              padding: docked ? 0 : EDGE,
              flexShrink: 1,
            },
            hang,
            panel,
          ]}
        >
          {docked ? (
            <View
              style={{
                borderTopLeftRadius: corner,
                borderTopRightRadius: corner,
                borderCurve: "continuous",
                backgroundColor: c.surface,
                borderTopWidth: dark ? HAIR : 0,
                borderColor: dark ? "rgba(255,255,255,0.10)" : "transparent",
                boxShadow: dark ? "0 -10px 36px rgba(0,0,0,0.55)" : "0 -8px 32px rgba(0,0,0,0.12)",
                maxHeight: room * 0.88,
                ...(minHeight ? { minHeight: Math.min(minHeight, room * 0.84) } : {}),
                ...(tall ? { height: room * 0.74 } : {}),
                flexShrink: 1,
                overflow: "hidden",
              }}
            >
              {header}
              {children}
              <Animated.View style={rest} />
            </View>
          ) : (
            <GlassPanel dense radius={corner} style={{ flexShrink: 1 }} contentStyle={{ maxHeight: room * 0.86, flexShrink: 1, ...(tall ? { height: room * 0.72 } : {}) }}>
              {header}
              {children}
              <Animated.View style={rest} />
            </GlassPanel>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}

/** A last look before something is gone. */
export function Confirm({ open, title, text, action, onClose, onConfirm }: { open: boolean; title: string; text: string; action: string; onClose(): void; onConfirm(): void }) {
  const { c } = useTheme();
  return (
    <Sheet open={open} docked centered title={title} onClose={onClose}>
      <View style={{ paddingHorizontal: space.xl, paddingTop: space.xs, gap: space.xl }}>
        <Text style={[type.callout, { color: c.ink2, fontSize: 15, lineHeight: 22, textAlign: "center" }]}>{text}</Text>
        <View style={{ flexDirection: "row", gap: space.s + 2 }}>
          <Button compact label={t("cancel")} onPress={onClose} style={{ flex: 1 }} />
          <Button compact kind="danger" label={action} onPress={() => { feel.warn(); onClose(); onConfirm(); }} style={{ flex: 1.4 }} />
        </View>
      </View>
    </Sheet>
  );
}
