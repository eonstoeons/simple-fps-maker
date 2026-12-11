/**
 * Phase A (spec §41): the campaign bible, before any map. World → story plan → outline (time and place) → re-timed
 * facts → the outline audit, with fixes for every confirmed contradiction, re-audited until clean (bounded).
 * Then the writing of each mission in order, each audited against the state before it; a mission whose writing
 * contradicts canon is written again (up to three times), and whatever still contradicts it is left out.
 *
 * Also: regenerating one mission or one chapter while keeping every other mission as it is.
 */
import { repeatsAgainst } from './repeats';
import { hashString } from '../../music/rng';
import { auditMission, auditOutline, isConfirmed } from './continuity';
import { CONDITION_RANK, laterToReview, makeOutline, outlineOne, retimeToOutline } from './outline';
import { advanceState, initialState } from './state';
import { STORY, type StoryFns } from './storyEntry';
import { GAMEPLAY_PLAN } from './gameplay';
import { GEN_VERSION, normalizeSettings } from './settings';
import { makeWorld } from './world';
import type { Bible, CampaignSettings, CampaignState, Finding, MissionStory, PlaceCondition, PlanStoryOptions } from './types';
import { steerOutline, steerPlan, storySteer, withExtras } from '../request/steer';

export { DEFAULT_SETTINGS, GEN_VERSION, normalizeSettings } from './settings';

const RANK_TO: PlaceCondition[] = ['intact', 'early', 'damaged', 'ruined', 'reclaimed'];

/** Fix what the outline audit found (in place). Returns the findings, each fixed one with how. */
export function fixOutline(b: Bible, findings: Finding[]): Finding[] {
  const { plan, outline, world } = b;
  for (const f of findings) {
    if (f.class !== 'contradiction' && f.class !== 'missing-explanation') continue;
    const m = f.mission >= 0 ? outline[f.mission] : undefined;
    const beat = f.mission >= 0 ? plan.beats[f.mission] : undefined;
    const fact = plan.facts.find((x) => x.id === f.subject);
    const my = plan.mysteries.find((x) => x.id === f.subject);
    const ch = plan.characters.find((x) => x.id === f.subject);
    if (f.pass === 'timeline' && m && /starts before|Nobody can get/.test(f.message)) {
      const prev = outline[f.mission - 1];
      const need = prev.start + prev.duration + 60 + Math.ceil((m.start - prev.start) / 1e9);
      const shift = Math.max(need - m.start, 0) + (f.message.startsWith('Nobody') ? Number(/it takes (\d+)/.exec(f.message)?.[1] ?? 0) : 0);
      for (const o of outline.slice(f.mission)) o.start += shift;
      f.fixed = `Moved mission ${f.mission + 1} and those after it ${shift} minutes later.`;
    } else if (f.pass === 'timeline' && m && /goes back a stage/.test(f.message)) {
      m.stage = outline[f.mission - 1].stage;
      f.fixed = 'Kept the outbreak at the stage it had reached.';
    } else if (f.pass === 'timeline' && f.subject.startsWith('his')) {
      const h = world.history.find((x) => x.id === f.subject);
      if (h) h.at = -60;
      f.fixed = 'Dated it before day 1.';
    } else if (f.pass === 'character' && ch && /out of order/.test(f.message)) {
      ch.timeline.sort((a, c) => a.at - c.at);
      f.fixed = 'Put the status changes in order.';
    } else if (f.pass === 'character' && ch && /is dead, then|changed back/.test(f.message)) {
      const k = ch.timeline.findIndex((t) => t.status === 'dead' || t.status === 'transformed');
      ch.timeline = ch.timeline.slice(0, k + 1);
      f.fixed = `Kept ${ch.name}'s fate; removed what came after it.`;
    } else if (f.pass === 'character' && beat && /appears|not in the bible/.test(f.message)) {
      beat.present = beat.present.filter((x) => x !== f.subject);
      beat.radio = beat.radio.filter((x) => x !== f.subject);
      f.fixed = `Took them out of mission ${f.mission + 1}.`;
    } else if (f.pass === 'world' && m && /looks better/.test(f.message)) {
      const before = outline
        .slice(0, f.mission)
        .filter((o) => o.place === m.place)
        .pop();
      if (before) m.condition = RANK_TO[Math.max(CONDITION_RANK[before.condition], CONDITION_RANK[m.condition])];
      f.fixed = 'Kept the damage from the last visit.';
    } else if (f.pass === 'narrative' && fact && /is learned in mission/.test(f.message)) {
      fact.reveal = fact.mission ?? fact.reveal;
      f.fixed = 'It is learned when it happens.';
    } else if (f.pass === 'narrative' && (fact || my) && /after the last mission|never revealed/.test(f.message)) {
      if (fact) fact.reveal = outline.length - 1;
      if (my) my.reveal = outline.length - 1;
      f.fixed = 'Revealed in the last mission.';
    } else if (f.pass === 'narrative' && my && /no clue before it/.test(f.message)) {
      if (my.reveal === 0 && outline.length > 1) my.reveal = 1;
      const answer = plan.facts.find((x) => x.id === my.answer);
      my.clues.push({ mission: Math.max(0, my.reveal - 1), text: answer ? answer.text : my.question, misleading: false, fact: my.answer });
      f.fixed = 'Added a clue in the mission before the answer.';
    } else if (f.pass === 'genre' && m && /by radio/.test(f.message)) {
      m.transition = 'route';
      if (beat) beat.transition = 'route';
      f.fixed = 'It leads on by the road instead (a messenger, a trail, a sign).';
    } else if (f.pass === 'genre' && m && /tier/.test(f.message)) {
      const allowed = new Set(world.threat.enemies.map((e) => e.tier));
      m.tiers = m.tiers.filter((t) => allowed.has(t) || t === 'boss');
      f.fixed = 'Kept only enemies this world has.';
    }
  }
  return findings;
}

