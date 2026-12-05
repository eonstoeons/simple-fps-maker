/**
 * Level editing operations.
 *
 * Every function here is pure: it takes a Level and returns a new Level
 * (or the same object when nothing changed). Cells are never mutated, so old
 * levels stay valid for undo. The editor's tools, the starter templates, the
 * automation API (window.sfm) and the tests all build levels through these
 * functions, so behaviour is identical whichever of them is driving.
 */
import { DEFAULT_LIGHT, DEFAULT_TEXTURES, EMPTY_CELL } from './defaults';
import { makeId } from './ids';
import {
  DEFAULT_CEILING_HEIGHT,
  DEFAULT_FLOOR_HEIGHT,
  HEIGHT_STEPS_PER_WALL,
  MAX_HEIGHT,
  MIN_HEIGHT,
  PLAYER_HEIGHT,
  type Cell,
  type CellPos,
  type KeyColor,
  type Level,
  type Rect,
  type Thing,
} from './types';

// ---------------------------------------------------------------- basics

export function inBounds(level: Level, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < level.width && y < level.height;
}

export function cellIndex(level: Level, x: number, y: number): number {
  return y * level.width + x;
}

export function cellAt(level: Level, x: number, y: number): Cell | null {
  return inBounds(level, x, y) ? level.cells[y * level.width + x] : null;
}

export function isOpen(cell: Cell | null | undefined): boolean {
  return !!cell && cell.kind === 'floor';
}

export function clampHeight(h: number): number {
  return Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round(h)));
}

export function cellsEqual(a: Cell, b: Cell): boolean {
  if (a === b) return true;
  return (
    a.kind === b.kind &&
    a.wall === b.wall &&
    a.floor === b.floor &&
    a.ceiling === b.ceiling &&
    a.floorHeight === b.floorHeight &&
    a.ceilingHeight === b.ceilingHeight &&
    a.light === b.light &&
    (a.door === b.door ||
      (!!a.door && !!b.door && a.door.key === b.door.key && a.door.texture === b.door.texture))
  );
}

export function normRect(a: CellPos, b: CellPos): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.abs(a.x - b.x) + 1, h: Math.abs(a.y - b.y) + 1 };
}

/** Square brush footprint of `size` cells, centred on pos. */
export function brushFootprint(pos: CellPos, size: number): CellPos[] {
  const s = Math.max(1, Math.round(size));
  const start = -Math.floor((s - 1) / 2);
  const out: CellPos[] = [];
  for (let dy = 0; dy < s; dy++)
    for (let dx = 0; dx < s; dx++) out.push({ x: pos.x + start + dx, y: pos.y + start + dy });
  return out;
}

/** Cells on a straight line from a to b (Bresenham), both ends included. */
export function lineCells(a: CellPos, b: CellPos): CellPos[] {
  const out: CellPos[] = [];
  let x = a.x;
  let y = a.y;
  const dx = Math.abs(b.x - a.x);
  const dy = -Math.abs(b.y - a.y);
  const sx = a.x < b.x ? 1 : -1;
  const sy = a.y < b.y ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    out.push({ x, y });
    if (x === b.x && y === b.y) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
  return out;
}

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
const N8 = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/** Copy-on-write cell editing for one level. */
class CellWriter {
  private cells: Cell[] | null = null;
  constructor(private readonly level: Level) {}

  get(x: number, y: number): Cell | null {
    if (!inBounds(this.level, x, y)) return null;
    return (this.cells ?? this.level.cells)[y * this.level.width + x];
  }

  set(x: number, y: number, cell: Cell): void {
    if (!inBounds(this.level, x, y)) return;
    const i = y * this.level.width + x;
    const cur = (this.cells ?? this.level.cells)[i];
    if (cellsEqual(cur, cell)) return;
    if (!this.cells) this.cells = this.level.cells.slice();
    this.cells[i] = cell;
  }

