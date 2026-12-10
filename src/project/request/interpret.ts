/**
 * The offline reader for "Describe exactly what you want" (types.ts says what it makes). It is a rule-based parser,
 * not a language model: it reads the text a sentence and a clause at a time, in this order:
 *
 * 1. quotes are taken out first (a line of dialogue or a title), so their words are not read as instructions;
 * 2. numbers written as words become digits; spans ("the last three maps", "the first two") are found and taken out,
 *    so "15 maps, the last three being boss fights" counts 15 maps and three bosses at the end, not 3 maps;
 * 3. counts are tied to the noun they count (maps, campaigns, bosses, arenas, horde maps, chapters, enemy kinds…),
 *    with exactly / at least / at most / between;
 * 4. negative instructions ("avoid zombies", "no checkpoints", "mutants instead of zombies") are found before the
 *    genre is scored, so an avoided word never picks the genre;
 * 5. the genre, a second genre, the kind of horror, styles and settings are scored from the words left;
 * 6. the story: who the player is, named people and their roles, events with where they happen, a twist and who is
 *    behind it, when the villain may be revealed, the ending, a sequel hook, how it is told (recordings…), quotes;
 * 7. requirements, conflicts and what the app cannot do are listed in plain sentences.
 *
 * Deterministic: the same text always gives the same result.
 */
import { GENRE_IDS, type GenreId, type HorrorKind } from '../campaigngen/types';
import type { CastRole, StructureId } from '../campaigngen/story/types';
import type { At, BriefEvent, BriefLine, BriefPerson, CampaignBrief, CampaignPart, Count, Interpretation, Requirement, Span } from './types';
import {
  COUNT_PHRASES,
  ENDING_WORDS,
  ENEMY_GROUP_NAMES,
  ENEMY_WORDS,
  EVENT_VERBS,
  GENRE_WORDS,
  HORROR_WORDS,
  KIN_WORDS,
  NOT_NAMES,
  NUMBER_WORDS,
  ORDINALS,
  ROLE_WORDS,
  STRUCTURE_WORDS,
  TITLES,
  VERB_YOU,
} from './words';

export type ReadMode = 'campaign' | 'pack';

const GENRE_NAME: Record<GenreId, string> = {
  zombie: 'Zombie',
  horror: 'Horror',
  military: 'Military',
  scifi: 'Sci-fi',
  fantasy: 'Fantasy',
  ancient: 'Ancient',
  prehistoric: 'Prehistoric',
  industrial: 'Industrial',
  postapoc: 'Post-apocalyptic',
  urban: 'Urban',
  western: 'Western',
  hell: 'Hell',
  wilderness: 'Wilderness',
};

interface Sentence {
  /** As written (quotes replaced by ⟦n⟧). */
  orig: string;
  /** Lower case, numbers as digits, spans and avoided phrases blanked as they are used. */
  low: string;
  index: number;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const has = (s: string, phrase: string) => new RegExp(`(^|[^a-z0-9])${esc(phrase)}($|[^a-z0-9])`).test(s);
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const clip = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const NUM = '(\\d+)';

/** Digits for number words ("twelve" → 12, "a dozen" → 12, "twenty-five" → 25). */
export function digits(s: string): string {
  let out = s;
  for (const [re, d] of COUNT_PHRASES) out = out.replace(re, d);
  out = out.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[- ](one|two|three|four|five|six|seven|eight|nine)\b/g, (_m, a, b) =>
    String(NUMBER_WORDS[a] + NUMBER_WORDS[b]),
  );
  out = out.replace(/\b([a-z]+)\b/g, (w) => (w in NUMBER_WORDS && w !== 'single' ? String(NUMBER_WORDS[w]) : w));
  out = out.replace(/\ba single\b/g, '1');
  return out;
}

/** Split into sentences (quotes kept whole, abbreviations like "Dr." kept with their word). */
function sentences(text: string): { list: Sentence[]; quotes: string[] } {
  const quotes: string[] = [];
  let t = text.replace(/\r/g, '');
  t = t.replace(/[“"]([^”"\n]{1,400})[”"]/g, (_m, q: string) => {
    quotes.push(q.trim());
    return `⟦${quotes.length - 1}⟧`;
  });
  t = t.replace(/[‘']([A-Z][^’'\n]{1,80})[’']/g, (m, q: string) => {
    // 'Single quoted titles' only when they look like a title (start with a capital, no apostrophe words inside).
    if (/\b(s|t|re|ll|ve|d|m)\b/.test(q.slice(0, 2))) return m;
    quotes.push(q.trim());
    return `⟦${quotes.length - 1}⟧`;
  });
  const abbrev = new RegExp(`\\b(${TITLES.join('|')}|St|e\\.g|i\\.e|vs|etc)\\.`, 'g');
  t = t.replace(abbrev, (_m, a: string) => `${a}§`);
  const raw = t
    .split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9⟦(“"‘'-])|(?<=[.!?])$/)
    .map((x) => x.replace(/§/g, '.').replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim())
    .filter((x) => x && x !== '.');
  const list = raw.map((orig, index) => ({ orig, low: digits(orig.toLowerCase()), index }));
  return { list, quotes };
}

const blank = (s: string, a: number, b: number) => s.slice(0, a) + ' '.repeat(b - a) + s.slice(b);

// ------------------------------------------------------------------------------------------------ positions

/** "the 3rd mission", "mission 3", "map three", "the third map" → 2 (0-based). */
function missionNumber(low: string): number | undefined {
  const m =
    /\b(?:mission|map|level|stage|chapter|episode) (?:number )?(\d+)\b/.exec(low) ??
    /\b(\d+)(?:st|nd|rd|th) (?:mission|map|level|stage)\b/.exec(low) ??
    new RegExp(`\\b(?:the )?(${Object.keys(ORDINALS).join('|')}) (?:mission|map|level|stage)\\b`).exec(low);
  if (!m) return undefined;
  const v = /^\d+$/.test(m[1]) ? Number(m[1]) : ORDINALS[m[1]];
  return v >= 1 ? v - 1 : undefined;
}

/** Where a sentence says something happens. */
function positionIn(low: string): At | undefined {
  const n = missionNumber(low);
  if (n !== undefined && !/\bfirst (?:mission|map|level)s?\b.*\b(?:through|to)\b/.test(low)) {
    if (/\b(?:first) (?:mission|map|level|stage)\b/.test(low)) return { mission: 0 };
    return { mission: n };
  }
  if (/\b(?:the )?(?:last|final) (?:mission|map|level|stage)\b|\bat the (?:very )?end\b|\bin the end\b|\bfinale\b|\bclimax\b|\bfinally\b/.test(low))
    return { fromEnd: 0 };
  if (/\b(?:second[- ]to[- ]last|penultimate)\b/.test(low)) return { fromEnd: 1 };
  if (/\bhalfway\b|\bmidway\b|\bin the middle\b|\bmid[- ]campaign\b|\bmidpoint\b|\bhalf way\b/.test(low)) return { fraction: 0.5 };
  if (/\b(?:at the (?:very )?(?:start|beginning)|in the beginning|at first|to begin with|opens with|opening mission|first mission|starts? (?:with|in|by))\b/.test(low))
    return { mission: 0 };
  if (/\bearly (?:on|in the campaign)\b/.test(low)) return { fraction: 0.2 };
  if (/\blater on\b|\blate in the (?:campaign|story)\b|\btowards? the end\b|\bnear the end\b/.test(low)) return { fraction: 0.8 };
  if (/\b(?:two|2)[- ]thirds\b/.test(low)) return { fraction: 0.66 };
  if (/\b(?:one|a)[- ]third\b/.test(low)) return { fraction: 0.33 };
  return undefined;
}

const SPAN_RE = /\b(?:the )?(first|opening|last|final|closing|middle) (\d+)(?: (maps|levels|missions|stages|ones|chapters))?\b/g;

/** Spans ("the first three", "the final two maps"), taken out of the sentence so their numbers are not counted. */
function takeSpans(s: Sentence): { span: Span; at: number; end: number; text: string }[] {
  const out: { span: Span; at: number; end: number; text: string }[] = [];
  for (const m of s.low.matchAll(SPAN_RE)) {
    const k = Number(m[2]);
    if (!k || k > 100) continue;
    const first = m[1] === 'first' || m[1] === 'opening';
    if (m[1] === 'middle') continue;
    const span: Span = first ? { from: { mission: 0 }, to: { mission: k - 1 } } : { from: { fromEnd: k - 1 }, to: { fromEnd: 0 } };
    out.push({ span, at: m.index!, end: m.index! + m[0].length, text: m[0] });
  }
  for (const x of out) s.low = blank(s.low, x.at, x.end);
  return out;
}

// ------------------------------------------------------------------------------------------------ counts

const QUAL = '(exactly|precisely|only|just|at least|no fewer than|no less than|a minimum of|minimum of|at most|no more than|up to|a maximum of|maximum of|around|about|roughly|approximately|over|more than|fewer than|less than)?\\s*';
const ADJ_WORDS = new Set(
  'major big huge massive epic small large short long separate bonus extra additional different unique distinct main story full whole complete standalone single new optional secret hidden side original recurring tough hard easy brutal challenging scary dark creepy linear survival multiplayer playable final'.split(
    ' ',
  ),
);

function countOf(q: string | undefined, a: number, b?: number): Count {
  if (b !== undefined) return { min: Math.min(a, b), max: Math.max(a, b) };
  switch ((q ?? '').trim()) {
    case 'at least':
    case 'no fewer than':
    case 'no less than':
    case 'a minimum of':
    case 'minimum of':
      return { min: a };
    case 'more than':
    case 'over':
      return { min: a + 1 };
    case 'at most':
    case 'no more than':
    case 'up to':
    case 'a maximum of':
    case 'maximum of':
      return { max: a };
    case 'fewer than':
    case 'less than':
      return { max: a - 1 };
    default:
      return { exact: a };
  }
}
export const countWords = (c: Count, one: string, many = `${one}s`): string =>
  c.exact !== undefined
    ? `exactly ${c.exact} ${c.exact === 1 ? one : many}`
    : c.min !== undefined && c.max !== undefined
      ? `${c.min} to ${c.max} ${many}`
      : c.min !== undefined
        ? `at least ${c.min} ${c.min === 1 ? one : many}`
        : `at most ${c.max} ${c.max === 1 ? one : many}`;

