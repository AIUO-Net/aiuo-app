import Svg, { Circle, Path } from "react-native-svg";

/** The PI-Desktop mark, traced from its icon. */
export function Mark({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="253 250 505 505" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path fill={color} d="M270 751C261 751 256 745 257 737L313 385C325 310 385 254 460 254L556 254C665 254 754 343 754 452C754 562 665 651 556 651L567 583C569 570 577 559 590 553C627 537 652 497 652 452C652 397 607 352 552 352L470 352C442 352 420 371 415 400L361 737C359 746 354 751 345 751Z" />
      <Path fill={color} d="M470 541L546 541L521 700C516 730 495 751 466 751L427 751C419 751 414 745 415 737L447 560C449 549 458 541 470 541Z" />
      <Circle fill={color} cx={518} cy={452} r={53} />
    </Svg>
  );
}
