/**
 * "Describe exactly what you want" (owner brief, 2026-12-10): what the offline reader (interpret.ts) understood from a
 * typed description, as plain JSON.
 *
 * The reader is a rule-based parser that runs in the page: no AI, no network, no account. It splits the text into
 * sentences and clauses, finds numbers and what they count, genres, styles, settings, people, events, twists,
 * endings, requests to avoid things, and positions ("the last three maps", "halfway through"), and turns them into:
 * - changes to the ordinary choices (genre, length, difficulty…), each with the words it came from;
 * - a CampaignBrief that the story planner and the map builder follow (people, events, twist, bosses, ending…);
 * - requirements, each checked against what was planned and built (check.ts);
 * - conflicts and things the app cannot do, said plainly rather than ignored.
 *
 * Light on purpose (types and normalizing only): campaigngen/settings.ts reads a saved brief back through
 * normalizeBrief without loading any generator code.
 */
import type { CastRole, EndingKind, StructureId } from '../campaigngen/story/types';

/** Where in a campaign something happens. Resolved against the number of missions by `resolveAt`. */
export interface At {
  /** A mission (0-based). */
  mission?: number;
  /** Counted from the end: 0 = the last mission. */
  fromEnd?: number;
  /** 0 (the start) … 1 (the end). */
  fraction?: number;
}

/** A span of missions ("the first three", "the last two"): from and to, each an At. */
export interface Span {
  from: At;
  to: At;
}

export interface BriefPerson {
  /** As written ("Dr. Elena Voss"), without the title when one was found. */
  name: string;
  /** A title found before the name ("Dr.", "Director", "Captain"), or ''. */
  title: string;
  /** The story planner's role for them. */
  role: CastRole;
  /** What the description says they are ("his colleague", "the head of security"), or ''. */
  what: string;
  /** The villain (the one behind it all). */
  villain?: boolean;
  /** Dies, at a mission when one was given. */
  dies?: At | true;
}

export interface BriefEvent {
  /** The event in the second person ("You find the lower labs flooded."). */
  text: string;
  /** Where it was asked for; missing: in the order told, spread over the campaign. */
  at?: At;
  kind: 'event' | 'discovery' | 'twist' | 'death' | 'betrayal' | 'arrival' | 'escape' | 'battle';
}

export interface BriefLine {
  /** The speaker's name as written, or '' (a voice, a narrator). */
  speaker: string;
  text: string;
  at?: At;
}

/** What the story planner and the builder follow. Every field is optional: an empty brief changes nothing. */
export interface CampaignBrief {
  /** The words it came from (shown again, never parsed again at build time). */
  text: string;
  title?: string;
  /** Who the player is, in the second person's words ("a scientist trapped in an underground facility"). */
  protagonist?: { name: string; what: string; pronoun: 'he' | 'she' | 'they' | '' };
  /** The premise in the description's own words, re-voiced to "you" (sentences). */
  premise?: string[];
  /** Words for the kind of place it happens in ("underground research facility"), used to pick the world's places. */
  setting?: string;
  people?: BriefPerson[];
  events?: BriefEvent[];
  lines?: BriefLine[];
  /** The twist as a statement ("the people helping you are responsible for the outbreak"), and who is behind it. */
  twist?: { text: string; culprit: CastRole; at?: At };
  /** The villain is not revealed before this point. */
  revealFrom?: At;
  structure?: StructureId;
  ending?: EndingKind;
  /** How the player's own story ends, when the description says ("dies", "escapes"). */
  playerFate?: 'dies' | 'lives' | 'lost';
  /** Leave a question open for a sequel ('' : any fitting one). */
  sequel?: string;
  /** How the story is told: documents, recordings, conversations, radio, the surroundings. */
  mediums?: ('documents' | 'recordings' | 'conversations' | 'radio' | 'environment')[];
  /** Boss fights: how many, and where when said. */
  bosses?: { count?: number; at?: At[]; span?: Span };
  /** Mission spans with a role: an introduction, the escalation, a finale. */
  spans?: { role: 'intro' | 'escalation' | 'finale'; span: Span }[];
  /** Mission titles asked for (mission index → title). */
  titles?: { at: At; title: string }[];
  /** Chapters (episodes) asked for. */
  chapters?: number;
  /** Enemy groups (library groups: 'undead', 'mutants'…, or classic ids) to leave out, and to use instead. */
  enemies?: { avoid: string[]; prefer: string[]; kinds?: number };
  /** Weapons: 'old' (no firearms), 'modern' (firearms even in an old world), 'any'; and whether they grow stronger. */
  weapons?: { era?: 'old' | 'modern'; progression?: boolean };
  /** Style words, shown and used for tone. */
  styles?: string[];
}

