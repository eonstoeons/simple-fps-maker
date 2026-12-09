/**
 * Floor editing operations.
 *
 * Every function here works on ONE floor of a map (a Floor grid; maps.ts has
 * the operations on whole maps and their floor stacks). Every function is
 * pure: it takes a Floor and returns a new Floor (or the same object when
 * nothing changed). Cells are never mutated, so old
 * floors stay valid for undo. The editor's tools, the starter templates, the
 * automation API (window.sfm) and the tests all build maps through these
 * functions, so behaviour is identical whichever of them is driving.
 */
import { DEFAULT_LIGHT, DEFAULT_TEXTURES, EMPTY_CELL } from './defaults';
import { makeId } from './ids';
import { roomArea } from './rooms';
import { isWallThing } from './things';
import {
  DEFAULT_CEILING_HEIGHT,
  DEFAULT_FLOOR_HEIGHT,
  HEIGHT_STEPS_PER_WALL,
  MAX_HEIGHT,
  MAX_STEP_UP,
  MIN_HEIGHT,
  OPEN,
  PLAYER_HEIGHT,
  type Cell,
  type CellPos,
  type KeyColor,
  type Floor,
  type Rect,
  type Thing,
  type ThingType,
} from './types';

// ---------------------------------------------------------------- basics

export function inBounds(floor: Floor, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < floor.width && y < floor.height;
}

export function cellIndex(floor: Floor, x: number, y: number): number {
  return y * floor.width + x;
}

export function cellAt(floor: Floor, x: number, y: number): Cell | null {
  return inBounds(floor, x, y) ? floor.cells[y * floor.width + x] : null;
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
    (a.door === b.door || (!!a.door && !!b.door && a.door.key === b.door.key && a.door.texture === b.door.texture && !!a.door.remote === !!b.door.remote)) &&
    !!a.window === !!b.window &&
    (a.lift === b.lift ||
      (!!a.lift && !!b.lift && a.lift.to === b.lift.to && a.lift.wait === b.lift.wait && a.lift.speed === b.lift.speed && !!a.lift.touch === !!b.lift.touch)) &&
    !!a.secret === !!b.secret &&
    a.hazard === b.hazard &&
    a.lightFx === b.lightFx &&
    a.stairs === b.stairs &&
    sameWater(a.water, b.water)
  );
}

function sameWater(a: Cell['water'], b: Cell['water']): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.depth === b.depth &&
    a.color === b.color &&
    a.hazard === b.hazard &&
    !!a.sink === !!b.sink &&
    (a.current?.angle ?? 0) === (b.current?.angle ?? 0) &&
    (a.current?.speed ?? 0) === (b.current?.speed ?? 0)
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
  for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) out.push({ x: pos.x + start + dx, y: pos.y + start + dy });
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

/** Copy-on-write cell editing for one floor. */
class CellWriter {
  private cells: Cell[] | null = null;
  constructor(private readonly floor: Floor) {}

  get(x: number, y: number): Cell | null {
    if (!inBounds(this.floor, x, y)) return null;
    return (this.cells ?? this.floor.cells)[y * this.floor.width + x];
  }

