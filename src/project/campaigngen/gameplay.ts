/**
 * GAMEPLAY (owner, 2026-12-11: "generate the gameplay first, let users create the story"): the campaign generator's
 * gameplay-only planner, behind the same entry points as the storyteller (StoryFns) so the Campaign Director's world,
 * places, outline, progression and map building work exactly as before, with no story at all.
 *
 * It plans the campaign's shape only: chapters (one episode each), a mission type per map for variety (never the same
 * kind twice in a row, the least used first), boss fights at chapter ends of longer campaigns and on the last map, and
 * the threat's stages rising across the maps. No people, facts, mysteries, objects, premise or ending text; and it
 * writes nothing: every mission's "story" is empty (no intro card, notes, people, dialogue or story objectives), with
 * only the plain gameplay objective of reaching the exit. The creator adds their own story afterwards in the editor.
 */
import { Rng, hashString } from '../../music/rng';
import { STRUCTURE_OF } from './stubStory';
import type { StoryFns } from './storyEntry';
import type { Bible, Chapter, MissionBeat, MissionPurpose, MissionStory, MissionType, PlanStoryFn, TransitionKind, WriteMissionFn } from './types';

/** The plain gameplay objective every gameplay-only map shows (the generator puts its marker on the exit). */
export const GAMEPLAY_OBJECTIVE = 'Reach the exit';

/** How many chapters (episodes) a campaign of this many maps has: about five maps each, at most twelve. */
export function chapterCount(length: number): number {
  return length <= 3 ? 1 : length <= 8 ? 2 : length <= 15 ? 3 : Math.min(12, Math.ceil(length / 7));
}

export const planGameplay: PlanStoryFn = (world, length, seed) => {
  const rng = new Rng(hashString(`gameplay|${seed}`));
  const st = STRUCTURE_OF[world.threat.kind] ?? STRUCTURE_OF.horror;
  const regions = [...new Set(world.places.map((p) => p.region))];
  const nChap = chapterCount(length);
  const chapters: Chapter[] = [];
  for (let c = 0; c < nChap; c++) {
    const from = Math.round((c * length) / nChap);
    const to = Math.round(((c + 1) * length) / nChap) - 1;
    const phase = st.phases[Math.min(st.phases.length - 1, Math.floor((c * st.phases.length) / nChap))];
    const region = regions[Math.min(regions.length - 1, Math.floor((c * regions.length) / nChap))] ?? world.geography.region;
    const name = chapters.some((x) => x.name === phase) ? `${phase}: ${region}` : phase;
    chapters.push({ id: `chp${c}`, index: c, name, from, to, goal: '', summary: '', region });
  }
  const chapterOf = (i: number) => Math.max(0, chapters.findIndex((c) => i >= c.from && i <= c.to));
  const stages = Math.max(1, world.threat.stages.length);
  const beats: MissionBeat[] = [];
  const used: Record<string, number> = {};
  for (let i = 0; i < length; i++) {
    const ch = chapterOf(i);
    const last = i === length - 1;
    const chEnd = i === chapters[ch].to;
    let type: MissionType;
    if (last && length > 1) type = 'final';
    else {
      const prev = beats[i - 1]?.type;
      const opts = st.types.filter((x) => x !== prev);
      const least = Math.min(...opts.map((x) => used[x] ?? 0));
      type = rng.pick(opts.filter((x) => (used[x] ?? 0) === least));
    }
    used[type] = (used[type] ?? 0) + 1;
    const purposes: MissionPurpose[] = [];
    if (i === 0) purposes.push('introduce-threat', 'new-place');
    if (chEnd && !last) purposes.push('escalate');
    if (!purposes.length) purposes.push(i % 5 === 4 ? 'change-of-pace' : 'advance');
    const nextCh = chapterOf(i + 1);
    const transition: TransitionKind = last ? 'consequence' : nextCh !== ch ? 'time-jump' : rng.pick(['continuation', 'route', 'objective'] as TransitionKind[]);
    beats.push({
      index: i,
      chapter: ch,
      type,
      purposes,
      summary: '',
      reveals: [],
      present: [],
      radio: [],
      transition,
      gap: transition === 'continuation' ? 'minutes' : transition === 'time-jump' ? 'days' : 'hours',
      stage: Math.min(stages - 1, Math.floor((i * stages) / Math.max(1, length))),
      boss: (last && length > 1) || (chEnd && length >= 6),
    });
  }
  return {
    title: world.threat.name.replace(/^the /i, '').replace(/^./, (c) => c.toUpperCase()),
    premise: '',
    tone: '',
    centralConflict: '',
    mainMystery: '',
    primaryObjective: '',
    ending: { kind: 'resolution', text: '', requires: [] },
    style: 'plain',
    structure: st.name,
    chapters,
    characters: [],
    facts: [],
    mysteries: [],
    objects: [],
    beats,
  };
};

/** A gameplay-only mission: nothing to read, hear or watch; only the gameplay objective. */
export function gameplayStory(b: Bible, index: number): MissionStory {
  return {
    missionId: b.outline[index]?.id ?? `mission_${index + 1}`,
    intro: [],
    objective: GAMEPLAY_OBJECTIVE,
    documents: [],
    scenes: [],
    ending: { title: '', text: '' },
    transition: '',
    objectives: [],
  };
}

const writeGameplay: WriteMissionFn = (b, _state, index) => gameplayStory(b, index);

/** The gameplay-only planner, in the storyteller's place (planCampaign picks it for settings.gameplayOnly). */
export const GAMEPLAY_PLAN: StoryFns = { name: 'gameplay only', planStory: planGameplay, writeMission: writeGameplay };
