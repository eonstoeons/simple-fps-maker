/**
 * The originality check: names, text and story shapes compared with hashed lists of well-known works (data.ts), with
 * structured results in plain words. Always on: nothing in the app turns it off.
 *
 * What it can catch: a well-known character, place, group, creature, brand or title used as a name or mentioned in
 * text (also lightly respelled: a changed vowel, k for c, ph for f…); a famous quotation or slogan repeated word for
 * word; a campaign whose premise, twist and ending together follow a very famous story. What it cannot: anything not
 * on its lists, paraphrases, and resemblance in ideas rather than words. It is a limited guard, never a legal
 * clearance, and its wording must never say otherwise.
 */
import { GRAMS, NAMES, ORDINARY, PLOTS, QUOTE_KINDS, QUOTE_SIZES, SHORT, SKELETONS, TEXT_NAMES } from './data';
import { GRAM, SKELETON_MIN, SKELETON_MIN_NAME, nameKey, phraseKey, skeleton, skeletonKey, words } from './hash';
import { strongMatches, type PlotSignature, type StoryShape } from './structure';

export type OriginalityArea = 'name' | 'text' | 'structure' | 'repeat' | 'review';
/** high: clearly taken from another work; medium: too close to leave; low: worth a look, does not block. */
export type OriginalitySeverity = 'high' | 'medium' | 'low';

export interface OriginalityFinding {
  area: OriginalityArea;
  severity: OriginalitySeverity;
  /** Why, in plain words. */
  why: string;
  /** What to do about it, in plain words. */
  suggestion: string;
  /** What it is about (a name, a document, "the campaign"…), when known. */
  subject?: string;
  /** Mission index, when it is about one mission. */
  mission?: number;
}

export interface OriginalityResult {
  /** Nothing high or medium was found. */
  ok: boolean;
  findings: OriginalityFinding[];
}

/** The honest note shown with every originality summary. */
export const ORIGINALITY_NOTE =
  'The originality check compares names, lines and story shapes with a built-in list of well-known games, films, books, shows and brands, and with your earlier campaigns. It is a limited guard, not a search of every work ever made, and not a legal clearance.';

export const resultOf = (findings: OriginalityFinding[]): OriginalityResult => ({
  ok: findings.every((f) => f.severity === 'low'),
  findings,
});

// ---------------------------------------------------------------- the lists, read once

interface Tables {
  names: Map<string, string>;
  /** Ordinary English words that share a skeleton with a well-known name by chance. */
  ordinary: Set<string>;
  textNames: Map<string, string>;
  skeletons: Map<string, string>;
  grams: Map<string, number[]>;
  sizes: number[];
  kinds: string;
  short: Map<string, string>;
  plots: PlotSignature[];
}
let tables: Tables | null = null;

const tagged = (s: string): Map<string, string> =>
  new Map(
    s
      .split(' ')
      .filter(Boolean)
      .map((x) => [x.slice(0, 8), x.slice(8)]),
  );

function lists(): Tables {
  if (tables) return tables;
  tables = {
    names: tagged(NAMES),
    ordinary: new Set(ORDINARY.split(' ').filter(Boolean)),
    textNames: tagged(TEXT_NAMES),
    skeletons: tagged(SKELETONS),
    grams: new Map(
      GRAMS.split(' ')
        .filter(Boolean)
        .map((x) => [x.slice(0, 8), x.slice(9).split(',').map(Number)]),
    ),
    sizes: QUOTE_SIZES.split(',').map(Number),
    kinds: QUOTE_KINDS,
    short: tagged(SHORT),
    plots: PLOTS.map((p) => {
      const [kind, premise, twist, ending] = p.split('|').map((x) => x.split(' ').filter(Boolean));
      return { kind: kind[0], premise, twist, ending };
    }),
  };
  return tables;
}

const WHAT: Record<string, string> = {
  c: 'a well-known character',
  p: 'a well-known place',
  f: 'a well-known group, company or people',
  k: 'a well-known creature',
  b: 'a brand name',
  t: 'the title of a well-known work',
  w: 'a well-known invented item or term',
};
const what = (tag: string) => WHAT[tag[1]] ?? 'a well-known name';
const FROM = 'from another game, film, book or show';

// ---------------------------------------------------------------- names

