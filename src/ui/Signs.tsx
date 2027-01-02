import Svg, { Circle, Path } from "react-native-svg";
import { View } from "react-native";

import { t } from "@/i18n";
import { useTheme } from "@/theme";

import { AiuoLoader, AiuoLoadingStage } from "./AiuoLoader";

export { AiuoLoader, AiuoLoadingStage };

/**
 * Live running indicator used in conversation rows, subagents, and background tasks:
 * displays the signature AIUO 2x2 kinetic gradient monogram.
 */
export function Running({ size = 14, color }: { size?: number; color?: string }) {
  return (
    <AiuoLoader
      size={Math.max(13, size)}
      tone={color ? "brand" : "brand"}
      label={t("running")}
    />
  );
}

/**
 * Live turn activity indicator used beside in-progress turn summaries and active steps:
 * displays the signature AIUO 2x2 kinetic gradient monogram.
 */
export function ActivityDots({ size = 14, color }: { size?: number; color?: string }) {
  return (
    <AiuoLoader
      size={Math.max(13, size)}
      tone="brand"
      color={color}
      label={t("running")}
    />
  );
}

/** The mark's "i" stands where the user is needed. */
export function Needed({ size = 16, color }: { size?: number; color?: string }) {
  const { c } = useTheme();
  const ink = color ?? c.signal;
  return (
    <View accessible accessibilityLabel={t("waiting")}>
      <Svg width={(size * 176) / 366} height={size} viewBox="405 392 176 366">
        <Path fill={ink} d="M470 541L546 541L521 700C516 730 495 751 466 751L427 751C419 751 414 745 415 737L447 560C449 549 458 541 470 541Z" />
        <Circle fill={ink} cx={518} cy={452} r={53} />
      </Svg>
    </View>
  );
}
