/**
 * The campaign generator's shared data model: the world, the campaign bible, the running campaign state, the story
 * plan and the written mission story, the continuity findings, and the record saved in a project.
 *
 * Three parts work on it:
 * - the World Director (world.ts and friends): the setting, its rules, places, factions, ecology and threat;
 * - the Storytelling Director (story/): the premise, characters, mysteries, a beat per mission, the writing;
 * - the Campaign Director (outline.ts, continuity.ts, build.ts): the calendar and timeline, places and conditions per
 *   mission, the audits, and turning everything into maps, episodes, documents and dialogue.
 *
 * Everything is plain JSON (it is saved in the project) and every choice comes from the campaign seed: no AI, no
 * network, no Math.random, no clock.
 *
 * Owner: the Campaign Director (CAMP). Change only additively; STORY builds on these types.
 */
import type { CampaignBrief } from '../request/types';
import type { DocKind, GoalKind } from '../story';
import type { Atmosphere, PlaceCondition } from '../generator/brief';
import type { SettingId } from '../generator/themes';
import type { PowerDuration } from '../powers';

export type { Atmosphere, PlaceCondition };

// ---------------------------------------------------------------- genres and settings

/** The map generator's themes (generator/themes.ts), each a world family. */
export type GenreId =
  'zombie' | 'horror' | 'military' | 'scifi' | 'fantasy' | 'ancient' | 'prehistoric' | 'industrial' | 'postapoc' | 'urban' | 'western' | 'hell' | 'wilderness';

export const GENRE_IDS: readonly GenreId[] = [
  'zombie',
  'horror',
  'military',
  'scifi',
  'fantasy',
  'ancient',
  'prehistoric',
  'industrial',
  'postapoc',
  'urban',
  'western',
  'hell',
  'wilderness',
];

/** A genre, or Random Everything (the world engine picks a coherent mix). */
export type GenreChoice = GenreId | 'random';

/** Kinds of horror: each a different source of dread, not a different coat of paint. */
export type HorrorKind =
  | 'psychological'
  | 'cosmic'
  | 'supernatural'
  | 'occult'
  | 'biological'
  | 'body'
  | 'industrial'
  | 'paranormal'
  | 'isolation'
  | 'extraterrestrial'
  | 'ancient'
  | 'cult'
  | 'technological'
  | 'experimental'
  | 'creature'
  | 'haunted';

/** Where a zombie outbreak stands when the campaign starts. */
export type OutbreakStart = 'auto' | 'first-hours' | 'spreading' | 'collapse' | 'years-after';

export interface CampaignSettings {
  /** 1 to 100 missions (maps). */
  length: number;
  genre: GenreChoice;
  /** A second genre mixed in (the world engine explains why both belong), or null. */
  genre2: GenreChoice | null;
  /** Horror campaigns: which kind ('auto': picked from the seed). */
  horrorKind: HorrorKind | 'auto';
  /** Zombie campaigns: where the outbreak stands at the start. */
  outbreakStart: OutbreakStart;
  /** The preset it started from (for the window only), or null. */
  preset: string | null;
  /** Any text: the same seed and settings make the same campaign. */
  seed: string;
  /** 0..1 sliders. */
  story: number;
  combat: number;
  exploration: number;
  /** How many documents per map. */
  documents: number;
  /** Horror intensity (horror and zombie campaigns). */
  horror: number;
  /** Map size for every mission. */
  mapSize: 'small' | 'medium' | 'large';
  difficulty: 'easy' | 'medium' | 'hard' | 'insane';
  /** CKGEN: checkpoints on every mission's map (absent: normal; only written when not normal, so older plans read back unchanged). */
  checkpoints?: 'off' | 'few' | 'many';
  /** DENS: enemy density on every mission's map (generator GenOptions.enemyDensity; absent: normal, so older plans read back unchanged). */
  enemyDensity?: 'sparse' | 'increased' | 'heavy';
  /** PWR: power-ups on every mission's map, each lasting this long (generator GenOptions.powerups; absent: off, so older plans read back unchanged). */
  powerups?: PowerDuration;
  /**
   * VOICE: who reads the campaign's intro, chapter cards and endings aloud: a female or male narrator ('auto': one only
   * when the campaign is story-rich, its kind from the seed). Absent: no narration (as before). Its voice is one of the
   * kind matched on the player's device (voices.ts), which one from the seed, so campaigns do not all sound alike. It
   * changes nothing else: not the maps, not the ids (campaignKey leaves it out).
   */
  narrator?: 'female' | 'male' | 'auto';
  /**
   * DESC: what the owner's description asked for (request/interpret.ts): the people, events, twist, bosses, enemies
   * and weapons it named. Absent: a campaign from the choices alone, exactly as before (ids and maps unchanged).
   */
  brief?: CampaignBrief;
  /**
   * GAMEPLAY (owner, 2026-12-11: "generate the gameplay first, let users create the story"): the campaign is made with
   * no story at all: no people, dialogue, notes, documents, cutscenes, intro or ending cards, narrator or story
   * objectives; only playable maps in order (gameplay.ts), with weapons that grow stronger along the way. The
   * creator adds their own story afterwards with the editor. Absent: a campaign written by the storyteller, as before.
   * The Generate campaign window and the game pack always set it.
   */
  gameplayOnly?: boolean;
}