  /** Surround the given cells with walls wherever their neighbours are empty. */
  wallIn(points: Iterable<CellPos>, wall: string): void {
    for (const p of points)
      for (const [dx, dy] of N8) {
        const n = this.get(p.x + dx, p.y + dy);
        if (n && n.kind === 'empty') this.set(p.x + dx, p.y + dy, { ...EMPTY_CELL, kind: 'wall', wall });
      }
  }

  /** Heights of the first open neighbour, used so new floor continues the room it touches. */
  neighbourHeights(x: number, y: number): { floorHeight: number; ceilingHeight: number } | null {
    for (const [dx, dy] of N4) {
      const n = this.get(x + dx, y + dy);
      if (n && n.kind === 'floor' && !n.door) return { floorHeight: n.floorHeight, ceilingHeight: n.ceilingHeight };
    }
    return null;
  }

  result(): Level {
    return this.cells ? { ...this.level, cells: this.cells } : this.level;
  }
}

// ---------------------------------------------------------------- painting

export type Paint =
  | { mode: 'wall'; texture: string }
  /** `ceiling` is only used for cells that become open because of this paint. */
  | { mode: 'floor'; texture: string; ceiling: string }
  | { mode: 'ceiling'; texture: string }
  | { mode: 'erase' };

function paintOne(w: CellWriter, x: number, y: number, paint: Paint): void {
  const cell = w.get(x, y);
  if (!cell) return;
  switch (paint.mode) {
    case 'wall':
      w.set(x, y, { ...cell, kind: 'wall', wall: paint.texture, door: null });
      return;
    case 'floor': {
      if (cell.kind === 'floor') {
        w.set(x, y, { ...cell, floor: paint.texture });
        return;
      }
      const h = w.neighbourHeights(x, y);
      w.set(x, y, {
        ...cell,
        kind: 'floor',
        floor: paint.texture,
        ceiling: paint.ceiling,
        floorHeight: h ? h.floorHeight : DEFAULT_FLOOR_HEIGHT,
        ceilingHeight: h ? h.ceilingHeight : DEFAULT_CEILING_HEIGHT,
        door: null,
      });
      return;
    }
    case 'ceiling':
      if (cell.kind === 'floor') w.set(x, y, { ...cell, ceiling: paint.texture });
      return;
    case 'erase':
      w.set(x, y, EMPTY_CELL);
      return;
  }
}

/** Paint a set of cells (walls, floors, ceilings or erase). Out-of-map cells are ignored. */
export function paintCells(level: Level, points: Iterable<CellPos>, paint: Paint): Level {
  const w = new CellWriter(level);
  for (const p of points) paintOne(w, p.x, p.y, paint);
  let out = w.result();
  if (paint.mode === 'wall' || paint.mode === 'erase') out = dropThingsInSolid(out);
  return out;
}

/** Things (other than the player start) cannot live inside walls; remove them. */
function dropThingsInSolid(level: Level): Level {
  const keep = level.things.filter((t) => {
    if (t.type === 'player_start') return true;
    return isOpen(cellAt(level, Math.floor(t.x), Math.floor(t.y)));
  });
  return keep.length === level.things.length ? level : { ...level, things: keep };
}

// ---------------------------------------------------------------- rooms, corridors, stairs

export interface RoomOptions {
  wall: string;
  floor: string;
  ceiling: string;
  floorHeight?: number;
  ceilingHeight?: number;
  light?: number;
}

/** Rooms need at least this many cells across, walls included. */
export const MIN_ROOM_SIZE = 3;

function openCell(base: Cell, o: RoomOptions, floorHeight: number, ceilingHeight: number): Cell {
  return {
    ...base,
    kind: 'floor',
    wall: o.wall,
    floor: o.floor,
    ceiling: o.ceiling,
    floorHeight,
    ceilingHeight,
    light: o.light ?? base.light ?? DEFAULT_LIGHT,
    door: null,
  };
}

/**
 * A rectangular room. `rect` includes the walls: its outer ring becomes wall
 * (only where the map was empty, so rooms that overlap or touch join up) and
 * the inside becomes floor. Rects smaller than 3 × 3 do nothing.
 */
