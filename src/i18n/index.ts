import { getLocales } from "expo-localization";

import { createStore } from "@/lib/store";
import { readJson, writeJson } from "@/lib/storage";
import { useStore } from "@/lib/use-store";

import {
  LANGUAGES,
  hasCopyKey,
  joinBy,
  resolveLocale,
  translate,
  type CopyKey,
  type Language,
  type ResolvedLocale,
} from "./format";

export { LANGUAGES, type CopyKey, type Language, type ResolvedLocale };

const KEY = "language";
const readLanguage = (): Language => {
  const saved = readJson<string>(KEY, "system");
  return (LANGUAGES as readonly string[]).includes(saved) ? (saved as Language) : "system";
};
const systemCode = (): string | null => getLocales()[0]?.languageCode ?? null;

export const language = createStore<Language>(readLanguage());
export const resolvedLocale = createStore<ResolvedLocale>(resolveLocale(language.get(), systemCode()));

/** Active resolved locale (`"zh-CN"` or `"en"`). Kept in sync with `resolvedLocale`. */
export let locale: ResolvedLocale = resolvedLocale.get();

function applyLocale(next: ResolvedLocale): void {
  locale = next;
  if (resolvedLocale.get() !== next) resolvedLocale.set(next);
}

export function currentLocale(): ResolvedLocale {
  return resolvedLocale.get();
}

export function useLocale(): ResolvedLocale {
  return useStore(resolvedLocale);
}

export function chooseLanguage(next: Language): void {
  writeJson(KEY, next);
  language.set(next);
  applyLocale(resolveLocale(next, systemCode()));
}

export function syncSystemLocale(languageCode?: string | null): void {
  const code = languageCode === undefined ? systemCode() : languageCode;
  applyLocale(resolveLocale(language.get(), code));
}

export const t = (key: CopyKey, values: Record<string, string | number> = {}): string =>
  translate(resolvedLocale.get(), key, values);

export const has = hasCopyKey;

export const joinLabel = (...parts: ReadonlyArray<string | false | null | undefined>): string =>
  joinBy(resolvedLocale.get(), "labelSep", parts);

export const joinList = (...parts: ReadonlyArray<string | false | null | undefined>): string =>
  joinBy(resolvedLocale.get(), "listSep", parts);

/** Language switches reactively without requiring a process reload. */
export const isOutdated = (): boolean => false;

/** What went wrong, for an error code of a computer or a model service. */
export const errorText = (code: string): string => {
  if (["HOST_DISCONNECTED", "REMOTE_CONNECTION_FAILED", "TIMEOUT", "AGENT_UNAVAILABLE"].includes(code)) return t("err_offline");
  const key = `err_${code}`;
  return t(has(key) ? key : "err_FAILED");
};
