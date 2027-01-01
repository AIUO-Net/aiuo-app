import { addNetworkStateListener } from "expo-network";
import { AppState } from "react-native";

import { CLIENT } from "@/lib/app-info";
import { createStore } from "@/lib/store";
import { readJson, secrets, writeJson } from "@/lib/storage";

import { MachineLink } from "./link";
import { mergeEndpoints, prioritizeEndpoint, removeEndpoint } from "./pairing";
import type { Machine } from "./types";

const KEY = "machines";
const tokenKey = (id: string) => `machine.${id}`;

export const machines = createStore<readonly Machine[]>(readJson<Machine[]>(KEY, []));
export const links = createStore<ReadonlyMap<string, MachineLink>>(new Map());

function save(next: readonly Machine[]): void {
  writeJson(KEY, next);
  machines.set(next);
}

function connect(machine: Machine): void {
  void links.get().get(machine.id)?.stop();
  const link = new MachineLink(machine, {
    client: CLIENT,
    token: (id) => secrets.get(tokenKey(id)),
    reached: (id, endpoint) => {
      const found = machines.get().find((entry) => entry.id === id);
      if (!found || found.endpoints[0] === endpoint) return;
      save(machines.get().map((entry) => (entry.id === id ? { ...entry, endpoints: [endpoint, ...entry.endpoints.filter((url) => url !== endpoint)] } : entry)));
    },
  });
  links.set((current) => new Map(current).set(machine.id, link));
  void link.start();
}

/** Connect to every paired computer while the app is in front. Call once. */
export function startMachines(): () => void {
  for (const machine of machines.get()) connect(machine);
  const app = AppState.addEventListener("change", (state) => {
    for (const link of links.get().values()) {
      if (state === "background") link.suspend();
      else if (state === "active") link.wake();
    }
  });
  const network = addNetworkStateListener(({ isConnected }) => {
    if (isConnected && AppState.currentState === "active") for (const link of links.get().values()) link.wake();
  });
  return () => { app.remove(); network.remove(); };
}

/** The credential is stored first: a machine is never listed without one. */
export async function addMachine(machine: Machine, token: string): Promise<void> {
  await secrets.set(tokenKey(machine.id), token);
  const known = machines.get().some(({ id }) => id === machine.id);
  save(known ? machines.get().map((entry) => (entry.id === machine.id ? machine : entry)) : [...machines.get(), machine]);
  connect(machine);
}

export function updateMachine(id: string, change: Partial<Pick<Machine, "name" | "kind">>): void {
  save(machines.get().map((machine) => (machine.id === id ? { ...machine, ...change } : machine)));
}

/** Another address for the same computer; its key still has to match. */
export function moveMachine(id: string, endpoint: string): void {
  const machine = machines.get().find((entry) => entry.id === id);
  if (!machine) return;
  const moved = { ...machine, endpoints: mergeEndpoints(machine.endpoints, endpoint) };
  save(machines.get().map((entry) => (entry.id === id ? moved : entry)));
  connect(moved);
}

/** Promote a saved endpoint to primary and immediately reconnect via it. */
export function prioritizeMachineEndpoint(id: string, endpoint: string): void {
  const machine = machines.get().find((entry) => entry.id === id);
  if (!machine) return;
  const next = prioritizeEndpoint(machine.endpoints, endpoint);
  const updated = { ...machine, endpoints: next };
  save(machines.get().map((entry) => (entry.id === id ? updated : entry)));
  connect(updated);
}

/** Delete a saved backup (or primary) endpoint while always keeping at least one. */
export function removeMachineEndpoint(id: string, endpoint: string): void {
  const machine = machines.get().find((entry) => entry.id === id);
  if (!machine || machine.endpoints.length <= 1) return;
  const wasPrimary = machine.endpoints[0] === endpoint;
  const next = removeEndpoint(machine.endpoints, endpoint);
  const updated = { ...machine, endpoints: next };
  save(machines.get().map((entry) => (entry.id === id ? updated : entry)));
  if (wasPrimary) connect(updated);
  else links.get().get(id)?.setEndpoints(next);
}

/** Give the access back if the computer can be told, then forget it here. */
export async function removeMachine(id: string): Promise<void> {
  const machine = machines.get().find((entry) => entry.id === id);
  const link = links.get().get(id);
  if (machine && link?.state.get().status === "online" && link.supports("device/revoke")) {
    await link.call("device/revoke", { deviceId: machine.deviceId }, { timeoutMs: 5_000 }).catch(() => undefined);
  }
  await link?.stop();
  links.set((current) => { const next = new Map(current); next.delete(id); return next; });
  save(machines.get().filter((entry) => entry.id !== id));
  await secrets.remove(tokenKey(id));
}
