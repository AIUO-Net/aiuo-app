import type { StreamFetch } from "./service";
import type { Provider } from "./types";

export const MODELS_DEV_API_URL = "https://models.dev/api.json";
export const MODELS_DEV_TIMEOUT_MS = 30_000;
export const DEFAULT_CONTEXT_WINDOW = 128_000;
export const DEFAULT_MAX_OUTPUT_TOKENS = 8_192;

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
const THINKING_LEVELS: readonly ThinkingLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const DEFAULT_THINKING_LEVELS: readonly ThinkingLevel[] = ["low", "medium", "high"];
const MODEL_MODALITIES = new Set(["text", "image", "audio", "video", "pdf"]);

export type ModelMetadata = {
  id: string;
  displayName: string;
  providerKey: string;
  source: "models.dev" | "builtin" | "default";
  contextWindow: number;
  inputLimit?: number;
  maxOutputTokens: number;
  reasoning: boolean;
  thinkingLevels: readonly ThinkingLevel[];
  toolCall: boolean;
  modalities: { input: string[]; output: string[] };
  cost?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number };
};

/** Compact serialized form stored in SQLite so the full models.dev catalog stays fast and small. */
export type CompactCatalogRecord = {
  /** providerKey */
  p: string;
  /** modelId */
  i: string;
  /** displayName */
  n: string;
  /** contextWindow */
  c: number;
  /** inputLimit (optional) */
  in?: number;
  /** maxOutputTokens */
  o: number;
  /** reasoning */
  r: 0 | 1;
  /** thinkingLevels */
  tl?: ThinkingLevel[];
  /** toolCall */
  t: 0 | 1;
  /** input modalities (e.g. ["text","image"]) */
  mi?: string[];
  /** cost input/output per 1M tokens */
  ci?: number;
  co?: number;
};

export type ModelsDevSnapshot = {
  fetchedAt: number;
  providerCount: number;
  records: CompactCatalogRecord[];
  /** Normalized provider API endpoints (`providerKey -> apiUrl`) extracted from models.dev. */
  providerApis?: Record<string, string>;
};

/** Compact tuple-encoded snapshot bundled into the app at build time (`scripts/sync-models-dev.mjs`). */
export type BundledModelsDevPayload = {
  fetchedAt: number;
  providers: readonly string[];
  providerApis?: Readonly<Record<string, string>>;
  rows: ReadonlyArray<readonly (string | number)[]>;
};

const BUNDLED_MODALITIES = ["image", "audio", "video", "pdf"] as const;

/** Decode a compact build-time models.dev snapshot into the runtime catalog snapshot. */
export function decodeBundledSnapshot(payload: BundledModelsDevPayload): ModelsDevSnapshot {
  const records: CompactCatalogRecord[] = [];
  for (const row of payload.rows) {
    const providerIdx = typeof row[0] === "number" ? row[0] : -1;
    const providerKey = payload.providers[providerIdx];
    const modelId = typeof row[1] === "string" ? row[1] : "";
    const contextWindow = typeof row[2] === "number" ? row[2] : 0;
    const maxOutputTokens = typeof row[3] === "number" ? row[3] : 0;
    const flags = typeof row[4] === "number" ? row[4] : 0;
    const inputLimit = typeof row[5] === "number" ? row[5] : 0;
    const thinkingMask = typeof row[6] === "number" ? row[6] : 0;
    if (!providerKey || !modelId || !contextWindow || !maxOutputTokens) continue;

    const reasoning = (flags & 1) !== 0;
    const toolCall = (flags & 2) !== 0;
    const mi: string[] = ["text"];
    for (let i = 0; i < BUNDLED_MODALITIES.length; i += 1) {
      if ((flags & (1 << (i + 2))) !== 0) mi.push(BUNDLED_MODALITIES[i]!);
    }

    let tl: ThinkingLevel[] | undefined;
    if (reasoning && thinkingMask > 0) {
      const levels: ThinkingLevel[] = [];
      for (let i = 0; i < THINKING_LEVELS.length; i += 1) {
        if ((thinkingMask & (1 << i)) !== 0) levels.push(THINKING_LEVELS[i]!);
      }
      if (levels.length) tl = levels;
    }

    records.push({
      p: providerKey,
      i: modelId,
      n: modelId,
      c: contextWindow,
      ...(inputLimit && inputLimit > 0 ? { in: inputLimit } : {}),
      o: maxOutputTokens,
      r: reasoning ? 1 : 0,
      ...(tl ? { tl } : {}),
      t: toolCall ? 1 : 0,
      ...(mi.length > 1 ? { mi } : {}),
    });
  }
  return {
    fetchedAt: payload.fetchedAt,
    providerCount: payload.providers.length,
    records,
    ...(payload.providerApis ? { providerApis: { ...payload.providerApis } } : {}),
  };
}

