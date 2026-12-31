import { Appearance } from "react-native";

import { createStore } from "./store";
import { readJson, writeJson } from "./storage";

export const LOOKS = ["system", "light", "dark"] as const;
export type Look = (typeof LOOKS)[number];
const KEY = "appearance";

export const look = createStore<Look>(readJson<Look>(KEY, "system"));
const apply = (value: Look) => Appearance.setColorScheme(value === "system" ? "unspecified" : value);
export function startAppearance(): void {
  if (look.get() !== "system") apply(look.get());
}
export function chooseLook(value: Look): void {
  writeJson(KEY, value);
  look.set(value);
  apply(value);
}
