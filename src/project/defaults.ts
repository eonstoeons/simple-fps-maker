import { makeId } from './ids';
import { typesForNew } from './mapTypes';
import { defaultExportSettings } from './exporting';
import { defaultRules } from './rules';
import { emptyLevelStory, emptyStory } from './story';
import { defaultTouchSettings } from './touch';
import {
  DEFAULT_CEILING_HEIGHT,
  DEFAULT_FLOOR_HEIGHT,
  PROJECT_FORMAT,
  PROJECT_VERSION,
  type Cell,
  type Environment,
  type Floor,
  type GameSettings,
  type Level,
  type Project,
} from './types';

/** Built-in texture ids used when nothing else is chosen. */
export const DEFAULT_TEXTURES = {
  wall: 'wall_concrete',
  floor: 'floor_concrete',
  ceiling: 'ceil_panels',
  door: 'door_metal',
  step: 'trim_step',
} as const;

export const DEFAULT_LIGHT = 80;
export const DEFAULT_MAP_SIZE = 48;

export function emptyCell(): Cell {
  return {
    kind: 'empty',
    wall: DEFAULT_TEXTURES.wall,
    floor: DEFAULT_TEXTURES.floor,
    ceiling: DEFAULT_TEXTURES.ceiling,
    floorHeight: DEFAULT_FLOOR_HEIGHT,
    ceilingHeight: DEFAULT_CEILING_HEIGHT,
    light: DEFAULT_LIGHT,
    door: null,
  };
}

/** One shared frozen empty cell: cells are immutable, so sharing is safe. */
export const EMPTY_CELL: Cell = Object.freeze(emptyCell()) as Cell;

export function defaultEnvironment(): Environment {
  return {
    sky: 'night',
    fogColor: '#0c0e12',
    fogDensity: 30,
    ambientLight: 12,
    lightTint: '#ffffff',
    music: null,
    rain: false,
  };
}

/** Plain names for floors: Ground floor, Floor 2, … and Basement for floors below ground. */
export function defaultFloorName(elevation: number, index: number): string {
  if (elevation < 0) return index === 0 ? 'Basement' : `Basement ${index + 1}`;
  return elevation === 0 ? 'Ground floor' : `Floor ${index + 1}`;
}

export function createFloor(width: number, height: number, elevation = 0, name = 'Ground floor'): Floor {
  return {
    id: makeId('flr'),
    name,
    elevation,
    width,
    height,
    cells: new Array(width * height).fill(EMPTY_CELL),
    things: [],
  };
}

export function createLevel(name: string, width = DEFAULT_MAP_SIZE, height = DEFAULT_MAP_SIZE): Level {
  return {
    id: makeId('lvl'),
    name,
    width,
    height,
    floors: [createFloor(width, height)],
    environment: defaultEnvironment(),
    story: emptyLevelStory(),
    // A new map is for the campaign and co-op (spec 1 §4.1); the Maps panel's sections make other kinds.
    modes: typesForNew('map'),
  };
}

/** Game settings for a new project (also what the game uses when it is given none). */
export function defaultSettings(title: string, startLevelId: string): GameSettings {
  return {
    title,
    startLevelId,
    allowJump: true,
    ...defaultRules(),
    touch: defaultTouchSettings(),
    export: defaultExportSettings(title),
    // CKRT: new games come back from dying with enough to go on (older projects: off until switched on).
    preventResourceSoftlocks: true,
  };
}

export function createProject(name: string, firstLevel?: Level): Project {
  const level = firstLevel ?? createLevel('Map 1');
  const now = Date.now();
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    id: makeId('prj'),
    name,
    createdAt: now,
    updatedAt: now,
    // New projects have multiplayer on (older ones keep what they had: normalizeMultiplayer).
    settings: (() => {
      const s = defaultSettings(name, level.id);
      return { ...s, multiplayer: { ...s.multiplayer, enabled: true } };
    })(),
    levels: [level],
    assets: [],
    story: emptyStory(),
    episodes: [],
    campaigns: [],
  };
}
