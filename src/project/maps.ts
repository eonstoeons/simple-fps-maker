/**
 * Operations on whole maps and their stack of floors.
 *
 * ops.ts edits the cells of one floor; this file adds, removes, reorders and
 * resizes floors, and handles the things that belong to a map as a whole,
 * such as its single player start. Like ops.ts, every function is pure and
 * returns the same object when nothing changed.
 */
import { createFloor } from './defaults';
import { makeId, renameIds } from './ids';
import { contentBounds, inBounds, normAngle, playerStart, resizeFloor } from './ops';
import { FLOOR_SPACING, MAX_ELEVATION, MAX_FLOORS, MAX_TOTAL_CELLS, MIN_ELEVATION, type CellPos, type Floor, type Level, type Rect, type Thing } from './types';

export function floorIndex(level: Level, floorId: string): number {
  return level.floors.findIndex((f) => f.id === floorId);
}

export function getFloor(level: Level, floorId: string): Floor | null {
  return level.floors.find((f) => f.id === floorId) ?? null;
}

/** Put an edited floor (matched by id) back into its map. */
export function replaceFloor(level: Level, floor: Floor): Level {
  const i = floorIndex(level, floor.id);
  if (i < 0 || level.floors[i] === floor) return level;
  const floors = level.floors.slice();
  floors[i] = floor;
  return { ...level, floors };
}

/** Apply a floor operation (from ops.ts) to one floor of a map. */
export function editFloor(level: Level, floorId: string, fn: (f: Floor) => Floor): Level {
  const f = getFloor(level, floorId);
  return f ? replaceFloor(level, fn(f)) : level;
}

/** How many floors a map of this size may have (the memory safeguard). */
export function maxFloorsFor(width: number, height: number): number {
  return Math.max(1, Math.min(MAX_FLOORS, Math.floor(MAX_TOTAL_CELLS / (width * height))));
}

/** Why another floor cannot be added, or null if it can. */
export function cannotAddFloor(level: Level): string | null {
  if (level.floors.length >= MAX_FLOORS) return `A map can have at most ${MAX_FLOORS} floors.`;
  const max = maxFloorsFor(level.width, level.height);
  if (level.floors.length >= max) return `A ${level.width} × ${level.height} map can have at most ${max} floors. Make the map smaller to add more.`;
  return null;
}

