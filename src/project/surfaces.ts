/**
 * Room surfaces: the textures of a room's floor, ceiling and walls, changed together.
 *
 * - restyleRooms: give existing rooms a room style's look (presets.ts), and its furniture if asked.
 * - replaceTextures: swap one texture for another (or every missing one for a good one) on a
 *   floor, by surface, in some cells or all.
 * - roomCells / selectionCells: which cells "a room" is, for both.
 *
 * Pure functions on a Floor: the editor and window.sfm (api/automation.ts) both use them, each
 * inside one undo step.
 */
import { BUILTIN_TEXTURES, texturesFor, type TextureInfo } from '../assets/builtin';
import { DEFAULT_TEXTURES } from './defaults';
import { cellAt, cellIndex, inBounds, roomArea, updateCells } from './ops';
import { furnishRoom, getRoomPreset } from './presets';
import { OPEN, SKY, type Cell, type CellPos, type Floor, type LightFx, type Rect } from './types';

/** Where a texture is shown: wall blocks, floors, ceilings, the faces of steps and frames (a floor cell's wall texture), doors. */
export type Surface = 'wall' | 'floor' | 'ceiling' | 'step' | 'door';
export const SURFACES: readonly Surface[] = ['wall', 'floor', 'ceiling', 'step', 'door'];

/** The textures a new room gets when none are picked (sfm.createRoom, a reset). */
export const SURFACE_DEFAULTS: Readonly<Record<Surface, string>> = DEFAULT_TEXTURES;

let offered: Map<Surface, Set<string>> | null = null;

/** The surfaces a texture is offered for in the editor's texture lists (texturesFor), e.g. ['wall', 'step'] for a wall texture. */
export function textureSurfaces(id: string): Surface[] {
  offered ??= new Map(SURFACES.map((s) => [s, new Set(texturesFor(s).map((t) => t.id))]));
  return SURFACES.filter((s) => offered!.get(s)!.has(id));
}

/** What sfm.textures() and the editor's texture search filter by (all optional; words must all match). */
export interface TextureFilter {
  search?: string;
  category?: string;
  surface?: Surface;
  pack?: string;
}

/** Built-in textures matching a filter: words in the id, name, category, packs or tags (textures.json), a category, a surface, a pack. */
export function searchTextures(f: TextureFilter = {}): TextureInfo[] {
  const words = (f.search ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const text = (t: TextureInfo) => [t.id, t.name, t.category, ...(t.packs ?? []), ...(t.tags ?? [])].join(' ').toLowerCase();
  return BUILTIN_TEXTURES.filter(
    (t) =>
      (f.category === undefined || t.category === f.category) &&
      (f.surface === undefined || textureSurfaces(t.id).includes(f.surface)) &&
      (f.pack === undefined || (t.packs ?? []).includes(f.pack)) &&
      words.every((w) => text(t).includes(w)),
  );
}

/** The packs the built-in textures come in. */
export const texturePacks = (): string[] => [...new Set(BUILTIN_TEXTURES.flatMap((t) => t.packs ?? []))].sort();

/** A room's cells: its open floor (`area`), the walls round it, and the rectangle holding both. */
export interface RoomCells {
  area: number[];
  walls: number[];
  rect: Rect;
}

/** A room named by a cell in it (the open floor round it, up to doors and windows), or by a rectangle (walls on its edge, like the Room tool). */
export type RoomRef = CellPos | Rect;

const isOpen = (c: Cell | null | undefined) => !!c && c.kind === 'floor' && !c.door && !c.window;

function boxOf(floor: Floor, cells: number[]): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const i of cells) {
    const x = i % floor.width;
    const y = Math.floor(i / floor.width);
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** The walls touching some open cells (all eight sides, so corners too). */
function wallsRound(floor: Floor, area: Iterable<number>): number[] {
  const walls = new Set<number>();
  for (const i of area) {
    const x = i % floor.width;
    const y = Math.floor(i / floor.width);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (cellAt(floor, x + dx, y + dy)?.kind === 'wall') walls.add(cellIndex(floor, x + dx, y + dy));
      }
  }
  return [...walls].sort((a, b) => a - b);
}

/** The cells of a room, or null when there is no open floor there (a wall, a door, empty space, off the map). */
export function roomCells(floor: Floor, ref: RoomRef): RoomCells | null {
  if ('w' in ref) {
    const area: number[] = [];
    const walls: number[] = [];
    for (let y = Math.max(0, ref.y); y < Math.min(floor.height, ref.y + ref.h); y++)
      for (let x = Math.max(0, ref.x); x < Math.min(floor.width, ref.x + ref.w); x++) {
        const c = cellAt(floor, x, y)!;
        if (isOpen(c)) area.push(cellIndex(floor, x, y));
        else if (c.kind === 'wall') walls.push(cellIndex(floor, x, y));
      }
    return area.length ? { area, walls, rect: { ...ref } } : null;
  }
  if (!inBounds(floor, ref.x, ref.y) || !isOpen(cellAt(floor, ref.x, ref.y))) return null;
  const area = roomArea(floor, ref);
  const walls = wallsRound(floor, area);
  return { area, walls, rect: boxOf(floor, [...area, ...walls]) };
}