// ---------------------------------------------------------------- time

/**
 * A moment in the campaign's time: minutes since 00:00 on the campaign's day 1 (negative: before it). Every date in a
 * campaign is a Moment; the calendar only decides how it is written.
 */
export type Moment = number;
export const MINUTES_PER_DAY = 1440;

/** How the world writes dates. Chosen once per world and never changed. */
export interface Calendar {
  /** days: "Day 004, 06:10"; months: "3 Thawmonth, year 212 of the Accord"; cycles: "Cycle 88.4, 06:10". */
  kind: 'days' | 'months' | 'cycles';
  /** months: the twelve month names, each 30 days. */
  months?: string[];
  /** months: the era's name ("of the Accord") and the year day 1 falls in. */
  era?: string;
  year?: number;
  /** The month (0..11) and day of the month (1..30) day 1 falls on. */
  month?: number;
  day?: number;
  /** cycles: the cycle number of day 1. */
  cycle?: number;
  /** Clock times are shown (missing: dates only). */
  clock: boolean;
}

// ---------------------------------------------------------------- the world

/** Technology levels, oldest first. */
export type TechLevel = 'stone' | 'bronze' | 'iron' | 'black-powder' | 'steam' | 'modern' | 'near-future' | 'far-future';
export const TECH_LEVELS: readonly TechLevel[] = ['stone', 'bronze', 'iron', 'black-powder', 'steam', 'modern', 'near-future', 'far-future'];

/**
 * What a world provides, and what an element needs: "electricity", "firearms", "radio", "writing", "printing",
 * "computers", "spaceflight", "magic", "undead", "aliens", "dinosaurs", "infernal"… (see compat.ts TAGS).
 */
export type Tag = string;

export interface TechRules {
  level: TechLevel;
  /** Plain sentences: what exists, who controls it, what it cannot do. */
  notes: string[];
  provides: Tag[];
}

export interface MagicRules {
  who: string;
  how: string;
  cost: string;
  limits: string;
  control: string;
  everyday: string;
}

export interface Geography {
  /** The region's name. */
  region: string;
  terrain: string;
  climate: string;
  water: string;
  features: string[];
}

export type EcoRole = 'apex' | 'predator' | 'ambusher' | 'grazer' | 'scavenger' | 'swarm' | 'parasite';

export interface EcologyEntry {
  /** What people call it, in plain words. */
  name: string;
  role: EcoRole;
  habitat: string;
  food: string;
  behavior: string;
  /** Why it is here (an ecological or supernatural reason). */
  why: string;
  /** Creature group or id hints for the map generator. */
  creatures?: string[];
}

export type Stance = 'ally' | 'trade' | 'wary' | 'rival' | 'enemy';

export interface Faction {
  id: string;
  name: string;
  /** "military", "survivors", "guild", "order", "company", "clan", "crew", "court"… */
  kind: string;
  origin: string;
  purpose: string;
  /** Place id of its seat (or ''). */
  seat: string;
  resources: string[];
  motive: string;
  strengths: string;
  weaknesses: string;
  internalConflict: string;
  goals: string;
  history: string;
  relations: { faction: string; stance: Stance; why: string }[];
  /** Hostile to the player (its people are enemies on maps). */
  hostile: boolean;
}

