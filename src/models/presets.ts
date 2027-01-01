import { translate, type CopyKey, type ResolvedLocale } from "@/i18n/format";

import type { Protocol } from "./types";

export type Preset = { id: string; nameKey: CopyKey; protocol: Protocol; baseUrl: string };

/** Addresses follow PI-Desktop's provider presets; Gemini uses its OpenAI-compatible form. */
export const PRESETS: readonly Preset[] = [
  { id: "openai", nameKey: "preset_openai", protocol: "openai", baseUrl: "https://api.openai.com/v1" },
  { id: "anthropic", nameKey: "preset_anthropic", protocol: "anthropic", baseUrl: "https://api.anthropic.com" },
  { id: "google", nameKey: "preset_google", protocol: "openai", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai" },
  { id: "deepseek", nameKey: "preset_deepseek", protocol: "openai", baseUrl: "https://api.deepseek.com/v1" },
  { id: "alibaba", nameKey: "preset_alibaba", protocol: "openai", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
  { id: "moonshot", nameKey: "preset_moonshot", protocol: "openai", baseUrl: "https://api.moonshot.cn/v1" },
  { id: "zhipu", nameKey: "preset_zhipu", protocol: "openai", baseUrl: "https://open.bigmodel.cn/api/paas/v4" },
  { id: "siliconflow", nameKey: "preset_siliconflow", protocol: "openai", baseUrl: "https://api.siliconflow.cn/v1" },
  { id: "volcengine", nameKey: "preset_volcengine", protocol: "openai", baseUrl: "https://ark.cn-beijing.volces.com/api/v3" },
  { id: "openrouter", nameKey: "preset_openrouter", protocol: "openai", baseUrl: "https://openrouter.ai/api/v1" },
  { id: "xai", nameKey: "preset_xai", protocol: "openai", baseUrl: "https://api.x.ai/v1" },
];

export const presetLabel = (preset: Preset, locale: ResolvedLocale): string =>
  translate(locale, preset.nameKey);
