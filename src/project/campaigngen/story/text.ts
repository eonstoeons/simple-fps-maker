/**
 * Small text tools for the writer: filling slots, choosing the least-used phrase, era filters, plain-word helpers.
 */
import { hashString, type Rng } from '../../../music/rng';
import type { Era } from './types';

export type Ctx = Record<string, string>;

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * Fills {slot} and {Slot} (capitalised) from the context. An unknown slot is left as "{slot}" so tests catch it.
 * A sentence that starts with a filled slot is capitalised.
 */
export function fill(template: string, ctx: Ctx): string {
  // A plural filling takes a plural verb: "{relief} was" with "the supply wagons" says "were".
  const agreed = choose(template, ctx).replace(/\{([A-Za-z][A-Za-z0-9]*)\} (was|is|has)\b/g, (m, key: string, verb: string) => {
    const v = ctx[key] ?? ctx[key[0].toLowerCase() + key.slice(1)];
    return v !== undefined && isPlural(v) ? `{${key}} ${({ was: 'were', is: 'are', has: 'have' } as Record<string, string>)[verb]}` : m;
  });
  const out = agreed.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (m, key: string) => {
    const lower = key[0].toLowerCase() + key.slice(1);
    const v = ctx[key] ?? ctx[lower];
    if (v === undefined) return m;
    return key[0] === key[0].toUpperCase() && key[0] !== key[0].toLowerCase() ? cap(v) : v;
  });
  return tidy(out);
}

/**
 * "[a|b|c]" in a template: one of the wordings, chosen by the campaign (ctx._v, its seed), so two campaigns that use the
 * same line say it their own way, and one campaign always says it the same way.
 */
export function choose(template: string, ctx: Ctx): string {
  if (!template.includes('|')) return template;
  return template.replace(/\[([^[\]]*\|[^[\]]*)\]/g, (_m, body: string, at: number) => {
    const opts = body.split('|');
    return opts[hashString(`${ctx._v ?? ''}|${template}|${at}`) % opts.length];
  });
}

/** Capitalise sentence starts, fix doubled spaces and "a" before vowels made by slots. */
export function tidy(s: string): string {
  return (
    s
      .replace(/[ \t]+/g, ' ')
      // Slot doubles: "the the", "the a few", "before before".
      .replace(/\b(the|a|an) (?=(the|a|an|my|your|our|his|her|their|its)\b)/gi, '')
      .replace(/\b(the|a|an|to|of|in|at|on|before|after|and) \1\b/gi, '$1')
      .replace(/\bDear the /g, 'To the ')
      .replace(/(^|[.!?] +|\n)( *)([a-z])/g, (_m, a: string, sp: string, b: string) => a + sp + b.toUpperCase())
      .replace(/\b([Aa]) ([aeio])(?!ne\b|nce\b)/g, (_m, a: string, v: string) => `${a}n ${v}`)
      .replace(/ ([,.!?;:])/g, '$1')
      .trim()
  );
}

/** Does a pool line fit this era? "@m " lines need machines; "@o " lines need an old world. */
export function fitsEra(line: string, era: Era): boolean {
  if (line.startsWith('@m ')) return era === 'modern' || era === 'future';
  if (line.startsWith('@o ')) return era === 'old' || era === 'stone' || era === 'frontier';
  return true;
}

export const stripTag = (line: string) => line.replace(/^@[mo] /, '');

/**
 * Picks from a pool the line used least so far (counts in `used`, keyed by `key` + index), ties broken by the seed.
 * Records the use. Lines that do not fit the era are skipped.
 */
export function fresh(pool: readonly string[], key: string, used: Record<string, number>, rng: Rng, era: Era): string {
  const fit = pool.map((l, i) => ({ l, i })).filter((x) => fitsEra(x.l, era));
  const list = fit.length ? fit : pool.map((l, i) => ({ l, i }));
  let best = Infinity;
  for (const x of list) best = Math.min(best, used[`${key}#${x.i}`] ?? 0);
  const ties = list.filter((x) => (used[`${key}#${x.i}`] ?? 0) === best);
  const got = rng.pick(ties);
  used[`${key}#${got.i}`] = (used[`${key}#${got.i}`] ?? 0) + 1;
  return stripTag(got.l);
}

