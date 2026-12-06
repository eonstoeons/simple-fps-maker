/**
 * Starter templates offered when making a new project or map. They are
 * built with the same operations the editor tools use.
 */
import { SKIES } from './skies';
import { DEFAULT_TEXTURES, createLevel, createProject } from './defaults';
import { addFloor, replaceFloor, setMapPlayerStart } from './maps';
import { createCorridor, createRoom, createStairs, paintCells, placeDoor, updateCells } from './ops';
import { OPEN, SKY, type CellPos, type Floor, type Level, type Project } from './types';
import { GENRES, buildGenreLevel, genreSettings, isGenre, type GenreId } from './genres';

export type TemplateId = 'starter-room' | 'two-rooms' | 'courtyard-house' | 'empty' | GenreId;

export interface TemplateInfo {
  id: TemplateId;
  name: string;
  description: string;
  /** 'start': a place to begin building; 'game': a small game, ready to play, in a style. */
  group: 'start' | 'game';
}

export const TEMPLATES: readonly TemplateInfo[] = [
  {
    id: 'starter-room',
    name: 'Starter Room',
    description: 'One room with a player start. A clean place to begin.',
    group: 'start',
  },
  {
    id: 'two-rooms',
    name: 'Two Rooms',
    description: 'Two rooms joined by a corridor, stairs and a door. Shows how the pieces fit together.',
    group: 'start',
  },
  {
    id: 'courtyard-house',
    name: 'Courtyard House',
    description: 'Two floors joined by stairs, a balcony over an open-air courtyard, and rain.',
    group: 'start',
  },
  {
    id: 'empty',
    name: 'Empty Map',
    description: 'A blank grid. Draw everything yourself.',
    group: 'start',
  },
  ...GENRES.map((g) => ({ ...g, group: 'game' as const })),
];

const T = DEFAULT_TEXTURES;

/** Apply floor operations to floor number f of a map. */
function on(level: Level, f: number, fn: (floor: Floor) => Floor): Level {
  return replaceFloor(level, fn(level.floors[f]));
}

