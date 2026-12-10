/**
 * The Storytelling Director's own working types, on top of the campaign generator's shared model (../types.ts).
 *
 * planStory (PlanStoryFn) returns the shared StoryPlan with one more field, `craft`: everything the writer needs later
 * (each character's psychology and arc, the antagonist, setups and payoffs, choices, a beat per mission with what it
 * carries). writeMission (WriteMissionFn) reads it back from the bible, so a mission can be rewritten alone without
 * touching the others. Everything is plain JSON and comes from the seed: no network, no AI at run time.
 */
import type { FlagCheck, MysteryLayer, StoryPlan } from '../types';

/** How old the world's technology is, for how people talk and what they write on. */
export type Era = 'stone' | 'old' | 'frontier' | 'modern' | 'future';

export type StructureId = 'investigation' | 'siege' | 'expedition' | 'journey' | 'catastrophe' | 'intrigue' | 'tragedy' | 'pursuit' | 'frontier' | 'descent';

export type EndingKind = 'triumphant' | 'bittersweet' | 'tragic' | 'hopeful' | 'ambiguous' | 'ironic' | 'circular' | 'sacrificial';

export type CastRole = 'handler' | 'companion' | 'authority' | 'witness' | 'oldhand' | 'innocent' | 'rival' | 'antagonist';
export type VoiceId = 'terse' | 'warm' | 'wry' | 'formal' | 'nervous' | 'weathered';
export type ArcPath =
  'redemption' | 'corruption' | 'growth' | 'disillusion' | 'acceptance' | 'forgiveness' | 'hardening' | 'unchanged' | 'sacrifice' | 'reconciliation';

export type Beat =
  | 'arrival'
  | 'introduce'
  | 'investigate'
  | 'escalate'
  | 'quiet'
  | 'complication'
  | 'rescue'
  | 'loss'
  | 'choice'
  | 'consequence'
  | 'turn'
  | 'midpoint'
  | 'herring'
  | 'reveal'
  | 'confront'
  | 'dark'
  | 'gather'
  | 'climax'
  | 'aftermath';

/** Extra options planStory understands besides the shared ones. */
export interface CraftOptions {
  structure?: StructureId;
  ending?: EndingKind;
  /** Offer choices that set flags later missions answer to (default true). */
  choices?: boolean;
  /** Most review passes (default 4). */
  reviewPasses?: number;
  /** DESC: the owner's description steering the plan (request/steer.ts); absent: planned exactly as before. */
  steer?: StorySteer;
}

/** DESC: what a description asks of the story plan. Every field optional; an empty steer changes nothing. */
export interface StorySteer {
  /** Who is behind it all (the central mystery's culprit role). */
  culprit?: CastRole;
  /** The villain is not revealed before this mission (0-based). */
  revealFrom?: number;
  /** How many chapters. */
  chapters?: number;
  /** People named in the description, each in a role: their name, how they are addressed, and kin to the player. */
  people?: { role: CastRole; name: string; title?: string; kin?: string }[];
  /** What the player is, in the second person's words ("a scientist trapped in the facility"). */
  player?: string;
}

export interface ArcStage {
  mission: number;
  /** What changes (the bible's character record). */
  state: string;
  /** What they say there, in their voice. */
  line: string;
}

/** One cast member's inner life (the shared Character keeps the outer record). */
export interface CraftCharacter {
  id: string;
  short: string;
  role: CastRole;
  title: string;
  voice: VoiceId;
  temperament: string;
  want: string;
  fear: string;
  contradiction: string;
  habit: string;
  /** A fact id they hide, or ''. */
  secret: string;
  arc: { path: ArcPath; stages: ArcStage[]; outcome: string };
  fate: { kind: 'lives' | 'dies' | 'leaves' | 'missing'; mission: number; how: string };
  /** Only heard (radio, letters, messengers), never placed in a map. */
  remote: boolean;
}

export interface Antagonist {
  /** The cast member who is its face, or ''. */
  character: string;
  name: string;
  kind: 'person' | 'group' | 'force';
  motive: string;
  method: string;
  limit: string;
  contradiction: string;
  vulnerability: string;
  justification: string;
  appearances: number[];
}