/** The words of a text as written (capitals kept), lined up with words(). */
function casedWords(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['‘’`]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
}

/** Words written with a capital in the middle of a sentence (names, most likely), lowercased. */
function properNouns(text: string): Set<string> {
  const out = new Set<string>();
  for (const sentence of text.split(/[.!?:;"“”\n]+/)) {
    const ws = casedWords(sentence);
    for (let i = 1; i < ws.length; i++) if (/^[A-Z][a-z]/.test(ws[i])) out.add(ws[i].toLowerCase());
  }
  return out;
}

/**
 * Is this name original? A finding when the name, or a run of up to four of its words, is a well-known name from
 * another work (written together or apart: "Blackmesa" and "Black Mesa" alike), or a light respelling of one.
 */
export function checkName(name: string, subject?: string): OriginalityFinding[] {
  const t = lists();
  const ws = words(name);
  const cased = casedWords(name);
  let respelled: string | null = null;
  for (let i = 0; i < ws.length; i++)
    for (let j = i + 1; j <= Math.min(ws.length, i + 4); j++) {
      const joined = ws.slice(i, j).join('');
      const exact = t.names.get(nameKey(joined));
      if (exact)
        return [
          {
            area: 'name',
            severity: 'high',
            why: `"${name}" is, or contains, the name of ${what(exact)} ${FROM}.`,
            suggestion: 'Make a different one: a new name is picked.',
            subject: subject ?? name,
          },
        ];
      // Respellings: one capitalised word (not an ordinary English word that only happens to share a skeleton), or
      // two or three capitalised words written as one ("Blak Mesa"). Lowercase words and phrases are left out: they
      // land on a famous skeleton by chance too often.
      const capitals = cased.slice(i, j).every((w) => /^[A-Z0-9]/.test(w));
      const proper = capitals && (j === i + 1 ? joined.length >= SKELETON_MIN_NAME && !t.ordinary.has(nameKey(joined)) : j - i <= 3 && joined.length >= 8);
      if (!respelled && proper) {
        const s = skeleton(joined);
        if (s.length >= SKELETON_MIN) respelled = t.skeletons.get(skeletonKey(s)) ?? null;
      }
    }
  if (respelled)
    return [
      {
        area: 'name',
        severity: 'high',
        why: `"${name}" looks like a light respelling of ${what(respelled)} ${FROM}. Changing a letter or two does not make a name new.`,
        suggestion: 'Make a different one: a new name is picked.',
        subject: subject ?? name,
      },
    ];
  return [];
}

/** Is this name free of well-known names? */
export const isOriginalName = (name: string): boolean => checkName(name).length === 0;

// ---------------------------------------------------------------- text

const clip = (ws: string[]) => (ws.length > 14 ? `${ws.slice(0, 14).join(' ')}…` : ws.join(' '));

/**
 * Does this text repeat a famous quotation or slogan word for word, or mention a well-known name from another work?
 * A long quotation counts when at least seven of its words in a row (three 5-word pieces) are repeated, or all of it
 * when it is shorter; short famous phrases (two to four words) count as a whole.
 * `names: false` leaves the name part out (for strings already checked as names).
 */
export function checkText(text: string, subject?: string, options: { names?: boolean } = {}): OriginalityFinding[] {
  const t = lists();
  const ws = words(text);
  const out: OriginalityFinding[] = [];
  const seen = new Set<string>();
  const add = (f: OriginalityFinding, key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    out.push(f);
  };
  // Famous quotations: 5-word pieces, counted per quotation.
  const hits = new Map<number, { count: number; from: number; to: number }>();
  for (let k = 0; k + GRAM <= ws.length; k++) {
    const qs = t.grams.get(phraseKey(ws.slice(k, k + GRAM)));
    if (!qs) continue;
    for (const q of qs) {
      const h = hits.get(q) ?? { count: 0, from: k, to: k + GRAM };
      h.count++;
      h.to = k + GRAM;
      hits.set(q, h);
    }
  }
  for (const [q, h] of hits)
    if (h.count >= Math.min(3, t.sizes[q])) {
      const slogan = t.kinds[q] === 's';
      add(
        {
          area: 'text',
          severity: 'high',
          why: `This repeats ${slogan ? 'a well-known advertising slogan' : 'a famous quotation from a film, game, book or speech'} word for word: "${clip(ws.slice(h.from, h.to))}".`,
          suggestion: 'Make a different one, or say it again in this character’s own words.',
          subject,
        },
        `q${q}`,
      );
    }
  // Short famous phrases, as a whole.
  for (let n = 2; n < GRAM; n++)
    for (let k = 0; k + n <= ws.length; k++) {
      const piece = ws.slice(k, k + n);
      const tag = t.short.get(phraseKey(piece));
      if (!tag || Number(tag.slice(1)) !== n) continue;
      add(
        {
          area: 'text',
          severity: 'medium',
          why: `"${piece.join(' ')}" is ${tag[0] === 's' ? 'a well-known advertising slogan' : 'a famous line from a film, game, book or speech'}.`,
          suggestion: 'Make a different one, or say it another way.',
          subject,
        },
        `s${piece.join(' ')}`,
      );
    }
  if (options.names === false) return out;
  let proper_: Set<string> | null = null;
  const proper = () => (proper_ ??= properNouns(text));
  // Well-known names mentioned in the text: a word, or up to four words in a row.
  for (let i = 0; i < ws.length; i++)
    for (let j = i + 1; j <= Math.min(ws.length, i + 4); j++) {
      const piece = ws.slice(i, j);
      const tag = t.textNames.get(nameKey(piece.join(' ')));
      if (tag) {
        add(
          {
            area: 'name',
            severity: 'high',
            why: `The text mentions "${piece.join(' ')}", ${what(tag)} ${FROM}.`,
            suggestion: 'Make a different one: the name is replaced with one made for this world.',
            subject,
          },
          `n${piece.join(' ')}`,
        );
        continue;
      }
      // A single long name-like word (capitalised mid-sentence) that is a light respelling.
      if (j === i + 1 && piece[0].length >= 7 && proper().has(piece[0]) && !t.ordinary.has(nameKey(piece[0]))) {
        const s = skeleton(piece[0]);
        const sk = s.length >= SKELETON_MIN + 1 ? t.skeletons.get(skeletonKey(s)) : undefined;
        if (sk && sk[0] === 'a')
          add(
            {
              area: 'name',
              severity: 'medium',
              why: `"${piece[0]}" looks like a light respelling of ${what(sk)} ${FROM}.`,
              suggestion: 'Make a different one: the word is replaced with one made for this world.',
              subject,
            },
            `r${piece[0]}`,
          );
      }
    }
  return out;
}

// ---------------------------------------------------------------- story shape

const KIND: Record<string, string> = { g: 'game', f: 'film or television story', b: 'book' };

/** Does this story's shape (premise, twist and ending together) closely follow a very famous story? */
export function checkShape(shape: StoryShape, subject = 'the campaign'): OriginalityFinding[] {
  const m = strongMatches(shape, lists().plots);
  if (!m.length) return [];
  return [
    {
      area: 'structure',
      severity: 'medium',
      why: `The shape of this story (its kind of premise, its kind of twist and its kind of ending, all together) closely follows a very famous ${KIND[m[0].kind] ?? 'story'}. Each idea alone is fine; all three together are too familiar.`,
      suggestion: 'Make a different one: a different twist or a different ending, so the story goes its own way.',
      subject,
    },
  ];
}

// ---------------------------------------------------------------- whole objects (a campaign bible, a written mission)

/** Keys whose strings are names. */
const NAME_KEYS = new Set(['name', 'title', 'author', 'region', 'seat', 'landmark']);
/** Keys never worth checking (ids, settings, choices from fixed lists). */
const SKIP_KEYS = new Set(['id', 'missionId', 'authorId', 'speaker', 'refs', 'keywords', 'seed', 'code', 'canon', 'truth', 'kind', 'type', 'role']);

/**
 * Check every string in a generated object: name-like strings (names, titles, authors, and any short capitalised
 * text) as names, longer text for quotations and names. Ids and fixed choices (all lowercase, no spaces) are skipped.
 * Each finding's subject is the string's place in the object, or `label(path)` when given.
 */
export function checkStrings(root: unknown, options: { mission?: number; label?: (path: string, value: string) => string } = {}): OriginalityFinding[] {
  const out: OriginalityFinding[] = [];
  const done = new Set<string>();
  const visit = (v: unknown, path: string, key: string) => {
    if (typeof v === 'string') {
      const s = v.trim();
      if (!s || done.has(s) || /^[a-z0-9_:./-]+$/.test(s)) return;
      done.add(s);
      const subject = options.label ? options.label(path, s) : path;
      const n = s.split(/\s+/).length;
      const asName = NAME_KEYS.has(key) || (n <= 4 && /^[A-Z]/.test(s));
      const found = asName ? checkName(s, subject) : [];
      // A name-like string had its names checked already: only quotations are left to look for.
      const text = n >= 2 ? checkText(s, subject, { names: !asName }) : [];
      for (const f of [...found, ...text]) out.push(options.mission !== undefined ? { ...f, mission: options.mission } : f);
      return;
    }
    if (Array.isArray(v)) v.forEach((x, i) => visit(x, `${path}[${i}]`, key));
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (!SKIP_KEYS.has(k)) visit(x, path ? `${path}.${k}` : k, k);
  };
  visit(root, '', '');
  return out;
}

/** Most findings kept in one result (a 100-mission campaign with a systematic problem would list it hundreds of times). */
export const MAX_FINDINGS = 150;

export function capped(findings: OriginalityFinding[]): OriginalityFinding[] {
  if (findings.length <= MAX_FINDINGS) return findings;
  return [
    ...findings.slice(0, MAX_FINDINGS),
    {
      area: 'review',
      severity: 'low',
      why: `${findings.length - MAX_FINDINGS} more findings like these are not listed.`,
      suggestion: 'Fix the ones above first, then check again.',
    },
  ];
}
