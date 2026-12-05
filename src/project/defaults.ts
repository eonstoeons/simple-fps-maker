import { makeId } from './ids';
import {
  DEFAULT_CEILING_HEIGHT,
  DEFAULT_FLOOR_HEIGHT,
  PROJECT_FORMAT,
  PROJECT_VERSION,
  type Cell,
  type Environment,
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
    sky: 'sky_night',
    fogColor: '#0c0e12',
    fogDensity: 30,
    ambientLight: 12,
    lightTint: '#ffffff',
    music: null,
  };
}

export function createLevel(name: string, width = DEFAULT_MAP_SIZE, height = DEFAULT_MAP_SIZE): Level {
  return {
    id: makeId('lvl'),
    name,
    width,
    height,
    cells: new Array(width * height).fill(EMPTY_CELL),
    things: [],
    environment: defaultEnvironment(),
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
    settings: { title: name, startLevelId: level.id },
    levels: [level],
    assets: [],
  };
}