/** Phase A: the bible. */
export function planCampaign(raw: Partial<CampaignSettings>, storyFns?: StoryFns): { bible: Bible; findings: Finding[] } {
  const settings = normalizeSettings(raw);
  // GAMEPLAY: a gameplay-only campaign is planned without the storyteller (gameplay.ts): no people, facts or mysteries.
  const story = storyFns ?? (settings.gameplayOnly ? GAMEPLAY_PLAN : STORY);
  const world = makeWorld(settings);
  // DESC: a description steers the planner (who is behind it, when, the people's names, chapters, ending, structure).
  const brief = settings.brief;
  const steer = storySteer(brief, settings.length);
  const options = {
    story: settings.story,
    horror: settings.horror,
    documents: settings.documents,
    ...(steer ? { steer } : {}),
    ...(brief?.structure ? { structure: brief.structure } : {}),
    ...(brief?.ending ? { ending: brief.ending } : brief?.playerFate === 'dies' ? { ending: 'tragic' } : {}),
  } as PlanStoryOptions;
  const plan = story.planStory(world, settings.length, settings.seed, options);
  steerPlan(plan, brief);
  const outline = makeOutline(world, plan, settings);
  const bible: Bible = { settings, world, plan, outline, locks: [], version: GEN_VERSION };
  retime(bible, story);
  const findings = auditAndFix(bible, story);
  steerOutline(bible);
  return { bible, findings };
}

function retime(b: Bible, story: StoryFns): void {
  if (story.retimeFacts) story.retimeFacts(b.plan, b.outline);
  else retimeToOutline(b.plan, b.outline);
}

/** Audit the outline and fix it until no confirmed contradiction is left (at most four rounds). */
export function auditAndFix(b: Bible, story: StoryFns = STORY): Finding[] {
  let all: Finding[] = [];
  for (let round = 0; round < 4; round++) {
    const found = auditOutline(b);
    const open = found.filter((f) => f.class === 'contradiction' || f.class === 'missing-explanation');
    if (!open.length) return [...all, ...found];
    fixOutline(b, open);
    retime(b, story);
    all = [...all, ...open.filter((f) => f.fixed)];
  }
  return [...all, ...auditOutline(b)];
}