/** How sure a requirement is: asked for outright, wanted, not wanted, or a "maybe". */
export type Strength = 'required' | 'preferred' | 'avoid' | 'optional';

/** One thing the description asked for, checked after planning and after building. */
export interface Requirement {
  /** Stable key ('maps', 'bosses', 'avoid:undead', 'person:Voss'…). */
  id: string;
  /** What it is, in plain words ("Exactly 12 maps"). */
  label: string;
  /** The words it came from. */
  source: string;
  strength: Strength;
  /** What kind of thing it is about. */
  kind: 'count' | 'setting' | 'story' | 'enemies' | 'weapons' | 'mode' | 'style' | 'structure';
}

/** A number asked for: exactly, at least, at most (or a range). */
export interface Count {
  exact?: number;
  min?: number;
  max?: number;
}

/** One campaign the description asks for (a second "bonus" campaign is its own). */
export interface CampaignPart {
  role: 'main' | 'bonus' | 'survival' | 'extra';
  maps: Count;
  title?: string;
  source: string;
}

/** A setting the description changes, with where it came from. */
export interface SettingChange {
  field: string;
  value: unknown;
  /** The words it came from. */
  source: string;
  /** A number or a choice said outright (wins over the window's default), or only suggested by style words. */
  explicit: boolean;
}

/** Everything understood. */
export interface Interpretation {
  text: string;
  /** Campaign settings to change (CampaignSettings fields). */
  settings: SettingChange[];
  /** Campaigns asked for ([] : none said; the window's own). */
  campaigns: CampaignPart[];
  /** Game pack parts (only meaningful in the game pack window). */
  pack: {
    horde?: number;
    deathmatch?: number;
    team?: number;
    coop?: boolean;
    music?: boolean;
    title?: string;
    hordeWaves?: number;
    noCampaign?: boolean;
    /** Things a game pack always has that were asked for (title screen, menus, sound effects…), said back as included. */
    included: string[];
  };
  brief: CampaignBrief;
  requirements: Requirement[];
  /** Instructions that contradict each other, in plain sentences. */
  conflicts: string[];
  /** What the app cannot do (or only partly), in plain sentences. */
  unsupported: string[];
  /** Other things worth saying (how something was read). */
  notes: string[];
}

/** The mission an At points at, for a campaign of n missions (0 … n-1). */
export function resolveAt(a: At | undefined, n: number, fallback = 0): number {
  if (!a || n <= 0) return Math.max(0, Math.min(n - 1, fallback));
  let i = fallback;
  if (typeof a.mission === 'number') i = a.mission;
  else if (typeof a.fromEnd === 'number') i = n - 1 - a.fromEnd;
  else if (typeof a.fraction === 'number') i = Math.round(a.fraction * (n - 1));
  return Math.max(0, Math.min(n - 1, Math.round(i)));
}

/** The missions of a span, in order. */
export function resolveSpan(s: Span, n: number): number[] {
  const a = resolveAt(s.from, n);
  const b = resolveAt(s.to, n, n - 1);
  const out: number[] = [];
  for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.push(i);
  return out;
}

