/**
 * A mission brief: what the campaign planner tells the map generator about one map.
 *
 * The campaign planner (src/project/campaigngen/) decides the world, the story and
 * what each mission is; the map generator decides how the place is built and played.
 * This is the one shared interface between them. Every field is optional except the
 * ids, and a map made without a brief is generated exactly as before.
 *
 * Owner of this file: the map generator (Level Director). Change it only additively.
 */

/** How the place looks when the player arrives (the same place can be visited in several states). */
export type PlaceCondition = 'intact' | 'early' | 'damaged' | 'ruined' | 'reclaimed';

/** The intended feel of the mission. */
export type Atmosphere = 'calm' | 'tense' | 'dread' | 'action' | 'siege';

/** A piece of story to place in the map: a note, log, letter, recording or terminal. */
export interface BriefDocument {
  /** Stable id from the campaign planner, so regenerating keeps the same document. */
  id: string;
  title: string;
  text: string;
  author?: string;
  /** In the campaign's own calendar, e.g. "Day 004, 06:10". */
  date?: string;
  /** Essential documents go on the main route; optional ones in side rooms and secrets. */
  essential?: boolean;
}

/** A person to place in the map, with what they say. */
export interface BriefCharacter {
  /** Stable id from the campaign planner's character list. */
  id: string;
  name: string;
  role: string;
  friendly: boolean;
  /** Lines in order; the generator turns them into a dialogue. */
  lines: string[];
}

export interface MissionBrief {
  /** The campaign planner's stable id for this mission. */
  missionId: string;
  title: string;
  /** What the place is, in plain words: "quarantined county hospital". */
  place: string;
  /** A place kind the generator knows (its exported list), when one fits. */
  placeKind?: string;
  /** Space archetypes the place should contain, most important first. */
  spaces?: string[];
  condition?: PlaceCondition;
  atmosphere?: Atmosphere;
  /** One landmark the map should be built around, in plain words. */
  landmark?: string;
  /** The player's goal in plain words (shown when the map starts). */
  objective?: string;
  /** Creature ids allowed on this map, roughly in order of introduction. */
  enemies?: string[];
  /** DESC: creature ids the owner's description leaves out (never placed), and the ones it asks for instead. */
  avoidFoes?: string[];
  preferFoes?: string[];
  /** 0..1: how much fighting. */
  combat?: number;
  /** 0..1: how much exploring and how many secrets. */
  exploration?: number;
  documents?: BriefDocument[];
  characters?: BriefCharacter[];
  /** VOICE: the campaign's narrator voice for the ending (a voice setting: voices.ts), or absent for none. */
  narrator?: string;
  /** Text shown when the map ends, leading into the next one. */
  ending?: string;
}
