/**
 * The Storytelling Director: plans a campaign's story before a word of it is written (planStory), then writes each
 * mission from the plan and the state the missions before it left (writeMission). Offline and deterministic: the same
 * world, length and seed always give the same story.
 */
import type { StoryFns } from '../storyEntry';
import type { MissionOutline, StoryPlan } from '../types';
import { planStory } from './plan';
import type { StoryPlanX } from './types';
import { writeMission } from './write';

export { planStory } from './plan';
export { writeMission } from './write';
export { reviewCampaign, reviewPlan, repetition, clichesIn, CLICHES } from './quality';

/**
 * Re-time what happens during play to the Campaign Director's outline: facts and status changes move to the middle of
 * their mission (a rescue to its start, so the rescued can be met), and what someone learns during a mission is known
 * from that mission's start.
 */
export function retimeFacts(plan: StoryPlan, outline: readonly MissionOutline[]): void {
  if (!outline.length) return;
  const at = (i: number) => outline[Math.max(0, Math.min(outline.length - 1, i))];
  const mid = (i: number) => at(i).start + Math.floor(at(i).duration / 2);
  for (const f of plan.facts) {
    if (typeof f.mission === 'number' && f.mission >= 0) f.at = mid(f.mission);
    // Background facts (clues, truths, red herrings) happened before the mission that shows them, whatever the outline did.
    else if (f.at !== undefined && f.reveal >= 0 && f.at >= at(f.reveal).start) f.at = at(f.reveal).start - 60;
    const learned = f.reveal >= 0 ? at(f.reveal).start : undefined;
    for (const k of f.knownBy) {
      if (k.from < 0) continue;
      k.from = f.mission !== undefined && f.at !== undefined ? f.at : (learned ?? k.from);
    }
  }
  for (const c of plan.characters)
    for (const t of c.timeline) {
      if (t.mission < 0) continue;
      t.at = t.status === 'rescued' ? at(t.mission).start : mid(t.mission);
    }
  const craft = (plan as StoryPlanX).craft;
  if (craft?.missions) craft.missions.forEach((m, i) => (m.start = at(i).start));
}

export const STORY_DIRECTOR: StoryFns = { name: 'Storytelling Director', planStory, writeMission, retimeFacts };
