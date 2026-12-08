/**
 * The Campaign Director's outline: STORY's beats placed in time and space. For each mission it picks the place (in
 * the chapter's region, varied, the opening and finale places where they belong), the start and length on the
 * calendar (never sooner than the travel time from the last place), the threat stage, how the place looks by then
 * (places never look better on a later visit without a reason), the mood, which enemies may appear, how much
 * fighting and exploring, and the map code (a place visited again keeps its code, so its layout is the same).
 */
import { Rng, hashString } from '../../music/rng';
import { codeFrom, nextCode } from '../generator';
import { decayOn, stageOn } from './outbreak';
import { distanceKm, travelMinutes } from './world';
import {
  MINUTES_PER_DAY,
  type Atmosphere,
  type Bible,
  type CampaignSettings,
  type MissionBeat,
  type MissionOutline,
  type MissionType,
  type PlaceCondition,
  type StoryPlan,
  type World,
} from './types';

export const CONDITION_RANK: Record<PlaceCondition, number> = { intact: 0, early: 1, damaged: 2, ruined: 3, reclaimed: 4 };

const DURATION: Record<CampaignSettings['mapSize'], [number, number]> = { small: [40, 90], medium: [70, 150], large: [120, 240] };

const GAP: Record<MissionBeat['gap'], [number, number]> = {
  minutes: [5, 25],
  hours: [120, 480],
  day: [16 * 60, 30 * 60],
  days: [2 * MINUTES_PER_DAY, 6 * MINUTES_PER_DAY],
  weeks: [8 * MINUTES_PER_DAY, 30 * MINUTES_PER_DAY],
};

const ACTION: MissionType[] = ['assault', 'sabotage', 'pursuit', 'escape', 'final'];
const SIEGE: MissionType[] = ['defense', 'siege', 'survival'];
const QUIET: MissionType[] = ['investigation', 'abandoned-site', 'missing-person', 'exploration', 'recovery'];
const CALM: MissionType[] = ['settlement'];

// prettier-ignore
const TITLES: Record<MissionType, string[]> = {
  recon: ['Eyes on {place}', 'The Long Look', 'Quiet Approach', 'Count Them', 'High Ground'],
  rescue: ['Bring Them Out', 'Someone Is Still Inside', 'No One Left Behind', 'The Last Room'],
  investigation: ['What Happened Here', 'The Record', 'Questions at {place}', 'Read the Walls'],
  evacuation: ['Everyone Out', 'The Last Bus', 'Clear {place}', 'Doors Open'],
  defense: ['Hold {place}', 'The Line', 'Until Morning', 'Nobody Gets In'],
  assault: ['Take {place}', 'Through the Gate', 'Straight In', 'The Push'],
  infiltration: ['Unseen', 'Inside {place}', 'Quiet Feet', 'The Service Door'],
  exploration: ['Into {place}', 'Beyond the Map', 'Unknown Ground', 'Further In'],
  recovery: ['What Was Left', 'Retrieve', 'The Case at {place}', 'Salvage'],
  escort: ['Keep Them Close', 'The Long Walk', 'Safe Passage', 'Mind the Gaps'],
  survival: ['Last Through the Night', 'Dark Hours', 'Stay Alive', 'Ride It Out'],
  sabotage: ['Break It', 'Cut the Line', 'Light the Fuse', 'Nothing Left to Use'],
  pursuit: ['After Them', 'The Trail', 'Close the Distance', 'Run Them Down'],
  containment: ['Seal It', 'Shut {place}', 'Doors and Locks', 'Keep It In'],
  escape: ['Get Out', 'Run', 'Before It Closes', 'The Way Out of {place}'],
  'abandoned-site': ['Empty {place}', 'Nobody Home', 'Left in a Hurry', 'Dust'],
  settlement: ['Strangers at {place}', 'The Gate Opens', 'Common Ground', 'Shelter'],
  'missing-person': ['Where Did They Go', 'Last Seen at {place}', 'Footprints', 'The Empty Bed'],
  siege: ['The Walls of {place}', 'Surrounded', 'Hold Fast', 'Every Window'],
  final: ['The End of It', 'Last Light', 'What Was Promised', 'The Heart of {place}'],
};