export function createRoom(level: Level, rect: Rect, o: RoomOptions): Level {
  if (rect.w < MIN_ROOM_SIZE || rect.h < MIN_ROOM_SIZE) return level;
  const fh = clampHeight(o.floorHeight ?? DEFAULT_FLOOR_HEIGHT);
  const ch = Math.max(fh + PLAYER_HEIGHT, clampHeight(o.ceilingHeight ?? fh + HEIGHT_STEPS_PER_WALL));
  const w = new CellWriter(level);
  for (let y = rect.y; y < rect.y + rect.h; y++)
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const cell = w.get(x, y);
      if (!cell) continue;
      const border = x === rect.x || y === rect.y || x === rect.x + rect.w - 1 || y === rect.y + rect.h - 1;
      if (border) {
        if (cell.kind === 'empty') w.set(x, y, { ...EMPTY_CELL, kind: 'wall', wall: o.wall });
      } else {
        w.set(x, y, openCell(cell, o, fh, ch));
      }
    }
  return w.result();
}

export interface CorridorOptions extends RoomOptions {
  /** Corridor width in cells (1 to 4). */
  width: number;
  /** Which way an L-shaped corridor goes first. */
  bend: 'horizontal-first' | 'vertical-first';
}

/** Centre-line cells of an L-shaped path from a to b. */
export function corridorPath(a: CellPos, b: CellPos, bend: CorridorOptions['bend']): CellPos[] {
  const corner = bend === 'horizontal-first' ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
  const first = lineCells(a, corner);
  const second = lineCells(corner, b);
  return [...first, ...second.slice(1)];
}

/**
 * A corridor from a to b. It cuts straight through any walls in its way, so
 * dragging from one room into another connects them. Open cells it passes
 * through are left as they are; new floor continues the height of the room
 * it starts in.
 */
export function createCorridor(level: Level, a: CellPos, b: CellPos, o: CorridorOptions): Level {
  const width = Math.max(1, Math.min(4, Math.round(o.width)));
  const path = corridorPath(a, b, o.bend);
  const carved = new Map<number, CellPos>();
  for (const p of path)
    for (const q of brushFootprint(p, width)) if (inBounds(level, q.x, q.y)) carved.set(cellIndex(level, q.x, q.y), q);

  const startCell = cellAt(level, a.x, a.y);
  const endCell = cellAt(level, b.x, b.y);
  const ref = isOpen(startCell) ? startCell : isOpen(endCell) ? endCell : null;
  const fh = clampHeight(o.floorHeight ?? ref?.floorHeight ?? DEFAULT_FLOOR_HEIGHT);
  const ch = Math.max(fh + PLAYER_HEIGHT, clampHeight(o.ceilingHeight ?? fh + HEIGHT_STEPS_PER_WALL));

  const w = new CellWriter(level);
  for (const p of carved.values()) {
    const cell = w.get(p.x, p.y)!;
    if (cell.kind === 'floor') continue;
    w.set(p.x, p.y, openCell(cell, o, fh, ch));
  }
  w.wallIn(carved.values(), o.wall);
  return w.result();
}

export interface StairsOptions {
  width: number;
  /** Height steps per stair (1 or 2; the player can climb up to 2). */
  stepHeight: number;
  direction: 'up' | 'down';
  floor: string;
  ceiling: string;
  /** Texture for walls built beside the stairs. */
  wall: string;
  /** Texture for the stair risers. */
  step: string;
  light?: number;
}

export interface StairsPlan {
  cells: { x: number; y: number; floorHeight: number; ceilingHeight: number; stepIndex: number }[];
  steps: number;
  startHeight: number;
  endHeight: number;
  axis: 'x' | 'y';
  sign: 1 | -1;
}