/** "the supply wagons", "two crates of powder": plural (the head noun, before any "of", ends in a plural s). */
export const isPlural = (v: string): boolean => {
  const head = v.split(' of ')[0].trim().split(/\s+/).pop() ?? '';
  return /^[a-z]/.test(head) && /[^su']s$/.test(head) && !/(ss|ics|news)$/.test(head);
};

/** "the night shift" -> "the night shift"; a proper name stays as it is. */
export const lower1 = (s: string) => (/^(The|A|An) /.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** "the cordon" -> "Cordon"; for titles. */
export const titleWord = (s: string) =>
  s
    .replace(/^(the|a|an) /i, '')
    .split(' ')
    .map((w) => (/^(of|the|and|to|in|on|at|a)$/.test(w) ? w : cap(w)))
    .join(' ');

export const capital = cap;

/** Three digits: 4 -> "004". */
export const pad3 = (n: number) => String(n).padStart(3, '0');

/** A sentence list joined into a paragraph. */
export const para = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' ');

/** Unique, stable ids. */
export function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
}

/** A calendar as the shared model describes it (../types.ts Calendar). */
export interface CalendarLike {
  kind: 'days' | 'months' | 'cycles';
  months?: string[];
  era?: string;
  year?: number;
  month?: number;
  day?: number;
  cycle?: number;
  clock: boolean;
}

const hhmm = (m: number) => {
  const t = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

/** A moment (minutes from day 1, 00:00) written in the world's calendar: "Day 004, 06:10". Days before day 1 count back. */
export function formatMoment(cal: CalendarLike | undefined, m: number, withClock = true): string {
  const d = Math.floor(m / 1440) + 1;
  const clock = withClock && (cal?.clock ?? true) ? `, ${hhmm(m)}` : '';
  if (!cal || cal.kind === 'days') return d >= 1 ? `Day ${pad3(d)}${clock}` : `${1 - d} day${1 - d === 1 ? '' : 's'} before day one${clock}`;
  if (cal.kind === 'cycles') return `Cycle ${(cal.cycle ?? 1) + d - 1}.${Math.floor(((((m % 1440) + 1440) % 1440) / 1440) * 10)}${clock}`;
  const months =
    cal.months?.length === 12
      ? cal.months
      : [
          'First Month',
          'Second Month',
          'Third Month',
          'Fourth Month',
          'Fifth Month',
          'Sixth Month',
          'Seventh Month',
          'Eighth Month',
          'Ninth Month',
          'Tenth Month',
          'Eleventh Month',
          'Twelfth Month',
        ];
  const startIdx = (cal.month ?? 0) * 30 + ((cal.day ?? 1) - 1) + d - 1;
  const yearOff = Math.floor(startIdx / 360);
  const inYear = ((startIdx % 360) + 360) % 360;
  return `${(inYear % 30) + 1} ${months[Math.floor(inYear / 30)]}, year ${(cal.year ?? 1) + yearOff}${cal.era ? ` ${cal.era}` : ''}${clock}`;
}

/** How long something has gone on, in words that match the calendar ("days", "a week", "weeks", "months", "years"). */
export function spanWords(minutes: number): string {
  const days = minutes / 1440;
  return days < 1 ? 'hours' : days < 7 ? 'days' : days < 14 ? 'a week' : days < 60 ? 'weeks' : days < 730 ? 'months' : 'years';
}

/** Whether two texts share a run of `k` words (case and punctuation ignored): a sign one repeats the other. */
export function sharesRun(a: string, b: string, k = 4): boolean {
  const w = (t: string) => t.toLowerCase().match(/[a-z']+/g) ?? [];
  const wb = w(b);
  if (wb.length < k) return false;
  const runs = new Set(wb.slice(0, wb.length - k + 1).map((_, i) => wb.slice(i, i + k).join(' ')));
  const wa = w(a);
  for (let i = 0; i + k <= wa.length; i++) if (runs.has(wa.slice(i, i + k).join(' '))) return true;
  return false;
}

/** The sentences of a line long enough to notice when one person says them twice (five words or more), normalised. */
export function longSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((x) =>
      x
        .toLowerCase()
        .replace(/[^a-z0-9' ]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((x) => x.split(' ').length >= 5);
}