export interface ModelsDevCacheStore {
  load(): ModelsDevSnapshot | null;
  save(snapshot: ModelsDevSnapshot): void;
  clear(): void;
}

const HOST_TO_PROVIDER_KEYS: ReadonlyArray<[RegExp, readonly string[]]> = [
  [/api\.openai\.com/i, ["openai"]],
  [/api\.anthropic\.com/i, ["anthropic"]],
  [/generativelanguage\.googleapis\.com/i, ["google"]],
  [/api\.deepseek\.com/i, ["deepseek"]],
  [/dashscope-intl\.aliyuncs\.com/i, ["alibaba", "alibaba-cn"]],
  [/dashscope\.aliyuncs\.com/i, ["alibaba-cn", "alibaba"]],
  [/api\.moonshot\.cn/i, ["moonshotai-cn", "moonshotai"]],
  [/api\.moonshot\.ai/i, ["moonshotai", "moonshotai-cn"]],
  [/open\.bigmodel\.cn\/api\/coding/i, ["zhipuai-coding-plan", "zhipuai"]],
  [/open\.bigmodel\.cn/i, ["zhipuai", "zhipuai-coding-plan"]],
  [/api\.siliconflow\.cn/i, ["siliconflow-cn", "siliconflow"]],
  [/api\.siliconflow\.com/i, ["siliconflow", "siliconflow-cn"]],
  [/ark\.cn-beijing\.volces\.com/i, ["volcengine"]],
  [/openrouter\.ai/i, ["openrouter"]],
  [/api\.x\.ai/i, ["xai"]],
  [/api\.minimax\.cn/i, ["minimax-cn", "minimax"]],
  [/api\.minimax\.io/i, ["minimax", "minimax-cn"]],
  [/api\.stepfun\.com/i, ["stepfun"]],
];

const VENDOR_PREFIX_TO_PROVIDERS: Readonly<Record<string, readonly string[]>> = {
  openai: ["openai"],
  anthropic: ["anthropic"],
  google: ["google"],
  deepseek: ["deepseek"],
  "deepseek-ai": ["deepseek"],
  qwen: ["alibaba-cn", "alibaba"],
  alibaba: ["alibaba-cn", "alibaba"],
  moonshot: ["moonshotai-cn", "moonshotai"],
  moonshotai: ["moonshotai-cn", "moonshotai"],
  zhipu: ["zhipuai", "zhipuai-coding-plan"],
  zhipuai: ["zhipuai", "zhipuai-coding-plan"],
  "z-ai": ["zhipuai", "zhipuai-coding-plan"],
  "x-ai": ["xai"],
  xai: ["xai"],
  minimax: ["minimax", "minimax-cn"],
  minimaxai: ["minimax", "minimax-cn"],
  stepfun: ["stepfun"],
  mistralai: ["mistral"],
  mistral: ["mistral"],
  cohere: ["cohere"],
  bytedance: ["volcengine"],
  volcengine: ["volcengine"],
};