/** A location in the world. The same place can be visited again, in a different condition. */
export interface Place {
  id: string;
  name: string;
  /** What the place is, in plain words: "quarantined county hospital". */
  what: string;
  /** A place kind for the map generator (its PLACE_KINDS list), or a plain word. */
  kind: string;
  /** The map theme to build it with. */
  theme: GenreId;
  setting: SettingId;
  /** Space archetypes, most important first. */
  spaces: string[];
  landmark: string;
  history: string;
  /** What it was for. */
  purpose: string;
  /** The region it is in (a chapter usually stays in one) and where, in kilometres, for travel times. */
  region: string;
  x: number;
  y: number;
  /** Underground or reached through another place (a place id), or ''. */
  under: string;
  /** A second theme mixed into the map for its rooms (a zombie hospital uses horror rooms), or missing. */
  mix?: GenreId;
  /** Where in a campaign it fits: opening, any, deep, finale, haven. */
  role?: 'opening' | 'any' | 'deep' | 'finale' | 'haven';
}

export interface HistoryEvent {
  id: string;
  /** When: a Moment (years before day 1 are large negative numbers). */
  at: Moment;
  title: string;
  text: string;
  places: string[];
  factions: string[];
}

/** Why two genres share a world. */
export interface Bridge {
  id: string;
  primary: GenreId;
  secondary: GenreId;
  /** The explanation, in plain words. */
  text: string;
  /** What the bridge adds to the world (e.g. "dinosaurs" in a modern world through a time rift). */
  provides: Tag[];
}

export type CompatKind = 'technology' | 'historical' | 'ecological' | 'cultural' | 'narrative' | 'gameplay';

/** One verdict of the compatibility engine. */
export interface CompatFinding {
  element: string;
  kind: CompatKind;
  verdict: 'ok' | 'explained' | 'rejected';
  reason: string;
}

/** One thing a threat can do, and what limits it. */
export interface Ability {
  can: string;
  limit: string;
  /**
   * From when people can know it: minutes from the campaign's day 1, like a mission's start (negative: before day 1;
   * absent: from the start). A threat's abilities are listed in this order (STORY: no rule told before it is known).
   */
  known?: number;
}

/** Enemy tiers and when (and why) each appears. */
export interface EnemyStep {
  tier: 'common' | 'tough' | 'heavy' | 'boss';
  /** The threat stage from which it appears (0 = from the start). */
  stage: number;
  /** In-world reason ("the infected that went three days without food grow faster"). */
  why: string;
}

/** The central threat: what it is, wants and can do, and how it grows. */
export interface Threat {
  kind: 'outbreak' | 'horror' | 'force' | 'ecosystem' | 'disaster' | 'infernal' | 'machine' | 'curse' | 'rivals';
  name: string;
  /**
   * Where it came from, as a noun phrase with no final full stop ("a chemical release covered up years ago", "the
   * Brannby Deep, a sealed chamber under the town"): it is spliced into sentences, never a sentence of its own.
   */
  origin: string;
  wants: string;
  abilities: Ability[];
  weaknesses: string[];
  /** What the player believes at first. */
  initial: string;
  /** What is misunderstood. */
  misunderstood: string;
  /** What is deliberately hidden until late. */
  hidden: string;
  /** Escalation steps, in order; a campaign moves through them. */
  stages: string[];
  revelation: string;
  enemies: EnemyStep[];
}

/** One stage of a zombie outbreak. */
export interface OutbreakStage {
  id:
    | 'incident'
    | 'unrecognized'
    | 'first-cases'
    | 'local-containment'
    | 'comms-down'
    | 'panic'
    | 'infrastructure'
    | 'response'
    | 'collapse'
    | 'displacement'
    | 'breakdown'
    | 'adaptation'
    | 'settlements'
    | 'turning-point';
  name: string;
  /** Days after the first incident. */
  day: number;
  text: string;
}

