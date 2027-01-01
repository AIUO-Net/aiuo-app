import { readJson, writeJson } from "@/lib/storage";
import type { ModelRef } from "@/models/types";
import type { LanModelOption, LanProject } from "@/racp";

import type { MachineLink } from "./link";

export const LAST_PLACE = "last-place";
export const lastProjectKey = (machineId: string) => `last-project.${machineId}`;
export const lastRemoteModelKey = (machineId: string) => `last-model.${machineId}`;

export const readLastPlace = (): string => readJson(LAST_PLACE, "");
export const writeLastPlace = (placeId: string): void => writeJson(LAST_PLACE, placeId);
export const readLastProject = (machineId: string): string | null => readJson<string | null>(lastProjectKey(machineId), null);
export const writeLastProject = (machineId: string, projectId: string): void => writeJson(lastProjectKey(machineId), projectId);
export const readLastRemoteModel = (machineId: string): ModelRef | null => readJson<ModelRef | null>(lastRemoteModelKey(machineId), null);
export const writeLastRemoteModel = (machineId: string, ref: ModelRef): void => writeJson(lastRemoteModelKey(machineId), ref);

/** Fetch every non-archived project registered on a paired computer. */
export async function fetchAllProjects(link: MachineLink): Promise<LanProject[]> {
  const items: LanProject[] = [];
  let cursor: string | null = null;
  do {
    const page: { items: LanProject[]; nextCursor: string | null } = await link.call("project/catalog", cursor ? { cursor } : {});
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor && items.length < 1_000);
  return items;
}

/** Fetch selectable chat models and default model reference configured on a paired computer. */
export async function fetchRemoteModels(link: MachineLink): Promise<{ items: LanModelOption[]; defaultRef: ModelRef | null }> {
  if (!link.supports("provider/list")) return { items: [], defaultRef: null };
  const [listRes, settingsRes] = await Promise.all([
    link.call("provider/list", {}),
    link.supports("setting/get") ? link.call("setting/get", {}).catch(() => null) : Promise.resolve(null),
  ]);
  const settings = settingsRes?.settings;
  const imageModels = new Set<string>();
  const bindings = [...(settings?.imageGenerationModels ?? []), ...(settings?.imageGeneration ? [settings.imageGeneration] : [])];
  for (const b of bindings) {
    if (b?.providerId && b?.modelId) imageModels.add(`${b.providerId}\0${b.modelId}`);
  }
  const items: LanModelOption[] = [];
  for (const provider of listRes.providers ?? []) {
    if (!provider.enabled) continue;
    if (provider.authKind !== "none" && !provider.hasSecret && !provider.hasOauth) continue;
    if (provider.id.startsWith("ext:")) continue;
    for (const binding of provider.models ?? []) {
      if (!binding?.id || imageModels.has(`${provider.id}\0${binding.id}`)) continue;
      items.push({
        providerId: provider.id,
        modelId: binding.id,
        label: binding.alias?.trim() || binding.id,
        providerLabel: provider.name,
      });
    }
  }
  const defaultRef = settings?.defaultProviderId && settings?.defaultModelId
    ? { providerId: settings.defaultProviderId, modelId: settings.defaultModelId }
    : null;
  return { items, defaultRef };
}

/** Pick the best initial model reference given a saved preference, host default, and available items. */
export function resolveInitialRemoteModel(items: readonly LanModelOption[], saved: ModelRef | null, defaultRef: ModelRef | null): ModelRef | null {
  const has = (ref: ModelRef | null) => ref !== null && items.some((m) => m.providerId === ref.providerId && m.modelId === ref.modelId);
  if (has(saved)) return saved;
  if (has(defaultRef)) return defaultRef;
  return items[0] ? { providerId: items[0].providerId, modelId: items[0].modelId } : null;
}
