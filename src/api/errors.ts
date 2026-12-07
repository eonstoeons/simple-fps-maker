/**
 * How window.sfm reports trouble, in two kinds:
 *
 * - Wrong input (an unknown texture, thing type, key colour or option, a
 *   number where a name belongs) throws an Error that says what was wrong and
 *   lists what is allowed, or where to find it.
 * - "Can't do that here" (a door in empty space, an object in a wall) keeps
 *   the call's usual answer (false or null) and records the reason, which
 *   sfm.lastError() returns as { code, message, hint } until the next call.
 */
import { textureExists } from '../assets/builtin';
import { store } from '../editor/store';

export interface ApiError {
  /** A short fixed word for the kind of trouble, e.g. 'empty_space' or 'bad_input'. */
  code: string;
  /** What went wrong, in a sentence. */
  message: string;
  /** What to do about it. */
  hint: string;
}

let last: ApiError | null = null;

/** Why the last sfm call could not do what it was asked, or null after a success. */
export function lastError(): ApiError | null {
  return last ? { ...last } : null;
}

export function clearError(): void {
  last = null;
}

export function setError(e: ApiError | null): void {
  last = e ? { ...e } : null;
}

/** "Can't do that here": record why, and answer false. */
export function fail(code: string, message: string, hint = ''): false {
  last = { code, message, hint };
  return false;
}

/** "Can't do that here": record why, and answer null. */
export function failNull(code: string, message: string, hint = ''): null {
  last = { code, message, hint };
  return null;
}

/** Wrong input: thrown, with what was wrong and what is allowed. */
export class SfmInputError extends Error {
  readonly hint: string;
  constructor(message: string, hint = '') {
    super(message);
    this.name = 'SfmInputError';
    this.hint = hint;
  }
}

export function bad(message: string, hint = ''): never {
  throw new SfmInputError(message, hint);
}

// ---------------------------------------------------------------- describing values

/** A short, readable picture of a value for an error message. */
export function shown(v: unknown): string {
  if (v === undefined) return 'nothing (undefined)';
  if (v === null) return 'null';
  if (typeof v === 'string') return JSON.stringify(v.length > 60 ? `${v.slice(0, 57)}...` : v);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (typeof v === 'function') return 'a function';
  if (Array.isArray(v)) return `an array (${v.length} long)`;
  try {
    const s = JSON.stringify(v);
    return s.length > 60 ? `an object ${s.slice(0, 57)}...}` : `an object ${s}`;
  } catch {
    return 'an object';
  }
}

export const quoteList = (ids: readonly string[]): string => ids.map((x) => `'${x}'`).join(', ');

/** Up to `n` ids that look like `wanted` (share a word with it, or contain it), best first. */
export function similar(wanted: string, ids: readonly string[], n = 5): string[] {
  const w = String(wanted).toLowerCase();
  const words = (s: string) => s.split(/[^a-z0-9]+/).filter((p) => p.length >= 3);
  const parts = words(w);
  const scored = ids
    .map((id) => {
      const l = id.toLowerCase();
      let score = 0;
      if (l === w) score += 100;
      if (l.includes(w) || (w.length >= 3 && w.includes(l))) score += 10;
      // A typing slip: one or two letters wrong, missing or extra.
      const d = distance(w, l);
      if (d <= Math.max(1, Math.min(2, Math.floor(w.length / 4)))) score += 30 - d * 5;
      // Words that match, or where one starts the other ('rusty' and 'rust'), count by their length.
      for (const p of parts)
        for (const q of words(l)) {
          if (p === q) score += p.length * 2;
          else if (p.startsWith(q) || q.startsWith(p)) score += Math.min(p.length, q.length);
        }
      return { id, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, n).map((x) => x.id);
}

/** How many letters must change to turn a into b (Levenshtein distance). */
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 99;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

/** "Did you mean …?" for an unknown id, or ''. */
export function didYouMean(wanted: string, ids: readonly string[]): string {
  const near = similar(wanted, ids, 4);
  return near.length ? ` Did you mean ${quoteList(near)}?` : '';
}

// ---------------------------------------------------------------- common checks

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A value from a fixed list, or throw listing the list. */
export function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string, where = ''): T {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) return value as T;
  bad(`${shown(value)} is not ${what}. Use one of: ${quoteList(allowed)}.${where ? ` ${where}` : ''}`);
}