export interface Outbreak {
  origin: string;
  nature: string;
  transmission: string;
  incubation: string;
  symptoms: string[];
  behavior: string;
  memory: string;
  mutation: string;
  containment: string[];
  weaknesses: string[];
  cure: 'none' | 'impossible' | 'possible' | 'partial';
  cureNote: string;
  stages: OutbreakStage[];
  /** Days between the first incident and the campaign's day 1. */
  startDay: number;
}

/** The source of dread in a horror campaign. */
export interface HorrorSource {
  kind: HorrorKind;
  name: string;
  wants: string;
  abilities: Ability[];
  environment: string;
  /** How shared experiences are: hallucinations seen by one person, by everyone, caused from outside, or left open. */
  perception: 'subjective' | 'shared' | 'external' | 'ambiguous';
  initial: string;
  misunderstood: string;
  hidden: string;
  escalation: string[];
  revelation: string;
}

export interface World {
  seed: string;
  primary: GenreId;
  secondary: GenreId | null;
  bridge: Bridge | null;
  /** Random Everything picked it. */
  random: boolean;
  era: { id: string; name: string };
  tech: TechRules;
  magic: MagicRules | null;
  geography: Geography;
  ecology: EcologyEntry[];
  factions: Faction[];
  places: Place[];
  history: HistoryEvent[];
  /** Established rules of the world, in plain sentences. */
  rules: string[];
  threat: Threat;
  outbreak: Outbreak | null;
  horror: HorrorSource | null;
  identity: { visual: string[]; audio: string[] };
  calendar: Calendar;
  /** Every verdict of the compatibility engine (rejected elements are left out of the world). */
  compat: CompatFinding[];
  /** One paragraph about the world. */
  summary: string;
}

// ---------------------------------------------------------------- canon

/** How settled a fact is: locked and approved facts survive regenerating. */
export type CanonLevel = 'locked' | 'approved' | 'generated' | 'optional' | 'mystery';

/** What a claim is worth: the canonical truth stays consistent even when a character lies. */
export type Truth = 'confirmed' | 'rumor' | 'speculation' | 'unknown' | 'deception' | 'mistaken';

/** One established fact of the story: an event, a secret, a discovery. */
export interface Fact {
  id: string;
  text: string;
  truth: Truth;
  /** When it happens in the world (missing: always true, e.g. a rule). */
  at?: Moment;
  /** The mission during which it happens (index), if it happens during play. */
  mission?: number;
  /** The mission in which the player learns it (index; -1: known from the start). */
  reveal: number;
  /** Who knows it, and from when. */
  knownBy: { who: string; from: Moment }[];
  /** It becomes common knowledge at this moment (radio, rumour, news). */
  public?: Moment;
  /** Phrases that identify it in text: a document dated before `at` must not contain them. */
  keywords: string[];
  canon: CanonLevel;
}

// ---------------------------------------------------------------- characters

export type CharStatus = 'alive' | 'dead' | 'missing' | 'unknown' | 'captured' | 'infected' | 'transformed' | 'rescued' | 'betrayed' | 'changed';

/** Statuses in which a character can still talk and write. */
export const CAN_SPEAK: readonly CharStatus[] = ['alive', 'rescued', 'betrayed', 'changed', 'captured', 'missing', 'unknown'];

export interface StatusChange {
  /** The mission during which it happens (index; -1: before the campaign). */
  mission: number;
  at: Moment;
  status: CharStatus;
  /** Where they are from then on (place id, or ''). */
  place: string;
  note: string;
}

/** How a character talks (STORY's dialogue writer uses it). */
export interface Voice {
  /** formal, plain, terse, warm, nervous, gruff, scholarly, folksy, dry, zealous… */
  register: string;
  /** Speaking habits, plain words ("counts things", "never says a name twice"). */
  habits: string[];
  /** Words they use and others do not. */
  words: string[];
  /** A sample line, for the bible view. */
  sample: string;
}

