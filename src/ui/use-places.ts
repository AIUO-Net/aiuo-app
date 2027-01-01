import { t } from "@/i18n";
import { useStore } from "@/lib/use-store";
import { machines } from "@/machines/registry";
import { useLinkStates } from "@/machines/use-links";
import { chats } from "@/models/registry";

import type { Place } from "./Places";

/** The phone runs conversations too, so it stands beside the computers. */
export const PHONE = "phone";

export function usePlaces(): Place[] {
  const list = useStore(machines);
  const states = useLinkStates();
  const local = useStore(chats);
  return [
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
}
