/**
 * Which storyteller the campaign generator uses: the Storytelling Director's (story/index.ts). The small stand-in
 * (stubStory.ts) stays for tests that check the pipeline on its own. Everything else reaches the story through STORY.
 */
import { STORY_DIRECTOR } from './story';
import { stubPlanStory, stubWriteMission } from './stubStory';
import type { CampaignState, MissionOutline, PlanStoryFn, StoryPlan, WriteMissionFn } from './types';

export interface StoryFns {
  name: string;
  planStory: PlanStoryFn;
  writeMission: WriteMissionFn;
  /** Re-time facts that happen during play to the outline's mission times (missing: the Campaign Director's own). */
  retimeFacts?: (plan: StoryPlan, outline: readonly MissionOutline[]) => void;
  /** STORY's own running state, kept in CampaignState.story. */
  initialStoryState?: (plan: StoryPlan) => unknown;
  advanceStoryState?: (plan: StoryPlan, state: CampaignState, index: number) => unknown;
}

export const STUB_STORY: StoryFns = { name: 'stand-in', planStory: stubPlanStory, writeMission: stubWriteMission };

/** The storyteller the generator uses: the Storytelling Director's. */
export const STORY: StoryFns = STORY_DIRECTOR;