const ROLES: readonly CastRole[] = ['handler', 'companion', 'authority', 'witness', 'oldhand', 'innocent', 'rival', 'antagonist'];
const ENDINGS: readonly EndingKind[] = ['triumphant', 'bittersweet', 'tragic', 'hopeful', 'ambiguous', 'ironic', 'circular', 'sacrificial'];
const STRUCTURES: readonly StructureId[] = ['investigation', 'siege', 'expedition', 'journey', 'catastrophe', 'intrigue', 'tragedy', 'pursuit', 'frontier', 'descent'];
const MEDIUMS = ['documents', 'recordings', 'conversations', 'radio', 'environment'] as const;
const EVENT_KINDS = ['event', 'discovery', 'twist', 'death', 'betrayal', 'arrival', 'escape', 'battle'] as const;

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const int = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : undefined;
const pick = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (list.includes(v as T) ? (v as T) : undefined);

function normAt(v: unknown): At | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const r = v as Record<string, unknown>;
  const mission = int(r.mission, 0, 99);
  const fromEnd = int(r.fromEnd, 0, 99);
  const fraction = typeof r.fraction === 'number' && Number.isFinite(r.fraction) ? Math.max(0, Math.min(1, r.fraction)) : undefined;
  if (mission !== undefined) return { mission };
  if (fromEnd !== undefined) return { fromEnd };
  if (fraction !== undefined) return { fraction };
  return undefined;
}
function normSpan(v: unknown): Span | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const r = v as Record<string, unknown>;
  const from = normAt(r.from);
  const to = normAt(r.to);
  return from && to ? { from, to } : undefined;
}
const list = <T>(v: unknown, max: number, f: (x: unknown) => T | undefined): T[] =>
  Array.isArray(v) ? v.slice(0, max).map(f).filter((x): x is T => x !== undefined) : [];

/**
 * A brief read back from anywhere (a saved project, a script): every field checked, unknown ones dropped, sizes capped.
 * Returns undefined for nothing usable, so a campaign without a description keeps the exact settings it had.
 */