const line = (x0: number, y0: number, x1: number, y1: number): CellPos[] => {
  const out: CellPos[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};

const idx = (floor: Floor, pts: CellPos[]) => pts.map((p) => p.y * floor.width + p.x);

export function buildTemplateLevel(id: TemplateId, name = 'Map 1'): Level {
  if (isGenre(id)) return buildGenreLevel(id, name);
  let level = createLevel(name, 48, 48);
  if (id === 'empty') return level;
  const ground = level.floors[0].id;

  if (id === 'starter-room') {
    level = on(level, 0, (f) => createRoom(f, { x: 17, y: 18, w: 14, h: 11 }, { wall: T.wall, floor: T.floor, ceiling: T.ceiling }));
    return setMapPlayerStart(level, ground, { x: 19, y: 23 }, 0);
  }

  if (id === 'courtyard-house') return courtyardHouse(level);

  // two-rooms
  level = on(level, 0, (f) => {
    f = createRoom(f, { x: 6, y: 16, w: 12, h: 11 }, { wall: T.wall, floor: T.floor, ceiling: T.ceiling });
    f = createRoom(f, { x: 28, y: 13, w: 14, h: 17 }, { wall: 'wall_hospital', floor: 'floor_tile', ceiling: T.ceiling, floorHeight: 4, ceilingHeight: 16 });
    // Pillars in the big room.
    f = paintCells(f, [...line(32, 17, 33, 18), ...line(37, 24, 38, 25)], { mode: 'wall', texture: 'wall_metal' });
    f = createCorridor(
      f,
      { x: 16, y: 21 },
      { x: 23, y: 21 },
      {
        width: 1,
        bend: 'horizontal-first',
        wall: T.wall,
        floor: T.floor,
        ceiling: T.ceiling,
      },
    );
    f = createStairs(
      f,
      { x: 24, y: 21 },
      { x: 27, y: 21 },
      {
        width: 1,
        stepHeight: 1,
        direction: 'up',
        floor: T.floor,
        ceiling: T.ceiling,
        wall: T.wall,
        step: T.step,
      },
    );
    return placeDoor(f, { x: 28, y: 21 }, { texture: T.door, key: null });
  });
  return setMapPlayerStart(level, ground, { x: 9, y: 21 }, 0);
}

/**
 * Two storeys: a hall with stairs up to a second floor, and a brick courtyard
 * open to the rainy sky, with a covered colonnade under a balcony.
 */
function courtyardHouse(level: Level): Level {
  level = { ...level, environment: { ...level.environment, rain: true, sky: 'cloudy', fogColor: SKIES.cloudy.fog } };
  level = addFloor(level, 'top', 'Floor 2').level;
  const ground = level.floors[0].id;
  const brick = 'wall_brick';
  const pillars = [10, 13, 16, 22, 25, 28].map((y) => ({ x: 27, y }));

  level = on(level, 0, (f) => {
    f = createRoom(f, { x: 6, y: 10, w: 16, h: 20 }, { wall: T.wall, floor: T.floor, ceiling: T.ceiling });
    f = createRoom(f, { x: 24, y: 8, w: 16, h: 24 }, { wall: brick, floor: 'floor_damaged', ceiling: SKY });
    f = paintCells(f, pillars, { mode: 'wall', texture: brick });
    f = createCorridor(
      f,
      { x: 20, y: 19 },
      { x: 24, y: 19 },
      {
        width: 1,
        bend: 'horizontal-first',
        wall: T.wall,
        floor: T.floor,
        ceiling: T.ceiling,
      },
    );
    f = placeDoor(f, { x: 22, y: 19 }, { texture: T.door, key: null });
    // Stairs along the south wall, climbing exactly to Floor 2 (10 steps up).
    return createStairs(
      f,
      { x: 9, y: 28 },
      { x: 13, y: 28 },
      {
        width: 1,
        stepHeight: 2,
        direction: 'up',
        floor: T.floor,
        ceiling: T.ceiling,
        wall: T.wall,
        step: T.step,
        targetHeight: 10,
      },
    );
  });

  level = on(level, 1, (f) => {
    f = createRoom(f, { x: 6, y: 10, w: 16, h: 20 }, { wall: 'wall_hospital', floor: 'floor_tile', ceiling: 'ceil_concrete' });
    // The stairwell: walls round it and an opening above the stairs.
    f = paintCells(f, [...line(8, 27, 12, 27), { x: 8, y: 28 }], { mode: 'wall', texture: 'wall_hospital' });
    f = updateCells(f, idx(f, line(9, 28, 12, 28)), (c) => ({ ...c, floor: OPEN }));
    // The courtyard walls rise through this floor too.
    f = paintCells(f, [...line(24, 8, 39, 8), ...line(24, 31, 39, 31), ...line(24, 9, 24, 30), ...line(39, 9, 39, 30)], {
      mode: 'wall',
      texture: brick,
    });
    f = createCorridor(
      f,
      { x: 20, y: 19 },
      { x: 24, y: 19 },
      {
        width: 1,
        bend: 'horizontal-first',
        wall: 'wall_hospital',
        floor: 'floor_tile',
        ceiling: 'ceil_concrete',
      },
    );
    f = placeDoor(f, { x: 22, y: 19 }, { texture: 'door_hospital', key: null });
    // Balcony along the courtyard's west side, open to the sky, on brick pillars.
    f = paintCells(f, line(25, 9, 26, 30), { mode: 'floor', texture: 'floor_metal', ceiling: SKY });
    f = paintCells(f, line(25, 9, 26, 30), { mode: 'ceiling', texture: SKY });
    return paintCells(f, pillars, { mode: 'wall', texture: brick });
  });

  return setMapPlayerStart(level, ground, { x: 10, y: 15 }, 0);
}

export function createProjectFromTemplate(name: string, template: TemplateId): Project {
  const project = createProject(name, buildTemplateLevel(template));
  // A genre template's game settings fit its style (its flashlight and the player's hands).
  return isGenre(template) ? { ...project, settings: genreSettings(template, project.settings) } : project;
}