interface Found {
  noun: 'maps' | 'campaign' | 'bosses' | 'arenas' | 'deathmatch' | 'team' | 'horde' | 'chapters' | 'enemyKinds' | 'enemies' | 'weapons' | 'floors' | 'playable' | 'characters' | 'modes' | 'waves';
  count: Count;
  text: string;
  at: number;
  /** Words before the noun ("separate 5-map survival"), for campaign roles. */
  adj: string;
}

const NOUNS: [RegExp, Found['noun']][] = [
  [/^(?:multiplayer )?(?:arenas?|multiplayer maps?|multiplayer levels?|pvp maps?)/, 'arenas'],
  [/^(?:team deathmatch|tdm|team)(?: maps?| arenas?| levels?| modes?)?/, 'team'],
  [/^deathmatch(?: maps?| arenas?| levels?| modes?)?/, 'deathmatch'],
  [/^(?:horde|wave survival|survival wave)(?: maps?| modes?| levels?| arenas?)?/, 'horde'],
  [/^waves?\b/, 'waves'],
  [/^boss(?:es)?(?: fights?| encounters?| battles?| levels?| maps?)?/, 'bosses'],
  [/^(?:chapters?|acts?|episodes?)\b/, 'chapters'],
  [/^(?:enemy (?:types?|kinds?|varieties|variants)|kinds of enem(?:y|ies)|types of enem(?:y|ies)|different enem(?:y|ies)|enemy species)/, 'enemyKinds'],
  [/^(?:enem(?:y|ies)|monsters?|creatures?|zombies?|demons?|aliens?|mutants?)\b/, 'enemies'],
  [/^(?:weapons?|guns?)\b/, 'weapons'],
  [/^(?:floors?|storeys?|stories high|levels? high|levels? deep)\b/, 'floors'],
  [/^(?:playable characters?|player characters?|protagonists?|heroes|player heroes)\b/, 'playable'],
  [/^(?:characters?|npcs?|people|survivors)\b/, 'characters'],
  [/^(?:game modes?|modes?)\b/, 'modes'],
  [/^(?:maps?|levels?|missions?|stages?)\b/, 'maps'],
];