/**
 * Work out a straight staircase from a towards b. It runs along whichever
 * axis the drag is longer on, one stair per cell. It starts from the floor
 * height of the cell just before a (or a itself), so stairs continue from
 * the room they are drawn out of.
 */
export function planStairs(level: Level, a: CellPos, b: CellPos, o: StairsOptions): StairsPlan {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const axis: 'x' | 'y' = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
  const delta = axis === 'x' ? dx : dy;
  const sign: 1 | -1 = delta < 0 ? -1 : 1;
  const steps = Math.abs(delta) + 1;
  const width = Math.max(1, Math.min(4, Math.round(o.width)));
  const stepH = Math.max(1, Math.min(2, Math.round(o.stepHeight))) * (o.direction === 'down' ? -1 : 1);

  const behind = axis === 'x' ? cellAt(level, a.x - sign, a.y) : cellAt(level, a.x, a.y - sign);
  const self = cellAt(level, a.x, a.y);
  const ref = isOpen(behind) && !behind!.door ? behind : isOpen(self) ? self : null;
  const startHeight = ref ? ref.floorHeight : DEFAULT_FLOOR_HEIGHT;
  const baseCeiling = ref ? ref.ceilingHeight : startHeight + HEIGHT_STEPS_PER_WALL;

  const first = -Math.floor((width - 1) / 2);
  const cells: StairsPlan['cells'] = [];
  for (let i = 0; i < steps; i++) {
    const fh = clampHeight(startHeight + (i + 1) * stepH);
    for (let k = 0; k < width; k++) {
      const x = axis === 'x' ? a.x + i * sign : a.x + first + k;
      const y = axis === 'x' ? a.y + first + k : a.y + i * sign;
      if (!inBounds(level, x, y)) continue;
      const existing = cellAt(level, x, y)!;
      const keepCeil = existing.kind === 'floor' ? existing.ceilingHeight : -Infinity;
      const ch = clampHeight(Math.max(keepCeil, baseCeiling, fh + HEIGHT_STEPS_PER_WALL));
      cells.push({ x, y, floorHeight: fh, ceilingHeight: ch, stepIndex: i });
    }
  }
  return { cells, steps, startHeight, endHeight: clampHeight(startHeight + steps * stepH), axis, sign };
}

/** Build real stairs: each stair is a cell with its own floor height. */
export function createStairs(level: Level, a: CellPos, b: CellPos, o: StairsOptions): Level {
  const plan = planStairs(level, a, b, o);
  const w = new CellWriter(level);
  for (const c of plan.cells) {
    const cell = w.get(c.x, c.y)!;
    w.set(c.x, c.y, {
      ...cell,
      kind: 'floor',
      wall: o.step,
      floor: o.floor,
      ceiling: cell.kind === 'floor' ? cell.ceiling : o.ceiling,
      floorHeight: c.floorHeight,
      ceilingHeight: c.ceilingHeight,
      light: o.light ?? cell.light,
      door: null,
    });
  }
  w.wallIn(plan.cells, o.wall);
  return w.result();
}

// ---------------------------------------------------------------- doors

export interface DoorOptions {
  texture: string;
  key: KeyColor | null;
}

/**
 * Put a door in a cell. Clicking a wall turns that piece of wall into a
 * doorway; the door takes its floor from the open space next to it and is at
 * most one standard wall tall.
 */