export interface Character {
  id: string;
  name: string;
  role: string;
  /** Faction id, or ''. */
  faction: string;
  background: string;
  personality: string[];
  motivation: string;
  relationships: { to: string; kind: string }[];
  voice: Voice;
  /** The mission where the player first meets or hears of them (index). */
  first: number;
  /** Status from the start, then every change in order. The first entry has mission -1. */
  timeline: StatusChange[];
  /** May lie or be wrong (their claims are checked against canon, not taken as canon). */
  reliable: boolean;
  /** major: an arc across the campaign; minor: one chapter or one document's author. */
  weight: 'major' | 'minor';
  /** Their arc in plain words (STORY). */
  arc: string;
  canon: CanonLevel;
}

export interface StoryObject {
  id: string;
  name: string;
  /** document, data, key, weapon, artifact, recording, radio, discovery, evidence, coordinates, code, machine. */
  kind: string;
  /** First seen (mission index) and where. */
  first: number;
  place: string;
  /** Moves: who carries it or where it goes, by mission. */
  moves: { mission: number; place: string; holder: string }[];
  /** Destroyed during this mission (index), or missing. */
  destroyed?: number;
  keywords: string[];
}

export type MysteryLayer = 'mission' | 'chapter' | 'character' | 'world' | 'central';

export interface Clue {
  /** Mission index it is found in. */
  mission: number;
  text: string;
  misleading: boolean;
  /** Fact id it points at (or ''). */
  fact: string;
}

export interface Mystery {
  id: string;
  layer: MysteryLayer;
  question: string;
  /** The fact that answers it. */
  answer: string;
  clues: Clue[];
  /** Mission index of the revelation (-1: left open on purpose). */
  reveal: number;
  consequence: string;
  /** Character ids who know the truth, and who believe something else. */
  knowers: string[];
  mistaken: string[];
}

// ---------------------------------------------------------------- the campaign structure

export type MissionType =
  | 'recon'
  | 'rescue'
  | 'investigation'
  | 'evacuation'
  | 'defense'
  | 'assault'
  | 'infiltration'
  | 'exploration'
  | 'recovery'
  | 'escort'
  | 'survival'
  | 'sabotage'
  | 'pursuit'
  | 'containment'
  | 'escape'
  | 'abandoned-site'
  | 'settlement'
  | 'missing-person'
  | 'siege'
  | 'final';

export type MissionPurpose =
  | 'advance'
  | 'introduce-character'
  | 'develop-character'
  | 'reveal'
  | 'new-place'
  | 'introduce-threat'
  | 'escalate'
  | 'resolve-mystery'
  | 'new-problem'
  | 'consequence'
  | 'change-of-pace'
  | 'prepare';

export type TransitionKind =
  'continuation' | 'vehicle' | 'briefing' | 'radio' | 'route' | 'evacuation' | 'chase' | 'time-jump' | 'perspective' | 'objective' | 'consequence';

/** A chapter (an act): one episode in the built game. */
export interface Chapter {
  id: string;
  index: number;
  name: string;
  /** Missions, first and last index (inclusive). */
  from: number;
  to: number;
  goal: string;
  summary: string;
  /** The region it mostly happens in. */
  region: string;
}

/** STORY's beat for one mission: what it is for and what happens in the story. */
export interface MissionBeat {
  index: number;
  chapter: number;
  /** The mission's title (missing: the Campaign Director makes one from the type and the place). */
  title?: string;
  type: MissionType;
  purposes: MissionPurpose[];
  /** What happens, one or two sentences. */
  summary: string;
  /** Place id (missing: the Campaign Director picks one in the chapter's region). */
  place?: string;
  /** Fact ids the player learns here. */
  reveals: string[];
  /** Character ids met in person, and heard by radio or recording. */
  present: string[];
  radio: string[];
  /** How the next mission follows from this one. */
  transition: TransitionKind;
  /** Hours or days to the next mission (the Campaign Director makes it at least the travel time). */
  gap: 'minutes' | 'hours' | 'day' | 'days' | 'weeks';
  /** Atmosphere wanted (missing: from pacing). */
  atmosphere?: Atmosphere;
  /** Threat stage index during this mission. */
  stage: number;
  /** A boss fight. */
  boss: boolean;
}

