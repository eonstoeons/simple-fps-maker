/**
 * The originality memory: what this project's earlier generated campaigns were like (premise, people, groups,
 * places, structure, ending, the order of mission types, the story's shape), saved in the project
 * (Project.originality), so a new campaign is not an old one again with new names.
 *
 * Only the project's own generated output is kept here, and the premise only as hashed 3-word pieces.
 */
import { h53, words } from './hash';
import type { OriginalityFinding } from './check';
import { shapeOf, type StoryShape } from './structure';

export interface OriginalityMemoryEntry {
  /** The campaign plan's id (the same campaign generated again replaces its entry). */
  id: string;
  title: string;
  seed: string;
  genre: string;
  /** When it was remembered (ms). */
  at: number;
  /** The premise as hashed 3-word pieces. */
  premise: string[];
  /** Full names of its people, its groups and its places. */
  names: string[];
  factions: string[];
  places: string[];
  /** The narrative structure (expedition, siege…) and the kind of ending. */
  structure: string;
  ending: string;
  /** Mission types in order, comma separated. */
  beats: string;
  /** The story's shape: feature ids with their role ("p:lab", "t:loop", "e:sacrifice"). */
  shape: string[];
  /** The built campaign's id, once built ('' or missing before). */
  campaignId?: string;
}

export interface OriginalityMemory {
  campaigns: OriginalityMemoryEntry[];
}

/** Earlier campaigns remembered (the oldest are forgotten first). */
export const MEMORY_SIZE = 60;

/** What a generated campaign looks like to the check (the campaign bible has all of it; every part is optional). */
export interface CampaignLike {
  settings?: { seed?: string; genre?: string };
  world?: {
    summary?: string;
    factions?: { name?: string }[];
    places?: { name?: string }[];
    threat?: { name?: string; origin?: string; wants?: string; hidden?: string; revelation?: string; initial?: string; misunderstood?: string };
  };
  plan: {
    title?: string;
    premise?: string;
    centralConflict?: string;
    mainMystery?: string;
    primaryObjective?: string;
    structure?: string;
    ending?: { kind?: string; text?: string };
    characters?: { name?: string; background?: string }[];
    mysteries?: { question?: string; answer?: string; consequence?: string }[];
    facts?: { text?: string; reveal?: number }[];
    beats?: { type?: string; summary?: string }[];
  };
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const list = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : []);

/** The story's shape from a campaign: premise text, twist text, ending text. */
export function campaignShape(c: CampaignLike): StoryShape {
  const p = c.plan;
  const t = c.world?.threat;
  const beats = list(p.beats);
  const premise = [p.premise, p.centralConflict, p.mainMystery, p.primaryObjective, c.world?.summary, t?.origin, t?.wants, t?.initial, beats[0]?.summary]
    .map(str)
    .join(' \n ');
  const twist = [
    ...list(p.mysteries).map((m) => `${str(m.answer)} \n ${str(m.consequence)}`),
    ...list(p.facts)
      .filter((f) => (f.reveal ?? 0) > 0)
      .map((f) => str(f.text)),
    t?.hidden,
    t?.revelation,
    t?.misunderstood,
  ]
    .map(str)
    .join(' \n ');
  const ending = [p.ending?.text, beats[beats.length - 1]?.summary].map(str).join(' \n ');
  // The ending kinds that name an ending feature outright.
  const kind = str(p.ending?.kind);
  const extra = kind === 'sacrificial' ? ['sacrifice'] : kind === 'circular' ? ['loop-restart'] : [];
  return shapeOf({ premise, twist, ending }, { ending: extra });
}

const pieces = (text: string): string[] => {
  const ws = words(text);
  const out = new Set<string>();
  for (let i = 0; i + 3 <= ws.length && out.size < 200; i++) out.add(h53(`m:${ws.slice(i, i + 3).join(' ')}`));
  return [...out];
};
const names = (xs: { name?: string }[] | undefined) =>
  [
    ...new Set(
      list(xs)
        .map((x) => str(x.name).trim())
        .filter(Boolean),
    ),
  ].slice(0, 300);