const MODEL_FAMILY_TO_PROVIDERS: ReadonlyArray<[RegExp, readonly string[]]> = [
  [/^(?:claude|anthropic)/i, ["anthropic"]],
  [/^(?:gpt-|chatgpt-|o1\b|o1-|o3\b|o3-|o4\b|o4-)/i, ["openai"]],
  [/^(?:gemini-|gemma-|lyria-)/i, ["google"]],
  [/^deepseek/i, ["deepseek"]],
  [/^(?:qwen|qwq)/i, ["alibaba-cn", "alibaba"]],
  [/^(?:kimi|moonshot)/i, ["moonshotai-cn", "moonshotai"]],
  [/^glm-/i, ["zhipuai", "zhipuai-coding-plan"]],
  [/^grok-/i, ["xai"]],
  [/^minimax/i, ["minimax", "minimax-cn"]],
  [/^doubao/i, ["volcengine"]],
  [/^step-/i, ["stepfun"]],
  [/^(?:mistral|ministral|codestral|pixtral|magistral)/i, ["mistral"]],
];

const FIRST_PARTY_PROVIDERS = new Set([
  "openai",
  "anthropic",
  "google",
  "deepseek",
  "alibaba-cn",
  "alibaba",
  "moonshotai-cn",
  "moonshotai",
  "zhipuai",
  "zhipuai-coding-plan",
  "xai",
  "minimax",
  "minimax-cn",
  "volcengine",
  "stepfun",
  "mistral",
  "cohere",
]);

const TRUSTED_AGGREGATORS = new Set([
  "openrouter",
  "google-vertex",
  "google-vertex-anthropic",
  "amazon-bedrock",
  "azure",
  "github-models",
  "siliconflow-cn",
  "siliconflow",
  "fireworks-ai",
  "togetherai",
  "groq",
  "deepinfra",
  "vercel",
  "cloudflare-ai-gateway",
]);

