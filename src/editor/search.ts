/**
 * Library search: every typed word must match the item's name, tags or theme
 * pack. A plural "s" is ignored ("crates" finds "crate"), and a few words
 * also find others ("keycard" finds keys). No React here, so it is unit-tested.
 */
import { BOWS, CROSSBOWS, WEAPON_AMMO } from '../project/rules';
import type { ThingInfo } from '../project/things';
import type { Collection } from './favourites';

/** Theme packs, in the order the library shows them. */
export const PACKS: { id: string; name: string }[] = [
  { id: 'classic', name: 'Classic' },
  { id: 'industrial', name: 'Industrial' },
  { id: 'military', name: 'Military' },
  { id: 'scifi', name: 'Sci-fi' },
  { id: 'horror', name: 'Horror' },
  { id: 'urban', name: 'Urban' },
  { id: 'nature', name: 'Nature' },
  { id: 'medieval', name: 'Medieval' },
  { id: 'fantasy', name: 'Fantasy' },
  { id: 'ancient', name: 'Ancient' },
  { id: 'prehistoric', name: 'Prehistoric' },
  { id: 'hunting', name: 'Hunting' },
  { id: 'postapoc', name: 'Post-apocalyptic' },
];

/** What the search looks at: the name, tags and theme packs. Built-in textures also have their average colour. */
export interface SearchItem {
  name: string;
  packs?: readonly string[];
  tags?: readonly string[];
  avg?: string;
}

/**
 * Typed words that also find other words. Every word on the right is a real
 * name, tag or theme pack in the library (search.test.ts checks this), so a
 * search never leads nowhere.
 */
export const SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  keycard: ['key'],
  card: ['key'],
  crate: ['box', 'cargo'],
  box: ['crate', 'case'],
  spider: ['skitter'],
  bug: ['skitter'],
  insect: ['skitter'],
  dog: ['hound'],
  undead: ['zombie', 'skeleton'],
  monster: ['enemy', 'creature'],
  creature: ['enemy'],
  gun: ['weapon'],
  firearm: ['gun', 'weapon'],
  medieval: ['stone', 'gothic', 'brazier', 'masonry'],
  castle: ['stone', 'gothic', 'brazier', 'masonry'],
  dungeon: ['stone', 'cell', 'cage', 'prison'],
  dark: ['black', 'night', 'soot'],
  scary: ['horror'],
  creepy: ['horror'],
  spooky: ['horror'],
  space: ['scifi'],
  futuristic: ['scifi'],
  army: ['military'],
  factory: ['industrial'],
  city: ['urban', 'street'],
  town: ['urban'],
  outdoor: ['nature'],
  outside: ['nature'],
  metal: ['steel', 'iron'],
  steel: ['metal'],
  iron: ['metal'],
  light: ['lamp'],
  lamp: ['light'],
  medical: ['hospital', 'medicine'],
  health: ['medkit'],
  computer: ['terminal', 'console'],
  toxic: ['acid', 'slime'],
};

/** A placeable thing as the search sees it: its name, and what kind it is, its ammunition, its key. */
export function thingSearchItem(t: ThingInfo): SearchItem & { id: string } {
  const tags: string[] = [];
  if (t.enemy) tags.push('enemy');
  if (t.weapon) {
    const ammo = WEAPON_AMMO[t.weapon];
    tags.push(!ammo ? 'melee' : BOWS.includes(t.weapon) ? 'bow' : CROSSBOWS.includes(t.weapon) ? 'crossbow' : 'gun');
    if (ammo) tags.push(ammo);
  }
  if (t.ammo) tags.push('ammo', t.ammo);
  if (t.key) tags.push('key');
  if (t.type.startsWith('pickup_')) tags.push('pickup');
  if (t.type.startsWith('power_')) tags.push('power-up');
  if (t.wall) tags.push('wall');
  return { id: t.type, name: t.name, tags };
}

/** Little words that say nothing about what someone looks for. */
const STOP = new Set(['a', 'an', 'the', 'of', 'and', 'with', 'for', 'in', 'on', 'to']);

