import { t } from "@/i18n";
import { sortByOrder } from "@/lib/place-order";
import { readJson, writeJson } from "@/lib/storage";
import { createStore } from "@/lib/store";
import { useStore } from "@/lib/use-store";
import { machines } from "@/machines/registry";
import { useLinkStates } from "@/machines/use-links";
import { chats } from "@/models/registry";

import type { Place } from "./Places";

/** The phone runs conversations too, so it stands beside the computers. */
export const PHONE = "phone";

const ORDER_KEY = "placeOrder";
const placeOrder = createStore<readonly string[]>(readJson<string[]>(ORDER_KEY, []));

/** Persist the user's preferred order for the top machine/place strip. */
export function reorderPlaces(ids: readonly string[]): void {
  const seen = new Set<string>();
  const next: string[] = [];
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id);
      next.push(id);
    }
  }
  writeJson(ORDER_KEY, next);
  placeOrder.set(next);
}

export function usePlaces(): Place[] {
  const list = useStore(machines);
  const states = useLinkStates();
  const local = useStore(chats);
  const order = useStore(placeOrder);
  const raw: Place[] = [
    ...list.map(({ id, name, kind }): Place => {
      const state = states.get(id);
      const status = state?.status ?? "connecting";
      // What an unreachable computer does now is not known.
      const sessions = status === "online" && state ? state.sessions : [];
      const waiting = status === "online" && state ? Object.keys(state.waiting) : [];
      return { id, name, icon: kind, status, waiting: waiting.length, running: sessions.filter((session) => session.status === "running" && !waiting.includes(session.id)).length };
    }),
    { id: PHONE, name: t("phone"), icon: "phone", status: "online", waiting: 0, running: local.filter(({ busy }) => busy).length },
  ];
  return sortByOrder(raw, order);
}