/** Curated baseline snapshot (values aligned with models.dev) for immediate offline / first-launch metadata. */
const BUILTIN_RECORDS: readonly CompactCatalogRecord[] = [
  // OpenAI
  { p: "openai", i: "gpt-5.4", n: "GPT-5.4", c: 1_050_000, in: 922_000, o: 128_000, r: 1, tl: ["off", "low", "medium", "high", "xhigh"], t: 1, mi: ["text", "image"] },
  { p: "openai", i: "gpt-5.2", n: "GPT-5.2", c: 400_000, o: 128_000, r: 1, tl: ["off", "low", "medium", "high", "xhigh"], t: 1, mi: ["text", "image"] },
  { p: "openai", i: "gpt-5", n: "GPT-5", c: 400_000, o: 128_000, r: 1, tl: ["minimal", "low", "medium", "high"], t: 1, mi: ["text", "image"] },
  { p: "openai", i: "gpt-5-mini", n: "GPT-5 Mini", c: 400_000, o: 128_000, r: 1, tl: ["minimal", "low", "medium", "high"], t: 1, mi: ["text", "image"] },
  { p: "openai", i: "gpt-4.1", n: "GPT-4.1", c: 1_047_576, o: 32_768, r: 0, t: 1, mi: ["text", "image"] },
  { p: "openai", i: "gpt-4.1-mini", n: "GPT-4.1 Mini", c: 1_047_576, o: 32_768, r: 0, t: 1, mi: ["text", "image"] },
  { p: "openai", i: "gpt-4o", n: "GPT-4o", c: 128_000, o: 16_384, r: 0, t: 1, mi: ["text", "image"] },
  { p: "openai", i: "gpt-4o-mini", n: "GPT-4o Mini", c: 128_000, o: 16_384, r: 0, t: 1, mi: ["text", "image"] },
  { p: "openai", i: "o3", n: "o3", c: 200_000, o: 100_000, r: 1, tl: ["low", "medium", "high"], t: 1, mi: ["text", "image"] },
  { p: "openai", i: "o4-mini", n: "o4-mini", c: 200_000, o: 100_000, r: 1, tl: ["low", "medium", "high"], t: 1, mi: ["text", "image"] },
  // Anthropic
  { p: "anthropic", i: "claude-opus-4-6", n: "Claude Opus 4.6", c: 1_000_000, o: 128_000, r: 1, tl: ["off", "low", "medium", "high", "max"], t: 1, mi: ["text", "image", "pdf"] },
  { p: "anthropic", i: "claude-sonnet-4-6", n: "Claude Sonnet 4.6", c: 1_000_000, o: 128_000, r: 1, tl: ["off", "low", "medium", "high"], t: 1, mi: ["text", "image", "pdf"] },
  { p: "anthropic", i: "claude-opus-4-5", n: "Claude Opus 4.5", c: 200_000, o: 64_000, r: 1, tl: ["off", "low", "medium", "high"], t: 1, mi: ["text", "image", "pdf"] },
  { p: "anthropic", i: "claude-sonnet-4-5", n: "Claude Sonnet 4.5", c: 200_000, o: 64_000, r: 1, tl: ["off", "low", "medium", "high"], t: 1, mi: ["text", "image", "pdf"] },
  { p: "anthropic", i: "claude-sonnet-4-0", n: "Claude Sonnet 4", c: 200_000, o: 64_000, r: 1, tl: ["off", "low", "medium", "high"], t: 1, mi: ["text", "image", "pdf"] },
  { p: "anthropic", i: "claude-haiku-4-5", n: "Claude Haiku 4.5", c: 200_000, o: 64_000, r: 1, tl: ["off", "low", "medium", "high"], t: 1, mi: ["text", "image", "pdf"] },
  { p: "anthropic", i: "claude-3-7-sonnet-latest", n: "Claude 3.7 Sonnet", c: 200_000, o: 64_000, r: 1, tl: ["off", "low", "medium", "high"], t: 1, mi: ["text", "image", "pdf"] },
  // Google Gemini
  { p: "google", i: "gemini-2.5-pro", n: "Gemini 2.5 Pro", c: 1_048_576, o: 65_536, r: 1, tl: ["low", "medium", "high"], t: 1, mi: ["text", "image", "audio", "video", "pdf"] },
  { p: "google", i: "gemini-2.5-flash", n: "Gemini 2.5 Flash", c: 1_048_576, o: 65_536, r: 1, tl: ["off", "low", "medium", "high"], t: 1, mi: ["text", "image", "audio", "video", "pdf"] },
  { p: "google", i: "gemini-2.5-flash-lite", n: "Gemini 2.5 Flash-Lite", c: 1_048_576, o: 65_536, r: 1, tl: ["off", "low", "medium", "high"], t: 1, mi: ["text", "image", "audio", "video", "pdf"] },
  // DeepSeek
  { p: "deepseek", i: "deepseek-chat", n: "DeepSeek Chat", c: 128_000, o: 8_192, r: 0, t: 1, mi: ["text"] },
  { p: "deepseek", i: "deepseek-reasoner", n: "DeepSeek Reasoner", c: 128_000, o: 64_000, r: 1, tl: ["low", "medium", "high"], t: 1, mi: ["text"] },
  { p: "deepseek", i: "deepseek-v3.2", n: "DeepSeek V3.2", c: 128_000, o: 64_000, r: 1, tl: ["off", "high"], t: 1, mi: ["text"] },
  // Qwen / Alibaba
  { p: "alibaba-cn", i: "qwen3-coder-plus", n: "Qwen3 Coder Plus", c: 1_000_000, o: 65_536, r: 0, t: 1, mi: ["text"] },
  { p: "alibaba-cn", i: "qwen3-max", n: "Qwen3 Max", c: 262_144, o: 65_536, r: 1, tl: ["off", "low", "medium", "high"], t: 1, mi: ["text"] },
  { p: "alibaba-cn", i: "qwen-plus", n: "Qwen Plus", c: 131_072, o: 16_384, r: 1, tl: ["off", "medium"], t: 1, mi: ["text"] },
  // Moonshot
  { p: "moonshotai-cn", i: "kimi-k2.5", n: "Kimi K2.5", c: 262_144, o: 32_768, r: 1, tl: ["off", "medium", "high"], t: 1, mi: ["text", "image"] },
  { p: "moonshotai-cn", i: "kimi-k2-0905-preview", n: "Kimi K2", c: 262_144, o: 32_768, r: 0, t: 1, mi: ["text"] },
  // Zhipu
  { p: "zhipuai", i: "glm-4.7", n: "GLM-4.7", c: 202_752, o: 131_072, r: 1, tl: ["off", "high"], t: 1, mi: ["text"] },
  { p: "zhipuai", i: "glm-4.5", n: "GLM-4.5", c: 128_000, o: 96_000, r: 1, tl: ["off", "high"], t: 1, mi: ["text"] },
  // xAI
  { p: "xai", i: "grok-4", n: "Grok 4", c: 256_000, o: 64_000, r: 1, tl: ["low", "medium", "high"], t: 1, mi: ["text", "image"] },
  { p: "xai", i: "grok-3", n: "Grok 3", c: 131_072, o: 16_384, r: 0, t: 1, mi: ["text"] },
];

