/**
 * Starter templates offered when making a new project or map. They are
 * built with the same operations the editor tools use.
 */
import { DEFAULT_TEXTURES, createLevel, createProject } from './defaults';
import {
  createCorridor,
  createRoom,
  createStairs,
  paintCells,
  placeDoor,
  setPlayerStart,
} from './ops';
import type { Level, Project } from './types';

export type TemplateId = 'starter-room' | 'two-rooms' | 'empty';

export interface TemplateInfo {
  id: TemplateId;
  name: string;
  description: string;
}

export const TEMPLATES: readonly TemplateInfo[] = [
  {
    id: 'starter-room',
    name: 'Starter Room',
    description: 'One room with a player start. A clean place to begin.',
  },
  {
    id: 'two-rooms',
    name: 'Two Rooms',
    description: 'Two rooms joined by a corridor, stairs and a door. Shows how the pieces fit together.',
  },
  {
    id: 'empty',
    name: 'Empty Map',
    description: 'A blank grid. Draw everything yourself.',
  },
];

const T = DEFAULT_TEXTURES;

export function buildTemplateLevel(id: TemplateId, name = 'Map 1'): Level {
  let level = createLevel(name, 48, 48);
  if (id === 'empty') return level;

  if (id === 'starter-room') {
    level = createRoom(level, { x: 17, y: 18, w: 14, h: 11 }, { wall: T.wall, floor: T.floor, ceiling: T.ceiling });
    return setPlayerStart(level, { x: 19, y: 23 }, 0);
  }

  // two-rooms
  level = createRoom(level, { x: 6, y: 16, w: 12, h: 11 }, { wall: T.wall, floor: T.floor, ceiling: T.ceiling });
  level = createRoom(
    level,
    { x: 28, y: 13, w: 14, h: 17 },
    { wall: 'wall_hospital', floor: 'floor_tile', ceiling: T.ceiling, floorHeight: 4, ceilingHeight: 16 },
  );
  // Pillars in the big room.
  level = paintCells(
    level,
    [
      { x: 32, y: 17 },
      { x: 33, y: 17 },
      { x: 32, y: 18 },
      { x: 33, y: 18 },
      { x: 37, y: 24 },
      { x: 38, y: 24 },
      { x: 37, y: 25 },
      { x: 38, y: 25 },
    ],
    { mode: 'wall', texture: 'wall_metal' },
  );
  level = createCorridor(level, { x: 16, y: 21 }, { x: 23, y: 21 }, {
    width: 1,
    bend: 'horizontal-first',
    wall: T.wall,
    floor: T.floor,
    ceiling: T.ceiling,
  });
  level = createStairs(level, { x: 24, y: 21 }, { x: 27, y: 21 }, {
    width: 1,
    stepHeight: 1,
    direction: 'up',
    floor: T.floor,
    ceiling: T.ceiling,
    wall: T.wall,
    step: T.step,
  });
  level = placeDoor(level, { x: 28, y: 21 }, { texture: T.door, key: null });
  return setPlayerStart(level, { x: 9, y: 21 }, 0);
}

export function createProjectFromTemplate(name: string, template: TemplateId): Project {
  return createProject(name, buildTemplateLevel(template));
}