  set(x: number, y: number, cell: Cell): void {
    if (!inBounds(this.floor, x, y)) return;
    const i = y * this.floor.width + x;
    const cur = (this.cells ?? this.floor.cells)[i];
    if (cellsEqual(cur, cell)) return;
    if (!this.cells) this.cells = this.floor.cells.slice();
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

  result(): Floor {
    return this.cells ? { ...this.floor, cells: this.cells } : this.floor;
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
    case 'wall': {
      // What only open floor keeps when the map is opened again (normalize.ts) goes with the floor.
      const { water: _w, lift: _l, secret: _s, hazard: _h, window: _win, ...solid } = cell;
      w.set(x, y, { ...solid, kind: 'wall', wall: paint.texture, door: null });
      return;
    }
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
export function paintCells(floor: Floor, points: Iterable<CellPos>, paint: Paint): Floor {
  const w = new CellWriter(floor);
  for (const p of points) paintOne(w, p.x, p.y, paint);
  let out = w.result();
  if (paint.mode === 'wall' || paint.mode === 'erase') out = dropThingsInSolid(out);
  return out;
}

/** Things (other than the player start) cannot live inside walls; remove them. */
function dropThingsInSolid(floor: Floor): Floor {
  const keep = floor.things.filter((t) => {
    if (t.type === 'player_start') return true;
    return isOpen(cellAt(floor, Math.floor(t.x), Math.floor(t.y)));
  });
  return keep.length === floor.things.length ? floor : { ...floor, things: keep };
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
export function createRoom(floor: Floor, rect: Rect, o: RoomOptions): Floor {
  if (rect.w < MIN_ROOM_SIZE || rect.h < MIN_ROOM_SIZE) return floor;
  const fh = clampHeight(o.floorHeight ?? DEFAULT_FLOOR_HEIGHT);
  const ch = Math.max(fh + PLAYER_HEIGHT, clampHeight(o.ceilingHeight ?? fh + HEIGHT_STEPS_PER_WALL));
  const w = new CellWriter(floor);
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
export function createCorridor(floor: Floor, a: CellPos, b: CellPos, o: CorridorOptions): Floor {
  const width = Math.max(1, Math.min(4, Math.round(o.width)));
  const path = corridorPath(a, b, o.bend);
  const carved = new Map<number, CellPos>();
  for (const p of path) for (const q of brushFootprint(p, width)) if (inBounds(floor, q.x, q.y)) carved.set(cellIndex(floor, q.x, q.y), q);

  const startCell = cellAt(floor, a.x, a.y);
  const endCell = cellAt(floor, b.x, b.y);
  const ref = isOpen(startCell) ? startCell : isOpen(endCell) ? endCell : null;
  const fh = clampHeight(o.floorHeight ?? ref?.floorHeight ?? DEFAULT_FLOOR_HEIGHT);
  const ch = Math.max(fh + PLAYER_HEIGHT, clampHeight(o.ceilingHeight ?? fh + HEIGHT_STEPS_PER_WALL));

  const w = new CellWriter(floor);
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
  /**
   * Climb exactly to this floor height (for stairs up to the next floor).
   * The drag then only sets the direction; there are as many stairs as needed.
   */
  targetHeight?: number;
  /**
   * Fit the stairs to an area at another height where the drag ends (the
   * editor's Stairs tool): they go up or down exactly to it and stop where it
   * starts, so the top meets it. With nothing to meet they are built as dragged.
   */
  meet?: boolean;
  /**
   * With `meet`: when the drag meets nothing at another height, climb to this
   * height at the end of the drag instead (the floor above, worked out by the
   * caller: see stairs.ts). Only used when it is higher than where they start.
   */
  upTo?: number;
  /**
   * Stairs stacked on a stair already built (the editor's Stairs drag from a
   * stair): they start at this height, the stair's, not at the floor behind a.
   * With `meet` they only meet an area the way they climb (higher, or lower
   * with direction 'down'), never the floor round the stairs they go on from.
   * Left out (every other caller), nothing changes.
   */
  from?: number;
}

export interface StairsPlan {
  cells: { x: number; y: number; floorHeight: number; ceilingHeight: number; stepIndex: number }[];
  steps: number;
  startHeight: number;
  endHeight: number;
  axis: 'x' | 'y';
  sign: 1 | -1;
  /** With `meet`: the stairs reach the area at another height where they end. */
  meets: boolean;
  /**
   * With `meet`: the drag is too short to reach that area even with the
   * steepest stairs a player can climb. It takes this many stairs, and no
   * cells are planned. 0 otherwise.
   */
  needs: number;
  /** When too short (`needs`): how many more cells the stairs need. */
  short?: number;
  /**
   * When too short: free floor at the starting height behind where the drag starts, so
   * starting further back is a fix only when it is at least `short` (not into a wall).
   */
  room?: number;
  /**
   * Dragged down from a higher floor into the lower one it ends in: the stairs are on the lower
   * floor, from the edge of the higher one (the same stairs as dragged up the other way).
   */
  turned?: boolean;
  /** The stairs climb to `upTo` (the floor above) rather than to an area on this floor. */
  above?: boolean;
}

/**
 * The area at another height a stairs drag ends at, if any: its height and
 * how many cells of the drag the stairs get. A drag that ends inside such an
 * area stops where the area starts; one that ends right before it uses all
 * of its cells. Cells are looked at along the line the stairs run on.
 */
function stairsMeet(floor: Floor, a: CellPos, axis: 'x' | 'y', sign: 1 | -1, length: number, startHeight: number): { height: number; length: number } | null {
  const at = (i: number) => (axis === 'x' ? cellAt(floor, a.x + i * sign, a.y) : cellAt(floor, a.x, a.y + i * sign));
  // Solid ground to walk onto: not a window sill or an opening to the floor below.
  const ground = (c: Cell | null): c is Cell => !!c && c.kind === 'floor' && !c.window && c.floor !== OPEN;
  const end = at(length - 1);
  if (length > 1 && ground(end) && end.floorHeight !== startHeight) {
    let first = length - 1;
    for (let prev = at(first - 1); first > 1 && ground(prev) && prev.floorHeight === end.floorHeight; prev = at(first - 1)) first--;
    return { height: end.floorHeight, length: first };
  }
  const next = at(length);
  if (ground(next) && next.floorHeight !== startHeight) return { height: next.floorHeight, length };
  return null;
}

/**
 * Work out a straight staircase from a towards b. It runs along whichever
 * axis the drag is longer on, one stair per cell. It starts from the floor
 * height of the cell just before a (or a itself), so stairs continue from
 * the room they are drawn out of. With `meet`, stairs that end at an area at
 * another height are worked out to reach it (see StairsOptions.meet).
 */
export function planStairs(floor: Floor, a: CellPos, b: CellPos, o: StairsOptions, turn = true): StairsPlan {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const axis: 'x' | 'y' = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
  const delta = axis === 'x' ? dx : dy;
  const sign: 1 | -1 = delta < 0 ? -1 : 1;
  const width = Math.max(1, Math.min(4, Math.round(o.width)));
  const rise = Math.max(1, Math.min(2, Math.round(o.stepHeight)));

  const behind = axis === 'x' ? cellAt(floor, a.x - sign, a.y) : cellAt(floor, a.x, a.y - sign);
  const self = cellAt(floor, a.x, a.y);
  const ref = isOpen(behind) && !behind!.door ? behind : isOpen(self) ? self : null;
  const startHeight = o.from ?? (ref ? ref.floorHeight : DEFAULT_FLOOR_HEIGHT);
  const baseCeiling = ref ? ref.ceilingHeight : startHeight + HEIGHT_STEPS_PER_WALL;
  const first = -Math.floor((width - 1) / 2);
  /** The cells of stair i (one per lane of the width). */
  const stair = (cells: StairsPlan['cells'], i: number, fh: number) => {
    for (let k = 0; k < width; k++) {
      const x = axis === 'x' ? a.x + i * sign : a.x + first + k;
      const y = axis === 'x' ? a.y + first + k : a.y + i * sign;
      if (!inBounds(floor, x, y)) continue;
      const existing = cellAt(floor, x, y)!;
      const keepCeil = existing.kind === 'floor' ? existing.ceilingHeight : -Infinity;
      const ch = clampHeight(Math.max(keepCeil, baseCeiling, fh + HEIGHT_STEPS_PER_WALL));
      cells.push({ x, y, floorHeight: fh, ceilingHeight: ch, stepIndex: i });
    }
  };

  const found = o.meet && o.targetHeight === undefined ? stairsMeet(floor, a, axis, sign, Math.abs(delta) + 1, startHeight) : null;
  // Stacked (o.from): an area the other way is the floor round the stairs below, not where these go.
  const met = found && o.from !== undefined && Math.sign(found.height - startHeight) !== (o.direction === 'down' ? -1 : 1) ? null : found;
  const up = !met && o.meet && o.targetHeight === undefined && o.upTo !== undefined && clampHeight(o.upTo) > startHeight;
  const meet = met ?? (up ? { height: o.upTo!, length: Math.abs(delta) + 1 } : null);
  if (meet) {
    const target = clampHeight(meet.height);
    const diff = target - startHeight;
    const dir = Math.sign(diff);
    const need = Math.ceil(Math.abs(diff) / rise);
    const steepest = Math.ceil(Math.abs(diff) / MAX_STEP_UP);
    const plan = { startHeight, endHeight: target, axis, sign, meets: true, needs: 0, above: up };
    // Down from the higher floor into the lower one the drag ends in: the stairs go on the lower floor,
    // from the edge of the higher one, as the same stairs dragged up the other way (never dug into it).
    const end = axis === 'x' ? cellAt(floor, a.x + delta, a.y) : cellAt(floor, a.x, a.y + delta);
    if (turn && o.from === undefined && met && dir < 0 && end && end.kind === 'floor' && !end.window && end.floor !== OPEN && end.floorHeight === met.height) {
      const back = planStairs(floor, axis === 'x' ? { x: a.x + delta, y: a.y } : { x: a.x, y: a.y + delta }, a, { ...o, upTo: undefined }, false);
      if (back.endHeight === startHeight && (back.cells.length || back.needs))
        // Too short: `room` is the free floor past where the drag ends (behind the turned stairs' start).
        return { ...back, startHeight, endHeight: back.startHeight, axis, sign, turned: true };
    }
    if (meet.length < steepest) {
      const short = steepest - meet.length;
      let room = 0;
      for (let k = 1; k <= short; k++) {
        const c = axis === 'x' ? cellAt(floor, a.x - k * sign, a.y) : cellAt(floor, a.x, a.y - k * sign);
        if (!isOpen(c) || c!.door || c!.window || c!.floor === OPEN || c!.floorHeight !== startHeight) break;
        room = k;
      }
      return { ...plan, cells: [], steps: steepest, meets: false, needs: steepest, short, room };
    }
    const cells: StairsPlan['cells'] = [];
    // Room for stairs of the chosen height: level floor first, then the stairs, ending at the area.
    // Too little room: steeper stairs spread evenly (never more than a player can climb).
    const flat = meet.length >= need ? meet.length - need : 0;
    for (let i = 0; i < meet.length; i++) {
      const fh =
        meet.length >= need
          ? i < flat
            ? startHeight
            : startHeight + dir * Math.min(Math.abs(diff), (i - flat + 1) * rise)
          : startHeight + Math.round((diff * (i + 1)) / meet.length);
      stair(cells, i, clampHeight(fh));
    }
    return { ...plan, cells, steps: meet.length - flat };
  }

  const target = o.targetHeight;
  const stepH = target !== undefined ? (target < startHeight ? -rise : rise) : o.direction === 'down' ? -rise : rise;
  const steps = target !== undefined ? Math.max(1, Math.ceil(Math.abs(target - startHeight) / rise)) : Math.abs(delta) + 1;

  const cells: StairsPlan['cells'] = [];
  for (let i = 0; i < steps; i++) {
    let fh = clampHeight(startHeight + (i + 1) * stepH);
    if (target !== undefined && (stepH > 0 ? fh > target : fh < target)) fh = clampHeight(target);
    stair(cells, i, fh);
  }
  const endHeight = target !== undefined ? clampHeight(target) : clampHeight(startHeight + steps * stepH);
  return { cells, steps, startHeight, endHeight, axis, sign, meets: false, needs: 0 };
}

/** Build real stairs: each stair is a cell with its own floor height. */
export function createStairs(floor: Floor, a: CellPos, b: CellPos, o: StairsOptions): Floor {
  const plan = planStairs(floor, a, b, o);
  const w = new CellWriter(floor);
  // Stairs are walked on: never an opening (a floor brush left on "Opening" after cutting a stairwell).
  // Then each stair keeps the floor it is built on, or takes the floor of the room they start from.
  const solid = (c: Cell | null) => (c && c.kind === 'floor' && c.floor !== OPEN ? c.floor : null);
  const start = solid(cellAt(floor, a.x, a.y)) ?? solid(cellAt(floor, a.x - (plan.axis === 'x' ? plan.sign : 0), a.y - (plan.axis === 'y' ? plan.sign : 0)));
  const stepFloor = (cell: Cell) => (o.floor !== OPEN ? o.floor : (solid(cell) ?? start ?? DEFAULT_TEXTURES.floor));
  // The cells of one staircase share a number, so stairs built side by side stay two staircases.
  let mark = 1;
  for (const c of floor.cells) if (c.stairs && c.stairs >= mark) mark = c.stairs + 1;
  for (const c of plan.cells) {
    const cell = w.get(c.x, c.y)!;
    // A window stays a window (its sill and lintel): stairs do not cut through it (see stairsCrossing).
    if (cell.kind === 'floor' && cell.window) continue;
    // A lift under the stairs stops being one: its cells would move apart.
    const { lift: _lift, ...kept } = cell;
    w.set(c.x, c.y, {
      ...kept,
      stairs: mark,
      kind: 'floor',
      wall: o.step,
      floor: stepFloor(cell),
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
  remote?: boolean;
}

/**
 * Put a door in a cell. Clicking a wall turns that piece of wall into a
 * doorway; the door takes its floor from the open space next to it and is at
 * most one standard wall tall.
 */
export function placeDoor(grid: Floor, pos: CellPos, o: DoorOptions): Floor {
  const found = cellAt(grid, pos.x, pos.y);
  if (!found) return grid;
  // A door in a window replaces the window: treat it as the wall it was cut into.
  const cell: Cell = found.kind === 'floor' && found.window ? (({ window: _w, ...rest }) => (void _w, { ...rest, kind: 'wall' as const }))(found) : found;
  let floorHeight = cell.floorHeight;
  let ceilingHeight = cell.ceilingHeight;
  let floor = cell.floor;
  let ceiling = cell.ceiling;
  if (cell.kind !== 'floor') {
    const open: Cell[] = [];
    for (const [dx, dy] of N4) {
      const n = cellAt(grid, pos.x + dx, pos.y + dy);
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
  const w = new CellWriter(grid);
  // A doorway holds no water and no lift (the map would drop them when opened again).
  const { water: _w, lift: _l, ...doorway } = cell;
  w.set(pos.x, pos.y, {
    ...doorway,
    kind: 'floor',
    floor,
    ceiling,
    floorHeight,
    ceilingHeight,
    door: o.remote ? { key: o.key, texture: o.texture, remote: true } : { key: o.key, texture: o.texture },
  });
  return w.result();
}

/**
 * ARCH-4 (owner, 2026-12-09, the architectural editor brief: doors "not recognized as being attached to walls", "explain
 * why instead of silently refusing"): where a door put down by hand (the Door tool, on the map or in 3D) can go.
 *   - A door already there: it is changed (key, look).
 *   - A wall (or a window) with open floor on two opposite sides: the wall becomes the doorway.
 *   - A wall two cells thick (open floor, this wall, one more wall, open floor): the door goes here and the cell behind
 *     is opened too (`through`), so the door never opens onto a wall.
 *   - Open floor with a wall or a door on at least one side and open floor on two opposite sides: a gap (a corridor's
 *     end, a wide opening, side by side doors).
 *   - A wall with open floor on one side only (an outer wall): the door goes in, as it always did (a locked or a
 *     false door at the edge of a map is a fair choice), with a `note` that it leads nowhere yet.
 * Refused, with why: empty space, a wall with no open floor beside it, open floor with no wall round it (the middle of
 * a room), and open floor with no way through. placeDoor itself (scripts, generators) is unchanged.
 */
export type DoorSpot = { ok: true; through: CellPos | null; change: boolean; note?: string } | { ok: false; why: string };

export function doorSpot(grid: Floor, pos: CellPos): DoorSpot {
  const cell = cellAt(grid, pos.x, pos.y);
  if (!cell) return { ok: false, why: "That's outside the map. Click a wall between two open spaces." };
  if (cell.kind === 'floor' && cell.door) return { ok: true, through: null, change: true };
  const at = (dx: number, dy: number) => cellAt(grid, pos.x + dx, pos.y + dy);
  const passable = (c: Cell | null) => !!c && c.kind === 'floor' && !c.window;
  const axes: [number, number][] = [
    [1, 0],
    [0, 1],
  ];
  const across = axes.some(([dx, dy]) => passable(at(dx, dy)) && passable(at(-dx, -dy)));
  if (cell.kind === 'empty') return { ok: false, why: 'Nothing is built there. A door goes in a wall between two open spaces.' };
  if (cell.kind === 'wall' || cell.window) {
    if (across) return { ok: true, through: null, change: false };
    for (const [dx, dy] of axes)
      for (const s of [1, -1]) {
        const behind = at(s * dx, s * dy);
        if (passable(at(-s * dx, -s * dy)) && behind?.kind === 'wall' && passable(at(2 * s * dx, 2 * s * dy)))
          return { ok: true, through: { x: pos.x + s * dx, y: pos.y + s * dy }, change: false };
      }
    if (N4.some(([dx, dy]) => passable(at(dx, dy))))
      return { ok: true, through: null, change: false, note: 'It leads nowhere yet: this wall has open floor on one side only.' };
    return { ok: false, why: 'A door needs open floor beside the wall, and there is none beside this one.' };
  }
  const closedSides = N4.filter(([dx, dy]) => !passable(at(dx, dy))).length;
  if (closedSides === 0) return { ok: false, why: 'That is open floor in the middle of a room. A door goes in a wall, or in a gap in a wall.' };
  if (!across) return { ok: false, why: 'A door here would lead nowhere: it needs open floor on two opposite sides.' };
  return { ok: true, through: null, change: false };
}

/** Open the cell behind a door put in a wall two cells thick (doorSpot's `through`): floor as the doorway's, no door. */
export function openBehindDoor(grid: Floor, door: CellPos, through: CellPos): Floor {
  const d = cellAt(grid, door.x, door.y);
  const c = cellAt(grid, through.x, through.y);
  if (!d || !c || c.kind !== 'wall') return grid;
  const w = new CellWriter(grid);
  w.set(through.x, through.y, {
    ...c,
    kind: 'floor',
    floor: d.floor,
    ceiling: d.ceiling,
    floorHeight: d.floorHeight,
    ceilingHeight: d.ceilingHeight,
    door: null,
  });
  return w.result();
}

// ---------------------------------------------------------------- windows

export type WindowSize = 'small' | 'large';

/** Sill and top of a window, in height steps above the floor beside it. */
export const WINDOW_SIZES: Record<WindowSize, { sill: number; top: number }> = {
  small: { sill: 3, top: 6 },
  large: { sill: 3, top: 7 },
};

/**
 * Where a window can go: a wall piece with open floor on two opposite sides
 * (two rooms, a room and a corridor, inside and outside). Returns the two
 * sides' floor and ceiling, or a reason it cannot go there.
 */
export function windowSpot(grid: Floor, pos: CellPos): { floor: number; ceiling: number; floorTex: string; ceilingTex: string } | string {
  const cell = cellAt(grid, pos.x, pos.y);
  if (!cell) return 'Click inside the map.';
  if (cell.kind === 'floor' && cell.window) return 'There is a window here already.';
  if (cell.kind !== 'wall') return 'Windows go in walls: click a wall between two open spaces.';
  for (const [a, b] of [
    [cellAt(grid, pos.x - 1, pos.y), cellAt(grid, pos.x + 1, pos.y)],
    [cellAt(grid, pos.x, pos.y - 1), cellAt(grid, pos.x, pos.y + 1)],
  ] as const) {
    if (!isOpen(a) || !isOpen(b) || a!.door || b!.door || a!.window || b!.window) continue;
    return {
      floor: Math.max(a!.floorHeight, b!.floorHeight),
      ceiling: Math.min(a!.ceilingHeight, b!.ceilingHeight),
      floorTex: a!.floor,
      ceilingTex: a!.ceiling,
    };
  }
  return 'A window needs open floor on both sides of the wall (two rooms, or a room and the outside).';
}

/**
 * Cut a window into a wall. The cell becomes floor raised to the sill with
 * its ceiling lowered to the window's top, so players and enemies can see and
 * shoot through it but cannot climb through. The wall texture frames it.
 */
export function placeWindow(grid: Floor, pos: CellPos, size: WindowSize): Floor | string {
  const spot = windowSpot(grid, pos);
  if (typeof spot === 'string') return spot;
  const cell = cellAt(grid, pos.x, pos.y)!;
  const z = WINDOW_SIZES[size];
  const sill = spot.floor + z.sill;
  const top = Math.min(spot.floor + z.top, spot.ceiling - 1);
  if (top - sill < 2) return 'The ceiling here is too low for a window. Raise the ceilings on both sides, or use a small window.';
  const w = new CellWriter(grid);
  w.set(pos.x, pos.y, {
    ...cell,
    kind: 'floor',
    floor: spot.floorTex,
    ceiling: spot.ceilingTex,
    floorHeight: clampHeight(sill),
    ceilingHeight: clampHeight(top),
    door: null,
    window: true,
  });
  return w.result();
}

/** Fill a window back in with wall. */
export function removeWindow(grid: Floor, pos: CellPos): Floor {
  const cell = cellAt(grid, pos.x, pos.y);
  if (!cell?.window || cell.kind !== 'floor') return grid;
  const w = new CellWriter(grid);
  const { window: _w, ...rest } = cell;
  void _w;
  w.set(pos.x, pos.y, { ...rest, kind: 'wall', floorHeight: DEFAULT_FLOOR_HEIGHT, ceilingHeight: DEFAULT_CEILING_HEIGHT });
  return w.result();
}

export function removeDoor(floor: Floor, pos: CellPos): Floor {
  const cell = cellAt(floor, pos.x, pos.y);
  if (!cell || !cell.door) return floor;
  const w = new CellWriter(floor);
  w.set(pos.x, pos.y, { ...cell, door: null });
  return w.result();
}

/** Which way a door's passage runs, judged by where its walls are. */
export function doorAxis(floor: Floor, pos: CellPos): 'x' | 'y' | null {
  const solid = (x: number, y: number) => {
    const c = cellAt(floor, x, y);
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
export function floodRegion(floor: Floor, start: CellPos, match: (c: Cell) => boolean): number[] {
  const first = cellAt(floor, start.x, start.y);
  if (!first || !match(first)) return [];
  const seen = new Uint8Array(floor.width * floor.height);
  const out: number[] = [];
  const stack = [cellIndex(floor, start.x, start.y)];
  seen[stack[0]] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    out.push(i);
    const x = i % floor.width;
    const y = (i - x) / floor.width;
    for (const [dx, dy] of N4) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(floor, nx, ny)) continue;
      const ni = ny * floor.width + nx;
      if (seen[ni]) continue;
      seen[ni] = 1;
      if (match(floor.cells[ni])) stack.push(ni);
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
 * Returns the floor unchanged when the click is on the wrong kind of cell.
 */
export function fillArea(floor: Floor, pos: CellPos, layer: FillLayer, texture: string, newCeiling: string): Floor {
  const c = cellAt(floor, pos.x, pos.y);
  if (!c) return floor;
  let region: number[] = [];
  let paint: Paint | null = null;
  if (layer === 'floor') {
    if (c.kind === 'floor') {
      region = floodRegion(floor, pos, (n) => n.kind === 'floor' && n.floor === c.floor);
      paint = { mode: 'floor', texture, ceiling: newCeiling };
    } else if (c.kind === 'empty') {
      region = floodRegion(floor, pos, (n) => n.kind === 'empty');
      paint = { mode: 'floor', texture, ceiling: newCeiling };
    }
  } else if (layer === 'wall') {
    if (c.kind === 'wall') {
      region = floodRegion(floor, pos, (n) => n.kind === 'wall' && n.wall === c.wall);
      paint = { mode: 'wall', texture };
    }
  } else if (c.kind === 'floor') {
    region = floodRegion(floor, pos, (n) => n.kind === 'floor' && n.ceiling === c.ceiling);
    paint = { mode: 'ceiling', texture };
  }
  if (!paint || !region.length) return floor;
  return paintCells(floor, indicesToPositions(floor, region), paint);
}

/**
 * The room around pos (rooms.ts says what a room is: walls, doors, windows and openings up to two
 * cells wide bound it). Dropping a texture on a room paints its floor or ceiling, or the walls round it.
 */
export { roomArea };

/** Repaint the floor or ceiling of the room around pos (the area roomArea finds) with one texture. */
export function paintRoom(floor: Floor, pos: CellPos, layer: 'floor' | 'ceiling', texture: string): Floor {
  const area = roomArea(floor, pos);
  if (!area.length) return floor;
  const paint: Paint = layer === 'floor' ? { mode: 'floor', texture, ceiling: texture } : { mode: 'ceiling', texture };
  return paintCells(floor, indicesToPositions(floor, area), paint);
}

/**
 * The walls of a room. From a floor cell: every wall touching the room's
 * open area (roomArea). From a wall cell: the connected run of walls with
 * the same texture.
 */
export function roomWalls(floor: Floor, pos: CellPos): number[] {
  const c = cellAt(floor, pos.x, pos.y);
  if (!c) return [];
  if (c.kind === 'wall') return floodRegion(floor, pos, (n) => n.kind === 'wall' && n.wall === c.wall);
  if (c.kind !== 'floor' || c.door || c.window) return [];
  const area = roomArea(floor, pos);
  const walls = new Set<number>();
  for (const i of area) {
    const x = i % floor.width;
    const y = Math.floor(i / floor.width);
    for (const [dx, dy] of N8) {
      const n = cellAt(floor, x + dx, y + dy);
      if (n && n.kind === 'wall') walls.add(cellIndex(floor, x + dx, y + dy));
    }
  }
  return [...walls].sort((p, q) => p - q);
}

/** Repaint the walls around a room (or a run of walls) with one texture. */
export function paintRoomWalls(floor: Floor, pos: CellPos, texture: string): Floor {
  const walls = roomWalls(floor, pos);
  if (!walls.length) return floor;
  return paintCells(floor, indicesToPositions(floor, walls), { mode: 'wall', texture });
}

/** The connected open area around pos that shares its floor height and texture ("this room"). */
export function roomRegion(floor: Floor, pos: CellPos): number[] {
  const c = cellAt(floor, pos.x, pos.y);
  if (!c || c.kind !== 'floor') return [];
  if (c.door) return [cellIndex(floor, pos.x, pos.y)];
  return floodRegion(floor, pos, (n) => n.kind === 'floor' && !n.door && n.floorHeight === c.floorHeight && n.floor === c.floor);
}

export function indicesToPositions(floor: Floor, indices: Iterable<number>): CellPos[] {
  const out: CellPos[] = [];
  for (const i of indices) out.push({ x: i % floor.width, y: Math.floor(i / floor.width) });
  return out;
}

// ---------------------------------------------------------------- cell properties

/** Apply fn to each listed cell. Use for property edits on a selection. */
export function updateCells(floor: Floor, indices: Iterable<number>, fn: (c: Cell) => Cell): Floor {
  const w = new CellWriter(floor);
  for (const i of indices) {
    if (i < 0 || i >= floor.cells.length) continue;
    const x = i % floor.width;
    const y = Math.floor(i / floor.width);
    w.set(x, y, fn(w.get(x, y)!));
  }
  return w.result();
}

/**
 * A cell whose floor now rests where its lift goes has no trip left: it stops being a lift, as it
 * does when the project is opened again (normalize), so what is saved reads back the same.
 */
function liftStillMoves(c: Cell): Cell {
  if (!c.lift || c.lift.to !== c.floorHeight) return c;
  const { lift: _gone, ...rest } = c;
  return rest;
}

/** Raise or lower floors by `delta` steps, keeping the player's headroom. */
export function shiftFloors(floor: Floor, indices: Iterable<number>, delta: number): Floor {
  return updateCells(floor, indices, (c) => {
    if (c.kind !== 'floor') return c;
    const floorHeight = clampHeight(c.floorHeight + delta);
    const ceilingHeight = Math.max(c.ceilingHeight, floorHeight + PLAYER_HEIGHT);
    return liftStillMoves({ ...c, floorHeight, ceilingHeight: clampHeight(ceilingHeight) });
  });
}

/** Raise or lower ceilings by `delta` steps; never below the player's headroom. */
export function shiftCeilings(floor: Floor, indices: Iterable<number>, delta: number): Floor {
  return updateCells(floor, indices, (c) => {
    if (c.kind !== 'floor') return c;
    const ceilingHeight = clampHeight(Math.max(c.floorHeight + PLAYER_HEIGHT, c.ceilingHeight + delta));
    return { ...c, ceilingHeight };
  });
}

/** Set floor and/or ceiling heights directly; the ceiling is pushed up if needed. */
export function setHeights(floor: Floor, indices: Iterable<number>, h: { floorHeight?: number; ceilingHeight?: number }): Floor {
  return updateCells(floor, indices, (c) => {
    if (c.kind !== 'floor') return c;
    const floorHeight = clampHeight(h.floorHeight ?? c.floorHeight);
    let ceilingHeight = clampHeight(h.ceilingHeight ?? c.ceilingHeight);
    if (ceilingHeight < floorHeight + PLAYER_HEIGHT) ceilingHeight = clampHeight(floorHeight + PLAYER_HEIGHT);
    return liftStillMoves({ ...c, floorHeight, ceilingHeight });
  });
}

// ---------------------------------------------------------------- things

export function playerStart(floor: Floor): Thing | null {
  return floor.things.find((t) => t.type === 'player_start') ?? null;
}

/** Place the (single) player start at the centre of a cell. */
export function setPlayerStart(floor: Floor, pos: CellPos, angle?: number): Floor {
  if (!inBounds(floor, pos.x, pos.y)) return floor;
  const old = playerStart(floor);
  const thing: Thing = {
    id: old?.id ?? makeId('thg'),
    type: 'player_start',
    x: pos.x + 0.5,
    y: pos.y + 0.5,
    angle: normAngle(angle ?? old?.angle ?? 0),
    props: old?.props ?? {},
  };
  return { ...floor, things: [...floor.things.filter((t) => t.type !== 'player_start'), thing] };
}

/**
 * Put an object (weapon or pickup) at the centre of an open floor cell. One
 * object per cell: placing on a cell that already has one replaces it.
 * Returns the floor unchanged when the cell is not open floor.
 */
/**
 * Put an object in the middle of an open floor cell (one per cell: it
 * replaces what is there). Switches and buttons need a wall beside the cell
 * and face it: `angle` says which wall is preferred.
 */
export function placeThing(
  floor: Floor,
  type: Exclude<ThingType, 'player_start'>,
  pos: CellPos,
  angle = 0,
  id = makeId('thg'),
  props: Thing['props'] = {},
): Floor {
  const cell = cellAt(floor, pos.x, pos.y);
  if (!cell || cell.kind !== 'floor' || cell.floor === OPEN) return floor;
  if (isWallThing(type)) {
    const sides = wallSides(floor, pos);
    if (!sides.length) return floor;
    angle = sides.includes(normAngle(angle)) ? normAngle(angle) : sides[0];
  }
  const here = (t: Thing) => t.type !== 'player_start' && Math.floor(t.x) === pos.x && Math.floor(t.y) === pos.y;
  const old = floor.things.find(here);
  if (old && old.type === type && JSON.stringify(old.props) === JSON.stringify(props)) return floor;
  const thing: Thing = { id: old?.id ?? id, type, x: pos.x + 0.5, y: pos.y + 0.5, angle: normAngle(angle), props: { ...props } };
  return { ...floor, things: [...floor.things.filter((t) => !here(t)), thing] };
}

/** Which sides of a cell have a wall (or the edge of the map), as facing angles: 270 north, 0 east, 90 south, 180 west. */
export function wallSides(floor: Floor, pos: CellPos): number[] {
  const out: number[] = [];
  for (const [a, dx, dy] of [
    [270, 0, -1],
    [0, 1, 0],
    [90, 0, 1],
    [180, -1, 0],
  ] as const) {
    const n = cellAt(floor, pos.x + dx, pos.y + dy);
    if (!n || n.kind !== 'floor') out.push(a);
  }
  return out;
}

/** Add a door cell to a switch's links, or take it off if it is there. */
export function toggleLink(floor: Floor, id: string, pos: CellPos): Floor {
  return updateThingWith(floor, id, (t) => {
    const links = t.links ?? [];
    const has = links.some((l) => l.x === pos.x && l.y === pos.y);
    const next = has ? links.filter((l) => l.x !== pos.x || l.y !== pos.y) : [...links, { x: pos.x, y: pos.y }];
    const out: Thing = { ...t, links: next };
    if (!next.length) delete out.links;
    return out;
  });
}

/** Change some of an object's settings; undefined removes one. */
export function setThingProps(floor: Floor, id: string, patch: Record<string, string | number | boolean | undefined>): Floor {
  return updateThingWith(floor, id, (t) => {
    const props = { ...t.props };
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) delete props[k];
      else props[k] = v;
    }
    return JSON.stringify(props) === JSON.stringify(t.props) ? t : { ...t, props };
  });
}

function updateThingWith(floor: Floor, id: string, fn: (t: Thing) => Thing): Floor {
  let changed = false;
  const things = floor.things.map((t) => {
    if (t.id !== id) return t;
    const next = fn(t);
    if (next !== t) changed = true;
    return next;
  });
  return changed ? { ...floor, things } : floor;
}

export function normAngle(a: number): number {
  const r = Math.round(a) % 360;
  return r < 0 ? r + 360 : r;
}

export function updateThing(floor: Floor, id: string, patch: Partial<Omit<Thing, 'id'>>): Floor {
  let changed = false;
  const things = floor.things.map((t) => {
    if (t.id !== id) return t;
    changed = true;
    const next = { ...t, ...patch };
    if (patch.angle !== undefined) next.angle = normAngle(patch.angle);
    return next;
  });
  return changed ? { ...floor, things } : floor;
}

export function removeThings(floor: Floor, ids: readonly string[]): Floor {
  const set = new Set(ids);
  const things = floor.things.filter((t) => !set.has(t.id));
  return things.length === floor.things.length ? floor : { ...floor, things };
}

export function thingAt(floor: Floor, x: number, y: number, radius = 0.45): Thing | null {
  let best: Thing | null = null;
  let bestD = radius * radius;
  for (const t of floor.things) {
    const d = (t.x - x) ** 2 + (t.y - y) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

// ---------------------------------------------------------------- floor-wide

/**
 * Change a floor's size (maps.ts resizes every floor of a map together).
 * offsetX/offsetY move the existing content (for growing the map to the
 * left or top). Content that falls off is removed.
 */
export function resizeFloor(floor: Floor, width: number, height: number, offsetX = 0, offsetY = 0): Floor {
  if (width === floor.width && height === floor.height && !offsetX && !offsetY) return floor;
  const cells: Cell[] = new Array(width * height).fill(EMPTY_CELL);
  for (let y = 0; y < floor.height; y++)
    for (let x = 0; x < floor.width; x++) {
      const nx = x + offsetX;
      const ny = y + offsetY;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      cells[ny * width + nx] = floor.cells[y * floor.width + x];
    }
  const things = floor.things.map((t) => ({ ...t, x: t.x + offsetX, y: t.y + offsetY })).filter((t) => t.x >= 0 && t.y >= 0 && t.x < width && t.y < height);
  return { ...floor, width, height, cells, things };
}

/** Bounding box of everything that is not empty, or null for an empty map. */
export function contentBounds(floor: Floor): Rect | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let y = 0; y < floor.height; y++)
    for (let x = 0; x < floor.width; x++)
      if (floor.cells[y * floor.width + x].kind !== 'empty') {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export { DEFAULT_TEXTURES };
