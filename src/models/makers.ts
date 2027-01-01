import { PRESETS } from "./presets";

/** Services with a mark of their own; the ids of `presets.ts`. */
export type ServiceId = "openai" | "anthropic" | "google" | "deepseek" | "alibaba" | "moonshot" | "zhipu" | "siliconflow" | "volcengine" | "openrouter" | "xai";

const FAMILIES: ReadonlyArray<readonly [RegExp, ServiceId]> = [
  [/^(chat)?gpt|^o\d|^codex|^whisper|^dall-e|^text-embedding|^tts/, "openai"], [/^claude/, "anthropic"], [/^(gemini|gemma)/, "google"], [/^deepseek/, "deepseek"],
  [/^(qwen|qwq|qvq)/, "alibaba"], [/^(kimi|moonshot)/, "moonshot"], [/^(chat)?glm/, "zhipu"], [/^doubao/, "volcengine"], [/^grok/, "xai"],
];

/** Who makes a model. Services resell each other's under ids such as `openai/gpt-5`, so the last part decides. */
export function makerOf(modelId: string): ServiceId | null {
  const name = modelId.toLowerCase().split("/").at(-1)!;
  return FAMILIES.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}

/** Which known service answers at an address. */
export const serviceAt = (baseUrl: string): ServiceId | null => (PRESETS.find((preset) => preset.baseUrl === baseUrl)?.id as ServiceId | undefined) ?? null;