/** What the memory keeps about a campaign. */
export function fingerprint(c: CampaignLike, id: string, at: number): OriginalityMemoryEntry {
  const shape = campaignShape(c);
  return {
    id,
    title: str(c.plan.title).slice(0, 120),
    seed: str(c.settings?.seed).slice(0, 120),
    genre: str(c.settings?.genre).slice(0, 40),
    at,
    premise: pieces(`${str(c.plan.premise)} ${str(c.plan.centralConflict)}`),
    names: names(c.plan.characters),
    factions: names(c.world?.factions),
    places: names(c.world?.places),
    structure: str(c.plan.structure).slice(0, 40),
    ending: str(c.plan.ending?.kind).slice(0, 40),
    beats: list(c.plan.beats)
      .map((b) => str(b.type))
      .join(',')
      .slice(0, 3000),
    shape: [...shape.premise.map((f) => `p:${f}`), ...shape.twist.map((f) => `t:${f}`), ...shape.ending.map((f) => `e:${f}`)],
  };
}

const jaccard = (a: readonly string[], b: readonly string[]): number => {
  if (!a.length || !b.length) return 0;
  const sb = new Set(b);
  const both = a.filter((x) => sb.has(x)).length;
  return both / (a.length + b.length - both);
};

/** How alike two orders of mission types are (0..1): their longest common run in order, over the longer one. */
export function orderLikeness(a: readonly string[], b: readonly string[]): number {
  if (!a.length || !b.length) return 0;
  let prev = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    prev = cur;
  }
  return prev[b.length] / Math.max(a.length, b.length);
}

/** Thresholds (see compareWithMemory). */
export const SAME_PREMISE = 0.5;
export const SAME_ORDER = 0.85;

const quoteList = (xs: string[]) =>
  xs
    .slice(0, 3)
    .map((x) => `"${x}"`)
    .join(', ') + (xs.length > 3 ? ` and ${xs.length - 3} more` : '');

/**
 * Compare a new campaign with the earlier ones in the memory (its own earlier entry, same id, is left out):
 * the same people or groups by name, a very close premise, or the same shape again (same structure, same kind of
 * ending, nearly the same order of missions, in the same genre or with a close premise or story shape).
 */