export function placeDoor(level: Level, pos: CellPos, o: DoorOptions): Level {
  const cell = cellAt(level, pos.x, pos.y);
  if (!cell) return level;
  let floorHeight = cell.floorHeight;
  let ceilingHeight = cell.ceilingHeight;
  let floor = cell.floor;
  let ceiling = cell.ceiling;
  if (cell.kind !== 'floor') {
    const open: Cell[] = [];
    for (const [dx, dy] of N4) {
      const n = cellAt(level, pos.x + dx, pos.y + dy);
      if (isOpen(n) && !n!.door) open.push(n!);
    }
    if (open.length) {
      floorHeight = Math.max(...open.map((c) => c.floorHeight));
      ceilingHeight = Math.min(...open.map((c) => c.ceilingHeight));
      floor = open[0].floor;
      ceiling = open[0].ceiling;
    } else {
      floorHeight = DEFAULT_FLOOR_HEIGHT;
      ceilingHeight = DEFAULT_CEILING_HEIGHT;
    }
  }
  ceilingHeight = Math.min(ceilingHeight, floorHeight + HEIGHT_STEPS_PER_WALL);
  ceilingHeight = Math.max(ceilingHeight, floorHeight + PLAYER_HEIGHT);
  const w = new CellWriter(level);
  w.set(pos.x, pos.y, {
    ...cell,
    kind: 'floor',
    floor,
    ceiling,
    floorHeight,
    ceilingHeight,
    door: { texture: o.texture, key: o.key },
  });
  return w.result();
}

export function removeDoor(level: Level, pos: CellPos): Level {
  const cell = cellAt(level, pos.x, pos.y);
  if (!cell || !cell.door) return level;
  const w = new CellWriter(level);
  w.set(pos.x, pos.y, { ...cell, door: null });
  return w.result();
}

/** Which way a door's passage runs, judged by where its walls are. */
export function doorAxis(level: Level, pos: CellPos): 'x' | 'y' | null {
  const solid = (x: number, y: number) => {
    const c = cellAt(level, x, y);
    return !c || c.kind !== 'floor';
  };
  const lr = solid(pos.x - 1, pos.y) && solid(pos.x + 1, pos.y);
  const ud = solid(pos.x, pos.y - 1) && solid(pos.x, pos.y + 1);
  if (lr && !ud) return 'y'; // walls left and right: walk through north-south
  if (ud && !lr) return 'x';
  return null;
}

// ---------------------------------------------------------------- fill and regions

/** 4-connected flood from start over cells that satisfy `match`. Returns cell indices. */
export function floodRegion(level: Level, start: CellPos, match: (c: Cell) => boolean): number[] {
  const first = cellAt(level, start.x, start.y);
  if (!first || !match(first)) return [];
  const seen = new Uint8Array(level.width * level.height);
  const out: number[] = [];
  const stack = [cellIndex(level, start.x, start.y)];
  seen[stack[0]] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    out.push(i);
    const x = i % level.width;
    const y = (i - x) / level.width;
    for (const [dx, dy] of N4) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(level, nx, ny)) continue;
      const ni = ny * level.width + nx;
      if (seen[ni]) continue;
      seen[ni] = 1;
      if (match(level.cells[ni])) stack.push(ni);
    }
  }
  return out.sort((p, q) => p - q);
}

export type FillLayer = 'floor' | 'wall' | 'ceiling';

/**
 * Paint-bucket fill.
 *  - floor:   on a floor, repaints the connected floor of the same texture;
 *             on empty space, turns the enclosed empty area into floor.
 *  - wall:    repaints the connected run of walls with the same texture.
 *  - ceiling: repaints the connected ceiling of the same texture.
 * Returns the level unchanged when the click is on the wrong kind of cell.
 */
export function fillArea(level: Level, pos: CellPos, layer: FillLayer, texture: string, newCeiling: string): Level {
  const c = cellAt(level, pos.x, pos.y);
  if (!c) return level;
  let region: number[] = [];
  let paint: Paint | null = null;
  if (layer === 'floor') {
    if (c.kind === 'floor') {
      region = floodRegion(level, pos, (n) => n.kind === 'floor' && n.floor === c.floor);
      paint = { mode: 'floor', texture, ceiling: newCeiling };
    } else if (c.kind === 'empty') {
      region = floodRegion(level, pos, (n) => n.kind === 'empty');
      paint = { mode: 'floor', texture, ceiling: newCeiling };
    }
  } else if (layer === 'wall') {
    if (c.kind === 'wall') {
      region = floodRegion(level, pos, (n) => n.kind === 'wall' && n.wall === c.wall);
      paint = { mode: 'wall', texture };
    }
  } else if (c.kind === 'floor') {
    region = floodRegion(level, pos, (n) => n.kind === 'floor' && n.ceiling === c.ceiling);
    paint = { mode: 'ceiling', texture };
  }
  if (!paint || !region.length) return level;
  return paintCells(level, indicesToPositions(level, region), paint);
}

