import type { Protocol } from "./types";

export type Preset = { id: string; name: string; protocol: Protocol; baseUrl: string };

/** Addresses follow PI-Desktop's provider presets; Gemini uses its OpenAI-compatible form. */
export const PRESETS: readonly Preset[] = [
  { id: "openai", name: "OpenAI", protocol: "openai", baseUrl: "https://api.openai.com/v1" },
  { id: "anthropic", name: "Anthropic", protocol: "anthropic", baseUrl: "https://api.anthropic.com" },
  { id: "google", name: "Google Gemini", protocol: "openai", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai" },
  { id: "deepseek", name: "DeepSeek", protocol: "openai", baseUrl: "https://api.deepseek.com/v1" },
  { id: "alibaba", name: "阿里云百炼", protocol: "openai", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
  { id: "moonshot", name: "Moonshot", protocol: "openai", baseUrl: "https://api.moonshot.cn/v1" },
  { id: "zhipu", name: "智谱", protocol: "openai", baseUrl: "https://open.bigmodel.cn/api/paas/v4" },
  { id: "siliconflow", name: "硅基流动", protocol: "openai", baseUrl: "https://api.siliconflow.cn/v1" },
  { id: "volcengine", name: "火山方舟", protocol: "openai", baseUrl: "https://ark.cn-beijing.volces.com/api/v3" },
  { id: "openrouter", name: "OpenRouter", protocol: "openai", baseUrl: "https://openrouter.ai/api/v1" },
  { id: "xai", name: "xAI", protocol: "openai", baseUrl: "https://api.x.ai/v1" },
];
