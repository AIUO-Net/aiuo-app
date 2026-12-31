import Svg, { Path } from "react-native-svg";

import { ICONS, type IconName } from "./icon-data";

export type { IconName };
/** Always decorative: the control around it carries the name. */
export function Icon({ name, size = 22, color, weight = 1.75 }: { name: IconName; size?: number; color: string; weight?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={ICONS[name]} stroke={color} strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}
