import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { t } from "@/i18n";
import { space, type, useTheme } from "@/theme";

import { IconButton } from "./controls";

/** Text and lists stay readable on a tablet. */
export const COLUMN = 720;

export function Screen({ children, header }: { children: ReactNode; header?: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.plate, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
      <View style={{ flex: 1, width: "100%", maxWidth: COLUMN, alignSelf: "center" }}>
        {header}
        {children}
      </View>
    </View>
  );
}

/** `line` sets the bar apart from content that scrolls beneath it. */
export function Header({ title, note, right, close, line }: { title: string; note?: string | null; right?: ReactNode; close?: boolean; line?: boolean }) {
  const { c } = useTheme();
  const router = useRouter();
  const leave = () => (router.canGoBack() ? router.back() : router.replace("/"));
  return (
    <View style={{ minHeight: 52, flexDirection: "row", alignItems: "center", paddingHorizontal: space.xs, gap: space.xs, borderBottomWidth: line ? 0.5 : 0, borderBottomColor: c.line }}>
      <IconButton name={close ? "close" : "back"} label={t(close ? "close" : "back")} size={close ? 22 : 26} onPress={leave} />
      <View style={{ flex: 1, paddingVertical: space.xs }}>
        <Text accessibilityRole="header" numberOfLines={1} style={[type.lead, { color: c.ink }]}>{title}</Text>
        {note ? <Text numberOfLines={1} style={[type.note, { color: c.ink3 }]}>{note}</Text> : null}
      </View>
      {right}
    </View>
  );
}
