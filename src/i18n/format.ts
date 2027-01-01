import { en } from "./en";
import { zh, type Copy } from "./zh";

export const LANGUAGES = ["system", "zh-CN", "en"] as const;
export type Language = (typeof LANGUAGES)[number];
export type ResolvedLocale = "zh-CN" | "en";
export type CopyKey = keyof Copy;

export const CATALOGS: Readonly<Record<ResolvedLocale, Copy>> = {
  "zh-CN": zh,
  en,
};

export function resolveLocale(choice: Language, systemLanguageCode?: string | null): ResolvedLocale {
  if (choice === "zh-CN" || choice === "en") return choice;
  return systemLanguageCode?.toLowerCase().startsWith("zh") ? "zh-CN" : "en";
}

export function translate(
  locale: ResolvedLocale,
  key: CopyKey,
  values: Record<string, string | number> = {},
): string {
  return CATALOGS[locale][key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));
}

export function hasCopyKey(key: string): key is CopyKey {
  return Object.hasOwn(zh, key);
}

export function joinBy(
  locale: ResolvedLocale,
  sepKey: "labelSep" | "listSep",
  parts: ReadonlyArray<string | false | null | undefined>,
): string {
  return parts.filter((part): part is string => Boolean(part)).join(CATALOGS[locale][sepKey]);
}