/** How a clue is met, beyond the shared Clue. */
export interface CraftClue {
  fact: string;
  mission: number;
  carrier: 'document' | 'dialogue';
  /** Who carries it: the author of the document or the speaker (cast id, or '' for an ordinary person). */
  by: string;
  text: string;
  misleading: boolean;
}

export interface CraftMystery {
  id: string;
  layer: MysteryLayer;
  pattern: string;
  question: string;
  truth: string;
  truthFact: string;
  clues: CraftClue[];
  /** A fair red herring: believable evidence pointing elsewhere, cleared later. */
  herring: { fact: string; mission: number; text: string; cleared: number; clearText: string; suspect: string } | null;
  /** -1: left open on purpose. */
  revealAt: number;
  revealText: string;
  /** Who says it out loud at the revelation (cast id or ''). */
  revealer: string;
  consequence: string;
  knownBy: string[];
}

/** A detail planted early that comes back later. */
export interface Setup {
  id: string;
  mission: number;
  plant: string;
  motif: string;
  payoffMission: number;
  payoff: string;
}

export interface ChoiceOption {
  text: string;
  flag: string;
  reply: string;
  consequence: string;
}

export interface StoryChoice {
  id: string;
  mission: number;
  speaker: string;
  /** The person the choice is about (someone met before it), if any. */
  target?: string;
  prompt: string;
  options: [ChoiceOption, ChoiceOption];
  /** Missions that answer to it with lines that depend on the flags. */
  acknowledged: number[];
  /** What each answer is acknowledged with later (by option). */
  echoes: [string, string];
}

/** STORY's working beat for one mission (the shared MissionBeat keeps the outline-level record). */
export interface MissionCraft {
  index: number;
  title: string;
  beat: Beat;
  /** 0..1, how hard it pushes (pacing). */
  intensity: number;
  /** Estimated campaign day and start (minutes from day 1, 00:00); CAMP's outline holds the real start (retimeFacts). */
  day: number;
  start: number;
  placeName: string;
  introduces: string[];
  clues: string[];
  herrings: string[];
  clears: string[];
  reveals: string[];
  deaths: string[];
  departs: string[];
  arcStages: string[];
  setups: string[];
  payoffs: string[];
  choice: string;
  acknowledges: string[];
  antagonist: boolean;
  hook: string;
  purpose: string;
}

/** Everything the writer keeps in the plan (StoryPlan.craft). */
export interface StoryCraft {
  version: 1;
  seed: string;
  /** When the disaster began, in minutes from day one (negative: before it). */
  began?: number;
  length: number;
  genre: string;
  era: Era;
  /** A blend of two genres, and why they share the world. */
  blend: { themes: string[]; bridge: string } | null;
  question: string;
  idea: string;
  player: { role: string; stake: string; payoff?: string };
  /** Nouns the writer uses (lexicon picks, fixed for the campaign). */
  words: Record<string, string>;
  structure: { id: StructureId; name: string };
  ending: { kind: EndingKind; summary: string; image: string };
  acts: { index: number; name: string; from: number; to: number; question: string }[];
  cast: CraftCharacter[];
  antagonist: Antagonist;
  mysteries: CraftMystery[];
  setups: Setup[];
  choices: StoryChoice[];
  missions: MissionCraft[];
  quality: QualityReport | null;
}

export type StoryPlanX = StoryPlan & { craft: StoryCraft };

/** A flag check on a line (CAMP's FlagCheck). */
export type LineWhen = FlagCheck;

export interface QualityCategory {
  id: string;
  name: string;
  score: number;
  notes: string[];
}

export interface QualityReport {
  categories: QualityCategory[];
  average: number;
  weakest: string;
  passes: { pass: number; weakest: string; before: number; after: number; fix: string }[];
  cliches: string[];
  /** Share of repeated 6-word runs across every written mission (0..1), when measured. */
  repetition?: number;
}