/** The words of a search: each must match. */
export function searchWords(q: string): string[] {
  const words = q
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  const kept = words.filter((w) => !STOP.has(w));
  return kept.length ? kept : words;
}

/** A typed word and the same word without a plural "s" or "es". */
function forms(w: string): string[] {
  const out = [w];
  if (w.length > 3 && w.endsWith('es')) out.push(w.slice(0, -2));
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) out.push(w.slice(0, -1));
  return out;
}

/** Long words are found anywhere ("light" in "searchlight"); short ones only at the start of a word ("ice" is not in "office"). */
export function hasWord(hay: string, needle: string): boolean {
  if (needle.length >= 4) return hay.includes(needle);
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) if (i === 0 || !/[a-z0-9]/.test(hay[i - 1])) return true;
  return false;
}

/** Textures darker than this (average colour, 0 to 1) also count as "dark". */
const DARK = 0.28;

function brightness(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
}

const hays = new WeakMap<object, string>();

/** Everything the search looks at for one item, in lower case. */
export function haystack(item: SearchItem): string {
  let h = hays.get(item);
  if (h === undefined) {
    const packs = item.packs ?? [];
    const dark = typeof item.avg === 'string' && /^#[0-9a-f]{6}$/i.test(item.avg) && brightness(item.avg) < DARK;
    h = [item.name, ...(item.tags ?? []), ...packs, ...packs.map((p) => PACKS.find((x) => x.id === p)?.name ?? ''), dark ? 'dark' : ''].join(' ').toLowerCase();
    hays.set(item, h);
  }
  return h;
}

/** Does one search word match: the word, its singular, or one of its other words? */
function wordMatches(hay: string, w: string): boolean {
  return forms(w).some((f) => hasWord(hay, f) || (SYNONYMS[f] ?? []).some((s) => hasWord(hay, s)));
}

/** Whether an item matches every word of a search ('' matches everything). */
export function matchesSearch(q: string, item: SearchItem): boolean {
  const hay = haystack(item);
  return searchWords(q).every((w) => wordMatches(hay, w));
}

/** How many words of a search an item matches. */
export function searchScore(q: string, item: SearchItem): number {
  const hay = haystack(item);
  return searchWords(q).filter((w) => wordMatches(hay, w)).length;
}

export interface LibraryFilter {
  /** Lower-case search text ('' for none). */
  q: string;
  /** '' everything, '*' favourites, or a collection's name. */
  show: string;
  /** '' every pack, or one theme pack's id. */
  pack?: string;
}

/** Whether an item passes the search (every word, in its name, tags or packs), the pack and the Show choice. */
export function passes(f: LibraryFilter, favs: ReadonlySet<string>, collections: readonly Collection[], item: SearchItem & { id: string }): boolean {
  if (f.q && !matchesSearch(f.q, item)) return false;
  if (f.pack && !item.packs?.includes(f.pack)) return false;
  if (f.show === '*') return favs.has(item.id);
  if (f.show) return collections.find((c) => c.name === f.show)?.items.includes(item.id) ?? false;
  return true;
}

/**
 * The filter for one list. When a search of two or more words finds nothing,
 * the items that match the most of its words are shown instead, and `close`
 * is true so the list can say so.
 */
export function libraryMatcher<T extends SearchItem & { id: string }>(
  f: LibraryFilter,
  favs: ReadonlySet<string>,
  collections: readonly Collection[],
  pool: readonly T[],
): { test: (item: T) => boolean; close: boolean } {
  const strict = (i: T) => passes(f, favs, collections, i);
  if (searchWords(f.q).length < 2 || pool.some(strict)) return { test: strict, close: false };
  const rest = { ...f, q: '' };
  let best = 0;
  for (const i of pool) if (passes(rest, favs, collections, i)) best = Math.max(best, searchScore(f.q, i));
  if (!best) return { test: strict, close: false };
  return { test: (i) => passes(rest, favs, collections, i) && searchScore(f.q, i) === best, close: true };
}
