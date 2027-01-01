import { getLocales } from "expo-localization";

import { en } from "./en";
import { zh, type Copy } from "./zh";

export type CopyKey = keyof Copy;
const speaksChinese = () => getLocales()[0]?.languageCode === "zh";
const chinese = speaksChinese();
export const locale = chinese ? "zh-CN" : "en";
const copy: Copy = chinese ? zh : en;

/** Read once: iOS ends an app when its language changes, and Android is told to start over (`app/_layout.tsx`). */
export const t = (key: CopyKey, values: Record<string, string | number> = {}): string =>
  copy[key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));

/** Whether the phone speaks another language by now than this app. */
export const isOutdated = (): boolean => speaksChinese() !== chinese;

export const has = (key: string): key is CopyKey => Object.hasOwn(copy, key);
/** What went wrong, for an error code of a computer or a model service. */
export const errorText = (code: string): string => {
  if (["HOST_DISCONNECTED", "REMOTE_CONNECTION_FAILED", "TIMEOUT", "AGENT_UNAVAILABLE"].includes(code)) return t("err_offline");
  const key = `err_${code}`;
  return t(has(key) ? key : "err_FAILED");
};