/** Every "N things" in a sentence, tied to what it counts. */
function counts(s: Sentence): Found[] {
  const out: Found[] = [];
  const low = s.low;
  const re = new RegExp(`${QUAL}(?:between ${NUM} and ${NUM}|${NUM}(?:\\s*(?:-|–|to)\\s*${NUM})?)(?:[- ]|\\s+)`, 'g');
  for (const m0 of low.matchAll(re)) {
    const a = Number(m0[2] ?? m0[4]);
    const b = m0[3] !== undefined ? Number(m0[3]) : m0[5] !== undefined ? Number(m0[5]) : undefined;
    if (!Number.isFinite(a)) continue;
    // The noun right after the number, or after up to three words that describe it ("2 major boss fights", "6 horror
    // missions"); a creature word in front of a map word describes the maps ("8 zombie maps": 8 maps, not 8 zombies).
    let rest = low.slice(m0.index! + m0[0].length);
    let adjText = '';
    let noun: Found['noun'] | null = null;
    let nounText = '';
    for (let k = 0; k <= 3 && !noun; k++) {
      for (const [nr, kind] of NOUNS) {
        const mm = nr.exec(rest);
        if (!mm) continue;
        const single = kind === 'enemies' && !/s$/.test(mm[0]) && /^[ -](?:maps?|levels?|missions?|stages?|campaign|arenas?)\b/.test(rest.slice(mm[0].length));
        if (single) break;
        noun = kind;
        nounText = mm[0];
        break;
      }
      if (noun) break;
      const w = /^([a-z][a-z'-]*)[ -]/.exec(rest);
      if (!w || /^(?:of|with|and|in|on|each|per|for|to|or|the|a|an|at|than|times|more|less|fewer|days|hours|minutes|seconds|percent|years)$/.test(w[1])) break;
      if (k >= 1 && !ADJ_WORDS.has(w[1]) && !GENRE_IDS.some((g) => w[1].startsWith(g.slice(0, 4)))) break;
      adjText += w[0];
      rest = rest.slice(w[0].length);
    }
    if (!noun) continue;
    const m = Object.assign([...m0], { index: m0.index, 0: m0[0] + adjText, 6: adjText }) as unknown as RegExpMatchArray;
    // "a 12-map campaign": the count is the campaign's maps.
    if (noun === 'maps') {
      const after = rest.slice(nounText.length);
      const camp = /^(?:[ -](?:[a-z-]+ ){0,3}?)?(?:campaign|story|episode|adventure|run)\b/.exec(after);
      if (camp && /^[ -]/.test(after) && !/^\s*(?:of|in|for|with)\b/.test(after)) {
        out.push({ noun: 'campaign', count: countOf(m[1], a, b), text: (m[0] + nounText + camp[0]).trim(), at: m.index!, adj: (m[6] ?? '') + camp[0] });
        continue;
      }
    }
    out.push({ noun, count: countOf(m[1], a, b), text: (m[0] + nounText).trim(), at: m.index!, adj: m[6] ?? '' });
  }
  // "a campaign of 12 maps" / "a campaign with 10 levels"
  for (const m of low.matchAll(new RegExp(`\\b(?:(bonus|extra|survival|second|separate|side|secret|main) )?campaign (?:of|with|that has|containing|made of|lasting) ${QUAL}${NUM} (?:maps|levels|missions|stages)`, 'g'))) {
    if (out.some((f) => Math.abs(f.at - m.index!) < 30 && f.noun === 'maps')) {
      const f = out.find((x) => Math.abs(x.at - m.index!) < 40 && x.noun === 'maps')!;
      f.noun = 'campaign';
      f.adj = m[1] ?? '';
    } else out.push({ noun: 'campaign', count: countOf(m[2], Number(m[3])), text: m[0], at: m.index!, adj: m[1] ?? '' });
  }
  // "8 missions long"
  for (const m of low.matchAll(/\b(\d+) (?:maps|levels|missions|stages) long\b/g))
    if (!out.some((f) => f.at <= m.index! && f.at + f.text.length >= m.index!)) out.push({ noun: 'maps', count: { exact: Number(m[1]) }, text: m[0], at: m.index!, adj: '' });
  return out;
}

// ------------------------------------------------------------------------------------------------ negatives

interface Neg {
  what: string;
  instead?: string;
  text: string;
}

/** Things asked to be left out, and what to use instead. Blanks them out of the sentence. */
function negatives(s: Sentence): Neg[] {
  const out: Neg[] = [];
  const low = s.low;
  const term = '([a-z][a-z \\-]{1,40}?)(?=[.,;:!?)]|$| and | but | so | instead| use | please| at all| anywhere| in (?:the|any|this)\\b| on (?:the|any)\\b| for )';
  const pats: [RegExp, (m: RegExpMatchArray) => Neg | null][] = [
    [new RegExp(`\\breplace (?:the |all )?${term} with ${term}`, 'g'), (m) => ({ what: m[1], instead: m[2], text: m[0] })],
    [new RegExp(`\\b(?:use |with |have |make them )?([a-z][a-z \\-]{1,30}?) instead of (?:the |any )?${term}`, 'g'), (m) => ({ what: m[2], instead: m[1], text: m[0] })],
    [
      new RegExp(`\\b(?:avoid|exclude|skip|leave out|without|no more|not any|none of the|forget|ban)\\s+(?:the |any |all )?${term}`, 'g'),
      (m) => ({ what: m[1], text: m[0] }),
    ],
    [
      new RegExp(`\\b(?:don't|do not|dont|never|shouldn't|should not|won't|will not)\\s+(?:use|include|add|have|want|put in|put|give|show|spawn|feature|need)\\s+(?:the |any |a |an )?${term}`, 'g'),
      (m) => ({ what: m[1], text: m[0] }),
    ],
    [new RegExp(`(?:^|[,;] |\\. |\\band )no ${term}`, 'g'), (m) => ({ what: m[1], text: m[0] })],
  ];
  let cur = low;
  for (const [re, f] of pats)
    for (const m of [...cur.matchAll(re)]) {
      const n = f(m);
      if (!n) continue;
      n.what = n.what.trim().replace(/^(?:the|any|all) /, '');
      if (n.instead) n.instead = n.instead.trim().replace(/^(?:use|the|some|with) /, '');
      // "no more than 5", "without fail": not things.
      if (/^\d|^(?:more|less|fewer|than|fail|doubt|question|matter|need)\b/.test(n.what)) continue;
      out.push(n);
      cur = blank(cur, m.index!, m.index! + m[0].length);
    }
  // "Use mutants instead." with what to replace in the sentence before (joined by the caller).
  for (const m of [...cur.matchAll(/\b(?:use|have|make it|go with|try) ([a-z][a-z \-]{1,30}?) instead\b/g)]) {
    out.push({ what: '', instead: m[1].trim(), text: m[0] });
    cur = blank(cur, m.index!, m.index! + m[0].length);
  }
  s.low = cur;
  return out;
}

function enemyGroups(phrase: string): string[] {
  const p = ` ${phrase.toLowerCase()} `;
  const out: string[] = [];
  for (const [w, groups] of ENEMY_WORDS) if (has(p, w)) out.push(...groups);
  return [...new Set(out)];
}

// ------------------------------------------------------------------------------------------------ people

const ROLE_OF = (phrase: string): CastRole | null => {
  const p = phrase.toLowerCase();
  for (const [w, r] of ROLE_WORDS) if (has(p, w)) return r;
  return null;
};

interface NameHit {
  title: string;
  name: string;
  at: number;
  sentence: number;
}

const TITLE_RE = TITLES.map(esc).join('|');
const NAME_RE = new RegExp(`\\b(?:(${TITLE_RE})\\.?\\s+)?([A-Z][a-z]+(?:[-'’][A-Z]?[a-z]+)?(?:\\s+(?:van |de |von |al-|o')?[A-Z][a-z]+(?:[-'’][A-Z]?[a-z]+)?)?)\\b`, 'g');

function names(list: Sentence[], protagonistName: string): NameHit[] {
  const out: NameHit[] = [];
  for (const s of list) {
    for (const m of s.orig.matchAll(NAME_RE)) {
      const title = m[1] ?? '';
      let name = m[2];
      const words = name.split(/\s+/);
      // Leading words that are never names ("Make Hale…", "Have Mara…") are dropped.
      while (words.length && NOT_NAMES.has(words[0])) words.shift();
      if (!words.length) continue;
      name = words.join(' ');
      if (words.every((w) => NOT_NAMES.has(w))) continue;
      if (words.some((w) => (GENRE_IDS as readonly string[]).includes(w.toLowerCase()))) continue;
      const atStart = m.index === 0 || /^[\s"“(]*$/.test(s.orig.slice(0, m.index));
      // A single capitalised word at the start of a sentence is only a name with a title or a speaking verb after it.
      if (!title && atStart && words.length === 1 && !new RegExp(`^${esc(name)}\\s+(?:says|said|is|was|tells|asks|warns|dies|betrays|has|will|must|can|knows|wants|sends|leads|works|runs|appears|turns|helps|lies)\\b`).test(s.orig.slice(m.index! + (m[0].length - m[2].length)))) continue;
      if (/^(?:I|Ok|Okay)$/.test(name)) continue;
      out.push({ title, name, at: m.index!, sentence: s.index });
    }
  }
  // One entry per person: "Dr. Elena Voss" and later "Voss" are the same.
  const people: NameHit[] = [];
  for (const h of out) {
    const last = h.name.split(' ').pop()!;
    const first = h.name.split(' ')[0];
    const same = people.find((p) => p.name === h.name || p.name.split(' ').pop() === last || p.name.split(' ')[0] === first);
    if (same) {
      if (h.name.length > same.name.length) same.name = h.name;
      if (!same.title && h.title) same.title = h.title;
    } else if (h.name !== protagonistName) people.push({ ...h });
  }
  return people;
}

// ------------------------------------------------------------------------------------------------ re-voicing

/** Third person about the player → second person ("the protagonist discovers his notes" → "you discover your notes"). */
export function toYou(text: string, player: { name: string; pronoun: string }): string {
  let t = ` ${text.trim()} `;
  const refs = ['the protagonist', 'the main character', 'the hero', 'the heroine', 'the player character', 'the player', 'our hero', 'the scientist'];
  if (player.name) refs.unshift(player.name, player.name.split(' ')[0]);
  for (const r of refs) t = t.replace(new RegExp(`(^|[^A-Za-z])${esc(r)}(?=[^A-Za-z])`, 'gi'), '$1you');
  if (player.pronoun === 'he') t = t.replace(/\bhimself\b/gi, 'yourself').replace(/\bhim\b/gi, 'you').replace(/\bhis\b/gi, 'your').replace(/\bhe\b/gi, 'you');
  else if (player.pronoun === 'she') t = t.replace(/\bherself\b/gi, 'yourself').replace(/\bshe\b/gi, 'you').replace(/\bher (?=[a-z])/gi, 'your ').replace(/\bher\b/gi, 'you');
  // "you discovers" → "you discover"; "you gradually realizes" → "you gradually realize".
  t = t.replace(/\byou ((?:[a-z]+ly )?)([a-z]+)\b/gi, (m, adv: string, v: string) => {
    const w = VERB_YOU[v.toLowerCase()];
    return w ? `you ${adv}${w}` : m;
  });
  t = t.replace(/\byou (?:am|is)\b/gi, 'you are');
  t = t.trim().replace(/\s+/g, ' ');
  return cap(t.replace(/^you\b/, 'You'));
}

/** "Have the story unfold…", "Make the protagonist realize that…" → the part that tells what happens. */
function stripInstruction(t: string): string {
  return t
    .replace(/^(?:please\s+)?(?:make|have|let)\s+(?:it so\s+)?(?:that\s+)?/i, '')
    .replace(/^(?:i want|i'd like|i would like)\s+(?:it\s+)?(?:so\s+)?(?:that\s+)?/i, '')
    .replace(/^(?:there should be|it should be)\s+/i, '')
    .trim();
}

const sentenceEnd = (t: string) => (/[.!?…]$/.test(t) ? t : `${t}.`);

// ------------------------------------------------------------------------------------------------ the reader

export function interpret(text: string, o: { mode?: ReadMode } = {}): Interpretation {
  const mode = o.mode ?? 'campaign';
  const res: Interpretation = {
    text,
    settings: [],
    campaigns: [],
    pack: { included: [] },
    brief: { text: text.slice(0, 8000) },
    requirements: [],
    conflicts: [],
    unsupported: [],
    notes: [],
  };
  if (!text.trim()) return res;
  const { list, quotes } = sentences(text);
  const brief = res.brief;
  const set = (field: string, value: unknown, source: string, explicit = true) => {
    const old = res.settings.find((x) => x.field === field);
    // An outright choice wins over a style's suggestion; the first outright one wins over a later one (said again).
    if (old && (old.explicit || !explicit)) {
      if (old.explicit && explicit && JSON.stringify(old.value) !== JSON.stringify(value) && field !== 'genre2')
        res.conflicts.push(`"${clip(old.source, 50)}" and "${clip(source, 50)}" ask for different ${FIELD_WORDS[field] ?? field}; the first is used.`);
      return;
    }
    if (old) res.settings.splice(res.settings.indexOf(old), 1);
    res.settings.push({ field, value, source: clip(source, 120), explicit });
  };
  const req = (r: Requirement) => {
    if (!res.requirements.some((x) => x.id === r.id)) res.requirements.push({ ...r, source: clip(r.source, 120) });
  };
  const lowAll = digits(text.toLowerCase().replace(/[“”]/g, '"'));

  // ---------------------------------------------------------------- the player (before names, so they are not a cast member)
  const pronounCount = { he: 0, she: 0, they: 0 };
  for (const m of lowAll.matchAll(/\b(he|him|his|himself|she|her|herself|hers)\b/g)) {
    if (/^(he|him|his|himself)$/.test(m[1])) pronounCount.he++;
    else pronounCount.she++;
  }
  let pName = '';
  let pWhat = '';
  for (const s of list) {
    const about = /\b(?:story|campaign|game|tale|adventure|horror story|one)\s+(?:about|following|of|that follows)\s+(an? [^.;,]{3,120})()/i.exec(
      s.orig,
    );
    const play = /\b(?:you play as|play as|playing as|the player is|the protagonist is|the main character is|the hero is|our hero is|you are)\s+(?:an?|the)?\s*([^.;,]{3,100})/i.exec(s.orig);
    const named = /\b(?:protagonist|main character|hero|heroine|player character)(?:,| is| named| called)\s+([A-Z][a-z]+(?: [A-Z][a-z]+)?)/.exec(s.orig);
    if (named && !pName) pName = named[1];
    if (about && !pWhat) pWhat = `${about[1]}${about[2] ?? ''}`.trim();
    else if (play && !pWhat) {
      const w = play[1].trim();
      const nm = /^(?:named |called )?([A-Z][a-z]+(?: [A-Z][a-z]+)?)(?:,\s*(.+))?$/.exec(w);
      if (nm && !NOT_NAMES.has(nm[1].split(' ')[0])) {
        pName ||= nm[1];
        if (nm[2]) pWhat = nm[2];
      } else pWhat = w.replace(/^(?:an?|the)\s+/i, (x) => x.toLowerCase());
    }
    const namedIn = /\b(?:named|called)\s+([A-Z][a-z]+(?: [A-Z][a-z]+)?)/.exec(about?.[0] ?? play?.[0] ?? '');
    if (namedIn && !pName) pName = namedIn[1];
  }
  if (pWhat || pName) {
    pWhat = pWhat.replace(/\s+named\s+[A-Z][a-z]+(?: [A-Z][a-z]+)?/, '').replace(/^(?:a|an)\s+/i, (x) => x.toLowerCase());
    const pronoun = pronounCount.he > pronounCount.she ? 'he' : pronounCount.she > pronounCount.he ? 'she' : '';
    brief.protagonist = { name: pName, what: pWhat && !/^an? /.test(pWhat) && !/^the /.test(pWhat) ? `a ${pWhat}` : pWhat, pronoun };
    req({ id: 'player', label: `You play ${[pName, pWhat].filter(Boolean).join(', ')}`, source: pWhat || pName, strength: 'required', kind: 'story' });
  }
  const player = { name: pName, pronoun: brief.protagonist?.pronoun ?? '' };

  // ---------------------------------------------------------------- spans, negatives and counts (sentence by sentence)
  const allNeg: (Neg & { sentence: number })[] = [];
  const found: (Found & { sentence: number })[] = [];
  const spans: { span: Span; text: string; sentence: number; low: string }[] = [];
  let lastAvoid: (Neg & { sentence: number }) | null = null;
  const revealSentences: number[] = [];
  for (const s of list) {
    const before = s.low;
    // "Don't reveal the villain until…" is about timing, not leaving something out: read it before the negatives.
    const reveal = /\b(?:don't|do not|dont|never|not)\s+(?:reveal|show|introduce|expose|unmask|name)\s+(?:who\s+)?(?:the\s+)?(?:main\s+|real\s+|true\s+)?(villain|antagonist|culprit|traitor|mastermind|killer|bad guy|enemy behind it|identity of the villain)[^.]*?\buntil\b([^.;]*)/.exec(
      s.low,
    );
    if (reveal) {
      revealSentences.push(s.index);
      const sp = takeSpans({ ...s });
      const tail = reveal[2];
      let at: At | undefined;
      const span = sp.find((x) => tail.includes(x.text.trim()) || s.low.indexOf(x.text) > reveal.index);
      if (span) at = span.span.from;
      else at = positionIn(tail) ?? { fromEnd: 0 };
      brief.revealFrom = at;
      req({ id: 'reveal', label: `The villain is not revealed before ${atWords(at)}`, source: s.orig, strength: 'required', kind: 'story' });
      s.low = blank(s.low, reveal.index, reveal.index + reveal[0].length);
    }
    for (const sp of takeSpans(s)) spans.push({ ...sp, sentence: s.index, low: before });
    for (const n of negatives(s)) {
      const e = { ...n, sentence: s.index };
      // "Avoid zombies. Use mutants instead.": the "instead" goes with the last thing left out.
      if (!n.what && n.instead && lastAvoid && !lastAvoid.instead) lastAvoid.instead = n.instead;
      else allNeg.push(e);
      if (n.what) lastAvoid = e;
    }
    for (const f of counts(s)) found.push({ ...f, sentence: s.index });
  }

  // ---------------------------------------------------------------- campaigns and maps
  const camp = found.filter((f) => f.noun === 'campaign');
  const roleOf = (adj: string): CampaignPart['role'] =>
    /\bsurvival\b/.test(adj) ? 'survival' : /\b(bonus|extra|secret|side|epilogue|additional)\b/.test(adj) ? 'bonus' : /\b(separate|second|another)\b/.test(adj) ? 'extra' : 'main';
  for (const f of camp) res.campaigns.push({ role: res.campaigns.length ? roleOf(f.adj) : roleOf(f.adj) === 'main' ? 'main' : roleOf(f.adj), maps: f.count, source: f.text });
  // The first campaign is the main one unless it is the only bonus said ("a 3-map bonus campaign" alone: still the one).
  if (res.campaigns.length && !res.campaigns.some((c) => c.role === 'main')) res.campaigns[0].role = 'main';
  if (res.campaigns.length > 1) res.campaigns.sort((a, b) => (a.role === 'main' ? -1 : b.role === 'main' ? 1 : 0));
  const mapCounts = found.filter((f) => f.noun === 'maps');
  if (mapCounts.length) {
    if (!res.campaigns.length) res.campaigns.push({ role: 'main', maps: mapCounts[0].count, source: mapCounts[0].text });
    else if (res.campaigns.length === 1 && JSON.stringify(res.campaigns[0].maps) !== JSON.stringify(mapCounts[0].count)) {
      // "a campaign … exactly 12 maps" said twice: one number; "at least 10" with "a 12-map campaign": both kept.
      const a = res.campaigns[0].maps;
      const b = mapCounts[0].count;
      if (a.exact !== undefined && b.exact !== undefined) res.conflicts.push(`The description asks for ${a.exact} maps and for ${b.exact} maps. ${a.exact} is used; change Maps if you meant ${b.exact}.`);
      else res.campaigns[0].maps = { ...b, ...a };
    }
    for (const extra of mapCounts.slice(1))
      if (JSON.stringify(extra.count) !== JSON.stringify(mapCounts[0].count) && !res.campaigns.some((c) => c.source.includes(extra.text)))
        res.notes.push(`"${extra.text}" was read as part of the same campaign.`);
  }
  // Length words.
  if (!res.campaigns.length) {
    const m = /\b(short|quick|brief|medium[- ]length|long|lengthy|epic|huge|massive)\s+(?:campaign|story|adventure|game)\b/.exec(lowAll);
    if (m) {
      const len = /short|quick|brief/.test(m[1]) ? 4 : /medium/.test(m[1]) ? 8 : /epic|huge|massive/.test(m[1]) ? 25 : 15;
      res.campaigns.push({ role: 'main', maps: { exact: len }, source: m[0] });
      res.notes.push(`"${m[0]}" was read as ${len} maps.`);
    }
  }
  for (const [k, c] of res.campaigns.entries()) {
    const words = countWords(c.maps, 'map');
    const label = k === 0 ? `A campaign of ${words}` : `A separate ${c.role === 'survival' ? 'survival' : c.role === 'bonus' ? 'bonus' : 'second'} campaign of ${words}`;
    req({ id: k === 0 ? 'maps' : `campaign${k + 1}`, label, source: c.source, strength: 'required', kind: 'count' });
  }
  if (res.campaigns.length > 1)
    res.notes.push(`${res.campaigns.length} separate campaigns were understood (${res.campaigns.map((c) => countWords(c.maps, 'map')).join(' and ')}), not one long one.`);

  // ---------------------------------------------------------------- other counts
  for (const f of found) {
    const c = f.count;
    const v = c.exact ?? c.min ?? c.max ?? 0;
    switch (f.noun) {
      case 'bosses':
        brief.bosses = { ...(brief.bosses ?? {}), count: v };
        req({ id: 'bosses', label: `${cap(countWords(c, 'boss fight'))}`, source: f.text, strength: 'required', kind: 'count' });
        break;
      case 'chapters':
        if (/episode/.test(f.text) && mode === 'pack') break;
        brief.chapters = Math.max(1, Math.min(20, v));
        req({ id: 'chapters', label: `${cap(countWords(c, 'chapter'))}`, source: f.text, strength: 'required', kind: 'structure' });
        break;
      case 'arenas':
      case 'deathmatch':
        res.pack.deathmatch = (res.pack.deathmatch ?? 0) + v;
        break;
      case 'team':
        res.pack.team = (res.pack.team ?? 0) + v;
        break;
      case 'horde':
        res.pack.horde = (res.pack.horde ?? 0) + v;
        break;
      case 'waves':
        res.pack.hordeWaves = Math.max(0, Math.min(99, v));
        break;
      case 'enemyKinds':
        brief.enemies = { avoid: brief.enemies?.avoid ?? [], prefer: brief.enemies?.prefer ?? [], kinds: Math.max(1, Math.min(40, v)) };
        req({ id: 'enemyKinds', label: `${cap(countWords(c, 'kind of enemy', 'kinds of enemy'))}`, source: f.text, strength: 'required', kind: 'enemies' });
        break;
      case 'enemies':
        res.unsupported.push(
          `"${f.text}": the number of enemies on a map follows the map's size, the difficulty and Enemy density; an exact count cannot be set. Enemy density was ${v >= 25 ? 'raised' : v <= 8 ? 'lowered' : 'left as it is'}.`,
        );
        if (v >= 25) set('enemyDensity', v >= 50 ? 'heavy' : 'increased', f.text, false);
        else if (v <= 8) set('enemyDensity', 'sparse', f.text, false);
        break;
      case 'weapons':
        res.unsupported.push(`"${f.text}": each map hands out weapons that fit its theme and era; an exact number of weapons cannot be set.`);
        break;
      case 'floors':
        res.unsupported.push(`"${f.text}": generated buildings have 1 to 5 floors, as the map's size and layout allow; an exact number of floors per map cannot be set.`);
        break;
      case 'playable':
        if (v > 1)
          res.unsupported.push(
            `"${f.text}": a game has one player character. The story can follow several people (they appear as the people you meet and hear), but only one is played.`,
          );
        break;
      case 'characters':
        res.notes.push(`"${f.text}": the story's cast grows with the campaign's length; the people named in the description are in it.`);
        break;
      case 'modes':
        if (mode === 'campaign') res.notes.push(`"${f.text}": game modes are made by Generate game pack; this window makes campaigns.`);
        break;
      default:
        break;
    }
  }

  // ---------------------------------------------------------------- spans (intro, finale, bosses at the end…)
  for (const sp of spans) {
    // What the span is: the words after it, up to the next comma, "and" or full stop ("the final two maps are a finale").
    const after = sp.low.slice(sp.low.indexOf(sp.text) + sp.text.length);
    const ctx = after.split(/[,;.]| and /)[0] ?? '';
    if (/\bboss/.test(ctx)) {
      brief.bosses = { ...(brief.bosses ?? {}), span: sp.span };
      req({ id: 'bossSpan', label: `Boss fights in ${spanWords(sp.span)}`, source: sp.text, strength: 'required', kind: 'structure' });
    } else if (/\bintro|\btutorial\b|\bintroduc|\bwarm[- ]?up\b|\beasy\b|\bgentle\b/.test(ctx)) {
      (brief.spans ??= []).push({ role: 'intro', span: sp.span });
      req({ id: 'intro', label: `${cap(spanWords(sp.span))} are an introduction`, source: sp.text, strength: 'required', kind: 'structure' });
    } else if (/\bfinale\b|\bclimax\b|\bmulti[- ]stage\b|\bfinal (?:battle|showdown|act)\b/.test(ctx)) {
      (brief.spans ??= []).push({ role: 'finale', span: sp.span });
      req({ id: 'finale', label: `${cap(spanWords(sp.span))} are the finale`, source: sp.text, strength: 'required', kind: 'structure' });
    }
  }
  if (/\bmiddle (?:maps|missions|levels|part|section)\b[^.]*\bescalat/.test(lowAll) || /\bescalat(?:e|es|ing) (?:the )?(?:conflict|threat|danger|stakes)\b/.test(lowAll)) {
    (brief.spans ??= []).push({ role: 'escalation', span: { from: { fraction: 0.25 }, to: { fraction: 0.8 } } });
    req({ id: 'escalation', label: 'The middle of the campaign escalates the conflict', source: 'escalating the conflict', strength: 'preferred', kind: 'structure' });
  }

  // ---------------------------------------------------------------- negatives: enemies, weapons, features
  const avoid: string[] = [];
  const prefer: string[] = [];
  for (const n of allNeg) {
    const g = n.what ? enemyGroups(n.what) : [];
    const gi = n.instead ? enemyGroups(n.instead) : [];
    if (g.length || gi.length) {
      avoid.push(...g);
      prefer.push(...gi);
      if (g.length)
        req({ id: `avoid:${g[0]}`, label: `No ${ENEMY_GROUP_NAMES[g[0]] ?? n.what}`, source: n.text, strength: 'avoid', kind: 'enemies' });
      if (gi.length)
        req({ id: `prefer:${gi[0]}`, label: `${cap(ENEMY_GROUP_NAMES[gi[0]] ?? n.instead!)} as the enemies`, source: n.text, strength: 'required', kind: 'enemies' });
      continue;
    }
    const w = n.what;
    if (/\b(?:guns|firearms|modern weapons|rifles|shooting)\b/.test(w)) {
      brief.weapons = { ...(brief.weapons ?? {}), era: 'old' };
      req({ id: 'weapons:old', label: 'No firearms: melee, bows and thrown weapons', source: n.text, strength: 'avoid', kind: 'weapons' });
    } else if (/\bcheckpoints?\b/.test(w)) set('checkpoints', 'off', n.text);
    else if (/\bboss(?:es| fights?)?\b/.test(w)) {
      brief.bosses = { count: 0 };
      req({ id: 'bosses', label: 'No boss fights', source: n.text, strength: 'avoid', kind: 'count' });
    } else if (/\b(?:story|plot|cutscenes|dialogue|talking)\b/.test(w)) {
      set('story', 0.1, n.text);
      if (/\bdialogue|talking\b/.test(w)) res.notes.push('Little dialogue: the people still speak a few lines where the story needs them.');
    } else if (/\b(?:documents|notes|reading|logs|text)\b/.test(w)) set('documents', 0, n.text);
    else if (/\b(?:narrat(?:or|ion)|voice[- ]?over)\b/.test(w)) set('narrator', 'off', n.text);
    else if (/\b(?:music|soundtrack)\b/.test(w)) res.pack.music = false;
    else if (/\b(?:jump ?scares|gore|blood)\b/.test(w)) res.unsupported.push(`"${n.text}": there is no switch for ${w}; Horror was lowered instead.`), set('horror', 0.25, n.text, false);
    else if (/\b(?:horror|scares)\b/.test(w)) set('horror', 0.1, n.text);
    else if (/\b(?:campaign)\b/.test(w) && mode === 'pack') res.pack.noCampaign = true;
    else if (/\b(?:choices|branching)\b/.test(w)) res.unsupported.push(`"${n.text}": story choices come with the story; lower Story for fewer of them.`);
    else if (w && !/\b(?:reveal|show|introduce)\b/.test(w)) res.notes.push(`"${n.text}" was read, but nothing in the generator matches "${w}".`);
  }
  // "with alien enemies", "fight mutants": groups asked for outright.
  for (const m of lowAll.matchAll(/\b(?:with|against|fight(?:ing)?|full of|filled with|overrun (?:by|with)|infested with|hordes of|enemies are|enemies should be|enemies (?:like|such as))\s+(?:the |some |lots of |many |mostly |only )?([a-z][a-z -]{2,30}?)(?:\s+enem(?:y|ies))?(?=[.,;]|$| and | as | in | that | who )/g)) {
    const g = enemyGroups(m[1]);
    if (!g.length || avoid.some((a) => g.includes(a))) continue;
    if (allNeg.some((n) => n.text.includes(m[1]))) continue;
    prefer.push(...g);
    req({ id: `prefer:${g[0]}`, label: `${cap(ENEMY_GROUP_NAMES[g[0]] ?? m[1])} as the enemies`, source: m[0], strength: 'required', kind: 'enemies' });
  }
  if (avoid.length || prefer.length)
    brief.enemies = { ...(brief.enemies ?? {}), avoid: [...new Set(avoid)], prefer: [...new Set(prefer.filter((p) => !avoid.includes(p)))] };

  // Words left out are not read as the genre ("avoid zombies" is not a zombie campaign).
  const avoided = allNeg.map((n) => n.what).filter(Boolean);
  let scoreText = lowAll;
  for (const a of avoided) scoreText = scoreText.split(a).join(' ');

  // ---------------------------------------------------------------- genres
  const score = new Map<GenreId, { s: number; words: string[] }>();
  for (const g of GENRE_IDS)
    for (const [w, k] of GENRE_WORDS[g])
      if (k && has(scoreText, w)) {
        const e = score.get(g) ?? { s: 0, words: [] };
        e.s += k;
        e.words.push(w);
        score.set(g, e);
      }
  // "military horror", "sci-fi horror": the first word is the setting, horror the second genre.
  const pairs: [RegExp, GenreId, GenreId][] = [
    [/\bmilitary (?:sci-?fi|science[- ]fiction)\b/, 'military', 'scifi'],
    [/\bmilitary horror\b/, 'military', 'horror'],
    [/\b(?:sci-?fi|science[- ]fiction|space) horror\b/, 'scifi', 'horror'],
    [/\bindustrial horror\b/, 'horror', 'industrial'],
    [/\bwestern horror\b|\bweird west\b/, 'western', 'horror'],
    [/\bfantasy horror\b|\bdark fantasy\b/, 'fantasy', 'horror'],
    [/\bzombie apocalypse\b/, 'zombie', 'postapoc'],
    [/\bpost[- ]apocalyptic zombie\b/, 'postapoc', 'zombie'],
  ];
  let g1: GenreId | null = null;
  let g2: GenreId | null = null;
  let gsrc = '';
  for (const [re, a, b] of pairs) {
    const m = re.exec(scoreText);
    if (m) {
      g1 = a;
      g2 = b;
      gsrc = m[0];
      break;
    }
  }
  const ranked = [...score.entries()].sort((a, b) => b[1].s - a[1].s || GENRE_IDS.indexOf(a[0]) - GENRE_IDS.indexOf(b[0]));
  if (!g1 && ranked.length) {
    g1 = ranked[0][0];
    gsrc = ranked[0][1].words.join(', ');
    // A second genre when it is said outright too (weight ≥ 3), or clearly present.
    const second = ranked.find(([g, e]) => g !== g1 && e.s >= 3);
    if (second) g2 = second[0];
  }
  if (g1) {
    set('genre', g1, gsrc);
    req({ id: 'genre', label: `${GENRE_NAME[g1]}${g2 ? ` with ${GENRE_NAME[g2].toLowerCase()}` : ''}`, source: gsrc, strength: 'required', kind: 'setting' });
    if (g2 && g2 !== g1) set('genre2', g2, gsrc);
    // A zombie or horror campaign with its own monsters left out.
    if (g1 === 'zombie' && (brief.enemies?.avoid ?? []).includes('undead'))
      res.conflicts.push('A zombie campaign with no zombies: the zombie maps have few other enemies. Pick Horror or Post-apocalyptic for mutants, or keep the zombies.');
  }
  // Kind of horror.
  if (g1 === 'horror' || g2 === 'horror' || has(scoreText, 'horror')) {
    for (const [w, k] of HORROR_WORDS)
      if (has(scoreText, w)) {
        set('horrorKind', k as HorrorKind, w);
        break;
      }
  }
  // The outbreak's start.
  if (g1 === 'zombie' || g2 === 'zombie') {
    const ob: [RegExp, string][] = [
      [/\bfirst (?:hours|day|night)\b|\bday one\b|\bas it (?:begins|starts)\b|\bstart of the outbreak\b|\bbeginning of the outbreak\b/, 'first-hours'],
      [/\bspreading\b|\bspreads\b/, 'spreading'],
      [/\bcollapse\b|\bfall of (?:society|civilization|civilisation)\b/, 'collapse'],
      [/\byears (?:after|later)\b|\blong after\b|\bdecades after\b/, 'years-after'],
    ];
    for (const [re, v] of ob) {
      const m = re.exec(scoreText);
      if (m) {
        set('outbreakStart', v, m[0]);
        break;
      }
    }
  }

  // ---------------------------------------------------------------- settings said outright
  const diff: [RegExp, string][] = [
    [/\b(?:insane|brutal|nightmare|extreme|punishing|merciless|ultra[- ]hard|very hard|hardest)\b(?: difficulty| mode)?/, 'insane'],
    [/\b(?:hard|challenging|difficult|tough|demanding)\s+(?:difficulty|mode|campaign|game|maps|levels|setting)\b|\bdifficulty[: ]+(?:to )?hard\b|\bon hard\b|\bmake it (?:hard|challenging|difficult|tough)\b/, 'hard'],
    [/\b(?:easy|casual|beginner|relaxed|forgiving|gentle)\s+(?:difficulty|mode|campaign|game|maps|levels|setting)\b|\bdifficulty[: ]+(?:to )?easy\b|\bon easy\b|\bmake it (?:easy|casual)\b|\bfor beginners\b/, 'easy'],
    [/\b(?:normal|medium|moderate|standard)\s+difficulty\b|\bdifficulty[: ]+(?:to )?(?:normal|medium)\b/, 'medium'],
  ];
  // "A hard 9-map western campaign": the difficulty word in front of the whole campaign.
  const lead = /\b(insane|brutal|punishing|merciless|hard|challenging|difficult|tough|easy|casual|relaxed)\s+(?:\d+[- ]?(?:map|level|mission|stage)s?[ -])?(?:[a-z-]+\s+)?(?:campaign|game|adventure|run)\b/.exec(scoreText);
  if (lead) diff.unshift([new RegExp(`\\b${lead[1]}\\b`), /insane|brutal|punishing|merciless/.test(lead[1]) ? 'insane' : /easy|casual|relaxed/.test(lead[1]) ? 'easy' : 'hard']);
  for (const [re, v] of diff) {
    const m = re.exec(scoreText);
    if (m) {
      set('difficulty', v, m[0]);
      req({ id: 'difficulty', label: `${cap(v === 'medium' ? 'normal' : v)} difficulty`, source: m[0], strength: 'required', kind: 'setting' });
      break;
    }
  }
  const size = /\b(small|compact|tight|tiny|short|medium[- ]sized|medium|large|big|huge|massive|sprawling|giant|vast|expansive)\s+(?:maps|levels|map|level|areas|environments)\b/.exec(scoreText);
  if (size) {
    const v = /small|compact|tight|tiny|short/.test(size[1]) ? 'small' : /medium/.test(size[1]) ? 'medium' : 'large';
    set('mapSize', v, size[0]);
    req({ id: 'mapSize', label: `${cap(v)} maps`, source: size[0], strength: 'required', kind: 'setting' });
  }
  const dens: [RegExp, string][] = [
    [/\b(?:hordes? of enemies|swarming|swarms of|overwhelming numbers|tons of enemies|loads of enemies|massive numbers|wall to wall enemies|enemies everywhere)\b/, 'heavy'],
    [/\b(?:lots of enemies|many enemies|plenty of enemies|more enemies|lots of combat|enemy[- ]heavy|dense with enemies)\b/, 'increased'],
    [/\b(?:few enemies|fewer enemies|sparse enemies|not many enemies|little combat|few fights|quiet maps|less combat)\b/, 'sparse'],
  ];
  for (const [re, v] of dens) {
    const m = re.exec(scoreText);
    if (m) {
      set('enemyDensity', v, m[0]);
      break;
    }
  }
  const ck = /\b(few|fewer|rare|some|lots of|plenty of|frequent|many|more)\s+checkpoints\b/.exec(scoreText);
  if (ck) set('checkpoints', /few|rare|some/.test(ck[1]) ? 'few' : 'many', ck[0]);
  const narr = /\b(?:a |an )?(female|male|woman's|man's)?\s*(?:narrator|narration|narrated|voice[- ]?over)\b/.exec(scoreText);
  if (narr && !avoided.some((a) => /narrat|voice/.test(a))) set('narrator', narr[1] ? (/^(?:female|woman)/.test(narr[1]) ? 'female' : 'male') : 'auto', narr[0]);
  const seed = /\bseed[: ]+["“]?([a-z0-9_-]{2,40})/i.exec(text);
  if (seed) set('seed', seed[1].toUpperCase(), seed[0]);

  // ---------------------------------------------------------------- styles (suggestions: they move the sliders, never an outright choice)
  const styles: string[] = [];
  const style = (name: string, re: RegExp, sliders: Record<string, number | string>) => {
    const m = re.exec(scoreText);
    if (!m) return;
    styles.push(name);
    for (const [k, v] of Object.entries(sliders)) set(k, v, m[0], false);
  };
  style('Classic 1990s shooter', /\bboomer[- ]shooter\b|\b(?:19)?90s\b|\bclassic (?:fps|shooter)\b|\bold[- ]school\b|\bretro (?:fps|shooter)\b|\bdoom[- ]like\b/, {
    combat: 0.85,
    story: 0.3,
    documents: 0.2,
    exploration: 0.7,
  });
  style('Fast-paced arcade action', /\bfast[- ]paced\b|\barcade\b|\bnon[- ]stop\b|\baction[- ]packed\b|\brun and gun\b/, { combat: 0.9, story: 0.25, documents: 0.15 });
  style('Dark and serious', /\bdark and serious\b|\bgrim\b|\bgritty\b|\bbleak\b|\bserious tone\b|\bmature\b/, { story: 0.7, horror: 0.6 });
  style('Minimal dialogue, environmental storytelling', /\bminimal dialogue\b|\blittle dialogue\b|\benvironmental storytelling\b|\bshow,? don'?t tell\b|\bwordless\b/, {
    documents: 0.75,
    story: 0.5,
  });
  style('Cinematic', /\bcinematic\b|\blike a movie\b|\bset pieces\b/, { story: 0.85 });
  style('Heavy character interaction', /\bheavy character interaction\b|\blots of dialogue\b|\bcharacter[- ]driven\b|\bcharacter interaction\b|\bstory[- ]heavy\b|\bstory[- ]rich\b|\blots of story\b/, {
    story: 0.9,
  });
  style('Surreal experimental horror', /\bsurreal\b|\bdreamlike\b|\bdream[- ]like\b|\bhallucinat/, { horror: 0.85, story: 0.75, horrorKind: 'psychological' });
  style('Exploration', /\bexplor(?:e|ation|ing)\b|\bsecrets\b|\bnon[- ]?linear\b|\bopen levels\b/, { exploration: 0.8 });
  style('Straightforward', /\blinear\b(?! (?:story|plot))|\bstraightforward\b/, { exploration: 0.3 });
  style('Scary', /\bterrifying\b|\bscary\b|\bfrightening\b|\bhorrifying\b|\bvery creepy\b/, { horror: 0.85 });
  style('Minimal story', /\bminimal story\b|\blittle story\b|\bno story\b|\bpure action\b|\bjust shooting\b/, { story: 0.1, documents: 0.1 });
  if (styles.length) {
    brief.styles = styles;
    req({ id: 'style', label: `Style: ${styles.join(', ')}`, source: styles.join(', '), strength: 'preferred', kind: 'style' });
  }
  if (/\bmilitary (?:sci-?fi|science[- ]fiction)\b/.test(scoreText)) styles.push('Military science fiction');
  if (/\bcosmic horror\b/.test(scoreText)) styles.push('Cosmic horror');
  if (/\bindustrial horror\b/.test(scoreText)) styles.push('Industrial horror');

  // ---------------------------------------------------------------- how the story is told
  const mediums = new Set<NonNullable<CampaignBrief['mediums']>[number]>();
  if (/\b(?:recordings?|tapes?|audio logs?|voice (?:memos?|recordings?|logs?)|dictaphone|answering machine)\b/.test(scoreText)) mediums.add('recordings');
  if (/\b(?:documents?|notes|journals?|diar(?:y|ies)|letters|emails?|files|logs|reports|papers)\b/.test(scoreText) && !avoided.some((a) => /document|note/.test(a)))
    mediums.add('documents');
  if (/\b(?:conversations?|dialogue|talk(?:s|ing)? to|characters talk|interactions?)\b/.test(scoreText) && !avoided.some((a) => /dialogue|talk/.test(a)))
    mediums.add('conversations');
  if (/\b(?:radio|transmissions?|walkie[- ]talkie|intercom)\b/.test(scoreText)) mediums.add('radio');
  if (/\benvironment(?:al)? (?:clues|storytelling|details)\b|\bclues in the (?:environment|world|rooms)\b|\bthrough the environment\b|\bscenes left behind\b/.test(scoreText))
    mediums.add('environment');
  if (mediums.size) {
    brief.mediums = [...mediums];
    const words = brief.mediums.map((x) => (x === 'environment' ? 'environmental clues' : x));
    req({ id: 'mediums', label: `Told through ${words.join(', ')}`, source: words.join(', '), strength: 'required', kind: 'story' });
    if (mediums.has('documents') || mediums.has('recordings') || mediums.has('environment')) set('documents', 0.8, words.join(', '), false);
    if (mediums.has('conversations')) set('story', 0.8, words.join(', '), false);
  }

  // ---------------------------------------------------------------- structure, ending, sequel
  for (const [re, id] of STRUCTURE_WORDS) {
    const m = re.exec(scoreText);
    if (m) {
      // "underground" alone is a setting more often than a structure: only when nothing else is said.
      if (id === 'descent' && /^(?:underground|beneath)$/.test(m[0]) && STRUCTURE_WORDS.some(([r2, i2]) => i2 !== 'descent' && r2.test(scoreText))) continue;
      brief.structure = id as StructureId;
      break;
    }
  }
  for (const [re, kind] of ENDING_WORDS) {
    const m = re.exec(scoreText);
    if (m && /\bending\b|\bends?\b|\bfinale\b|\bin the end\b|\bconclu|\bsurviv|\bdies\b|\bsacrific|\bfull circle\b/.test(scoreText)) {
      brief.ending = kind;
      req({ id: 'ending', label: `A ${kind} ending`, source: m[0], strength: 'required', kind: 'story' });
      break;
    }
  }
  if (/\b(?:you|protagonist|main character|hero|heroine|player)\b[^.]{0,40}\b(?:dies|die|does not survive|doesn't survive|is killed|never escapes|does not make it)\b/.test(scoreText)) brief.playerFate = 'dies';
  else if (/\b(?:you|protagonist|main character|hero|heroine|player)\b[^.]{0,40}\b(?:escapes|survives|makes it out|gets out alive)\b/.test(scoreText)) brief.playerFate = 'lives';
  const seq = /\b(?:sequel|cliff[- ]?hanger|to be continued|leave (?:a|some|one) (?:mystery|question|thread)s?|unanswered|unresolved|open for (?:a )?(?:sequel|more)|set up (?:a )?(?:sequel|part 2|part two))\b([^.]*)/.exec(scoreText);
  if (seq) {
    const about = /\babout ([^.,;]{4,80})/.exec(seq[0]);
    brief.sequel = about ? about[1].trim() : '';
    req({ id: 'sequel', label: 'A question left open for a sequel', source: seq[0].trim(), strength: 'required', kind: 'story' });
  }

  // ---------------------------------------------------------------- people
  const people: BriefPerson[] = [];
  for (const h of names(list, pName)) {
    const s = list[h.sentence];
    const after = s.orig.slice(h.at);
    const appo = new RegExp(`^(?:[A-Z][a-z]+\\.?\\s+)?${esc(h.name)},?\\s+(?:is\\s+|was\\s+|who is\\s+|who's\\s+)?(?:(?:his|her|their|your|the|a|an)\\s+)([^,.;]{2,60})`).exec(after);
    const before = s.orig.slice(Math.max(0, h.at - 50), h.at);
    const pre = /(?:his|her|their|your|the|a|an)\s+([a-z][a-z -]{2,40}?),?\s*$/.exec(before);
    const what = (appo?.[1] ?? pre?.[1] ?? '').trim();
    let role: CastRole | null = ROLE_OF(what) ?? (h.title ? ROLE_OF(h.title) : null);
    const around = list
      .filter((x) => x.orig.includes(h.name.split(' ').pop()!))
      .map((x) => x.low)
      .join(' ');
    const villain = /\b(?:villain|antagonist|mastermind|behind (?:it|everything|the)|responsible|betray|traitor|the one who|real enemy|bad guy)\b/.test(around);
    if (!role) role = villain ? 'authority' : people.some((p) => p.role === 'companion') ? 'witness' : 'companion';
    if (role === 'antagonist') role = 'authority';
    const p: BriefPerson = { name: h.name, title: h.title.replace(/\.$/, ''), role, what };
    if (villain) p.villain = true;
    const dies = new RegExp(`${esc(h.name.split(' ').pop()!)}[^.]{0,40}\\b(?:dies|is killed|gets killed|is murdered|sacrifices (?:himself|herself|themselves)|does not make it|doesn't make it|does not survive|doesn't survive)\\b`).exec(
      list.map((x) => x.orig).join(' '),
    );
    if (dies) {
      const ds = list.find((x) => x.orig.includes(dies[0].slice(0, 20)));
      const at = ds ? positionIn(ds.low) : undefined;
      p.dies = at ?? true;
    }
    if (KIN_WORDS.some((k) => has(what.toLowerCase(), k))) p.role = 'witness';
    people.push(p);
    req({
      id: `person:${h.name}`,
      label: `${[p.title, p.name].filter(Boolean).join(' ')}${what ? `, ${what}` : ''}${p.villain ? ' (the villain)' : ''}${p.dies ? ' (dies)' : ''}`,
      source: h.name,
      strength: 'required',
      kind: 'story',
    });
  }
  if (people.length) brief.people = people.slice(0, 12);

  // ---------------------------------------------------------------- the twist
  let twistSentence = -1;
  // Sentences that are instructions about the campaign (counts, spans, what to leave out, when to reveal).
  const instructional = new Set<number>([...found.map((f) => f.sentence), ...spans.map((x) => x.sentence), ...allNeg.map((x) => x.sentence), ...revealSentences]);
  for (const s of list) {
    const low = s.low;
    const tw =
      /\b(?:realize|realizes|realise|realises|learn|learns|discover|discovers|find out|finds out|turns? out|reveal(?:ed|s)?|it is revealed|the truth is|the twist is|twist:)\s+(?:that\s+)?([^.;]{8,220})/.exec(low) ??
      /\b(?:actually|secretly|all along)\b/.exec(low);
    if (!tw) continue;
    const isTwist = /\b(?:actually|secretly|all along|really|responsible|behind|betray|traitor|lied|lying|caused|were the ones|was the one|is the one|twist|the truth)\b/.test(low);
    if (!isTwist) continue;
    let statement = tw[1] ? s.orig.slice(s.orig.toLowerCase().indexOf(tw[1].slice(0, 12))) : stripInstruction(s.orig);
    statement = statement.replace(/[.!?]+$/, '');
    statement = toYou(statement, player).replace(/^You/, (x) => (statement.startsWith('you') ? x : x));
    const st = statement.charAt(0).toLowerCase() + statement.slice(1);
    const culprit: CastRole = /\b(?:people|ones|team|those|crew|group|allies|friends)\s+(?:who (?:are|were) )?help(?:ing)?\b|\bhelpers\b|\bhandlers?\b|\ballies\b|\bthe ones guiding\b|\bvoice on the radio\b|\bcontact\b/.test(low)
      ? 'handler'
      : /\b(?:partner|friend|colleague|companion|wife|husband|brother|sister)\b/.test(low)
        ? 'companion'
        : /\b(?:rival|competitor)\b/.test(low)
          ? 'rival'
          : /\b(?:old man|veteran|janitor|caretaker|mentor)\b/.test(low)
            ? 'oldhand'
            : 'authority';
    const named = people.find((p) => has(low, p.name.toLowerCase()) || has(low, p.name.split(' ').pop()!.toLowerCase()));
    if (named) {
      named.villain = true;
      named.role = culprit === 'authority' ? named.role : culprit;
    }
    brief.twist = { text: st, culprit: named?.role ?? culprit, ...(positionIn(low) ? { at: positionIn(low) } : {}) };
    twistSentence = s.index;
    req({ id: 'twist', label: `Twist: ${clip(st, 80)}`, source: s.orig, strength: 'required', kind: 'story' });
    break;
  }
  if (!brief.twist && /\b(?:plot twist|major twist|big twist|a twist)\b/.test(lowAll)) {
    const m = /\b(?:plot twist|major twist|big twist|a twist)\b[^.]*/.exec(lowAll)!;
    brief.twist = { text: '', culprit: 'authority', ...(positionIn(m[0]) ? { at: positionIn(m[0]) } : {}) };
    req({ id: 'twist', label: `A plot twist${positionIn(m[0]) ? ` ${atWords(positionIn(m[0])!)}` : ''}`, source: m[0], strength: 'required', kind: 'story' });
  }

  // ---------------------------------------------------------------- bosses said without a number
  if (!brief.bosses || brief.bosses.count === undefined) {
    for (const s of list) {
      if (!/\bboss\b/.test(s.low) || /\bno boss/.test(s.low)) continue;
      const at = positionIn(s.low) ?? (/\bfinal boss\b|\bend boss\b/.test(s.low) ? { fromEnd: 0 } : undefined);
      const every = /\b(?:every|each) (?:chapter|act|episode)\b/.test(s.low);
      if (every) {
        brief.bosses = { ...(brief.bosses ?? {}), count: -1 };
        req({ id: 'bosses', label: 'A boss fight at the end of every chapter', source: s.orig, strength: 'required', kind: 'count' });
      } else if (at) {
        brief.bosses = { ...(brief.bosses ?? {}), at: [...(brief.bosses?.at ?? []), at] };
        req({ id: `boss@${JSON.stringify(at)}`, label: `A boss fight in ${atWords(at)}`, source: clip(s.orig, 80), strength: 'required', kind: 'structure' });
      } else if (!brief.bosses) {
        brief.bosses = { count: 1 };
        req({ id: 'bosses', label: 'At least one boss fight', source: clip(s.orig, 80), strength: 'required', kind: 'count' });
      }
    }
  }

  // ---------------------------------------------------------------- weapons and enemy progression
  if (/\b(?:increasingly (?:powerful|strong|better)|stronger weapons|better weapons as|weapons (?:get|grow|become) (?:stronger|better|more powerful)|basic weapons|start(?:s|ing)? with (?:weak|basic|simple))\b/.test(scoreText)) {
    brief.weapons = { ...(brief.weapons ?? {}), progression: true };
    req({ id: 'weapons:progression', label: 'Weapons grow stronger over the campaign', source: 'increasingly powerful weapons', strength: 'required', kind: 'weapons' });
  }
  if (/\b(?:gradually (?:introduce )?(?:stronger|tougher|harder) enemies|enemies (?:get|grow|become) (?:stronger|tougher)|weak enemies at first|relatively weak enemies|start(?:s|ing)? with weak)\b/.test(scoreText))
    req({ id: 'enemies:progression', label: 'Enemies grow tougher over the campaign', source: 'gradually stronger enemies', strength: 'required', kind: 'enemies' });
  if (!brief.weapons?.era && /\b(?:only melee|melee only|bows and arrows only|only bows|primitive weapons|no guns)\b/.test(scoreText)) {
    brief.weapons = { ...(brief.weapons ?? {}), era: 'old' };
    req({ id: 'weapons:old', label: 'Old-world weapons only (no firearms)', source: 'primitive weapons', strength: 'required', kind: 'weapons' });
  }
  if (/\b(?:modern weapons|machine guns|assault rifles|guns|firearms)\b/.test(scoreText) && ['fantasy', 'ancient', 'prehistoric'].includes(g1 ?? '') && !brief.weapons?.era) {
    brief.weapons = { ...(brief.weapons ?? {}), era: 'modern' };
    req({ id: 'weapons:modern', label: 'Firearms, even though the setting is older', source: 'modern weapons', strength: 'required', kind: 'weapons' });
  }

  // ---------------------------------------------------------------- title, setting, premise
  for (const s of list) {
    const m = /\b(?:called|titled|named|title(?:d)?(?: it)?:?)\s+⟦(\d+)⟧/.exec(s.orig) ?? /\btitle:\s*([^.;]{2,60})/i.exec(s.orig);
    if (!m) continue;
    const t = /^\d+$/.test(m[1]) ? quotes[Number(m[1])] : m[1].trim();
    const ms = missionNumber(s.low);
    if (/\b(?:mission|map|level|stage)\b/.test(s.low) && ms !== undefined) (brief.titles ??= []).push({ at: { mission: ms }, title: t });
    else if (/\b(?:campaign|game|story|it)\b/.test(s.low) && !brief.title) brief.title = t;
    if (/^\d+$/.test(m[1])) quotes[Number(m[1])] = '';
  }
  if (brief.title) req({ id: 'title', label: `Titled "${brief.title}"`, source: brief.title, strength: 'required', kind: 'story' });
  const where = /\b(?:in|inside|beneath|under|on|at|aboard|within)\s+(?:an?|the)\s+((?:(?:abandoned|remote|underground|secret|derelict|flooded|isolated|ruined|old|military|research|top[- ]secret|deep|sunken|frozen|haunted|quarantined|crumbling|forgotten|orbiting|mining|medieval|ancient|government|corporate)\s+){0,4}(?:research facility|facility|lab|laboratory|bunker|base|station|space station|colony|hospital|asylum|mine|mines|town|city|village|castle|fortress|temple|tomb|ship|spaceship|starship|prison|factory|plant|complex|island|forest|desert|jungle|outpost|compound|mansion|manor|cathedral|church|monastery|school|mall|subway|sewers|harbour|harbor|port|refinery|power plant|reactor|observatory|vault|catacombs|ruins))\b/.exec(
    scoreText,
  );
  if (where) {
    brief.setting = where[1];
    req({ id: 'setting', label: `Set in ${where[0].replace(/^(?:in|inside|beneath|under|on|at|aboard|within)\s+/, '')}`, source: where[0], strength: 'required', kind: 'setting' });
  }

  // ---------------------------------------------------------------- events, dialogue and premise from the story sentences
  const events: BriefEvent[] = [];
  const premise: string[] = [];
  const lines: BriefLine[] = [];
  const settingOnly = /^(?:make|create|generate|build|design)\s+(?:a|an|the|me|exactly|at least)\b/i;
  for (const s of list) {
    const qs = [...s.orig.matchAll(/⟦(\d+)⟧/g)].map((m) => Number(m[1])).filter((k) => quotes[k]);
    for (const k of qs) {
      const q = quotes[k];
      const before = s.orig.slice(0, s.orig.indexOf(`⟦${k}⟧`));
      const after = s.orig.slice(s.orig.indexOf(`⟦${k}⟧`) + `⟦${k}⟧`.length);
      const sp =
        /([A-Z][a-z]+(?: [A-Z][a-z]+)?)\s*(?:says|said|tells (?:you|him|her)|whispers|shouts|radios|asks|warns|yells|screams|mutters|answers|replies|writes|records)?[,:]?\s*$/.exec(before) ??
        /^\s*,?\s*(?:says|said|whispers|shouts|radios|asks|warns|yells|screams|mutters|answers|replies)\s+([A-Z][a-z]+(?: [A-Z][a-z]+)?)/.exec(after);
      let speaker = sp ? sp[1] : '';
      if (speaker && NOT_NAMES.has(speaker.split(' ')[0])) speaker = '';
      const at = positionIn(s.low);
      lines.push({ speaker, text: q, ...(at ? { at } : {}) });
    }
    if (qs.length) {
      if (lines.length) req({ id: 'lines', label: `${lines.length} line${lines.length === 1 ? '' : 's'} of dialogue as written`, source: 'quoted lines', strength: 'required', kind: 'story' });
      continue;
    }
    const low = digits(s.orig.toLowerCase());
    // Only sentences that tell the story: never an instruction about the campaign (counts, spans, what to avoid, how
    // to tell it, the ending), never the twist (it is revealed where it belongs, not in the premise).
    if (s.index === twistSentence || instructional.has(s.index)) continue;
    if (/^(?:please\s+)?(?:make|create|generate|build|design|write|give|tell|use|add|include|set|keep|put|start|end|i want|i'd like|i would like|we want|it should|the campaign should|the game should|there should be|avoid|don't|do not|no)\b/i.test(s.orig))
      continue;
    if (settingOnly.test(s.orig)) continue;
    if (/\b(?:campaign|maps?|levels?|difficulty|genre|game mode|arena|boss(?:es)? (?:fights?|encounters?)|told through|unfold(?:s)? through|style|shooter)\b/.test(low)) continue;
    const storyLike =
      /\b(?:you|he|she|they|his|her|their|we|someone|everyone|nobody|the (?:protagonist|hero|heroine|player|people|survivors|team|crew|city|world|town|station|facility|outbreak|creature|monsters?|villain))\b/.test(low) ||
      (brief.people ?? []).some((p) => has(low, p.name.split(' ').pop()!.toLowerCase()));
    if (!storyLike) continue;
    const kind = EVENT_VERBS.find(([re]) => re.test(low))?.[1];
    const plain = stripInstruction(s.orig.replace(/⟦\d+⟧/g, '').trim());
    if (!plain || plain.split(/\s+/).length < 4) continue;
    const voiced = sentenceEnd(toYou(plain.replace(/^(?:the story|it)\s+(?:is about|follows)\s+/i, '').replace(/^(?:a story|an? (?:[a-z-]+ ){0,3}story) about\s+/i, ''), player));
    // Story sentences without a happening are the premise; sentences with one are events.
    if (!kind) {
      if (premise.length < 4) premise.push(voiced);
      continue;
    }
    const at = positionIn(low);
    events.push({ text: voiced, kind: /\bbetray|\btraitor\b/.test(low) ? 'betrayal' : kind, ...(at ? { at } : {}) });
  }
  // Who you are and where, first ("You are a scientist trapped in an underground research facility.").
  if (brief.protagonist?.what || brief.protagonist?.name) {
    const who = [brief.protagonist.name, brief.protagonist.what].filter(Boolean).join(', ');
    const where2 = brief.setting && !brief.protagonist.what.includes(brief.setting) ? `, in ${/^an?\s/.test(brief.setting) ? '' : 'a '}${brief.setting}` : '';
    premise.unshift(sentenceEnd(`You are ${who}${where2}`));
  }
  if (premise.length) brief.premise = premise.slice(0, 4);
  if (events.length) {
    brief.events = events.slice(0, 40);
    req({ id: 'events', label: `${events.length} story event${events.length === 1 ? '' : 's'} placed in order`, source: events.map((e) => e.text).join(' '), strength: 'required', kind: 'story' });
  }
  if (lines.length) brief.lines = lines.slice(0, 40);
  if (/\brecurring characters?\b/.test(lowAll)) res.notes.push('Recurring characters: the story keeps its people across missions (they come back by radio and in person).');

  // ---------------------------------------------------------------- game pack parts
  if (/\b(?:a|one|the) horde(?: mode| map| level)?\b|\bwave survival\b|\bsurvive waves\b/.test(scoreText) && res.pack.horde === undefined) res.pack.horde = 1;
  if (/\bteam deathmatch\b|\btdm\b|\bred (?:vs\.?|versus|against) blue\b/.test(scoreText) && res.pack.team === undefined) res.pack.team = 1;
  if (/\bdeathmatch\b(?! team)/.test(scoreText.replace(/team deathmatch/g, '')) && res.pack.deathmatch === undefined) res.pack.deathmatch = 1;
  if (/\b(?:multiplayer arenas?|an arena|pvp)\b/.test(scoreText) && res.pack.deathmatch === undefined) res.pack.deathmatch = 1;
  if (/\bco[- ]?op\b|\bcooperative\b|\bplay (?:it )?together\b/.test(scoreText)) res.pack.coop = true;
  if (/\b(?:music|soundtrack)\b/.test(scoreText) && res.pack.music === undefined) res.pack.music = true;
  if (/\bendless (?:horde|waves)\b/.test(scoreText)) res.pack.hordeWaves = 0;
  const included: [RegExp, string][] = [
    [/\btitle screen\b|\bmain menu\b|\bmenus?\b/, 'a title screen with menus'],
    [/\bsound effects\b|\bsfx\b/, 'sound effects (every weapon, enemy and door has its own)'],
    [/\bweapon selection\b|\bweapon select\b|\barsenal\b|\bvariety of weapons\b/, 'a weapon selection (the weapons that fit the theme, from weak to strong)'],
    [/\b(?:game )?settings\b|\boptions menu\b/, 'game settings (difficulty, controls and look sensitivity in Options)'],
    [/\benemies\b/, 'enemies that fit the theme'],
  ];
  for (const [re, what] of included) if (re.test(scoreText) && mode === 'pack') res.pack.included.push(what);
  if (mode === 'pack') {
    const parts: string[] = [];
    if (res.pack.horde) parts.push(`${res.pack.horde} horde map${res.pack.horde === 1 ? '' : 's'}`);
    if (res.pack.deathmatch) parts.push(`${res.pack.deathmatch} deathmatch arena${res.pack.deathmatch === 1 ? '' : 's'}`);
    if (res.pack.team) parts.push(`${res.pack.team} team map${res.pack.team === 1 ? '' : 's'}`);
    for (const p of parts) req({ id: `pack:${p}`, label: cap(p), source: p, strength: 'required', kind: 'mode' });
    if (res.pack.coop) req({ id: 'pack:coop', label: 'The campaign can be played in co-op', source: 'co-op', strength: 'required', kind: 'mode' });
    if (res.pack.music !== undefined) req({ id: 'pack:music', label: res.pack.music ? 'Music on every map' : 'No music', source: 'music', strength: 'required', kind: 'mode' });
    if (res.pack.title === undefined && brief.title) res.pack.title = brief.title;
  } else if (res.pack.horde || res.pack.deathmatch || res.pack.team) {
    res.notes.push('Horde maps and arenas are made by Generate game pack (Maps panel); this window makes the campaign part.');
  }

  // ---------------------------------------------------------------- what the app cannot do
  const cannot: [RegExp, string][] = [
    [/\bsecret ending\b|\bhidden ending\b/, 'A secret ending: campaigns end with the story\'s ending, which changes with the choices made on the way; a hidden extra ending cannot be made.'],
    [/\bvehicles?\b|\bdriv(?:e|ing)\b|\bcars?\b(?! park)/, 'Vehicles and driving are not in the game.'],
    [/\bopen[- ]world\b/, 'An open world: campaigns are maps played in order.'],
    [/\bpuzzles?\b/, 'Puzzles: maps have keys, switches and locked doors, but no other puzzles.'],
    [/\bskill trees?\b|\blevel(?:ing)? up\b|\bexperience points\b|\bxp\b/, 'Levelling up and skill trees are not in the game.'],
    [/\bmultiple endings\b|\bdifferent endings\b|\bbranching endings?\b/, 'Several endings: the ending text changes with the choices made in the story; the last map is the same.'],
    [/\bvoice[- ]?acting\b|\bvoiced\b/, 'Voices are the device\'s own speech voices (each person their own), not recorded actors.'],
    [/\bstealth\b/, 'Stealth: enemies do not hunt by sound or sight cones; lower Fighting and raise Exploring for a quieter campaign.'],
  ];
  for (const [re, what] of cannot) if (re.test(scoreText)) res.unsupported.push(what);
  if (brief.weapons?.progression) res.notes.push('Weapons already grow stronger through a campaign: the first maps hand out basic ones, later maps stronger ones.');

  // ---------------------------------------------------------------- conflicts
  const main = res.campaigns[0]?.maps;
  const lim = mode === 'pack' ? 30 : 100;
  for (const [k, c] of res.campaigns.entries()) {
    const v = c.maps.exact ?? c.maps.min ?? 0;
    if (v > lim) res.conflicts.push(`${k ? 'The second campaign' : 'The campaign'} asks for ${v} maps; ${mode === 'pack' ? 'a game pack campaign' : 'a campaign'} can have at most ${lim}. ${lim} will be made unless you change it.`);
    if (c.maps.min !== undefined && c.maps.max !== undefined && c.maps.min > c.maps.max) res.conflicts.push(`At least ${c.maps.min} and at most ${c.maps.max} maps cannot both be true.`);
  }
  const n = main ? (main.exact ?? main.min ?? main.max) : undefined;
  const bossN = brief.bosses?.count;
  if (n && bossN !== undefined && bossN > n) res.conflicts.push(`${bossN} boss fights in ${n} maps: at most one per map, so ${n} will be boss maps.`);
  if (n && brief.bosses?.span) {
    const k = resolveCount(brief.bosses.span, n);
    if (bossN !== undefined && bossN >= 0 && bossN < k) res.conflicts.push(`${bossN} boss fights, but ${k} boss maps at the end: the boss maps at the end are kept.`);
  }
  if (n && brief.revealFrom?.fromEnd !== undefined && brief.revealFrom.fromEnd >= n) res.conflicts.push(`The villain is held back for the last ${brief.revealFrom.fromEnd + 1} missions of a ${n}-mission campaign: it is revealed in mission 1.`);
  const storyLow = res.settings.find((x) => x.field === 'story' && (x.value as number) <= 0.15 && x.explicit);
  if (storyLow && (brief.events?.length || brief.twist || brief.people?.length))
    res.conflicts.push('The description asks for no story but also describes people and events: the story is kept short, and the people and events are still in it.');
  if (brief.ending === 'triumphant' && brief.playerFate === 'dies') res.conflicts.push('A happy ending in which the main character dies: read as a sacrifice.'), (brief.ending = 'sacrificial');

  // ---------------------------------------------------------------- empty brief: nothing for the story
  if (!res.requirements.length && !res.settings.length)
    res.notes.push('Nothing in the description matched what the generator can change; try naming a genre, a number of maps, the people or what happens.');
  return res;
}

function resolveCount(s: Span, n: number): number {
  const at = (a: At) => (a.mission !== undefined ? a.mission : a.fromEnd !== undefined ? n - 1 - a.fromEnd : Math.round((a.fraction ?? 0) * (n - 1)));
  return Math.abs(at(s.to) - at(s.from)) + 1;
}

/** "the last mission", "mission 3", "halfway through". */
export function atWords(a: At): string {
  if (a.mission !== undefined) return a.mission === 0 ? 'the first mission' : `mission ${a.mission + 1}`;
  if (a.fromEnd !== undefined) return a.fromEnd === 0 ? 'the last mission' : `the last ${a.fromEnd + 1} missions`;
  const f = a.fraction ?? 0;
  return f <= 0.1 ? 'the start' : f >= 0.9 ? 'the end' : Math.abs(f - 0.5) < 0.1 ? 'the middle of the campaign' : f < 0.5 ? 'the first half' : 'the second half';
}
export function spanWords(s: Span): string {
  if (s.from.mission === 0 && s.to.mission !== undefined) return s.to.mission === 0 ? 'the first mission' : `the first ${s.to.mission + 1} missions`;
  if (s.to.fromEnd === 0 && s.from.fromEnd !== undefined) return s.from.fromEnd === 0 ? 'the last mission' : `the last ${s.from.fromEnd + 1} missions`;
  return `${atWords(s.from)} to ${atWords(s.to)}`;
}

const FIELD_WORDS: Record<string, string> = {
  genre: 'genres',
  mapSize: 'map sizes',
  difficulty: 'difficulties',
  enemyDensity: 'enemy densities',
  checkpoints: 'checkpoint settings',
  narrator: 'narrators',
  length: 'lengths',
  horrorKind: 'kinds of horror',
};