export function compareWithMemory(fp: OriginalityMemoryEntry, memory: OriginalityMemory | null | undefined): OriginalityFinding[] {
  const out: OriginalityFinding[] = [];
  const lower = (xs: string[]) => new Set(xs.map((x) => x.toLowerCase()));
  for (const e of memory?.campaigns ?? []) {
    if (e.id === fp.id) continue;
    const title = e.title || 'an earlier campaign';
    const sameNames = fp.names.filter((n) => lower(e.names).has(n.toLowerCase()));
    // One shared name among many people happens by chance (noted, low); a cast that is largely the same is a repeat.
    const many = sameNames.length >= Math.max(2, Math.ceil(0.2 * Math.min(fp.names.length, e.names.length)));
    if (sameNames.length)
      out.push({
        area: 'repeat',
        severity: many ? 'medium' : 'low',
        why: `${quoteList(sameNames)} already ${sameNames.length === 1 ? 'was a character' : 'were characters'} in your earlier campaign "${title}".`,
        suggestion: many ? 'Make a different one, so this campaign has its own people.' : 'Fine if it is meant to be the same person; otherwise rename them.',
        subject: 'the characters',
      });
    const sameGroups = fp.factions.filter((n) => lower(e.factions).has(n.toLowerCase()));
    if (sameGroups.length)
      out.push({
        area: 'repeat',
        severity: 'medium',
        why: `The group${sameGroups.length === 1 ? '' : 's'} ${quoteList(sameGroups)} already appeared in your earlier campaign "${title}".`,
        suggestion: 'Make a different one, so this world has its own groups.',
        subject: 'the groups',
      });
    const samePlaces = fp.places.filter((n) => lower(e.places).has(n.toLowerCase()));
    if (samePlaces.length >= 2)
      out.push({
        area: 'repeat',
        severity: 'low',
        why: `Some places have the same names as in your earlier campaign "${title}": ${quoteList(samePlaces)}.`,
        suggestion: 'Fine if it is meant to be the same world; otherwise make a different one.',
        subject: 'the places',
      });
    const premise = jaccard(fp.premise, e.premise);
    if (premise >= SAME_PREMISE)
      out.push({
        area: 'repeat',
        severity: 'medium',
        why: `The premise is nearly the same as your earlier campaign "${title}".`,
        suggestion: 'Make a different one, with a new premise.',
        subject: 'the premise',
      });
    const order = orderLikeness(fp.beats.split(','), e.beats.split(','));
    if (
      fp.structure &&
      fp.structure === e.structure &&
      fp.ending === e.ending &&
      order >= SAME_ORDER &&
      (fp.genre === e.genre || premise >= 0.25 || jaccard(fp.shape, e.shape) >= 0.6)
    )
      out.push({
        area: 'repeat',
        severity: 'medium',
        why: `This campaign has the same shape as your earlier campaign "${title}": the same kind of story (${fp.structure}), nearly the same order of missions and the same kind of ending (${fp.ending}), only with new names.`,
        suggestion: 'Make a different one: another kind of story or another ending.',
        subject: 'the campaign',
      });
  }
  return out;
}

/** The memory with this campaign remembered (replacing its earlier entry; the oldest are forgotten past MEMORY_SIZE). */
export function remember(memory: OriginalityMemory | null | undefined, fp: OriginalityMemoryEntry): OriginalityMemory {
  const rest = (memory?.campaigns ?? []).filter((e) => e.id !== fp.id);
  return { campaigns: [...rest, fp].slice(-MEMORY_SIZE) };
}

/** The memory with a campaign forgotten (when it is deleted). */
export function forget(memory: OriginalityMemory | null | undefined, id: string): OriginalityMemory {
  return { campaigns: (memory?.campaigns ?? []).filter((e) => e.id !== id) };
}

// ---------------------------------------------------------------- saved in the project

const strs = (v: unknown, max: number, len: number): string[] =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === 'string')
        .map((x) => x.slice(0, len))
        .slice(0, max)
    : [];
const s = (v: unknown, len: number) => (typeof v === 'string' ? v.slice(0, len) : '');

/** Read a saved memory (anything unreadable is left out; a project without one has none). */
export function normalizeOriginalityMemory(raw: unknown): OriginalityMemory | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const list = (raw as { campaigns?: unknown }).campaigns;
  if (!Array.isArray(list)) return null;
  const campaigns: OriginalityMemoryEntry[] = [];
  const ids = new Set<string>();
  for (const r of list) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const id = s(o.id, 80);
    if (!id || ids.has(id)) continue;
    ids.add(id);
    const e: OriginalityMemoryEntry = {
      id,
      title: s(o.title, 120),
      seed: s(o.seed, 120),
      genre: s(o.genre, 40),
      at: typeof o.at === 'number' && Number.isFinite(o.at) ? o.at : 0,
      premise: strs(o.premise, 200, 16),
      names: strs(o.names, 300, 120),
      factions: strs(o.factions, 300, 120),
      places: strs(o.places, 300, 120),
      structure: s(o.structure, 40),
      ending: s(o.ending, 40),
      beats: s(o.beats, 3000),
      shape: strs(o.shape, 120, 40),
    };
    if (typeof o.campaignId === 'string' && o.campaignId) e.campaignId = o.campaignId.slice(0, 80);
    campaigns.push(e);
  }
  return { campaigns: campaigns.slice(-MEMORY_SIZE) };
}