/** Write one mission, audit it, and write it again (or leave out what contradicts canon) until it is clean. */
export function writeChecked(
  b: Bible,
  s: CampaignState,
  index: number,
  story: StoryFns = STORY,
  before: readonly MissionStory[] = [],
): { story: MissionStory; findings: Finding[] } {
  let last: { story: MissionStory; findings: Finding[] } | null = null;
  const rewritten: Finding[] = [];
  // REP: a mission that says again what an earlier one said (word for word or nearly) is written again too; of the
  // versions with no contradiction, the one with the fewest repeats is kept (three attempts in all, as before).
  let best: {
    story: MissionStory;
    findings: Finding[];
    repeats: number;
  } | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const st = story.writeMission(b, s, index, { attempt, avoid: last?.findings.filter(isConfirmed) ?? [] });
    applyEdits(b, index, st);
    const findings = auditMission(b, s, index, st);
    if (!findings.some(isConfirmed)) {
      const repeats = before.length ? repeatsAgainst(b, before, st, index).length : 0;
      if (!best || repeats < best.repeats) best = { story: st, findings: [...rewritten, ...findings], repeats };
      if (repeats === 0 || b.outline[index]?.edits) return { story: withExtras(b, index, best.story), findings: best.findings };
      last = { story: st, findings };
      continue;
    }
    for (const f of findings.filter(isConfirmed)) rewritten.push({ ...f, fixed: `Written again (attempt ${attempt + 2}).` });
    last = { story: st, findings };
  }
  if (best) return { story: withExtras(b, index, best.story), findings: best.findings };
  // Still contradicting: leave out the documents and scenes the findings are about.
  const bad = new Set(last!.findings.filter(isConfirmed).map((f) => f.subject));
  const st = {
    ...last!.story,
    documents: last!.story.documents.filter((d) => !bad.has(d.id)),
    scenes: last!.story.scenes.filter((sc) => !bad.has(sc.character) && !sc.lines.some((l) => bad.has(l.speaker))),
  };
  const findings = auditMission(b, s, index, st);
  return { story: withExtras(b, index, st), findings: [...rewritten, ...last!.findings.filter(isConfirmed).map((f) => ({ ...f, fixed: 'Left out.' })), ...findings] };
}

/** The owner's edits to a mission win over the writer's text. */
function applyEdits(b: Bible, index: number, st: MissionStory): void {
  const e = b.outline[index].edits;
  if (!e) return;
  if (e.objective) st.objective = e.objective;
  if (e.ending) st.ending = { ...st.ending, text: e.ending };
  if (e.intro && st.intro.length) st.intro = [{ ...st.intro[0], text: e.intro }, ...st.intro.slice(1)];
  if (e.title) {
    st.intro = st.intro.map((x, k) => (k === 0 ? { ...x, title: e.title! } : x));
    st.ending = { ...st.ending, title: e.title };
  }
}

/** Write every mission in order, each with the state the missions before it left. */
export function writeAll(
  b: Bible,
  story: StoryFns = STORY,
  upTo = b.outline.length,
): { stories: MissionStory[]; findings: Finding[]; states: CampaignState[] } {
  const stories: MissionStory[] = [];
  const states: CampaignState[] = [];
  const findings: Finding[] = [];
  let s = withStory(b, initialState(b), story);
  for (let i = 0; i < upTo; i++) {
    states.push(s);
    const w = writeChecked(b, s, i, story, stories);
    stories.push(w.story);
    findings.push(...w.findings);
    s = advanceState(b, s, i, w.story);
    if (story.advanceStoryState) s = { ...s, story: story.advanceStoryState(b.plan, s, i) };
  }
  return { stories, findings, states };
}

