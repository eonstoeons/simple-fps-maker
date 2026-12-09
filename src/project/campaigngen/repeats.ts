/**
 * REP (owner, 2026-12-09: the campaign generator "seems to repeat a lot of the same phrasing", and the campaign length,
 * continuity and repetition brief: "Meet at the airport." / "Meet at the airport." / "You need to meet at the airport."
 * are "essentially the same instruction"): finds what a campaign says more than once across its missions, word for
 * word or nearly, so the campaign checks can name it.
 *
 * Near: the same meaningful words, give or take filler ("you need to", "go and"), compared as sets: two lines are near
 * the same when one's words hold all the other's and add at most two, or when they share three quarters of their words.
 * Not repeats: deliberate callbacks (the campaign's central questions, lines marked as callbacks), lines in the same
 * mission (a scene may restate), a line said again only under a different choice, short exclamations.
 * Pure and offline: used by the writer's checks (bible.ts writeChecked: a mission that repeats an earlier one is written
 * again, the version with the fewest repeats kept), the campaign audit (continuity.ts) and the tests on built campaigns.
 */
import type { Bible, MissionStory } from './types';

export interface Said {
  mission: number;
  /** objective, intro (the intro card), line (said by someone or the narrator), ending, document. */
  kind: 'objective' | 'intro' | 'line' | 'ending' | 'document';
  text: string;
  speaker?: string;
  /** Deliberate: a catchphrase or a callback to an earlier scene. */
  callback?: boolean;
}

export interface Repeat {
  first: Said;
  again: Said;
  how: 'exact' | 'near';
}

// Words that carry no meaning of their own in an instruction ("you need to go and meet …").
// prettier-ignore
const FILLER = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'to', 'of', 'in', 'on', 'at', 'for', 'by', 'with', 'from', 'into', 'onto', 'up', 'as',
  'is', 'are', 'was', 'were', 'be', 'been', 'it', 'its', "it's", 'this', 'that', 'these', 'those', 'there', 'here',
  'you', 'your', "you're", 'we', 'our', 'us', 'i', 'me', 'my', 'he', 'she', 'they', 'them', 'his', 'her', 'their',
  'need', 'needs', 'must', 'should', 'have', 'has', 'had', 'got', 'go', 'going', 'will', "we'll", "you'll", 'can', 'just', 'now',
  'so', 'then', 'please', 'right', 'okay', 'ok', 'well', 'all', 'do', 'did', 'does', 'still', 'again', 'too', 'very',
]);

/** The meaningful words of a line, lower case, a plural or past -s / -ed taken off. */
export function meaningWords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !FILLER.has(w));
  return [...new Set(words.map((w) => (w.length > 4 ? w.replace(/(ies)$/, 'y').replace(/(es|s|ed)$/, '') : w)))];
}

/** Whether two lines' meaningful words (meaningWords) say the same thing (see the file's comment). */
function nearWords(A: readonly string[], B: readonly string[]): boolean {
  if (A.length < 2 || B.length < 2) return false;
  // Other numbers, another thing ("Part 2 of 3" and "Part 3 of 3").
  const nums = (w: readonly string[]) =>
    w
      .filter((x) => /\d/.test(x))
      .sort()
      .join();
  if (nums(A) !== nums(B)) return false;
  const inB = new Set(B);
  const both = A.filter((w) => inB.has(w)).length;
  const [small, big] = A.length <= B.length ? [A, B] : [B, A];
  if (both === small.length && big.length - small.length <= 2) return true;
  return both / (A.length + B.length - both) >= 0.75;
}

/** Whether two lines say the same thing (see the file's comment). */
export function nearSame(a: string, b: string): boolean {
  return nearWords(meaningWords(a), meaningWords(b));
}

const norm = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').trim();

interface Seen {
  s: Said;
  at: number;
  words: string[];
}

/**
 * The lines said so far, indexed (by exact text, and by each meaningful word) so a new line is compared only with the
 * lines it shares words with: a 100-mission campaign holds thousands of lines.
 */
