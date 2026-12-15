"use client";

import { useRef } from "react";
import { useSyncExternalStore } from "react";
import { getServerSnapshot, getState, subscribe } from "@/lib/store";
import type { AppState } from "@/lib/types";

export function useStore(): AppState {
  return useSyncExternalStore(subscribe, getState, getServerSnapshot);
}

/**
 * Re-render only when the listed fields change.
 * A tag paint must not redraw menus that only read ranks or wings.
 */
const serverFieldCache = new Map<string, object>();

export function useStoreFields<K extends keyof AppState>(
  keys: readonly K[],
): Pick<AppState, K> {
  const keySig = keys.join("|");
  const cache = useRef<{ sig: string; value: Pick<AppState, K> } | null>(null);

  const readClient = () => {
    const state = getState();
    const prev = cache.current;
    if (prev && prev.sig === keySig) {
      let same = true;
      for (const key of keys) {
        if (prev.value[key] !== state[key]) {
          same = false;
          break;
        }
      }
      if (same) return prev.value;
    }
    const value = {} as Pick<AppState, K>;
    for (const key of keys) value[key] = state[key];
    cache.current = { sig: keySig, value };
    return value;
  };

  const readServer = () => {
    const hit = serverFieldCache.get(keySig) as Pick<AppState, K> | undefined;
    if (hit) return hit;
    const state = getServerSnapshot();
    const value = {} as Pick<AppState, K>;
    for (const key of keys) value[key] = state[key];
    serverFieldCache.set(keySig, value);
    return value;
  };

  return useSyncExternalStore(subscribe, readClient, readServer);
}