/** A whole number (a map cell, a count), or throw. */
export function int(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value))
    bad(`${what} must be a whole number (a map cell counts from 0), not ${shown(value)}.`, 'Round it with Math.floor first.');
  return value;
}

/** A finite number, or throw. */
export function num(value: unknown, what: string, range?: readonly [number, number]): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) bad(`${what} must be a number, not ${shown(value)}.`);
  if (range && (value < range[0] || value > range[1])) bad(`${what} must be from ${range[0]} to ${range[1]}, not ${value}.`);
  return value;
}

/** A cell { x, y } with whole numbers, or throw. */
export function cellPos(value: unknown, what: string): { x: number; y: number } {
  if (!isObject(value)) bad(`${what} must be a cell like { x: 4, y: 6 }, not ${shown(value)}.`);
  return { x: int(value.x, `${what}.x`), y: int(value.y, `${what}.y`) };
}

/** A list of cells, or throw. */
export function cellList(value: unknown, what: string): { x: number; y: number }[] {
  if (!Array.isArray(value)) bad(`${what} must be a list of cells like [{ x: 4, y: 6 }, { x: 5, y: 6 }], not ${shown(value)}.`);
  return value.map((c, i) => cellPos(c, `${what}[${i}]`));
}

/**
 * A rectangle { x, y, w, h } or a list of cells, as cells. With `bounds` (the map's size) a
 * rectangle is cut to the map first, so a huge one costs nothing; one wholly off the map gives
 * just its corner, for the caller to report as off the map.
 */
export function areaCells(value: unknown, what: string, bounds?: { width: number; height: number }): { x: number; y: number }[] {
  if (Array.isArray(value)) return cellList(value, what);
  if (!isObject(value)) bad(`${what} must be a rectangle { x, y, w, h } or a list of cells [{ x, y }, …], not ${shown(value)}.`);
  const x = int(value.x, `${what}.x`);
  const y = int(value.y, `${what}.y`);
  const w = int(value.w, `${what}.w`);
  const h = int(value.h, `${what}.h`);
  if (w < 1 || h < 1) bad(`${what}.w and ${what}.h must be 1 or more, not ${w} × ${h}.`);
  const [x0, y0, x1, y1] = bounds ? [Math.max(0, x), Math.max(0, y), Math.min(bounds.width, x + w), Math.min(bounds.height, y + h)] : [x, y, x + w, y + h];
  if (x0 >= x1 || y0 >= y1) return [{ x, y }];
  const out: { x: number; y: number }[] = [];
  for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) out.push({ x: xx, y: yy });
  return out;
}

/** The ids of the open project's own textures (pixel art). */
function ownTextures(): string[] {
  return (store.getState().project?.assets ?? []).filter((a) => a.kind === 'texture').map((a) => a.id);
}

/** A texture id that exists (built-in, the sky, an opening, or one of the project's own), or throw. */
export function texture(value: unknown, what: string, allIds: () => readonly string[]): string {
  if (typeof value !== 'string' || !value) bad(`${what} must be a texture id (a string such as 'wall_brick'), not ${shown(value)}. sfm.textures() lists them.`);
  if (textureExists(value) || ownTextures().includes(value)) return value;
  bad(`"${value}" is not a texture.${didYouMean(value, [...allIds(), ...ownTextures()])} Use an id from sfm.textures(), or one of your own from sfm.art().`);
}

/** Check an options object has only the given keys. */
export function onlyKeys(value: Record<string, unknown>, allowed: readonly string[], what: string): void {
  for (const k of Object.keys(value)) {
    if (allowed.includes(k)) continue;
    const near = allowed.filter((a) => a.toLowerCase() === k.toLowerCase());
    if (!near.length) near.push(...similar(k, allowed, 1));
    bad(`${what} has no "${k}".${near.length ? ` Did you mean "${near[0]}"?` : ''} It takes: ${allowed.length ? allowed.join(', ') : 'nothing more'}.`);
  }
}
