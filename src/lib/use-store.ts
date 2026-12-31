import { useCallback, useSyncExternalStore } from "react";

import type { Store } from "./store";

export const useStore = <T>(store: Store<T>): T => useSyncExternalStore(store.subscribe, store.get, store.get);

/** For text that arrives many times a second: the first change shows at once, the rest in steps. */
export function useStoreInSteps<T>(store: Store<T>, ms = 80): T {
  const subscribe = useCallback((notify: () => void) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let shown = 0;
    const show = () => { timer = null; shown = Date.now(); notify(); };
    const stop = store.subscribe(() => {
      if (timer) return;
      const wait = shown + ms - Date.now();
      if (wait <= 0) show();
      else timer = setTimeout(show, wait);
    });
    return () => { stop(); if (timer) clearTimeout(timer); };
  }, [store, ms]);
  return useSyncExternalStore(subscribe, store.get, store.get);
}
