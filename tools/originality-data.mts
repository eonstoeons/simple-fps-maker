/**
 * Makes src/project/originality/data.ts: the originality check's lists of well-known names, quotations and story
 * shapes, as hashes only (no game, film, book or brand name is ever written in the app's code).
 *
 *   node tools/originality-data.mts [folder]
 *
 * The plain lists are kept out of the repository on purpose (default folder: .agents/orig/lists):
 *   names.txt   "<tier><category> <name>"  tier a: names and text, n: names only; category c p f k b t w
 *   quotes.txt  "<q|s> <words>"            2-4 words: the whole phrase; 5 or more: every 5-word piece
 *   plots.txt   "<kind> | premise features | twist features | ending features" (feature ids from structure.ts)
 * To add an entry, add it to the plain list and run this again.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GRAM, SKELETON_MIN, SKELETON_MIN_NAME, featureKey, nameKey, phraseKey, skeleton, skeletonKey, words } from '../src/project/originality/hash.ts';

const dir = process.argv[2] ?? '.agents/orig/lists';
const read = (f: string) =>
  readFileSync(join(dir, f), 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

// ---------------------------------------------------------------- names
const joined = new Map<string, string>(); // hash -> "<tier><cat>"
const spaced = new Map<string, string>(); // tier a only: the words with spaces, for text
const skel = new Map<string, string>();
for (const line of read('names.txt')) {
  const tag = line.slice(0, 2);
  const ws = words(line.slice(3));
  if (!ws.length) continue;
  const j = ws.join('');
  const put = (m: Map<string, string>, k: string) => {
    const old = m.get(k);
    // A hash already in the "everywhere" tier stays there.
    if (!old || (old[0] === 'n' && tag[0] === 'a')) m.set(k, tag);
  };
  put(joined, nameKey(j));
  if (tag[0] === 'a') put(spaced, nameKey(ws.join(' ')));
  const s = skeleton(j);
  if (j.length >= SKELETON_MIN_NAME && s.length >= SKELETON_MIN) put(skel, skeletonKey(s));
}

// ---------------------------------------------------------------- ordinary words
// English words that share a skeleton with a well-known name by chance ("choice", "channel"): a respelling check
// skips them. Learned from the app's own writing (source text, the manual and the docs), where they appear in
// lowercase as ordinary words.
const corpus: string[] = [];
const walk = (d: string) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx|md)$/.test(f) && !/originality[\/]data\.ts$/.test(p)) corpus.push(readFileSync(p, 'utf8'));
  }
};
walk('src');
walk('docs');
corpus.push(readFileSync('MANUAL.md', 'utf8'));
const ordinary = new Set<string>();
for (const text of corpus)
  for (const m of text.matchAll(/\b[a-z]{6,}\b/g)) {
    const w = m[0];
    if (ordinary.has(w) || joined.has(nameKey(w))) continue;
    const s = skeleton(w);
    if (s.length >= SKELETON_MIN && skel.has(skeletonKey(s))) ordinary.add(w);
  }

// ---------------------------------------------------------------- quotations
const grams = new Map<string, number[]>(); // hash -> quote indexes
const sizes: number[] = [];
const kinds: string[] = [];
const short = new Map<string, string>(); // hash -> "<kind><length>"
for (const line of read('quotes.txt')) {
  const kind = line[0];
  const ws = words(line.slice(2));
  if (ws.length < 2) continue;
  if (ws.length < GRAM) {
    short.set(phraseKey(ws), `${kind}${ws.length}`);
    continue;
  }
  const i = sizes.length;
  const n = ws.length - GRAM + 1;
  sizes.push(n);
  kinds.push(kind);
  for (let k = 0; k < n; k++) {
    const h = phraseKey(ws.slice(k, k + GRAM));
    const list = grams.get(h) ?? [];
    if (!list.includes(i)) list.push(i);
    grams.set(h, list);
  }
}

// ---------------------------------------------------------------- story shapes
const plots = read('plots.txt').map((line) => {
  const [kind, p, t, e] = line.split('|').map((x) => x.trim());
  const ids = (s: string, role: string) => (s ? s.split(/\s+/).map((f) => featureKey(`${role}:${f}`)) : []);
  return `${kind}|${ids(p, 'p').join(' ')}|${ids(t, 't').join(' ')}|${ids(e, 'e').join(' ')}`;
});

// ---------------------------------------------------------------- write
const pack = (m: Map<string, string>) => [...m].map(([h, v]) => `${h}${v}`).join(' ');
const wrap = (s: string) => (s.match(/.{1,150}(\s|$)/g) ?? []).map((x) => `  '${x.trimEnd()}',`).join('\n');
const out = `/**
 * The originality check's lists, as hashes only (made by tools/originality-data.mts from plain lists kept out of the
 * repository; see that file). Do not edit by hand.
 *
 * - NAMES: well-known characters, places, groups, creatures, brands and titles from games, films, books and
 *   television: "<hash><tier><category>" (tier a: checked in names and in text, n: in names only).
 * - TEXT_NAMES: the same names with their words spaced, for text (tier a only).
 * - SKELETONS: their skeletons (hash.ts skeleton), for light respellings. ORDINARY: ordinary English words that
 *   share a skeleton with one of them by chance, never taken for a respelling.
 * - GRAMS: 5-word pieces of famous quotations and slogans: "<hash>:<quote>,<quote>"; QUOTE_SIZES: pieces per quote;
 *   QUOTE_KINDS: q quotation, s slogan. SHORT: whole 2-4 word phrases, "<hash><kind><words>".
 * - PLOTS: story shapes of very famous stories, "<kind>|<premise>|<twist>|<ending>" (feature hashes).
 *
 * ${joined.size} names, ${skel.size} skeletons, ${sizes.length + short.size} quotations, ${plots.length} story shapes.
 */
// prettier-ignore
export const NAMES = [
${wrap(pack(joined))}
].join(' ');
// prettier-ignore
export const TEXT_NAMES = [
${wrap(pack(spaced))}
].join(' ');
// prettier-ignore
export const SKELETONS = [
${wrap(pack(skel))}
].join(' ');
// prettier-ignore
export const ORDINARY = [
${wrap([...ordinary].map((w) => nameKey(w)).join(' '))}
].join(' ');
// prettier-ignore
export const GRAMS = [
${wrap([...grams].map(([h, l]) => `${h}:${l.join(',')}`).join(' '))}
].join(' ');
export const QUOTE_SIZES = '${sizes.join(',')}';
export const QUOTE_KINDS = '${kinds.join('')}';
// prettier-ignore
export const SHORT = [
${wrap(pack(short))}
].join(' ');
// prettier-ignore
export const PLOTS: string[] = [
${plots.map((p) => `  '${p}',`).join('\n')}
];
`;
writeFileSync('src/project/originality/data.ts', out);
console.log(
  `ordinary ${ordinary.size} (${[...ordinary].slice(0, 40).join(' ')}), names ${joined.size}, text names ${spaced.size}, skeletons ${skel.size}, quotes ${sizes.length}+${short.size} short, grams ${grams.size}, plots ${plots.length}`,
);