type JsonRecord = Record<string, unknown>;
const asRecord = (value: unknown): JsonRecord | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : null;

const posInt = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;

const nonNegNum = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;

function normalizeThinkingValue(value: unknown): ThinkingLevel | undefined {
  if (value === "none") return "off";
  return typeof value === "string" && (THINKING_LEVELS as readonly string[]).includes(value)
    ? (value as ThinkingLevel)
    : undefined;
}

/** Convert models.dev reasoning options into canonical UI thinking levels (1:1 with PI-Desktop). */
export function thinkingLevelsFromModelsDev(reasoning: boolean, options: unknown): ThinkingLevel[] {
  if (!reasoning) return [];
  const levels = new Set<ThinkingLevel>();
  if (Array.isArray(options)) {
    for (const option of options) {
      const rec = asRecord(option);
      const type = typeof rec?.type === "string" ? rec.type.trim() : "";
      if (type === "toggle" || type === "budget_tokens") {
        levels.add("off");
        levels.add("medium");
      }
      if (Array.isArray(rec?.values)) {
        for (const v of rec.values) {
          const lv = normalizeThinkingValue(v);
          if (lv) levels.add(lv);
        }
      }
    }
  }
  return levels.size > 0
    ? THINKING_LEVELS.filter((lv) => levels.has(lv))
    : [...DEFAULT_THINKING_LEVELS];
}

/** Parse raw `https://models.dev/api.json` payload into a compact, mobile-sized snapshot. */
export function parseModelsDevPayload(raw: unknown, now = Date.now()): ModelsDevSnapshot {
  const root = asRecord(raw);
  if (!root) throw new Error("models.dev catalog must be a JSON object");

  const records: CompactCatalogRecord[] = [];
  const providerApis: Record<string, string> = {};
  let providerCount = 0;

  for (const [providerKey, providerValue] of Object.entries(root)) {
    const providerRec = asRecord(providerValue);
    const modelsRec = asRecord(providerRec?.models);
    if (!modelsRec) continue;
    providerCount += 1;
    if (typeof providerRec?.api === "string" && providerRec.api.trim()) {
      providerApis[providerKey] = providerRec.api.trim();
    }

    for (const [rawId, modelValue] of Object.entries(modelsRec)) {
      const modelRec = asRecord(modelValue);
      if (!modelRec) continue;
      const modelId = typeof modelRec.id === "string" && modelRec.id.trim() ? modelRec.id.trim() : rawId;
      const limit = asRecord(modelRec.limit);
      const context = posInt(limit?.context);
      const input = posInt(limit?.input);
      const output = posInt(limit?.output);
      if (!context && !input && !output) continue;

      const reasoning = Boolean(modelRec.reasoning);
      const thinkingLevels = thinkingLevelsFromModelsDev(reasoning, modelRec.reasoning_options ?? modelRec.reasoningOptions);
      const toolCall = modelRec.tool_call !== false && modelRec.toolCall !== false;
      const modalities = asRecord(modelRec.modalities);
      const mi = Array.isArray(modalities?.input)
        ? modalities.input.filter((m): m is string => typeof m === "string" && MODEL_MODALITIES.has(m))
        : undefined;
      const cost = asRecord(modelRec.cost);
      const ci = nonNegNum(cost?.input);
      const co = nonNegNum(cost?.output);

      records.push({
        p: providerKey,
        i: modelId,
        n: typeof modelRec.name === "string" && modelRec.name.trim() ? modelRec.name.trim() : modelId,
        c: context ?? input ?? DEFAULT_CONTEXT_WINDOW,
        ...(input ? { in: input } : {}),
        o: output ?? DEFAULT_MAX_OUTPUT_TOKENS,
        r: reasoning ? 1 : 0,
        ...(thinkingLevels.length ? { tl: thinkingLevels } : {}),
        t: toolCall ? 1 : 0,
        ...(mi?.length ? { mi } : {}),
        ...(ci !== undefined ? { ci } : {}),
        ...(co !== undefined ? { co } : {}),
      });
    }
  }

  if (!records.length) throw new Error("models.dev catalog contained no models");
  return {
    fetchedAt: now,
    providerCount,
    records,
    ...(Object.keys(providerApis).length ? { providerApis } : {}),
  };
}

