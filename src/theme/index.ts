import { useColorScheme } from "react-native";

import { palettes, type Palette } from "./tokens";

export * from "./tokens";

/** The app's appearance setting is applied to the system scheme, so this one hook follows both. */
export function useTheme(): { c: Palette; dark: boolean } {
  const dark = useColorScheme() === "dark";
  return { c: palettes[dark ? "dark" : "light"], dark };
}