export function normalizeBrief(raw: unknown): CampaignBrief | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const b: CampaignBrief = { text: str(r.text, 8000) };
  const title = str(r.title, 80).trim();
  if (title) b.title = title;
  if (r.protagonist && typeof r.protagonist === 'object') {
    const p = r.protagonist as Record<string, unknown>;
    const what = str(p.what, 200);
    const name = str(p.name, 60);
    if (what || name) b.protagonist = { name, what, pronoun: pick(p.pronoun, ['he', 'she', 'they'] as const) ?? '' };
  }
  const premise = list(r.premise, 8, (x) => str(x, 400).trim() || undefined);
  if (premise.length) b.premise = premise;
  const setting = str(r.setting, 120).trim();
  if (setting) b.setting = setting;
  const people = list(r.people, 12, (x) => {
    if (!x || typeof x !== 'object') return undefined;
    const p = x as Record<string, unknown>;
    const name = str(p.name, 60).trim();
    const role = pick(p.role, ROLES);
    if (!name || !role) return undefined;
    const out: BriefPerson = { name, title: str(p.title, 30), role, what: str(p.what, 120) };
    if (p.villain === true) out.villain = true;
    if (p.dies === true) out.dies = true;
    else if (normAt(p.dies)) out.dies = normAt(p.dies);
    return out;
  });
  if (people.length) b.people = people;
  const events = list(r.events, 40, (x) => {
    if (!x || typeof x !== 'object') return undefined;
    const e = x as Record<string, unknown>;
    const text = str(e.text, 400).trim();
    if (!text) return undefined;
    const out: BriefEvent = { text, kind: pick(e.kind, EVENT_KINDS) ?? 'event' };
    const at = normAt(e.at);
    if (at) out.at = at;
    return out;
  });
  if (events.length) b.events = events;
  const lines = list(r.lines, 40, (x) => {
    if (!x || typeof x !== 'object') return undefined;
    const e = x as Record<string, unknown>;
    const text = str(e.text, 400).trim();
    if (!text) return undefined;
    const out: BriefLine = { speaker: str(e.speaker, 60), text };
    const at = normAt(e.at);
    if (at) out.at = at;
    return out;
  });
  if (lines.length) b.lines = lines;
  if (r.twist && typeof r.twist === 'object') {
    const t = r.twist as Record<string, unknown>;
    const text = str(t.text, 400).trim();
    const culprit = pick(t.culprit, ROLES);
    if (text && culprit) b.twist = { text, culprit, ...(normAt(t.at) ? { at: normAt(t.at) } : {}) };
  }
  const revealFrom = normAt(r.revealFrom);
  if (revealFrom) b.revealFrom = revealFrom;
  const structure = pick(r.structure, STRUCTURES);
  if (structure) b.structure = structure;
  const ending = pick(r.ending, ENDINGS);
  if (ending) b.ending = ending;
  const playerFate = pick(r.playerFate, ['dies', 'lives', 'lost'] as const);
  if (playerFate) b.playerFate = playerFate;
  if (typeof r.sequel === 'string') b.sequel = r.sequel.slice(0, 200);
  const mediums = list(r.mediums, 5, (x) => pick(x, MEDIUMS));
  if (mediums.length) b.mediums = [...new Set(mediums)];
  if (r.bosses && typeof r.bosses === 'object') {
    const x = r.bosses as Record<string, unknown>;
    const bosses: NonNullable<CampaignBrief['bosses']> = {};
    const count = int(x.count, 0, 100);
    if (count !== undefined) bosses.count = count;
    const at = list(x.at, 100, normAt);
    if (at.length) bosses.at = at;
    const span = normSpan(x.span);
    if (span) bosses.span = span;
    if (Object.keys(bosses).length) b.bosses = bosses;
  }
  const spans = list(r.spans, 6, (x) => {
    if (!x || typeof x !== 'object') return undefined;
    const s = x as Record<string, unknown>;
    const role = pick(s.role, ['intro', 'escalation', 'finale'] as const);
    const span = normSpan(s.span);
    return role && span ? { role, span } : undefined;
  });
  if (spans.length) b.spans = spans;
  const titles = list(r.titles, 100, (x) => {
    if (!x || typeof x !== 'object') return undefined;
    const t = x as Record<string, unknown>;
    const at = normAt(t.at);
    const title = str(t.title, 80).trim();
    return at && title ? { at, title } : undefined;
  });
  if (titles.length) b.titles = titles;
  const chapters = int(r.chapters, 1, 20);
  if (chapters) b.chapters = chapters;
  if (r.enemies && typeof r.enemies === 'object') {
    const e = r.enemies as Record<string, unknown>;
    const avoid = list(e.avoid, 20, (x) => str(x, 40) || undefined);
    const prefer = list(e.prefer, 20, (x) => str(x, 40) || undefined);
    const kinds = int(e.kinds, 1, 40);
    if (avoid.length || prefer.length || kinds) b.enemies = { avoid, prefer, ...(kinds ? { kinds } : {}) };
  }
  if (r.weapons && typeof r.weapons === 'object') {
    const w = r.weapons as Record<string, unknown>;
    const era = pick(w.era, ['old', 'modern'] as const);
    const out: NonNullable<CampaignBrief['weapons']> = {};
    if (era) out.era = era;
    if (w.progression === true) out.progression = true;
    if (Object.keys(out).length) b.weapons = out;
  }
  const styles = list(r.styles, 10, (x) => str(x, 40) || undefined);
  if (styles.length) b.styles = styles;
  // Nothing but the text: no brief (the text alone changes nothing).
  return Object.keys(b).length > 1 ? b : undefined;
}