function stripPrefixes(id: string): string {
  const lower = id.trim().toLowerCase();
  const slash = lower.lastIndexOf("/");
  return slash >= 0 ? lower.slice(slash + 1) : lower;
}

function stripDateSuffix(id: string): string {
  return id
    .replace(/:\w+$/, "")
    .replace(/[-_](?:20\d{6}|20\d{2}-\d{2}-\d{2})$/, "")
    .replace(/[-_](?:latest|preview|exp)$/, "");
}

/** Normalize dot/dash version separators between digits (`4.6` -> `4-6`) for cross-provider lookup. */
function normalizeVersionKey(id: string): string {
  return stripDateSuffix(stripPrefixes(id))
    .replace(/(\d)\.(\d)/g, "$1-$2")
    .replace(/(\d)\.(\d)/g, "$1-$2");
}

function extractVendorKeys(rawModelId: string): string[] {
  const lower = rawModelId.trim().toLowerCase();
  const slash = lower.indexOf("/");
  const keys: string[] = [];
  if (slash > 0) {
    const prefix = lower.slice(0, slash);
    const mapped = VENDOR_PREFIX_TO_PROVIDERS[prefix];
    if (mapped) keys.push(...mapped);
    else keys.push(prefix);
  }
  const stripped = stripPrefixes(lower);
  for (const [pattern, mapped] of MODEL_FAMILY_TO_PROVIDERS) {
    if (pattern.test(stripped)) {
      keys.push(...mapped);
      break;
    }
  }
  return [...new Set(keys)];
}

function normalizeUrlForMatch(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    return `${parsed.hostname.toLowerCase()}${parsed.pathname.replace(/\/+$/, "").toLowerCase()}`;
  } catch {
    return null;
  }
}

function toModelMetadata(rec: CompactCatalogRecord, source: "models.dev" | "builtin"): ModelMetadata {
  return {
    id: rec.i,
    displayName: rec.n,
    providerKey: rec.p,
    source,
    contextWindow: rec.c,
    ...(rec.in ? { inputLimit: rec.in } : {}),
    maxOutputTokens: rec.o,
    reasoning: rec.r === 1,
    thinkingLevels: rec.r === 1 ? (rec.tl?.length ? rec.tl : DEFAULT_THINKING_LEVELS) : [],
    toolCall: rec.t === 1,
    modalities: { input: rec.mi?.length ? rec.mi : ["text"], output: ["text"] },
    ...(rec.ci !== undefined || rec.co !== undefined ? { cost: { ...(rec.ci !== undefined ? { input: rec.ci } : {}), ...(rec.co !== undefined ? { output: rec.co } : {}) } } : {}),
  };
}

function inferProviderKeys(
  provider?: Pick<Provider, "baseUrl" | "protocol" | "name"> | null,
  providerApiIndex?: ReadonlyMap<string, readonly string[]>,
): string[] {
  if (!provider) return [];
  const keys: string[] = [];
  for (const [pattern, mapped] of HOST_TO_PROVIDER_KEYS) {
    if (pattern.test(provider.baseUrl)) {
      keys.push(...mapped);
      break;
    }
  }
  if (!keys.length && providerApiIndex?.size && provider.baseUrl) {
    const norm = normalizeUrlForMatch(provider.baseUrl);
    if (norm) {
      const exact = providerApiIndex.get(norm);
      if (exact) keys.push(...exact);
      else {
        const host = norm.split("/")[0]!;
        const byHost = providerApiIndex.get(host);
        if (byHost) keys.push(...byHost);
      }
    }
  }
  if (!keys.length && provider.protocol === "anthropic") keys.push("anthropic");
  return [...new Set(keys)];
}