/** STORY's plan for the whole campaign (planStory). */
export interface StoryPlan {
  title: string;
  premise: string;
  tone: string;
  centralConflict: string;
  mainMystery: string;
  primaryObjective: string;
  /** The ending, planned first. */
  ending: { kind: string; text: string; requires: string[] };
  style: string;
  /** The narrative structure used (expedition, siege, investigation…). */
  structure: string;
  chapters: Chapter[];
  characters: Character[];
  facts: Fact[];
  mysteries: Mystery[];
  objects: StoryObject[];
  beats: MissionBeat[];
  /** STORY's own working plan (psychology, arcs, setups, choices…): kept as it is in the saved bible. */
  craft?: unknown;
}

export interface PlanStoryOptions {
  story: number;
  horror: number;
  documents: number;
  /** Ids of locked facts and characters to keep as they are (when regenerating). */
  keep?: { characters?: Character[]; facts?: Fact[] };
}

/** The Campaign Director's outline of one mission: the beat placed in time and space. */
export interface MissionOutline {
  id: string;
  index: number;
  chapter: number;
  title: string;
  type: MissionType;
  purposes: MissionPurpose[];
  summary: string;
  place: string;
  condition: PlaceCondition;
  atmosphere: Atmosphere;
  /** When it starts and how long it takes (minutes). */
  start: Moment;
  duration: number;
  /** Threat stage (outbreak stage index for zombie campaigns). */
  stage: number;
  /** Enemy tiers allowed. */
  tiers: EnemyStep['tier'][];
  combat: number;
  exploration: number;
  boss: boolean;
  transition: TransitionKind;
  /** The map code it is built from (a revisit of a place keeps the place's code). */
  code: string;
  /** Regenerated this many times (0: as first made). */
  variant: number;
  canon: CanonLevel;
  /** Why a later change means this mission should be read again (empty: fine). */
  review: string[];
  /** Owner edits that survive regenerating: title, objective, ending, intro. */
  edits?: { title?: string; objective?: string; ending?: string; intro?: string };
  /**
   * DESC: what the owner's description puts in this mission (request/steer.ts): intro slides, documents and
   * recordings, lines spoken over the radio, and words added to the ending. Absent: the writer's own, as before.
   */
  extra?: MissionExtra;
}

/** DESC: a description's additions to one mission (kept when the mission is regenerated). */
export interface MissionExtra {
  intro?: { title: string; text: string }[];
  docs?: { title: string; text: string; kind: 'audio' | 'note' | 'research' | 'journal'; author: string }[];
  lines?: { speaker: string; text: string }[];
  ending?: string[];
}

/** The campaign bible: the one source of truth. */
export interface Bible {
  settings: CampaignSettings;
  world: World;
  plan: StoryPlan;
  outline: MissionOutline[];
  /** Ids (facts, characters, missions, places) the owner locked. */
  locks: string[];
  /** The generator version that made it. */
  version: number;
}

// ---------------------------------------------------------------- the running campaign state

export interface CharacterState {
  status: CharStatus;
  place: string;
  /** Last mission they appeared in (-1: not yet). */
  seen: number;
  /** Fact ids they know. */
  knows: string[];
  faction: string;
}

export interface PlaceState {
  visited: boolean;
  condition: PlaceCondition;
  destroyed: boolean;
  closed: boolean;
  /** Faction id holding it, or ''. */
  heldBy: string;
}

/** What is true after the missions before `mission` (the next one to write). */
export interface CampaignState {
  mission: number;
  now: Moment;
  characters: Record<string, CharacterState>;
  places: Record<string, PlaceState>;
  /** Facts the player knows. */
  known: string[];
  /** Facts that have happened in the world. */
  happened: string[];
  mysteries: Record<string, 'open' | 'resolved'>;
  objects: Record<string, { place: string; holder: string; destroyed: boolean }>;
  threatStage: number;
  /** Major events so far, in order. */
  log: { mission: number; at: Moment; text: string }[];
  /** Repetition tracking: phrase and pattern counts, mission types used. */
  used: { phrases: Record<string, number>; patterns: Record<string, number>; types: Record<string, number> };
  /** STORY's own running state (its StoryState), carried along unchanged. */
  story?: unknown;
}

// ---------------------------------------------------------------- the written mission (writeMission)

