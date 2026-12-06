/**
 * Favourite built-in textures and decorations: kept in this browser, the
 * same in every project, and shown first in their lists.
 */
import { useSyncExternalStore } from 'react';

const KEY = 'sfm.favourites';

function read(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

let favs: ReadonlySet<string> = read();
const listeners = new Set<() => void>();

export function isFavourite(id: string): boolean {
  return favs.has(id);
}

export function toggleFavourite(id: string): void {
  const next = new Set(favs);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  favs = next;
  try {
    localStorage.setItem(KEY, JSON.stringify([...next]));
  } catch {
    /* storage full or blocked: still works until the page closes */
  }
  for (const fn of listeners) fn();
}

export function useFavourites(): ReadonlySet<string> {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => favs,
  );
}

/** Favourites first, otherwise in the same order. */
export function favouritesFirst<T extends { id: string }>(items: readonly T[], f: ReadonlySet<string>): T[] {
  return [...items.filter((t) => f.has(t.id)), ...items.filter((t) => !f.has(t.id))];
}
