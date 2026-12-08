/**
 * Words, name skeletons and hashes for the originality check.
 *
 * The lists of well-known names, quotations and story shapes are kept in data.ts as hashes only, never as plain text,
 * so no game, film or brand name is written in the app's code. This file has no imports on purpose:
 * tools/originality-data.ts runs it directly in Node to make data.ts, so the app and the tool always hash the same way.
 */

/** Lowercase words: accents removed, apostrophes dropped ("don't" becomes "dont"), anything else splits words. */
export function words(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['‘’`]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b' };

/**
 * The "skeleton" of a name written as one word: digits read as letters (0 as o, 3 as e…), sounds that are spelled
 * several ways made one (ph f, ck/c/q k, x ks, z s, y i), every vowel made the same and doubled letters made single.
 * Light respellings of a name share its skeleton (a changed vowel, k for c, ph for f, a doubled letter), while names
 * with other syllables do not.
 */
export function skeleton(joined: string): string {
  let s = joined.toLowerCase().replace(/[0-9]/g, (d) => LEET[d] ?? '');
  s = s
    .replace(/[^a-z]/g, '')
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/qu/g, 'kw')
    .replace(/[cq]/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/z/g, 's')
    .replace(/y/g, 'i');
  return s.replace(/[aeiou]/g, 'a').replace(/(.)\1+/g, '$1');
}

/** A 53-bit string hash (cyrb53), written as 8 base-36 characters. */
export function h53(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36).padStart(11, '0').slice(-8);
}

/** Hash of a name written as one word (lowercase letters and digits). */
export const nameKey = (joined: string): string => h53(`n:${joined}`);
/** Hash of a name's skeleton. */
export const skeletonKey = (skel: string): string => h53(`s:${skel}`);
/** Hash of a run of words (a quotation's 5-word piece, or a whole short phrase). */
export const phraseKey = (ws: readonly string[]): string => h53(`q:${ws.join(' ')}`);
/** Hash of one feature of a story's shape ("p:" premise, "t:" twist, "e:" ending). */
export const featureKey = (feature: string): string => h53(`f:${feature}`);

/** Words in a quotation piece. */
export const GRAM = 5;
/** Skeletons are compared only for names at least this long (shorter ones collide with ordinary names too often). */
export const SKELETON_MIN_NAME = 6;
export const SKELETON_MIN = 5;
