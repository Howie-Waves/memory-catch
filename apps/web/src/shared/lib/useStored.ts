import { useCallback, useMemo, useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
/** Where a choice lives when the browser refuses to store it (private windows): it then lasts until the page is closed. */
const memory = new Map<string, string>();

function read(key: string): string | null {
  try {
    return localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** State that survives a reload: a small choice of the user's, kept in this browser and shared by all who ask for it. */
export function useStored<T>(key: string, initial: T): [T, (value: T) => void] {
  const raw = useSyncExternalStore(subscribe, () => read(key));
  const value = useMemo<T>(() => {
    try {
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
    // only the stored text decides; `initial` may be a new object each time
  }, [raw]);
  const store = useCallback(
    (next: T) => {
      const text = JSON.stringify(next);
      try {
        localStorage.setItem(key, text);
      } catch {
        memory.set(key, text);
      }
      for (const listener of listeners) listener();
    },
    [key],
  );
  return [value, store];
}