/**
 * The walls of a room. From a floor cell: every wall touching the connected
 * open area (not crossing doors). From a wall cell: the connected run of
 * walls with the same texture.
 */
export function roomWalls(level: Level, pos: CellPos): number[] {
  const c = cellAt(level, pos.x, pos.y);
  if (!c) return [];
  if (c.kind === 'wall') return floodRegion(level, pos, (n) => n.kind === 'wall' && n.wall === c.wall);
  if (c.kind !== 'floor' || c.door) return [];
  const area = floodRegion(level, pos, (n) => n.kind === 'floor' && !n.door);
  const walls = new Set<number>();
  for (const i of area) {
    const x = i % level.width;
    const y = Math.floor(i / level.width);
    for (const [dx, dy] of N8) {
      const n = cellAt(level, x + dx, y + dy);
      if (n && n.kind === 'wall') walls.add(cellIndex(level, x + dx, y + dy));
    }
  }
  return [...walls].sort((p, q) => p - q);
}

/** Repaint the walls around a room (or a run of walls) with one texture. */
export function paintRoomWalls(level: Level, pos: CellPos, texture: string): Level {
  const walls = roomWalls(level, pos);
  if (!walls.length) return level;
  return paintCells(level, indicesToPositions(level, walls), { mode: 'wall', texture });
}

/** The connected open area around pos that shares its floor height and texture ("this room"). */
export function roomRegion(level: Level, pos: CellPos): number[] {
  const c = cellAt(level, pos.x, pos.y);
  if (!c || c.kind !== 'floor') return [];
  if (c.door) return [cellIndex(level, pos.x, pos.y)];
  return floodRegion(
    level,
    pos,
    (n) => n.kind === 'floor' && !n.door && n.floorHeight === c.floorHeight && n.floor === c.floor,
  );
}

export function indicesToPositions(level: Level, indices: Iterable<number>): CellPos[] {
  const out: CellPos[] = [];
  for (const i of indices) out.push({ x: i % level.width, y: Math.floor(i / level.width) });
  return out;
}

// ---------------------------------------------------------------- cell properties

/** Apply fn to each listed cell. Use for property edits on a selection. */
export function updateCells(level: Level, indices: Iterable<number>, fn: (c: Cell) => Cell): Level {
  const w = new CellWriter(level);
  for (const i of indices) {
    if (i < 0 || i >= level.cells.length) continue;
    const x = i % level.width;
    const y = Math.floor(i / level.width);
    w.set(x, y, fn(w.get(x, y)!));
  }
  return w.result();
}

/** Raise or lower floors by `delta` steps, keeping the player's headroom. */
export function shiftFloors(level: Level, indices: Iterable<number>, delta: number): Level {
  return updateCells(level, indices, (c) => {
    if (c.kind !== 'floor') return c;
    const floorHeight = clampHeight(c.floorHeight + delta);
    const ceilingHeight = Math.max(c.ceilingHeight, floorHeight + PLAYER_HEIGHT);
    return { ...c, floorHeight, ceilingHeight: clampHeight(ceilingHeight) };
  });
}

/** Raise or lower ceilings by `delta` steps; never below the player's headroom. */
export function shiftCeilings(level: Level, indices: Iterable<number>, delta: number): Level {
  return updateCells(level, indices, (c) => {
    if (c.kind !== 'floor') return c;
    const ceilingHeight = clampHeight(Math.max(c.floorHeight + PLAYER_HEIGHT, c.ceilingHeight + delta));
    return { ...c, ceilingHeight };
  });
}

