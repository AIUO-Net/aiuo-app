import Svg, { Circle, Path, Rect } from "react-native-svg";

/** The AIUO 2x2 geometric vowel mark (a i / u o). */
export function Mark({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 556 556" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path fill={color} fillRule="evenodd" d="M192 0H250V250H192V230.53A125 125 0 1 1 192 19.47ZM125 58A67 67 0 1 0 125 192A67 67 0 1 0 125 58Z" />
      <Circle fill={color} cx={431} cy={36.5} r={36.5} />
      <Rect fill={color} x={402} y={106} width={58} height={144} />
      <Path fill={color} d="M3 308H61V434A64 64 0 0 0 189 434V308H247V434A122 122 0 0 1 3 434Z" />
      <Path fill={color} fillRule="evenodd" d="M431 306A125 125 0 1 0 431 556A125 125 0 1 0 431 306ZM431 364A67 67 0 1 0 431 498A67 67 0 1 0 431 364Z" />
    </Svg>
  );
}
