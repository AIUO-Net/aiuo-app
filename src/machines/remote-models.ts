import { createStore } from "@/lib/store";
import type { ModelRef } from "@/models/types";
import type { LanModelOption } from "@/racp";

/** Per-machine revision counter bumped when providers or default-model settings change on that machine. */
export const remoteModelsVersion = createStore<Readonly<Record<string, number>>>({});

/** Notify UI subscribers that a machine's available models or default model may have changed. */
export function notifyRemoteModelsChanged(machineId: string): void {
  remoteModelsVersion.set((prev) => ({ ...prev, [machineId]: (prev[machineId] ?? 0) + 1 }));
}

export type RemoteProviderSummary = {
  id: string;
  name: string;
  enabled?: boolean;
  authKind?: string;
  hasSecret?: boolean;
  hasOauth?: boolean;
  defaultModelId?: string;
  models?: ReadonlyArray<{ id?: string; alias?: string }>;
};

export type RemoteModelSettings = {
  defaultProviderId?: string;
  defaultModelId?: string;
  imageGeneration?: { providerId?: string; modelId?: string } | null;
  imageGenerationModels?: ReadonlyArray<{ providerId?: string; modelId?: string }> | null;
};

export type SavedRemoteModel = ModelRef & {
  /** True only when the user explicitly selected this model in the picker. */
  explicit?: boolean;
  /** Host default at the time the explicit pick was made; if host default changes, follow the new default. */
  hostDefault?: ModelRef | null;
};

/**
 * Pure image-generation model IDs with no conversation route (matches PI-Desktop `#2253`).
 * Dual-capability models marked for image generation stay chat-eligible.
 */
const IMAGE_ONLY_MODEL_ID = /(^|\/)(gpt-image(?:-\d[\w.-]*)?|dall-e(?:-\d[\w.-]*)?|imagen(?:-\d[\w.-]*)?)$/i;

/** Case-insensitive trimmed comparison matching PI-Desktop `modelWireIdsEqual`. */
export function modelWireIdsEqual(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = left?.trim().toLowerCase() ?? "";
  const b = right?.trim().toLowerCase() ?? "";
  return a.length > 0 && a === b;
}

/** Whether two model references point to the same provider and wire model ID. */
export function sameModelRef(a: ModelRef | null | undefined, b: ModelRef | null | undefined): boolean {
  return Boolean(a && b && a.providerId === b.providerId && modelWireIdsEqual(a.modelId, b.modelId));
}

/** Find a matching model option by provider ID and case-insensitive wire model ID. */
export function findModelOption<T extends Pick<LanModelOption, "providerId" | "modelId">>(
  items: readonly T[] | null | undefined,
  ref: ModelRef | null | undefined,
): T | null {
  if (!items || !ref) return null;
  return items.find((item) => sameModelRef(item, ref)) ?? null;
}

/**
 * Resolve selectable chat models and the effective default model configured on a paired computer,
 * matching PI-Desktop's `defaultModelOptions`, `configuredChatModels`, and `displayedDefaultModelId`.
 */
export function resolveRemoteModels(
  providers: readonly RemoteProviderSummary[] | null | undefined,
  settings?: RemoteModelSettings | null,
): { items: LanModelOption[]; defaultRef: ModelRef | null } {
  const imageBindings = [
    ...(settings?.imageGenerationModels ?? []),
    ...(settings?.imageGeneration ? [settings.imageGeneration] : []),
  ].filter((b): b is { providerId: string; modelId: string } => Boolean(b?.providerId && b?.modelId));

  const isExcludedImageOnly = (providerId: string, modelId: string): boolean =>
    IMAGE_ONLY_MODEL_ID.test(modelId.trim()) &&
    imageBindings.some((b) => b.providerId === providerId && modelWireIdsEqual(b.modelId, modelId));

  const items: LanModelOption[] = [];
  for (const provider of providers ?? []) {
    if (!provider.enabled) continue;
    if (provider.authKind !== "none" && !provider.hasSecret && !provider.hasOauth) continue;
    if (provider.id.startsWith("ext:")) continue;

    const configured = (provider.models ?? [])
      .map((binding) => ({ id: binding?.id?.trim() ?? "", alias: binding?.alias?.trim() ?? "" }))
      .filter((binding) => binding.id.length > 0);
    const legacyId = provider.defaultModelId?.trim() ?? "";
    const candidates = configured.length > 0
      ? configured
      : legacyId
        ? [{ id: legacyId, alias: "" }]
        : [];

    const seen = new Set<string>();
    for (const candidate of candidates) {
      const key = candidate.id.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      if (isExcludedImageOnly(provider.id, candidate.id)) continue;
      items.push({
        providerId: provider.id,
        modelId: candidate.id,
        label: candidate.alias || candidate.id,
        providerLabel: provider.name,
      });
    }
  }

  const defaultProviderId = settings?.defaultProviderId?.trim() ?? "";
  const defaultModelId = settings?.defaultModelId?.trim() ?? "";
  let defaultRef: ModelRef | null = null;
  if (defaultProviderId) {
    const providerItems = items.filter((item) => item.providerId === defaultProviderId);
    if (providerItems.length > 0) {
      // `settings.defaultModelId` can lag behind a provider switch; fall back to that provider's head model.
      const matched = defaultModelId
        ? providerItems.find((item) => modelWireIdsEqual(item.modelId, defaultModelId))
        : undefined;
      const chosen = matched ?? providerItems[0]!;
      defaultRef = { providerId: chosen.providerId, modelId: chosen.modelId };
    }
  }

  return { items, defaultRef };
}

/**
 * Pick the best initial model for a specific machine:
 * - Follow the machine's current host default by default.
 * - Honor a saved per-machine override only when the user explicitly chose it AND the machine's host default
 *   has not changed since then (and the model is still offered on that machine).
 * - Fall back to the first available model on that machine if no host default is configured.
 */
export function resolveInitialRemoteModel(
  items: readonly LanModelOption[],
  saved: SavedRemoteModel | null,
  defaultRef: ModelRef | null,
): ModelRef | null {
  const resolvedDefault = findModelOption(items, defaultRef);
  const savedOption = saved?.explicit ? findModelOption(items, saved) : null;
  const hostDefaultUnchanged =
    !resolvedDefault ||
    (saved?.hostDefault != null && sameModelRef(saved.hostDefault, resolvedDefault));
  if (savedOption && hostDefaultUnchanged) {
    return { providerId: savedOption.providerId, modelId: savedOption.modelId };
  }
  if (resolvedDefault) {
    return { providerId: resolvedDefault.providerId, modelId: resolvedDefault.modelId };
  }
  return items[0] ? { providerId: items[0].providerId, modelId: items[0].modelId } : null;
}
