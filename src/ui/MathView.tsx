import { memo, useMemo } from "react";
import { ScrollView, Text, View } from "react-native";
import { SvgXml } from "react-native-svg";

import { colorizeMathSvg, renderTexToSvg } from "@/lib/math";
import { mono, radius, space, useTheme } from "@/theme";

const EX_PX_DISPLAY = 9.2;
const EX_PX_INLINE = 8.0;

/** Block math (`$$...$$` / `\[...\]`), horizontally scrollable when wider than the phone. */
export const MathBlock = memo(function MathBlock({ tex }: { tex: string }) {
  const { c } = useTheme();
  const rendered = useMemo(() => renderTexToSvg(tex, true), [tex]);
  const xml = useMemo(() => (rendered ? colorizeMathSvg(rendered.svg, c.ink) : null), [c.ink, rendered]);

  if (!rendered || !xml) {
    return (
      <View style={{ backgroundColor: c.fill, borderRadius: radius.m, paddingHorizontal: space.m, paddingVertical: space.s }}>
        <Text selectable style={{ fontFamily: mono, fontSize: 13, lineHeight: 20, color: c.ink }}>{tex}</Text>
      </View>
    );
  }

  const width = Math.max(16, Math.ceil(rendered.widthEx * EX_PX_DISPLAY));
  const height = Math.max(18, Math.ceil(rendered.heightEx * EX_PX_DISPLAY));

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ flexGrow: 1, justifyContent: "center", alignItems: "center", paddingVertical: space.s, paddingHorizontal: space.xs }}
    >
      <SvgXml xml={xml} width={width} height={height} />
    </ScrollView>
  );
});

/** Inline math (`$...$` / `\(...\)`) rendered as crisp vector SVG. */
export const MathInline = memo(function MathInline({ tex, color }: { tex: string; color?: string }) {
  const { c } = useTheme();
  const ink = color ?? c.ink;
  const rendered = useMemo(() => renderTexToSvg(tex, false), [tex]);
  const xml = useMemo(() => (rendered ? colorizeMathSvg(rendered.svg, ink) : null), [ink, rendered]);

  if (!rendered || !xml) {
    return <Text style={{ fontFamily: mono, fontSize: 14, color: ink }}>{tex}</Text>;
  }

  const width = Math.max(10, Math.ceil(rendered.widthEx * EX_PX_INLINE));
  const height = Math.max(14, Math.ceil(rendered.heightEx * EX_PX_INLINE));
  const shift = Math.round(rendered.verticalAlignEx * EX_PX_INLINE * 0.5);

  return (
    <View style={{ paddingHorizontal: 2, transform: [{ translateY: -shift }] }}>
      <SvgXml xml={xml} width={width} height={height} />
    </View>
  );
});