function uniqueName(level: Level, base: string): string {
  const names = new Set(level.floors.map((f) => f.name));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} (${i})`)) return `${base} (${i})`;
}

/** The name a new floor gets: Floor 2, Floor 3 … going up, Basement, Basement 2 … going down. */
export function nextFloorName(level: Level, where: 'top' | 'bottom'): string {
  if (where === 'top') {
    const n = level.floors.filter((f) => f.elevation >= 0).length;
    return uniqueName(level, n === 0 ? 'Ground floor' : `Floor ${n + 1}`);
  }
  const n = level.floors.filter((f) => f.elevation < 0).length;
  return uniqueName(level, n === 0 ? 'Basement' : `Basement ${n + 1}`);
}

/** Add an empty floor on top of the stack or under it. Returns the same map if it is full. */
export function addFloor(level: Level, where: 'top' | 'bottom', name?: string): { level: Level; floor: Floor | null } {
  if (cannotAddFloor(level)) return { level, floor: null };
  const edge = where === 'top' ? level.floors[level.floors.length - 1] : level.floors[0];
  const elevation = edge.elevation + (where === 'top' ? FLOOR_SPACING : -FLOOR_SPACING);
  if (elevation > MAX_ELEVATION || elevation < MIN_ELEVATION) return { level, floor: null };
  const floor = createFloor(level.width, level.height, elevation, name ?? nextFloorName(level, where));
  const floors = where === 'top' ? [...level.floors, floor] : [floor, ...level.floors];
  return { level: { ...level, floors }, floor };
}

/**
 * Copy a floor to the top of the stack. The copy gets new ids; the player
 * start is not copied, because a map has only one.
 */
export function duplicateFloor(level: Level, floorId: string): { level: Level; floor: Floor | null } {
  const src = getFloor(level, floorId);
  if (!src || cannotAddFloor(level)) return { level, floor: null };
  const top = level.floors[level.floors.length - 1];
  const elevation = top.elevation + FLOOR_SPACING;
  if (elevation > MAX_ELEVATION) return { level, floor: null };
  const floor: Floor = {
    ...src,
    id: makeId('flr'),
    name: uniqueName(level, `${src.name} copy`),
    elevation,
    things: src.things.filter((t) => t.type !== 'player_start').map((t) => ({ ...t, id: makeId('thg') })),
  };
  return { level: { ...level, floors: [...level.floors, floor] }, floor };
}

/** Remove a floor. The last remaining floor cannot be removed. */
export function removeFloor(level: Level, floorId: string): Level {
  if (level.floors.length <= 1) return level;
  const floors = level.floors.filter((f) => f.id !== floorId);
  return floors.length === level.floors.length ? level : { ...level, floors };
}

export function renameFloor(level: Level, floorId: string, name: string): Level {
  const f = getFloor(level, floorId);
  const clean = name.trim();
  if (!f || !clean || f.name === clean) return level;
  return replaceFloor(level, { ...f, name: clean });
}

/**
 * Move a floor one place up (+1) or down (-1) in the stack. The two floors
 * swap heights too, so the stack stays in order from bottom to top.
 */
export function moveFloor(level: Level, floorId: string, dir: 1 | -1): Level {
  const i = floorIndex(level, floorId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= level.floors.length) return level;
  const floors = level.floors.slice();
  const a = floors[i];
  const b = floors[j];
  floors[i] = { ...b, elevation: a.elevation };
  floors[j] = { ...a, elevation: b.elevation };
  return { ...level, floors };
}

/** Lowest and highest height a floor may be set to without passing its neighbours. */
export function elevationRange(level: Level, floorId: string): { min: number; max: number } {
  const i = floorIndex(level, floorId);
  const below = level.floors[i - 1];
  const above = level.floors[i + 1];
  return {
    min: below ? below.elevation + 1 : MIN_ELEVATION,
    max: above ? above.elevation - 1 : MAX_ELEVATION,
  };
}

/** Raise or lower a whole floor (everything on it moves with it). */
export function setFloorElevation(level: Level, floorId: string, elevation: number): Level {
  const f = getFloor(level, floorId);
  if (!f) return level;
  const { min, max } = elevationRange(level, floorId);
  const e = Math.max(min, Math.min(max, Math.round(elevation)));
  return e === f.elevation ? level : replaceFloor(level, { ...f, elevation: e });
}

/** Resize every floor of a map together. */
export function resizeMap(level: Level, width: number, height: number, offsetX = 0, offsetY = 0): Level {
  if (width === level.width && height === level.height && !offsetX && !offsetY) return level;
  return {
    ...level,
    width,
    height,
    floors: level.floors.map((f) => resizeFloor(f, width, height, offsetX, offsetY)),
  };
}

/** Copy of a map with new ids, for "Duplicate map". */
export function duplicateMap(level: Level, name: string): Level {
  // The floors and objects get new ids; the copy's teleporters, links and story point at them.
  const remap = new Map<string, string>();
  for (const f of level.floors) {
    remap.set(f.id, makeId('flr'));
    for (const t of f.things) remap.set(t.id, makeId('thg'));
  }
  const things = renameIds(
    level.floors.map((f) => f.things),
    remap,
  );
  return {
    ...level,
    id: makeId('lvl'),
    name,
    floors: level.floors.map((f, i) => ({ ...f, id: remap.get(f.id)!, things: things[i] })),
    environment: { ...level.environment },
    story: renameIds(level.story, remap),
  };
}

/** Bounding box of everything built on any floor, or null for an empty map. */
export function mapContentBounds(level: Level): Rect | null {
  let r: Rect | null = null;
  for (const f of level.floors) {
    const b = contentBounds(f);
    if (!b) continue;
    if (!r) r = b;
    else {
      const x0 = Math.min(r.x, b.x);
      const y0 = Math.min(r.y, b.y);
      const x1 = Math.max(r.x + r.w, b.x + b.w);
      const y1 = Math.max(r.y + r.h, b.y + b.h);
      r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
  }
  return r;
}

/** The map's player start and the floor it stands on (the lowest one if there are several). */
export function findPlayerStart(level: Level): { floor: Floor; thing: Thing } | null {
  for (const floor of level.floors) {
    const thing = playerStart(floor);
    if (thing) return { floor, thing };
  }
  return null;
}

/** All player starts in the map (there should be exactly one). */
export function allPlayerStarts(level: Level): { floor: Floor; thing: Thing }[] {
  const out: { floor: Floor; thing: Thing }[] = [];
  for (const floor of level.floors) for (const thing of floor.things) if (thing.type === 'player_start') out.push({ floor, thing });
  return out;
}

/** Place the map's single player start on a floor, removing it from wherever it was. */
export function setMapPlayerStart(level: Level, floorId: string, pos: CellPos, angle?: number): Level {
  const target = getFloor(level, floorId);
  if (!target || !inBounds(target, pos.x, pos.y)) return level;
  const old = findPlayerStart(level)?.thing;
  const thing: Thing = {
    id: old?.id ?? makeId('thg'),
    type: 'player_start',
    x: pos.x + 0.5,
    y: pos.y + 0.5,
    angle: normAngle(angle ?? old?.angle ?? 0),
    props: old?.props ?? {},
  };
  const floors = level.floors.map((f) => {
    const rest = f.things.filter((t) => t.type !== 'player_start');
    if (f.id === floorId) return { ...f, things: [...rest, thing] };
    return rest.length === f.things.length ? f : { ...f, things: rest };
  });
  return { ...level, floors };
}

/** Which floor holds a thing. */
export function floorOfThing(level: Level, thingId: string): Floor | null {
  return level.floors.find((f) => f.things.some((t) => t.id === thingId)) ?? null;
}

/** Total cells over all floors (for the memory safeguard and the info panel). */
export function totalCells(level: Level): number {
  return level.width * level.height * level.floors.length;
}
