import type { ReactNode } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import Svg, { Path } from "react-native-svg";

import { t } from "@/i18n";
import { useTheme } from "@/theme";

import { HAIR } from "./controls";
import { Mark } from "./Mark";

const GRID = 25;
/** The three corner squares every code has, around cells that only look like one. */
const CODE = (() => {
  const cells: string[] = [];
  const corner = (x: number, y: number) => x < 8 && y < 8 || x > GRID - 9 && y < 8 || x < 8 && y > GRID - 9;
  const middle = (x: number, y: number) => Math.abs(x - 12) < 5 && Math.abs(y - 12) < 5;
  for (let y = 0; y < GRID; y += 1) for (let x = 0; x < GRID; x += 1) if (!corner(x, y) && !middle(x, y) && (x * 7 + y * 13 + x * y * 3) % 5 < 2) cells.push(`M${x} ${y}h1v1h-1z`);
  for (const [x, y] of [[0, 0], [GRID - 7, 0], [0, GRID - 7]] as const) cells.push(`M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z`);
  return cells.join("");
})();

/** Where PI-Desktop shows the pairing code, as it looks there, with the three places to press in order. */
export function Guide() {
  const { c } = useTheme();
  const { width: screenWidth } = useWindowDimensions();
  const maxAvailable = Math.max(240, screenWidth - 40);
  const scale = Math.min(1, maxAvailable / 324);
  const bar = (width: number, tint = c.pressed) => <View style={{ width, height: 6, borderRadius: 3, backgroundColor: tint }} />;
  const word = (text: string, color = c.ink, weight: "500" | "700" = "500", size = 11) => <Text allowFontScaling={false} numberOfLines={1} style={{ fontSize: size, lineHeight: size + 4, fontWeight: weight, color, includeFontPadding: false }}>{text}</Text>;
  const step = (count: number, children: ReactNode) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
      {children}
      <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: c.signal, alignItems: "center", justifyContent: "center" }}><Text allowFontScaling={false} style={{ fontSize: 10, lineHeight: 13, fontWeight: "700", color: c.onInk, includeFontPadding: false }}>{count}</Text></View>
    </View>
  );
  const frame = { position: "absolute", borderRadius: 14, borderCurve: "continuous", borderWidth: HAIR, borderColor: c.line, boxShadow: c.float } as const;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={t("pairPath")}
      style={{ width: 324 * scale, height: 282 * scale, alignSelf: "center", alignItems: "center", justifyContent: "center" }}
    >
      <View style={{ width: 324, height: 282, transform: scale < 1 ? [{ scale }] : undefined }}>
      <View style={[frame, { left: 0, top: 0, width: 304, height: 204, flexDirection: "row", overflow: "hidden", backgroundColor: c.plate }]}>
        <View style={{ width: 88, backgroundColor: c.rail, padding: 9, gap: 10 }}>
          <View style={{ flexDirection: "row", gap: 4, paddingBottom: 6 }}>{[0, 1, 2].map((dot) => <View key={dot} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.pressed }} />)}</View>
          {bar(44)}{bar(56)}{bar(38)}
          <View style={{ height: 24, marginHorizontal: -4, paddingHorizontal: 6, borderRadius: 6, justifyContent: "center", backgroundColor: c.pressed }}>{step(1, word(t("guideSystem")))}</View>
          {bar(50)}{bar(34)}
        </View>
        <View style={{ flex: 1, padding: 14, gap: 9 }}>
          {word(t("guideLan"), c.ink, "700", 14)}
          <View style={{ height: 30, borderRadius: 8, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: c.fill }}>
            {bar(70)}
            <View style={{ width: 24, height: 14, borderRadius: 7, padding: 2, alignItems: "flex-end", backgroundColor: c.ink }}><View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.onInk }} /></View>
          </View>
          <View style={{ height: 36, borderRadius: 8, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: c.fill }}>
            {step(2, <View style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 7, backgroundColor: c.ink }}>{word(t("guideAdd"), c.onInk)}</View>)}
          </View>
        </View>
      </View>
      <View style={[frame, { right: 0, bottom: 0, width: 158, height: 166, alignItems: "center", justifyContent: "space-between", padding: 10, backgroundColor: c.surface }]}>
        <View style={{ alignSelf: "stretch", flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 8, borderRadius: 9, backgroundColor: c.fill, padding: 2 }}>
          {word(t("guideBrowser"), c.ink2)}
          <View style={{ paddingHorizontal: 6, paddingVertical: 4, borderRadius: 7, backgroundColor: c.plate }}>{step(3, word(t("guideApp")))}</View>
        </View>
        <View style={{ width: 112, height: 112, borderRadius: 8, padding: 8, backgroundColor: "#FFFFFF" }}>
          <Svg width={96} height={96} viewBox={`0 0 ${GRID} ${GRID}`}><Path d={CODE} fill="#17181A" fillRule="evenodd" /></Svg>
          <View style={{ position: "absolute", left: 45, top: 44 }}><Mark size={24} color="#17181A" /></View>
        </View>
      </View>
      </View>
    </View>
  );
}
