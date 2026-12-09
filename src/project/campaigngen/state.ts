/**
 * The running campaign state: what is true after each mission. The state before a mission is always made from the
 * bible and the missions before it (never from later ones), so writing or rebuilding mission 27 never changes what
 * missions 1 to 26 were given.
 */
import type { Bible, CampaignState, CharStatus, Character, MissionStory } from './types';

/** A character's status at a moment (their last change at or before it). */
export function statusAt(c: Character, at: number): CharStatus {
  let s: CharStatus = c.timeline[0]?.status ?? 'alive';
  for (const t of c.timeline) if (t.at <= at) s = t.status;
  return s;
}

/** Statuses in which someone can be met in person, and heard on a radio or a recording. */
export const PRESENT_OK: readonly CharStatus[] = ['alive', 'rescued', 'betrayed', 'changed'];
export const RADIO_OK: readonly CharStatus[] = ['alive', 'rescued', 'betrayed', 'changed', 'missing', 'unknown'];

export function initialState(b: Bible): CampaignState {
  const characters: CampaignState['characters'] = {};
  for (const c of b.plan.characters)
    characters[c.id] = {
      status: c.timeline[0]?.status ?? 'alive',
      place: c.timeline[0]?.place ?? '',
      seen: -1,
      knows: knowsAt(b, c.id, 0),
      faction: c.faction,
    };
  const places: CampaignState['places'] = {};
  for (const p of b.world.places)
    places[p.id] = { visited: false, condition: 'intact', destroyed: false, closed: false, heldBy: b.world.factions.find((f) => f.seat === p.id)?.id ?? '' };
  const objects: CampaignState['objects'] = {};
  for (const o of b.plan.objects) objects[o.id] = { place: o.place, holder: '', destroyed: false };
  const mysteries: CampaignState['mysteries'] = {};
  for (const m of b.plan.mysteries) mysteries[m.id] = 'open';
  return {
    mission: 0,
    now: b.outline[0]?.start ?? 0,
    characters,
    places,
    known: b.plan.facts.filter((f) => f.reveal < 0).map((f) => f.id),
    happened: b.plan.facts.filter((f) => f.at !== undefined && f.at < (b.outline[0]?.start ?? 0)).map((f) => f.id),
    mysteries,
    objects,
    threatStage: b.outline[0]?.stage ?? 0,
    log: [],
    used: { phrases: {}, patterns: {}, types: {} },
  };
}

function knowsAt(b: Bible, who: string, at: number): string[] {
  return b.plan.facts.filter((f) => f.knownBy.some((k) => k.who === who && k.from <= at) || (f.public !== undefined && f.public <= at)).map((f) => f.id);
}

/**
 * REP: short sentences (two or three words: "Now you know.", "Take your time.") as keys of their own ("~now you know"),
 * so the writer can avoid saying them again too (phrasesOf counts sentences of four words or more).
 */
export function shortsOf(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) =>
      s
        .toLowerCase()
        .replace(/[^a-z' ]/g, ' ')
        .split(/\s+/)
        .filter(Boolean),
    )
    .filter((w) => w.length >= 2 && w.length <= 3)
    .map((w) => `~${w.join(' ')}`);
}

/** Phrases that count as a repeat: the first five words of each sentence. */
export function phrasesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) =>
      s
        .toLowerCase()
        .replace(/[^a-z' ]/g, ' ')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 5)
        .join(' '),
    )
    .filter((s) => s.split(' ').length >= 4);
}

/** The state after mission `index` (given the state before it and, when written, its story). */
export function advanceState(b: Bible, s: CampaignState, index: number, story?: MissionStory): CampaignState {
  const m = b.outline[index];
  const beat = b.plan.beats[index];
  const end = m.start + m.duration;
  const characters = { ...s.characters };
  for (const c of b.plan.characters) {
    const st = characters[c.id];
    const here = beat.present.includes(c.id) || beat.radio.includes(c.id);
    const change = c.timeline.filter((t) => t.mission === index).pop();
    characters[c.id] = {
      ...st,
      status: change ? change.status : statusAt(c, end),
      place: change?.place || (beat.present.includes(c.id) ? m.place : st.place),
      seen: here ? index : st.seen,
      knows: knowsAt(b, c.id, end),
    };
  }
  const places = { ...s.places, [m.place]: { ...s.places[m.place], visited: true, condition: m.condition } };
  const objects = { ...s.objects };
  for (const o of b.plan.objects) {
    const mv = o.moves.filter((x) => x.mission === index).pop();
    if (mv) objects[o.id] = { ...objects[o.id], place: mv.place, holder: mv.holder };
    if (o.destroyed === index) objects[o.id] = { ...objects[o.id], destroyed: true };
  }
  const mysteries = { ...s.mysteries };
  for (const my of b.plan.mysteries) if (my.reveal === index) mysteries[my.id] = 'resolved';
  const used = { phrases: { ...s.used.phrases }, patterns: { ...s.used.patterns }, types: { ...s.used.types, [m.type]: (s.used.types[m.type] ?? 0) + 1 } };
  if (story) {
    for (const d of story.documents) for (const p of phrasesOf(d.text)) used.phrases[p] = (used.phrases[p] ?? 0) + 1;
    for (const sc of story.scenes) for (const l of sc.lines) for (const p of phrasesOf(l.text)) used.phrases[p] = (used.phrases[p] ?? 0) + 1;
    // REP: the intro card, objectives and ending count too, and short sentences (shortsOf), so the next missions say
    // them differently.
    const rest = [...story.intro.map((x) => x.text), ...(story.objectives ?? []).map((o) => o.text), story.ending.text];
    for (const t of rest) for (const p of phrasesOf(t)) used.phrases[p] = (used.phrases[p] ?? 0) + 1;
    for (const t of [...rest, ...story.scenes.flatMap((sc) => sc.lines.map((l) => l.text))])
      for (const p of shortsOf(t)) used.phrases[p] = (used.phrases[p] ?? 0) + 1;
  }
  for (const p of m.purposes) used.patterns[p] = (used.patterns[p] ?? 0) + 1;
  return {
    ...s,
    mission: index + 1,
    now: end,
    characters,
    places,
    known: [...new Set([...s.known, ...beat.reveals])],
    happened: [...new Set([...s.happened, ...b.plan.facts.filter((f) => f.at !== undefined && f.at <= end).map((f) => f.id)])],
    mysteries,
    objects,
    threatStage: m.stage,
    log: [...s.log, { mission: index, at: m.start, text: `${m.title}: ${m.summary}` }],
    used,
  };
}

/** The state before mission `index`, made from the bible alone (stories of earlier missions add phrase counts). */
export function stateBefore(b: Bible, index: number, stories: readonly (MissionStory | undefined)[] = []): CampaignState {
  let s = initialState(b);
  for (let i = 0; i < index; i++) s = advanceState(b, s, i, stories[i]);
  return s;
}
