/**
 * A game pack (owner spec, Part 12): one game made in one go: a campaign with its episodes, standalone horde,
 * deathmatch and team maps, a shared theme, music, the title-screen modes and export choices. The pack record keeps
 * everything that belongs to the same game together (Project.packs), with what it was made from and how it was
 * checked. Light: types only, so normalize.ts can read packs without the generators.
 */
import type { Difficulty } from '../types';
import type { MapType } from '../mapTypes';
import type { CheckpointDensity } from '../checkpointgen/density';
import type { CampaignBrief } from '../request/types';

/** DESC: campaign choices a description set that the pack window has no control for (sliders, narrator…). */
export interface PackTune {
  story?: number;
  combat?: number;
  exploration?: number;
  documents?: number;
  horror?: number;
  enemyDensity?: string;
  narrator?: string;
  horrorKind?: string;
  outbreakStart?: string;
}
export const PACK_TUNE_NUMBERS = ['story', 'combat', 'exploration', 'documents', 'horror'] as const;
export const PACK_TUNE_WORDS = ['enemyDensity', 'narrator', 'horrorKind', 'outbreakStart'] as const;

/** How the maps share a look: one theme for everything (default), the campaign's places reused, or one per map. */
export type PackThemeMode = 'one' | 'matching' | 'random';
export const PACK_THEME_MODES: readonly PackThemeMode[] = ['one', 'matching', 'random'];

/** Campaign maps: one clear way through (default), some side rooms, or a maze of keys and loops (LVL's layouts). */
export type PackLayout = 'straightforward' | 'exploring' | 'complex';
export const PACK_LAYOUTS: readonly PackLayout[] = ['straightforward', 'exploring', 'complex'];

/** What Export makes by default: everything, a short demo, or only the maps chosen. */
export type PackExportChoice = 'full' | 'demo' | 'selected';
export const PACK_EXPORT_CHOICES: readonly PackExportChoice[] = ['full', 'demo', 'selected'];

export type PackMapSize = 'small' | 'medium' | 'large';

export const PACK_MAX_CAMPAIGN = 30;
export const PACK_MAX_EACH = 10;

/** What the Generate a game pack window and sfm.generatePack take. */
export interface PackOptions {
  title: string;
  description: string;
  /** A picture asset of the project for the title screen and the campaign card, or null (the first map's picture). */
  cover: string | null;
  /** Any text: the same options and seed make the same pack. */
  seed: string;
  /** A theme id (the generator's themes: 'zombie', 'horror', 'western'…) or 'random' (Random Everything). */
  theme: string;
  /** A second theme mixed into the campaign's world, or null. */
  theme2: string | null;
  themeMode: PackThemeMode;
  campaign: {
    enabled: boolean;
    /** 1 to 30 maps. */
    count: number;
    /** A story told across the maps (people, notes, choices); off: maps with only their intro cards. */
    story: boolean;
    layout: PackLayout;
    /** CKGEN: checkpoints on every campaign map (absent: normal). */
    checkpoints?: CheckpointDensity;
    difficulty: Difficulty;
    /** Co-op: the campaign can be played together (co-op starts on every map, the Co-op menu). */
    coop: boolean;
  };
  /** How big every map is. */
  size: PackMapSize;
  /** Horde maps (waves), 0 to 10. */
  horde: number;
  hordeDifficulty: Difficulty;
  /** Waves to survive on a horde map (the game's Horde setting; 0: endless). */
  hordeWaves: number;
  /** Deathmatch maps, 0 to 10. */
  deathmatch: number;
  /** Team maps (red against blue), 0 to 10. */
  team: number;
  /** Fitting music on every map. */
  music: boolean;
  export: PackExportChoice;
  /** Export 'selected': the maps chosen (map ids after building; before: none). */
  selected: string[];
  /** DESC: what the owner's description asked of the campaign (absent: none; packs made before read the same). */
  brief?: CampaignBrief;
  /** DESC: campaign choices the description set that the window has no control for (absent: none). */
  tune?: PackTune;
}

/** One standalone map of the pack: its map, its theme, and the campaign place it was made from (if any). */
export interface PackMap {
  levelId: string;
  theme: string;
  /** The campaign place it reinterprets ("St. Norovawick Hospital"), or ''. */
  place: string;
  code: string;
}

/** How one map of the pack was checked. */
export interface PackMapCheck {
  levelId: string;
  mode: MapType;
  ok: boolean;
  problems: string[];
}

export interface PackValidation {
  ok: boolean;
  /** When it was checked (ms since 1970; 0 in tests). */
  at: number;
  /** One plain sentence: "5 campaign maps, 3 horde maps, 4 arena maps, all checked and finishable." */
  summary: string;
  maps: PackMapCheck[];
  /** Problems of the pack as a whole (a menu with no map, a missing music file…), plain sentences. */
  problems: string[];
  /** Maps that could not be made well and were left out, in plain words. */
  leftOut: string[];
}

export interface GamePack {
  /** 'pck_…' */
  id: string;
  version: 1;
  title: string;
  description: string;
  cover: string | null;
  seed: string;
  createdAt: number;
  theme: { mode: PackThemeMode; primary: string; secondary: string | null };
  campaign: {
    campaignId: string;
    /** The campaign generator's plan record (Project.campaignPlans). */
    planId: string;
    episodes: string[];
    /** Its maps in play order. */
    levels: string[];
    story: boolean;
    layout: PackLayout;
    /** CKGEN: absent: normal. */
    checkpoints?: CheckpointDensity;
    difficulty: Difficulty;
    coop: boolean;
  } | null;
  horde: PackMap[];
  deathmatch: PackMap[];
  team: PackMap[];
  /** Music per map (asset ids; null: none). */
  music: Record<string, string | null>;
  /** The project assets the pack uses (music, cover). */
  assets: string[];
  /** The title-screen modes the pack turned on. */
  modes: Record<MapType, boolean>;
  export: { choice: PackExportChoice; presets: string[] };
  validation: PackValidation;
  /** What it was made from (to make it again or change it). */
  options: PackOptions;
}