export class RepeatIndex {
  private readonly cb: string[];
  private readonly exact = new Map<string, Seen[]>();
  private readonly byWord = new Map<string, Seen[]>();
  private count = 0;
  constructor(callbacks: readonly string[] = []) {
    this.cb = callbacks.filter(Boolean).map(norm);
  }
  /** Whether a line is compared at all: not a callback, not a short exclamation. */
  counts(s: Said): boolean {
    if (s.callback || s.text.trim().split(/\s+/).length < 3) return false;
    const n = norm(s.text);
    return !this.cb.some((c) => n.includes(c));
  }
  /** The first line from another mission this one says again (objectives against objectives, the rest with the rest). */
  check(s: Said): Repeat | null {
    if (!this.counts(s)) return null;
    const group = s.kind === 'objective' ? 'o' : 'r';
    const same = this.exact.get(`${group}|${norm(s.text)}`)?.find((x) => x.s.mission !== s.mission);
    if (same) return { first: same.s, again: s, how: 'exact' };
    const words = meaningWords(s.text);
    if (words.length < 2) return null;
    const shared = new Map<Seen, number>();
    for (const w of words) for (const x of this.byWord.get(`${group}|${w}`) ?? []) if (x.s.mission !== s.mission) shared.set(x, (shared.get(x) ?? 0) + 1);
    let best: Seen | null = null;
    for (const [x, n] of shared) {
      // Near needs all of the shorter line's words, or three quarters of the longer's.
      const need = Math.min(words.length, x.words.length, Math.ceil(0.75 * Math.max(words.length, x.words.length)));
      if (n >= need && (!best || x.at < best.at) && nearWords(x.words, words)) best = x;
    }
    return best ? { first: best.s, again: s, how: 'near' } : null;
  }
  add(s: Said): void {
    if (!this.counts(s)) return;
    const group = s.kind === 'objective' ? 'o' : 'r';
    const seen: Seen = { s, at: this.count++, words: meaningWords(s.text) };
    const key = `${group}|${norm(s.text)}`;
    const list = this.exact.get(key);
    if (list) list.push(seen);
    else this.exact.set(key, [seen]);
    if (list) return; // the same text again: its words are indexed already
    for (const w of seen.words) {
      const k = `${group}|${w}`;
      const p = this.byWord.get(k);
      if (p) p.push(seen);
      else this.byWord.set(k, [seen]);
    }
  }
}

/**
 * What is said again in a later mission: exact or near repeats, each against the first time it was said. `callbacks`:
 * phrases whose lines are deliberate (the central questions); a line containing one is not a repeat.
 */
export function findRepeats(said: readonly Said[], callbacks: readonly string[] = []): Repeat[] {
  const index = new RepeatIndex(callbacks);
  const out: Repeat[] = [];
  for (const s of said) {
    const r = index.check(s);
    if (r) out.push(r);
    index.add(s);
  }
  return out;
}

const sentences = (t: string) =>
  t
    .split(/(?<=[.!?])\s+/)
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * What a written mission says, sentence by sentence: its intro card, objectives (reaching the exit aside: a mechanic),
 * every line said whatever the choices (lines that depend on a choice are left out), and its ending.
 */
export function saidOf(st: MissionStory, mission: number): Said[] {
  const out: Said[] = [];
  for (const s of st.intro) for (const t of sentences(s.text)) out.push({ mission, kind: 'intro', text: t });
  for (const o of st.objectives ?? []) if (o.goal !== 'exit') out.push({ mission, kind: 'objective', text: o.text });
  for (const sc of st.scenes)
    for (const l of sc.lines) if (!l.when) for (const t of sentences(l.text)) out.push({ mission, kind: 'line', text: t, speaker: l.speaker });
  for (const t of sentences(st.ending.text)) out.push({ mission, kind: 'ending', text: t });
  return out;
}

/** The deliberate callbacks of a campaign: its mysteries' questions. */
export const callbacksOf = (b: Bible): string[] => (b.plan.mysteries ?? []).map((m) => m.question);

// The index of the missions written so far, kept per campaign (the list writeAll fills in), grown as it grows.
const written = new WeakMap<readonly MissionStory[], { index: RepeatIndex; upTo: number; stories: MissionStory[] }>();

/** The repeats a newly written mission makes of the missions before it. */
export function repeatsAgainst(b: Bible, before: readonly MissionStory[], st: MissionStory, index: number): Repeat[] {
  let w = written.get(before);
  // A list that changed under us (shorter, or a mission replaced): index it again.
  if (!w || w.upTo > before.length || w.stories.some((x, i) => before[i] !== x)) {
    w = { index: new RepeatIndex(callbacksOf(b)), upTo: 0, stories: [] };
    written.set(before, w);
  }
  for (; w.upTo < before.length; w.upTo++) {
    for (const s of saidOf(before[w.upTo], w.upTo)) w.index.add(s);
    w.stories.push(before[w.upTo]);
  }
  const out: Repeat[] = [];
  for (const s of saidOf(st, index)) {
    const r = w.index.check(s);
    if (r) out.push(r);
  }
  return out;
}