/** Set floor and/or ceiling heights directly; the ceiling is pushed up if needed. */
export function setHeights(
  level: Level,
  indices: Iterable<number>,
  h: { floorHeight?: number; ceilingHeight?: number },
): Level {
  return updateCells(level, indices, (c) => {
    if (c.kind !== 'floor') return c;
    const floorHeight = clampHeight(h.floorHeight ?? c.floorHeight);
    let ceilingHeight = clampHeight(h.ceilingHeight ?? c.ceilingHeight);
    if (ceilingHeight < floorHeight + PLAYER_HEIGHT) ceilingHeight = clampHeight(floorHeight + PLAYER_HEIGHT);
    return { ...c, floorHeight, ceilingHeight };
  });
}

// ---------------------------------------------------------------- things

export function playerStart(level: Level): Thing | null {
  return level.things.find((t) => t.type === 'player_start') ?? null;
}

/** Place the (single) player start at the centre of a cell. */
export function setPlayerStart(level: Level, pos: CellPos, angle?: number): Level {
  if (!inBounds(level, pos.x, pos.y)) return level;
  const old = playerStart(level);
  const thing: Thing = {
    id: old?.id ?? makeId('thg'),
    type: 'player_start',
    x: pos.x + 0.5,
    y: pos.y + 0.5,
    angle: normAngle(angle ?? old?.angle ?? 0),
    props: old?.props ?? {},
  };
  return { ...level, things: [...level.things.filter((t) => t.type !== 'player_start'), thing] };
}

export function normAngle(a: number): number {
  const r = Math.round(a) % 360;
  return r < 0 ? r + 360 : r;
}

export function updateThing(level: Level, id: string, patch: Partial<Omit<Thing, 'id'>>): Level {
  let changed = false;
  const things = level.things.map((t) => {
    if (t.id !== id) return t;
    changed = true;
    const next = { ...t, ...patch };
    if (patch.angle !== undefined) next.angle = normAngle(patch.angle);
    return next;
  });
  return changed ? { ...level, things } : level;
}

export function removeThings(level: Level, ids: readonly string[]): Level {
  const set = new Set(ids);
  const things = level.things.filter((t) => !set.has(t.id));
  return things.length === level.things.length ? level : { ...level, things };
}

export function thingAt(level: Level, x: number, y: number, radius = 0.45): Thing | null {
  let best: Thing | null = null;
  let bestD = radius * radius;
  for (const t of level.things) {
    const d = (t.x - x) ** 2 + (t.y - y) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

// ---------------------------------------------------------------- level-wide

/**
 * Change the map size. offsetX/offsetY move the existing content (for
 * growing the map to the left or top). Content that falls off is removed.
 */
export function resizeLevel(level: Level, width: number, height: number, offsetX = 0, offsetY = 0): Level {
  if (width === level.width && height === level.height && !offsetX && !offsetY) return level;
  const cells: Cell[] = new Array(width * height).fill(EMPTY_CELL);
  for (let y = 0; y < level.height; y++)
    for (let x = 0; x < level.width; x++) {
      const nx = x + offsetX;
      const ny = y + offsetY;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      cells[ny * width + nx] = level.cells[y * level.width + x];
    }
  const things = level.things
    .map((t) => ({ ...t, x: t.x + offsetX, y: t.y + offsetY }))
    .filter((t) => t.x >= 0 && t.y >= 0 && t.x < width && t.y < height);
  return { ...level, width, height, cells, things };
}

/** Bounding box of everything that is not empty, or null for an empty map. */
export function contentBounds(level: Level): Rect | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let y = 0; y < level.height; y++)
    for (let x = 0; x < level.width; x++)
      if (level.cells[y * level.width + x].kind !== 'empty') {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Copy of a level with new ids, for "Duplicate map". */
export function duplicateLevel(level: Level, name: string): Level {
  return {
    ...level,
    id: makeId('lvl'),
    name,
    things: level.things.map((t) => ({ ...t, id: makeId('thg') })),
    environment: { ...level.environment },
  };
}

export { DEFAULT_TEXTURES };
