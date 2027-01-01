import { readJson, writeJson } from "@/lib/storage";
import type { ModelRef } from "@/models/types";
import type { LanModelOption, LanProject } from "@/racp";

import type { MachineLink } from "./link";
import {
  findModelOption,
  modelWireIdsEqual,
  notifyRemoteModelsChanged,
  remoteModelsVersion,
  resolveInitialRemoteModel,
  resolveRemoteModels,
  sameModelRef,
  type RemoteModelSettings,
  type SavedRemoteModel,
} from "./remote-models";

export {
  findModelOption,
  modelWireIdsEqual,
  notifyRemoteModelsChanged,
  remoteModelsVersion,
  resolveInitialRemoteModel,
  resolveRemoteModels,
  sameModelRef,
  type SavedRemoteModel,
};

export const LAST_PLACE = "last-place";
export const lastProjectKey = (machineId: string) => `last-project.${machineId}`;
export const lastRemoteModelKey = (machineId: string) => `last-model.${machineId}`;

export const readLastPlace = (): string => readJson(LAST_PLACE, "");
export const writeLastPlace = (placeId: string): void => writeJson(LAST_PLACE, placeId);
export const readLastProject = (machineId: string): string | null => readJson<string | null>(lastProjectKey(machineId), null);
export const writeLastProject = (machineId: string, projectId: string): void => writeJson(lastProjectKey(machineId), projectId);
export const readLastRemoteModel = (machineId: string): SavedRemoteModel | null =>
  readJson<SavedRemoteModel | null>(lastRemoteModelKey(machineId), null);
export const writeLastRemoteModel = (machineId: string, ref: ModelRef, hostDefault: ModelRef | null = null): void =>
  writeJson(lastRemoteModelKey(machineId), { providerId: ref.providerId, modelId: ref.modelId, explicit: true, hostDefault } satisfies SavedRemoteModel);
export const clearLastRemoteModel = (machineId: string): void => writeJson(lastRemoteModelKey(machineId), null);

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

/** Fetch selectable chat models and effective default model configured on a paired computer. */
export async function fetchRemoteModels(
  link: MachineLink,
  knownSettings?: RemoteModelSettings | null,
): Promise<{ items: LanModelOption[]; defaultRef: ModelRef | null }> {
  if (!link.supports("provider/list")) return { items: [], defaultRef: null };
  const [listRes, settingsRes] = await Promise.all([
    link.call("provider/list", {}),
    knownSettings !== undefined
      ? Promise.resolve({ settings: knownSettings })
      : link.supports("setting/get")
        ? link.call("setting/get", {}).catch(() => null)
        : Promise.resolve(null),
  ]);
  return resolveRemoteModels(listRes.providers, settingsRes?.settings ?? null);
}