export class ModelsDevCatalog {
  private snapshot: ModelsDevSnapshot | null = null;
  private pendingBundled: BundledModelsDevPayload | null = null;
  private byExact = new Map<string, CompactCatalogRecord[]>();
  private byNorm = new Map<string, CompactCatalogRecord[]>();
  private apiIndex = new Map<string, string[]>();
  private readonly builtinExact = new Map<string, CompactCatalogRecord[]>();
  private readonly builtinNorm = new Map<string, CompactCatalogRecord[]>();

  constructor(
    private readonly cacheStore?: ModelsDevCacheStore | null,
    bundled?: BundledModelsDevPayload | null,
  ) {
    this.indexRecords(BUILTIN_RECORDS, this.builtinExact, this.builtinNorm);
    const cached = cacheStore?.load();
    const hasBundled = Boolean(bundled?.rows.length);
    if (cached?.records.length && (!hasBundled || cached.fetchedAt >= bundled!.fetchedAt)) {
      this.applySnapshot(cached);
    } else if (hasBundled) {
      // Decode lazily on first lookup so cold start stays O(1) while status() immediately reports models.dev.
      this.pendingBundled = bundled!;
    }
  }

  private ensureSnapshotLoaded(): void {
    if (!this.snapshot && this.pendingBundled) {
      const payload = this.pendingBundled;
      this.pendingBundled = null;
      this.applySnapshot(decodeBundledSnapshot(payload));
    }
  }

  private indexRecords(
    records: readonly CompactCatalogRecord[],
    exact: Map<string, CompactCatalogRecord[]>,
    norm: Map<string, CompactCatalogRecord[]>,
  ): void {
    exact.clear();
    norm.clear();
    for (const rec of records) {
      const k1 = rec.i.toLowerCase();
      const exactList = exact.get(k1);
      if (exactList) exactList.push(rec);
      else exact.set(k1, [rec]);

      const k2 = normalizeVersionKey(rec.i);
      const normList = norm.get(k2);
      if (normList) normList.push(rec);
      else norm.set(k2, [rec]);
    }
  }

  private applySnapshot(snapshot: ModelsDevSnapshot): void {
    this.pendingBundled = null;
    this.snapshot = snapshot;
    this.indexRecords(snapshot.records, this.byExact, this.byNorm);
    this.apiIndex.clear();
    if (snapshot.providerApis) {
      for (const [providerKey, apiUrl] of Object.entries(snapshot.providerApis)) {
        const norm = normalizeUrlForMatch(apiUrl);
        if (!norm) continue;
        const host = norm.split("/")[0]!;
        for (const key of norm === host ? [norm] : [norm, host]) {
          const existing = this.apiIndex.get(key);
          if (existing) {
            if (!existing.includes(providerKey)) existing.push(providerKey);
          } else {
            this.apiIndex.set(key, [providerKey]);
          }
        }
      }
    }
  }

  status(): { source: "models.dev" | "builtin"; fetchedAt: number | null; providerCount: number; modelCount: number } {
    if (this.snapshot) {
      return {
        source: "models.dev",
        fetchedAt: this.snapshot.fetchedAt,
        providerCount: this.snapshot.providerCount,
        modelCount: this.snapshot.records.length,
      };
    }
    if (this.pendingBundled) {
      return {
        source: "models.dev",
        fetchedAt: this.pendingBundled.fetchedAt,
        providerCount: this.pendingBundled.providers.length,
        modelCount: this.pendingBundled.rows.length,
      };
    }
    return {
      source: "builtin",
      fetchedAt: null,
      providerCount: new Set(BUILTIN_RECORDS.map((r) => r.p)).size,
      modelCount: BUILTIN_RECORDS.length,
    };
  }

