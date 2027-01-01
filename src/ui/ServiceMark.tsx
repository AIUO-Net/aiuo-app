import Svg, { Path } from "react-native-svg";

import type { ServiceId } from "@/models/makers";

import { Icon, type IconName } from "./Icon";
import { SERVICE_MARKS } from "./service-data";

/** The mark people know a model service by, or a plain icon for one of their own. Decorative like every icon: the name stands beside it. */
export function ServiceMark({ id, size = 22, color, fallback = "key" }: { id: ServiceId | null; size?: number; color: string; fallback?: IconName }) {
  if (!id) return <Icon name={fallback} size={size} color={color} />;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {SERVICE_MARKS[id].map((path, index) => <Path key={index} d={path.d} fill={color} fillRule="evenodd" fillOpacity={"o" in path ? path.o : 1} />)}
    </Svg>
  );
}
