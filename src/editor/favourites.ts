/**
 * Favourites and collections of built-in (and own) textures and decorations:
 * kept in this browser, the same in every project. Favourites are shown first
 * in their lists; a collection is a named group the lists can be filtered to.
 */
import { useSyncExternalStore } from 'react';

const KEY = 'sfm.favourites';
const KEY_COLLECTIONS = 'sfm.collections';
const KEY_RECENT = 'sfm.recent';
/** How many recently used textures, decorations and objects are remembered. */
const RECENT_MAX = 30;

export interface Collection {
  name: string;
  items: string[];
}

function readJson(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function readFavs(): Set<string> {
  const v = readJson(KEY);
  return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
}

function readCollections(): Collection[] {
  const v = readJson(KEY_COLLECTIONS);
  if (!Array.isArray(v)) return [];
  return v
    .filter((c): c is Collection => typeof c?.name === 'string' && Array.isArray(c.items))
    .map((c) => ({ name: c.name.slice(0, 40), items: c.items.filter((x): x is string => typeof x === 'string') }));
}

function readRecent(): string[] {
  const v = readJson(KEY_RECENT);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : [];
}

let favs: ReadonlySet<string> = readFavs();
let recent: readonly string[] = readRecent();
let collections: readonly Collection[] = readCollections();
const listeners = new Set<() => void>();

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: still works until the page closes */
  }
  for (const fn of listeners) fn();
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

export function isFavourite(id: string): boolean {
  return favs.has(id);
}

export function toggleFavourite(id: string): void {
  const next = new Set(favs);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  favs = next;
  write(KEY, [...next]);
}

export function useFavourites(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => favs);
}

/** Favourites first, otherwise in the same order. */
export function favouritesFirst<T extends { id: string }>(items: readonly T[], f: ReadonlySet<string>): T[] {
  return [...items.filter((t) => f.has(t.id)), ...items.filter((t) => !f.has(t.id))];
}

/** Something was just used (a texture painted, a decoration or object picked): it goes to the front of "Recently used". */
export function noteRecent(id: string): void {
  if (recent[0] === id) return;
  recent = [id, ...recent.filter((x) => x !== id)].slice(0, RECENT_MAX);
  write(KEY_RECENT, recent);
}

export function useRecent(): readonly string[] {
  return useSyncExternalStore(subscribe, () => recent);
}

export function useCollections(): readonly Collection[] {
  return useSyncExternalStore(subscribe, () => collections);
}

/** Put something in a collection, making the collection if it is new. */
export function addToCollection(name: string, id: string): void {
  const clean = name.trim().slice(0, 40);
  if (!clean) return;
  const found = collections.find((c) => c.name.toLowerCase() === clean.toLowerCase());
  collections = found
    ? collections.map((c) => (c === found && !c.items.includes(id) ? { ...c, items: [...c.items, id] } : c))
    : [...collections, { name: clean, items: [id] }];
  write(KEY_COLLECTIONS, collections);
}

export function removeFromCollection(name: string, id: string): void {
  collections = collections.map((c) => (c.name === name ? { ...c, items: c.items.filter((x) => x !== id) } : c));
  write(KEY_COLLECTIONS, collections);
}

export function deleteCollection(name: string): void {
  collections = collections.filter((c) => c.name !== name);
  write(KEY_COLLECTIONS, collections);
}