  /** Fetch the live `https://models.dev/api.json` catalog and persist its compact index. */
  async refresh(fetch: StreamFetch, signal?: AbortSignal): Promise<{ providerCount: number; modelCount: number; fetchedAt: number }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), MODELS_DEV_TIMEOUT_MS);
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const response = await fetch(MODELS_DEV_API_URL, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`models.dev request failed (${response.status})`);
      const parsed = parseModelsDevPayload(JSON.parse(await response.text()));
      this.applySnapshot(parsed);
      this.cacheStore?.save(parsed);
      return { providerCount: parsed.providerCount, modelCount: parsed.records.length, fetchedAt: parsed.fetchedAt };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  private resolveFrom(
    exact: Map<string, CompactCatalogRecord[]>,
    norm: Map<string, CompactCatalogRecord[]>,
    rawKey: string,
    stripped: string,
    normKey: string,
    preferred: readonly string[],
    vendorKeys: readonly string[],
  ): CompactCatalogRecord | null {
    const seen = new Map<CompactCatalogRecord, number>();
    const addCandidates = (list: CompactCatalogRecord[] | undefined, matchBonus: number) => {
      if (!list?.length) return;
      for (const rec of list) {
        const prev = seen.get(rec);
        if (prev === undefined || matchBonus > prev) {
          seen.set(rec, matchBonus);
        }
      }
    };

    addCandidates(exact.get(rawKey), 30);
    if (stripped !== rawKey) addCandidates(exact.get(stripped), 22);
    addCandidates(norm.get(normKey), 12);

    if (!seen.size) return null;

    let best: CompactCatalogRecord | null = null;
    let bestScore = -Infinity;

    for (const [rec, matchBonus] of seen) {
      let score = matchBonus;

      const prefIdx = preferred.indexOf(rec.p);
      if (prefIdx >= 0) {
        score += 1000 - prefIdx * 20;
      }

      const vendorIdx = vendorKeys.indexOf(rec.p);
      if (vendorIdx >= 0) {
        score += 500 - vendorIdx * 10;
      } else if (FIRST_PARTY_PROVIDERS.has(rec.p)) {
        score += 260;
      } else if (TRUSTED_AGGREGATORS.has(rec.p)) {
        score += 160;
      }

      // Penalize reseller records with implausible limits (e.g. output == context or huge unverified ceilings).
      if (rec.o >= rec.c && !FIRST_PARTY_PROVIDERS.has(rec.p)) {
        score -= 220;
      } else if (rec.o > 131_072 && !FIRST_PARTY_PROVIDERS.has(rec.p)) {
        score -= 120;
      }

      if (score > bestScore) {
        bestScore = score;
        best = rec;
      }
    }

    return best;
  }

  /** Look up model metadata by provider context and model ID, falling back to curated builtin and safe defaults. */
  lookup(modelId: string, provider?: Pick<Provider, "baseUrl" | "protocol" | "name"> | null): ModelMetadata {
    this.ensureSnapshotLoaded();
    const preferred = inferProviderKeys(provider, this.apiIndex);
    const rawKey = modelId.trim().toLowerCase();
    const stripped = stripPrefixes(rawKey);
    const normKey = normalizeVersionKey(rawKey);
    const vendorKeys = extractVendorKeys(rawKey);

    if (this.snapshot) {
      const hit = this.resolveFrom(this.byExact, this.byNorm, rawKey, stripped, normKey, preferred, vendorKeys);
      if (hit) return toModelMetadata(hit, "models.dev");
    }

    const fallback = this.resolveFrom(this.builtinExact, this.builtinNorm, rawKey, stripped, normKey, preferred, vendorKeys);
    if (fallback) return toModelMetadata(fallback, "builtin");

    return {
      id: modelId,
      displayName: modelId,
      providerKey: preferred[0] ?? vendorKeys[0] ?? "custom",
      source: "default",
      contextWindow: DEFAULT_CONTEXT_WINDOW,
      maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
      reasoning: false,
      thinkingLevels: [],
      toolCall: true,
      modalities: { input: ["text"], output: ["text"] },
    };
  }
}

/** Format a token count compactly for UI badges (e.g. `200K`, `1M`, `8.2K`). */
export function formatTokenCount(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    const k = tokens / 1_000;
    return k >= 100 ? `${Math.round(k)}K` : `${Number.isInteger(k) ? k : k.toFixed(1)}K`;
  }
  return String(Math.round(tokens));
}