function withStory(b: Bible, s: CampaignState, story: StoryFns): CampaignState {
  return story.initialStoryState ? { ...s, story: story.initialStoryState(b.plan) } : s;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * Regenerate one mission: a new variant (another map and other writing; with `newPlace`, maybe another place),
 * leaving every other mission exactly as it was. Missions after it that depend on it are flagged for review.
 */
export function regenerateMission(b0: Bible, index: number, o: { newPlace?: boolean } = {}): { bible: Bible; review: number[] } {
  const b = clone(b0);
  const old = b.outline[index];
  if (!old || old.canon === 'locked' || b.locks.includes(old.id)) return { bible: b, review: [] };
  const visits = new Map<string, number>();
  const cond = new Map<string, PlaceCondition>();
  const titles = new Set<string>();
  for (const m of b.outline.slice(0, index)) {
    visits.set(m.place, (visits.get(m.place) ?? 0) + 1);
    cond.set(m.place, m.condition);
    titles.add(m.title);
  }
  for (const m of b.outline.slice(index + 1)) titles.add(m.title);
  const beat = { ...b.plan.beats[index], ...(o.newPlace ? { place: undefined } : { place: old.place }) };
  // Asked for another place: the next versions until one is somewhere else (when the region has another place).
  let fresh = outlineOne(b.world, b.plan, b.settings, beat, b.outline.slice(0, index), new Map(visits), new Map(cond), new Set(titles), old.variant + 1);
  for (let v = 2; o.newPlace && fresh.place === old.place && v <= 8; v++)
    fresh = outlineOne(b.world, b.plan, b.settings, beat, b.outline.slice(0, index), new Map(visits), new Map(cond), new Set(titles), old.variant + v);
  // Still the same place (the beat's role leaves one choice): another place of its region, never the first or last map's.
  if (o.newPlace && fresh.place === old.place && index > 0 && index < b.outline.length - 1) {
    const region = b.world.places.find((p) => p.id === old.place)?.region;
    const near = [b.outline[index - 1]?.place, b.outline[index + 1]?.place];
    const free = b.world.places.filter((p) => p.id !== old.place && p.role !== 'opening' && p.role !== 'finale');
    // A place no neighbour uses, else one the mission before or after uses too (a return visit).
    const others = free.some((p) => !near.includes(p.id)) ? free.filter((p) => !near.includes(p.id)) : free;
    const pool = others.some((p) => p.region === region) ? others.filter((p) => p.region === region) : others;
    if (pool.length) {
      const pick = pool[hashString(`${b.settings.seed}|newplace|${index}|${old.variant}`) % pool.length];
      fresh = outlineOne(
        b.world,
        b.plan,
        b.settings,
        { ...beat, place: pick.id },
        b.outline.slice(0, index),
        new Map(visits),
        new Map(cond),
        new Set(titles),
        old.variant + 1,
      );
    }
  }
  // Keep its time slot, so nothing before or after it moves.
  fresh.start = old.start;
  fresh.duration = old.duration;
  if (!o.newPlace) {
    fresh.place = old.place;
    fresh.condition = old.condition;
    fresh.stage = old.stage;
    fresh.tiers = old.tiers;
  }
  fresh.edits = old.edits;
  // DESC: the description's additions stay with the mission.
  if (old.extra) fresh.extra = old.extra;
  b.outline[index] = fresh;
  // The story's beat goes where the mission went (STORY writes it at the outline's place).
  if (b.plan.beats[index].place) b.plan.beats[index].place = fresh.place;
  const review = fresh.place !== old.place || fresh.type !== old.type ? laterToReview(b, index, `Mission ${index + 1} was regenerated at another place.`) : [];
  return { bible: b, review };
}

/** Regenerate every mission of a chapter that is not locked or approved. */
export function regenerateChapter(b0: Bible, chapter: number, o: { newPlace?: boolean } = {}): { bible: Bible; review: number[] } {
  let b = b0;
  const review = new Set<number>();
  const ch = b0.plan.chapters[chapter];
  if (!ch) return { bible: clone(b0), review: [] };
  for (let i = ch.from; i <= ch.to; i++) {
    const m = b.outline[i];
    if (m.canon === 'locked' || m.canon === 'approved' || b.locks.includes(m.id)) continue;
    const r = regenerateMission(b, i, o);
    b = r.bible;
    for (const k of r.review) if (k > ch.to) review.add(k);
  }
  return { bible: b === b0 ? clone(b0) : b, review: [...review] };
}
