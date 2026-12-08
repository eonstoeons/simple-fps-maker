/**
 * The campaign calendar: every date is a Moment (minutes since 00:00 on day 1); the world's calendar only decides
 * how it is written ("Day 004, 06:10", "3 Thawmonth, year 212 of the Accord", "Cycle 88.14, 06:10"). Once a world
 * has its calendar it never changes, so every document, log and title card agrees.
 */
import type { Rng } from '../../music/rng';
import type { Namer, NameStyle } from './names';
import { MINUTES_PER_DAY, type Calendar, type Moment } from './types';

const REAL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_SUFFIX = ['month', 'tide', 'moon', 'fall', 'reach', 'turn'];

export function makeCalendar(kind: Calendar['kind'], style: NameStyle, rng: Rng, namer: Namer): Calendar {
  if (kind === 'days') return { kind, clock: true };
  if (kind === 'cycles') return { kind, cycle: rng.int(40, 400), clock: true };
  // Months: invented names in old and ancient worlds, the ordinary ones in frontier and gaslight worlds.
  if (style === 'frontier' || style === 'modern')
    return { kind, months: REAL_MONTHS, era: '', year: rng.int(1860, 1895), month: rng.int(2, 8), day: rng.int(1, 20), clock: true };
  const suffix = rng.pick(MONTH_SUFFIX);
  const months = Array.from({ length: 12 }, () => `${namer.word(style, 2)}${suffix}`);
  return { kind, months, era: `of ${namer.word(style, 2)}`, year: rng.int(90, 900), month: rng.int(0, 9), day: rng.int(1, 20), clock: false };
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Day number (1 = the campaign's first day; 0 and below are before it) and minutes into that day. */
export function dayOf(m: Moment): { day: number; minute: number } {
  const day = Math.floor(m / MINUTES_PER_DAY) + 1;
  return { day, minute: m - (day - 1) * MINUTES_PER_DAY };
}

/** How the world writes a moment. `time` false: the date only. */
export function formatMoment(cal: Calendar, m: Moment, time = true): string {
  const { day, minute } = dayOf(m);
  const clock = `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
  const withClock = (s: string) => (time && cal.clock ? `${s}, ${clock}` : s);
  if (cal.kind === 'days') {
    if (day >= 1) return withClock(`Day ${pad(day, 3)}`);
    const before = 1 - day;
    if (before >= 365) return `${Math.round(before / 365)} year${Math.round(before / 365) === 1 ? '' : 's'} before day 1`;
    return withClock(`${before} day${before === 1 ? '' : 's'} before day 1`);
  }
  if (cal.kind === 'cycles') {
    const c = (cal.cycle ?? 100) + Math.floor((day - 1) / 100);
    const d = ((((day - 1) % 100) + 100) % 100) + 1;
    return withClock(`Cycle ${c}.${pad(d)}`);
  }
  // Months of 30 days, 12 to a year.
  const months = cal.months ?? REAL_MONTHS;
  const start = (cal.month ?? 0) * 30 + ((cal.day ?? 1) - 1);
  const abs = start + (day - 1);
  const yearOff = Math.floor(abs / 360);
  const inYear = ((abs % 360) + 360) % 360;
  const month = months[Math.floor(inYear / 30)];
  const dom = (inYear % 30) + 1;
  const year = (cal.year ?? 1) + yearOff;
  const date = cal.era ? `${dom} ${month}, year ${year} ${cal.era}` : `${month} ${dom}, ${year}`;
  return withClock(date);
}

/** A span in words: "40 minutes", "6 hours", "3 days", "2 weeks". */
export function spanWords(minutes: number): string {
  if (minutes < 90) return `${Math.max(1, Math.round(minutes))} minutes`;
  if (minutes < 36 * 60) return `${Math.round(minutes / 60)} hours`;
  const days = Math.round(minutes / MINUTES_PER_DAY);
  if (days < 14) return `${days} day${days === 1 ? '' : 's'}`;
  if (days < 60) return `${Math.round(days / 7)} weeks`;
  if (days < 700) return `${Math.round(days / 30)} months`;
  return `${Math.round(days / 365)} years`;
}

/** Years before day 1, as a Moment. */
export const yearsBefore = (years: number): Moment => -Math.round(years * 365 * MINUTES_PER_DAY);
