import type { RacpParams, RacpResult } from "@/racp";
import type { Protocol } from "@/models/types";

export type RemoteProvider = RacpResult<"provider/list">["providers"][number];
export type RemoteModelBinding = NonNullable<RacpParams<"provider/create">["models"]>[number];
export type RemoteApiStyle = "chat_completions" | "responses" | "anthropic_messages";

export const REMOTE_API_STYLES: readonly RemoteApiStyle[] = [
  "chat_completions",
  "responses",
  "anthropic_messages",
];

/** Default RACP `apiStyle` for a known preset id. */
export function presetApiStyle(presetId: string, protocol: Protocol): RemoteApiStyle {
  if (protocol === "anthropic" || presetId === "anthropic") return "anthropic_messages";
  if (presetId === "openai") return "responses";
  return "chat_completions";
}

/** Infer the editable `RemoteApiStyle` of an existing remote provider. */
export function remoteApiStyleFor(provider: { apiStyle?: string; protocol?: string; vendorKey?: string }): RemoteApiStyle {
  if (provider.apiStyle === "anthropic_messages" || provider.protocol === "anthropic" || provider.vendorKey === "anthropic") {
    return "anthropic_messages";
  }
  if (provider.apiStyle === "responses") return "responses";
  return "chat_completions";
}

/** Map a remote `apiStyle` to the phone-side `Protocol` used for direct model-list fallback and metadata lookup. */
export function protocolForApiStyle(apiStyle: RemoteApiStyle): Protocol {
  return apiStyle === "anthropic_messages" ? "anthropic" : "openai";
}

/** Deduplicated ordered model IDs from an existing remote provider. */
export function remoteProviderModelIds(provider: Pick<RemoteProvider, "models" | "defaultModelId">): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const binding of provider.models ?? []) {
    const id = binding.id?.trim();
    if (!id) continue;
    const key = id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(id);
  }
  const legacy = provider.defaultModelId?.trim();
  if (!out.length && legacy) out.push(legacy);
  return out;
}

export type ModelMetaHint = {
  contextWindow: number;
  maxOutputTokens: number;
  reasoning: boolean;
  source: string;
};

function defaultModelBinding(id: string, meta?: ModelMetaHint | null): RemoteModelBinding {
  const fromCatalog = meta && meta.source !== "default";
  return {
    id,
    contextWindow: fromCatalog ? meta.contextWindow : 0,
    ...(fromCatalog ? { contextWindowSource: "catalog" as const } : {}),
    maxTokens: fromCatalog ? meta.maxOutputTokens : 0,
    ...(fromCatalog ? { maxTokensSource: "catalog" as const } : {}),
    thinkingLevels: meta?.reasoning ? ["off", "low", "medium", "high"] : ["off"],
    defaultThinkingLevel: null,
  };
}

function buildModelBindings(
  modelIds: readonly string[],
  existing?: readonly RemoteModelBinding[],
  lookupMeta?: (id: string) => ModelMetaHint | null,
): RemoteModelBinding[] {
  const byId = new Map<string, RemoteModelBinding>();
  for (const entry of existing ?? []) {
    const id = entry.id?.trim();
    if (id && !byId.has(id.toLowerCase())) byId.set(id.toLowerCase(), entry);
  }
  const seen = new Set<string>();
  const result: RemoteModelBinding[] = [];
  for (const raw of modelIds) {
    const id = raw.trim();
    if (!id) continue;
    const key = id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(byId.get(key) ?? defaultModelBinding(id, lookupMeta?.(id)));
  }
  return result;
}

export type RemoteProviderDraft = {
  name: string;
  vendorKey: string;
  baseUrl: string;
  apiStyle: RemoteApiStyle;
  models: readonly string[];
  /** Non-empty only when the user typed a new API key; empty/undefined keeps any saved key on edit. */
  apiKey?: string;
  lookupMeta?: (id: string) => ModelMetaHint | null;
};

/** Build a `provider/create` RACP payload for PI-Desktop or headless `aiuo-host`. */
export function buildRemoteProviderCreateInput(draft: RemoteProviderDraft): RacpParams<"provider/create"> {
  const models = buildModelBindings(draft.models, undefined, draft.lookupMeta);
  const secretValue = draft.apiKey?.trim() || undefined;
  return {
    name: draft.name.trim(),
    vendorKey: draft.vendorKey.trim() || "custom",
    type: "openai_compatible",
    protocol: "openai_compatible",
    baseUrl: draft.baseUrl.trim(),
    apiStyle: draft.apiStyle,
    authKind: secretValue ? "api_key" : "none",
    models,
    ...(models[0] ? { defaultModelId: models[0].id } : {}),
    ...(secretValue ? { secretValue } : {}),
  };
}

/**
 * Build a `provider/update` RACP payload while preserving per-model binding
 * metadata and never clearing an existing secret unless explicitly replaced.
 */
export function buildRemoteProviderUpdateInput(
  existing: RemoteProvider,
  draft: RemoteProviderDraft,
): RacpParams<"provider/update"> {
  const models = buildModelBindings(draft.models, existing.models, draft.lookupMeta);
  const secretValue = draft.apiKey?.trim() || undefined;
  const authKind = secretValue ? "api_key" : (existing.hasSecret || existing.authKind === "api_key" ? "api_key" : existing.authKind || "none");
  return {
    id: existing.id,
    name: draft.name.trim(),
    vendorKey: draft.vendorKey.trim() || existing.vendorKey || "custom",
    baseUrl: draft.baseUrl.trim(),
    apiStyle: draft.apiStyle,
    authKind,
    models,
    ...(models[0] ? { defaultModelId: models[0].id } : {}),
    ...(secretValue ? { secretValue } : {}),
  };
}
