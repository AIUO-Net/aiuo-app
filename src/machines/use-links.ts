import { useCallback, useRef, useSyncExternalStore } from "react";

import { useStore } from "@/lib/use-store";

import { links } from "./registry";
import type { LinkState } from "./types";

/** Every computer's state, as one value that changes only when one of them does. */
export function useLinkStates(): ReadonlyMap<string, LinkState> {
  const current = useStore(links);
  const seen = useRef<ReadonlyMap<string, LinkState>>(new Map());
  const subscribe = useCallback((notify: () => void) => {
    const stops = [...current.values()].map((link) => link.state.subscribe(notify));
    return () => { for (const stop of stops) stop(); };
  }, [current]);
  return useSyncExternalStore(subscribe, () => {
    const same = seen.current.size === current.size && [...current].every(([id, link]) => seen.current.get(id) === link.state.get());
    if (!same) seen.current = new Map([...current].map(([id, link]) => [id, link.state.get()]));
    return seen.current;
  });
}