/** The selected cells as a room: the open floor among them, and the walls selected or touching it. Null when none is open floor or wall. */
export function selectionCells(floor: Floor, cells: readonly number[]): RoomCells | null {
  const area = cells.filter((i) => isOpen(floor.cells[i]));
  const walls = new Set([...cells.filter((i) => floor.cells[i]?.kind === 'wall'), ...wallsRound(floor, area)]);
  if (!area.length && !walls.size) return null;
  return { area, walls: [...walls].sort((a, b) => a - b), rect: boxOf(floor, [...area, ...walls]) };
}

/** A room's look: any of its textures and its light. Left out: left as it is. lightFx null: steady light. */
export interface RoomLook {
  wall?: string;
  floor?: string;
  ceiling?: string;
  light?: number;
  lightFx?: LightFx | null;
}

export interface RestyleResult {
  floor: Floor;
  /** Open floor cells changed. */
  cells: number;
  /** Wall cells changed. */
  walls: number;
  /** Furniture added. */
  furniture: number;
}

/**
 * Give rooms a look: their open floor gets the floor and ceiling textures and the light, the
 * walls round them the wall texture (a wall between two rooms is one cell, so its other side
 * changes too). Doors, windows, holes in the floor, heights and objects stay. With `furnish` (a room style id) the
 * style's furniture is added inside each room, where it fits.
 */
export function restyleRooms(floor: Floor, rooms: readonly RoomCells[], look: RoomLook, furnish?: string): RestyleResult {
  const area = new Set(rooms.flatMap((r) => r.area));
  const walls = new Set(rooms.flatMap((r) => r.walls));
  let out = updateCells(floor, area, (c) => {
    const next: Cell = { ...c };
    // A hole in the floor stays a hole: it is a way down, not a look.
    if (look.floor !== undefined && c.floor !== OPEN) next.floor = look.floor;
    if (look.ceiling !== undefined) next.ceiling = look.ceiling;
    if (look.light !== undefined) next.light = look.light;
    if (look.lightFx === null) delete next.lightFx;
    else if (look.lightFx !== undefined) next.lightFx = look.lightFx;
    return next;
  });
  if (look.wall !== undefined) {
    const wall = look.wall;
    out = updateCells(out, walls, (c) => (c.kind === 'wall' ? { ...c, wall } : c));
  }
  const changed = (set: Set<number>) => [...set].filter((i) => out.cells[i] !== floor.cells[i]).length;
  const cells = changed(area);
  const wallCount = changed(walls);
  let furniture = 0;
  if (furnish && getRoomPreset(furnish)) {
    for (const r of rooms) {
      const inside = new Set(r.area);
      const before = new Set(out.things.map((t) => t.id));
      const furnished = furnishRoom(out, r.rect, furnish);
      // Only what landed in this room (a rectangle round an odd-shaped room holds other cells too).
      const added = furnished.things.filter((t) => !before.has(t.id) && inside.has(Math.floor(t.y) * out.width + Math.floor(t.x)));
      furniture += added.length;
      if (added.length) out = { ...out, things: [...out.things, ...added] };
    }
  }
  return { floor: out, cells, walls: wallCount, furniture };
}

export interface ReplaceOptions {
  /** Only these surfaces (all when left out). */
  surfaces?: readonly Surface[];
  /** Only these cells (all when left out). */
  cells?: Iterable<number>;
}

/**
 * Replace a texture on a floor: every use of `from`, or (from null) every use of a texture that
 * does not exist (`exists` says which do). `to` is a texture, or one per surface. Returns the new
 * floor and how many uses changed on each surface.
 */
export function replaceTextures(
  floor: Floor,
  from: string | null,
  to: string | ((s: Surface) => string),
  exists: (id: string) => boolean,
  o: ReplaceOptions = {},
): { floor: Floor; counts: Record<Surface, number> } {
  const counts: Record<Surface, number> = { wall: 0, floor: 0, ceiling: 0, step: 0, door: 0 };
  const want = new Set(o.surfaces ?? SURFACES);
  const target = (s: Surface) => (typeof to === 'string' ? to : to(s));
  // Missing: an id that names no texture ('sky' and 'open' are not textures but are not missing).
  const hit = (id: string) => (from === null ? !!id && id !== SKY && id !== OPEN && !exists(id) : id === from);
  const swap = (s: Surface, id: string): string => {
    if (!want.has(s) || !hit(id)) return id;
    const next = target(s);
    if (next !== id) counts[s]++;
    return next;
  };
  const cells = o.cells ?? floor.cells.keys();
  const out = updateCells(floor, cells, (c) => {
    if (c.kind === 'empty') return c;
    if (c.kind === 'wall') {
      const wall = swap('wall', c.wall);
      return wall === c.wall ? c : { ...c, wall };
    }
    const next: Cell = { ...c, wall: swap('step', c.wall), floor: swap('floor', c.floor), ceiling: swap('ceiling', c.ceiling) };
    if (c.door) next.door = { ...c.door, texture: swap('door', c.door.texture) };
    return next;
  });
  return { floor: out, counts };
}