/** What a piece of writing refers to, for the continuity audits (names are also found in the text itself). */
export interface Refs {
  facts?: string[];
  characters?: string[];
  places?: string[];
  objects?: string[];
}

export interface WrittenDoc {
  /** Stable id (the same mission and variant give the same id). */
  id: string;
  kind: DocKind;
  title: string;
  /** Author as shown ("Duty nurse R. Okafor"), and their character id when they are one ('' otherwise). */
  author: string;
  authorId: string;
  /** When it was written or recorded. */
  date: Moment;
  /** Where it was written (place id). */
  place: string;
  /** incident, feelings, explanation, truth, order, background, clue, misdirection, warning, personal… */
  purpose: string;
  /** On the main route (true) or optional. */
  essential: boolean;
  text: string;
  refs: Refs;
  /** Its claims may be wrong (a lie or a mistake): the audit does not take them as canon. */
  truth?: Truth;
}

/** A flag set by an earlier choice (flags last for the whole game). */
export interface FlagCheck {
  flag: string;
  on: boolean;
}

export interface WrittenLine {
  /** Character id, or '' for a narrator. */
  speaker: string;
  text: string;
  refs?: Refs;
  /** Said only when an earlier choice's flag is on (or off). */
  when?: FlagCheck;
}

/** A character on a map: met in person (a person to talk to) or heard by radio. */
export interface WrittenScene {
  character: string;
  mode: 'person' | 'radio';
  /** When in the mission: at the start, or found on the way. */
  when: 'start' | 'midway' | 'end';
  lines: WrittenLine[];
  /** A choice after the lines: each option turns its flag on and gets a reply. */
  choice?: { id: string; options: { text: string; flag: string; reply: string }[] };
  /** A scene started by reading this document (its id) rather than by meeting someone. */
  doc?: string;
}

/** STORY's written mission (writeMission). */
export interface MissionStory {
  missionId: string;
  /** Shown on the map's intro card: title and text, a slide each. */
  intro: { title: string; text: string }[];
  objective: string;
  documents: WrittenDoc[];
  scenes: WrittenScene[];
  ending: { title: string; text: string };
  /** One or two sentences leading into the next mission. */
  transition: string;
  /** Objectives in order (missing: the objective text, reaching the exit). */
  objectives?: { text: string; goal: GoalKind; optional: boolean }[];
  /** Other endings, shown instead of `ending.text` when an earlier choice's flag is on (or off). */
  endingVariants?: { when: FlagCheck; text: string }[];
}

export interface WriteMissionOptions {
  /** 0 the first time; a higher number asks for different writing (the audit found a problem). */
  attempt?: number;
  /** Problems found last time, to avoid. */
  avoid?: Finding[];
}

export type PlanStoryFn = (world: World, length: number, seed: string, options: PlanStoryOptions) => StoryPlan;
export type WriteMissionFn = (bible: Bible, state: CampaignState, index: number, options?: WriteMissionOptions) => MissionStory;

// ---------------------------------------------------------------- continuity findings

export type AuditPass = 'timeline' | 'character' | 'world' | 'narrative' | 'genre' | 'contradiction' | 'campaign';

/** The classes of spec §39 pass 6. */
export type FindingClass = 'contradiction' | 'missing-explanation' | 'intentional-mystery' | 'unreliable' | 'minor' | 'variation';

export interface Finding {
  pass: AuditPass;
  class: FindingClass;
  /** Mission index (-1: the campaign as a whole). */
  mission: number;
  /** What it is about: a document id, a character id, 'outline', 'timeline'… */
  subject: string;
  message: string;
  /** How it was fixed ('' while open). */
  fixed?: string;
}

// ---------------------------------------------------------------- saved in the project

/** A generated campaign kept in the project (Project.campaignPlans). */
export interface CampaignPlanRecord {
  id: string;
  bible: Bible;
  /** What was built: per mission, the map id (or '' while not built yet). */
  built: { missionId: string; levelId: string }[];
  /** Episode ids per chapter and the campaign id ('' while not built). */
  episodes: string[];
  campaignId: string;
  /** Findings of the last audit (contradictions should be none). */
  findings: Finding[];
  createdAt: number;
}