const atmosphereFor = (w: World, t: MissionType): Atmosphere =>
  SIEGE.includes(t) ? 'siege' : ACTION.includes(t) ? 'action' : CALM.includes(t) ? 'calm' : QUIET.includes(t) && (w.horror || w.outbreak) ? 'dread' : 'tense';

/** Make the outline for a plan. `keep`: missions (by index) to keep exactly as they are (locked or approved). */
export function makeOutline(world: World, plan: StoryPlan, s: CampaignSettings, keep: ReadonlyMap<number, MissionOutline> = new Map()): MissionOutline[] {
  const out: MissionOutline[] = [];
  const visits = new Map<string, number>();
  const lastCondition = new Map<string, PlaceCondition>();
  const usedTitles = new Set<string>();
  for (const beat of plan.beats) {
    const kept = keep.get(beat.index);
    if (kept) {
      out.push(kept);
      visits.set(kept.place, (visits.get(kept.place) ?? 0) + 1);
      lastCondition.set(kept.place, kept.condition);
      usedTitles.add(kept.title);
      continue;
    }
    out.push(outlineOne(world, plan, s, beat, out, visits, lastCondition, usedTitles, 0));
  }
  return out;
}

/** One mission's outline, given those before it. Exported for regenerating a single mission. */
export function outlineOne(
  world: World,
  plan: StoryPlan,
  s: CampaignSettings,
  beat: MissionBeat,
  before: readonly MissionOutline[],
  visits: Map<string, number>,
  lastCondition: Map<string, PlaceCondition>,
  usedTitles: Set<string>,
  variant: number,
): MissionOutline {
  const i = beat.index;
  const rng = new Rng(hashString(`outline|${s.seed}|${i}|${variant}`));
  const prev = before[i - 1];
  const chapter = plan.chapters[beat.chapter] ?? plan.chapters[0];
  const last = i === plan.beats.length - 1;
  // The place.
  let place = beat.place && world.places.some((p) => p.id === beat.place) ? beat.place : '';
  if (!place) {
    const inRegion = world.places.filter((p) => p.region === chapter.region);
    const pool = inRegion.length ? inRegion : world.places;
    let cands = pool.filter((p) => p.id !== prev?.place);
    if (!cands.length) cands = pool;
    if (i === 0)
      cands = pool
        .filter((p) => p.role === 'opening')
        .concat(cands)
        .slice(0, 1);
    else if (last) {
      const fin = world.places.filter((p) => p.role === 'finale');
      if (fin.length) cands = [fin[fin.length - 1]];
    } else if (variant === 0 && prev && beat.index > 0 && plan.beats[i - 1].transition === 'continuation') {
      // Going on from the last place: somewhere below it or next to it.
      const below = world.places.filter((p) => p.under === prev.place);
      if (below.length) cands = below;
    } else if (i === chapter.to) {
      const deep = cands.filter((p) => p.role === 'deep');
      if (deep.length) cands = deep;
    }
    if (cands.length > 1) {
      const least = Math.min(...cands.map((p) => visits.get(p.id) ?? 0));
      cands = cands.filter((p) => (visits.get(p.id) ?? 0) === least);
    }
    place = rng.pick(cands).id;
  }
  const where = world.places.find((p) => p.id === place)!;
  visits.set(place, (visits.get(place) ?? 0) + 1);
  // Time: after the last mission, its gap, and at least the travel time.
  const [d0, d1] = DURATION[s.mapSize];
  const duration = rng.int(d0, d1);
  let start: number;
  if (!prev) start = rng.int(5 * 60, 9 * 60) + (world.horror ? rng.int(10, 13) * 60 : 0);
  else {
    const kind = plan.beats[i - 1]?.gap ?? 'hours';
    const [g0, g1] = GAP[kind];
    const travel = travelMinutes(world, distanceKm(world, prev.place, place));
    start = prev.start + prev.duration + Math.max(rng.int(g0, g1), travel + 5);
  }
  const day = Math.floor(start / MINUTES_PER_DAY) + 1;
  // Threat stage and how the place looks.
  const stage = world.outbreak ? stageOn(world.outbreak, day) : Math.max(beat.stage, prev?.stage ?? 0);
  let condition: PlaceCondition;
  if (world.outbreak) condition = decayOn(world.outbreak, day, where.role ?? 'any');
  else {
    const f = stage / Math.max(1, world.threat.stages.length - 1);
    condition = where.role === 'haven' ? 'intact' : f < 0.25 ? 'intact' : f < 0.5 ? 'early' : f < 0.8 ? 'damaged' : 'ruined';
  }
  const had = lastCondition.get(place);
  if (had && CONDITION_RANK[had] > CONDITION_RANK[condition] && where.role !== 'haven') condition = had;
  lastCondition.set(place, condition);
  // Enemies: the tiers the threat has reached (the boss only in a boss fight).
  const tiers = world.threat.enemies.filter((e) => e.stage <= stage && (e.tier !== 'boss' || beat.boss)).map((e) => e.tier);
  if (!tiers.length) tiers.push('common');
  if (beat.boss && !tiers.includes('boss')) tiers.push('boss');
  // Title.
  let title = beat.title ?? '';
  if (!title) {
    const opts = TITLES[beat.type].map((t) => t.replace('{place}', where.name)).filter((t) => !usedTitles.has(t));
    title = opts.length ? rng.pick(opts) : `${TITLES[beat.type][0].replace('{place}', where.name)} (${i + 1})`;
  }
  usedTitles.add(title);
  const push = ACTION.includes(beat.type) || SIEGE.includes(beat.type) ? 0.2 : QUIET.includes(beat.type) || CALM.includes(beat.type) ? -0.25 : 0;
  const clamp = (v: number) => Math.round(Math.max(0.1, Math.min(1, v)) * 100) / 100;
  const base = codeFrom(hashString(`${s.seed}|${place}`));
  return {
    id: `msn${i}`,
    index: i,
    chapter: beat.chapter,
    title,
    type: beat.type,
    purposes: beat.purposes,
    summary: beat.summary,
    place,
    condition,
    atmosphere: beat.atmosphere ?? atmosphereFor(world, beat.type),
    start,
    duration,
    stage,
    tiers,
    combat: clamp(s.combat + push),
    exploration: clamp(s.exploration - push),
    boss: beat.boss,
    transition: beat.transition,
    code: variant ? nextCode(base, variant) : base,
    variant,
    canon: 'generated',
    review: [],
  };
}

/**
 * Put every fact and status change that happens during a mission at that mission's time (STORY estimates them from
 * the beats before the outline exists). Used when STORY does not provide its own retimeFacts.
 */
export function retimeToOutline(plan: StoryPlan, outline: readonly MissionOutline[]): void {
  const mid = (i: number) => {
    const m = outline[Math.max(0, Math.min(outline.length - 1, i))];
    return m.start + Math.floor(m.duration / 2);
  };
  for (const f of plan.facts) if (typeof f.mission === 'number' && f.mission >= 0) f.at = mid(f.mission);
  for (const c of plan.characters) for (const t of c.timeline) if (t.mission >= 0) t.at = mid(t.mission);
}

/** Missions after `index` that may need reading again after it changed: those that come straight after it or use its place. */
export function laterToReview(b: Bible, index: number, why: string): number[] {
  const m = b.outline[index];
  const out: number[] = [];
  for (const o of b.outline.slice(index + 1)) if (o.index === index + 1 || o.place === m.place) out.push(o.index);
  for (const k of out) {
    const o = b.outline[k];
    if (!o.review.includes(why)) o.review = [...o.review, why];
  }
  return out;
}
