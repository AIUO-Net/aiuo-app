import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type ViewStyle } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import Animated, { FadeInUp, useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { joinLabel, t } from "@/i18n";
import { TAP, space, type, useTheme } from "@/theme";

import { GlassButton } from "./controls";
import { TopVeil } from "./Glass";
import { Icon } from "./Icon";
import { CRISP_EASE, DURATION } from "./motion";

/** Text and lists stay readable on a tablet; the page around them still scrolls. */
export const column: ViewStyle = { width: "100%", maxWidth: 720, alignSelf: "center" };
/** Glass stands closer to the edge of the screen than the text it floats over. */
export const GUTTER = space.m;
const BAR = TAP + space.m;

/** Room for the conversation list beside what is open. A phone on its side is wide but too low for that. */
export function useWide(): boolean {
  const { width, height } = useWindowDimensions();
  return width >= 900 && height >= 600;
}

/** A phone on its side. Above its keyboard there is room for one line, so nothing may need more to be typed into. */
export const useLow = (): boolean => useWindowDimensions().height < 480;

/** Where content begins below the floating bar. */
export const useBarInset = (): number => useSafeAreaInsets().top + BAR;

/** What a notch takes at the sides of a phone on its side. Two pages beside each other (`aside` is the left one) share them. */
export function useSides(aside = false): { left: number; right: number } {
  const { left, right } = useSafeAreaInsets();
  const wide = useWide();
  return { left: wide && !aside ? 0 : left, right: aside ? 0 : right };
}

/** Space under what floats at the bottom. It may dip beside the home indicator of an iPhone, never under the buttons of Android. */
export function useRest(): number {
  const { bottom } = useSafeAreaInsets();
  if (!bottom) return GUTTER;
  return Platform.OS === "android" ? bottom + space.xs : bottom - space.s;
}

/** For lists and pages that scroll beneath their bars. Only iOS can keep the scroll bar between them; elsewhere there is none. */
export const underBars = (top: number, bottom: number) => ({
  contentInsetAdjustmentBehavior: "never", automaticallyAdjustsScrollIndicatorInsets: false, scrollIndicatorInsets: { top, bottom }, showsVerticalScrollIndicator: Platform.OS === "ios",
} as const);

/** Back to where the user came from, or to the list when a link opened this page. */
export function useLeave(): () => void {
  const router = useRouter();
  return useCallback(() => (router.canGoBack() ? router.back() : router.replace("/")), [router]);
}

export function Screen({ children, bar }: { children: ReactNode; bar?: ReactNode }) {
  const { c } = useTheme();
  const { left, right } = useSides();
  return (
    <View style={{ flex: 1, backgroundColor: c.plate, paddingLeft: left, paddingRight: right }}>
      {bar}
      {children}
    </View>
  );
}

/**
 * A page down to the keyboard. The inner view is what gets shorter: `Foot` hangs
 * from its lower edge, and an absolute child would ignore the outer padding.
 */
export function Body({ children }: { children: ReactNode }) {
  return <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}><View style={{ flex: 1 }}>{children}</View></KeyboardAvoidingView>;
}

/** The same edge for a `Foot` over a form that scrolls clear of the keyboard by itself. Where that leaves no room for both, the field comes first. */
export function OverForm({ children }: { children: ReactNode }) {
  if (useLow()) return <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>{children}</View>;
  return <KeyboardAvoidingView behavior="padding" pointerEvents="box-none" style={StyleSheet.absoluteFill}><View pointerEvents="box-none" style={{ flex: 1 }}>{children}</View></KeyboardAvoidingView>;
}

/** Holds what floats at the top over a progressive translucent frost veil so scrolled content breathes softly beneath it. */
export function TopEdge({ children, words = false, aside = false }: { children: ReactNode; words?: boolean; aside?: boolean }) {
  const inset = useBarInset();
  const safeTop = Math.max(0, inset - BAR);
  const { left, right } = useSides(aside);
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 1, height: inset, paddingTop: safeTop }}>
      <TopVeil safeTop={safeTop} barHeight={BAR} feather={words ? 38 : 42} words={words} />
      <View pointerEvents="box-none" style={{ height: BAR, flexDirection: "row", alignItems: "center", marginLeft: left, marginRight: right }}>{children}</View>
    </View>
  );
}

export function Bar({ title, note, right, close, leave, onTitlePress, titleChevron, titleAlert }: {
  title: string; note?: string | null; right?: ReactNode; close?: boolean; /** `null` where there is nothing to go back to. */ leave?: (() => void) | null;
  onTitlePress?: (() => void) | undefined; titleChevron?: boolean; titleAlert?: boolean;
}) {
  const { c } = useTheme();
  const usual = useLeave();
  const back = leave === undefined ? usual : leave;
  const still = useReducedMotion();
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; }, []);
  const retitle = still || !mounted.current ? undefined : FadeInUp.duration(DURATION.base).easing(CRISP_EASE).withInitialValues({ opacity: 0, transform: [{ translateY: 4 }] });
  const heading = (
    <Animated.View key={`${title}\u0000${note ?? ""}`} entering={retitle} style={{ gap: 1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Text accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.4} style={[type.lead, { color: c.ink, flexShrink: 1, letterSpacing: -0.25 }]}>{title}</Text>
        {titleChevron ? <Icon name="down" size={14} color={c.ink3} /> : null}
        {titleAlert ? <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: c.signal, marginLeft: 1 }} /> : null}
      </View>
      {note ? <Text numberOfLines={1} maxFontSizeMultiplier={1.4} style={[type.caption, { color: c.ink3, fontWeight: "400" }]}>{note}</Text> : null}
    </Animated.View>
  );
  return (
    <TopEdge words>
      <View pointerEvents="box-none" style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: space.m, paddingLeft: back ? GUTTER : space.xl, paddingRight: GUTTER }}>
        {back ? <GlassButton name={close ? "close" : "back"} label={t(close ? "close" : "back")} onPress={back} /> : null}
        {onTitlePress ? (
          <Pressable accessibilityRole="button" accessibilityLabel={joinLabel(title, note)} onPress={onTitlePress} style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.65 : 1 })}>
            {heading}
          </Pressable>
        ) : <View style={{ flex: 1 }}>{heading}</View>}
        {right}
      </View>
    </TopEdge>
  );
}
