/**
 * Room surfaces: the textures of a room's floor, ceiling and walls, changed together.
 *
 * - restyleRooms: give existing rooms a room style's look (presets.ts), and its furniture if asked.
 * - replaceTextures: swap one texture for another (or every missing one for a good one) on a
 *   floor, by surface, in some cells or all.
 * - roomCells / selectionCells: which cells "a room" is, for both. roomArea (rooms.ts, re-exported
 *   here) is the one meaning of "a room" the editor and the API share: walls, doors, windows and
 *   openings or corridors up to two cells wide bound it. It is settled there; change it only there.
 *
 * Pure functions on a Floor: the editor and window.sfm (api/automation.ts) both use them, each
 * inside one undo step.
 */
import { BUILTIN_TEXTURES, texturesFor, type TextureInfo } from '../assets/builtin';
import { DEFAULT_TEXTURES } from './defaults';
import { cellAt, cellIndex, inBounds, updateCells } from './ops';
import { HAZARD_TEXTURES, floorHazard } from './powers';
import { bodyReaches, furnishRoom, getRoomPreset, solidRadius } from './presets';
import { roomArea } from './rooms';
import { OPEN, SKY, type Cell, type CellPos, type Floor, type LightFx, type Rect, type Thing } from './types';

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
  /** 'all' (the default): every word must match; 'any': at least one, those matching more words first. */
  match?: 'all' | 'any';
}

/**
 * Built-in textures matching a filter: words in the id, name, category, packs or tags (textures.json), a
 * category, a surface, a pack. Best matches first: a word that is a whole tag or name word counts more
 * than one found inside a longer word, and the words together in the name more still; ties keep the
 * library's order.
 */
export function searchTextures(f: TextureFilter = {}): TextureInfo[] {
  // Each word once, and at most 20 of them (a pasted page of text must not hold up the editor).
  const words = [...new Set((f.search ?? '').toLowerCase().split(/\s+/).filter(Boolean))].slice(0, 20);
  const phrase = words.join(' ');
  const scored: { t: TextureInfo; score: number; i: number }[] = [];
  BUILTIN_TEXTURES.forEach((t, i) => {
    if (f.category !== undefined && t.category !== f.category) return;
    if (f.surface !== undefined && !textureSurfaces(t.id).includes(f.surface)) return;
    if (f.pack !== undefined && !(t.packs ?? []).includes(f.pack)) return;
    if (!words.length) return void scored.push({ t, score: 0, i });
    const name = t.name.toLowerCase();
    const tokens = new Set([...t.id.split(/[_-]/), ...name.split(/[^a-z0-9]+/), t.category, ...(t.packs ?? []), ...(t.tags ?? [])].filter(Boolean));
    const text = `${t.id} ${name} ${[...tokens].join(' ')}`;
    let hits = 0;
    let score = 0;
    for (const w of words) {
      const s = tokens.has(w) ? 3 : [...tokens].some((k) => k.startsWith(w)) ? 2 : text.includes(w) ? 1 : 0;
      if (s) hits++;
      score += s;
    }
    if (f.match === 'any' ? !hits : hits < words.length) return;
    if (words.length > 1 && (name.includes(phrase) || t.id.replace(/_/g, ' ').includes(phrase))) score += 2;
    scored.push({ t, score: score + hits * 10, i });
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.t);
}

export { roomArea };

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
 * changes too). Doors, windows, holes in the floor, floors that hurt, heights and objects stay. With `furnish` (a room style id) the
 * style's furniture is added inside each room, where it fits.
 */
export function restyleRooms(floor: Floor, rooms: readonly RoomCells[], look: RoomLook, furnish?: string): RestyleResult {
  const area = new Set(rooms.flatMap((r) => r.area));
  const walls = new Set(rooms.flatMap((r) => r.walls));
  let out = updateCells(floor, area, (c) => {
    const next: Cell = { ...c };
    // A hole in the floor stays a hole: it is a way down, not a look. A floor that hurts (lava, acid,
    // slime) keeps its picture too, so it never looks harmless.
    if (look.floor !== undefined && c.floor !== OPEN && !floorHazard(c)) next.floor = look.floor;
    if (look.ceiling !== undefined) next.ceiling = look.ceiling;
    // The faces of steps and raised floors show the walls' texture, as in a room just built with it.
    if (look.wall !== undefined) next.wall = look.wall;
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
      // Only what landed in this room (a rectangle round an odd-shaped room holds other cells too), on
      // its level ground: not on stairs or a dais, nor at the foot of one.
      const level = groundLevel(out, r.area);
      const flat = (i: number) => {
        const c = out.cells[i];
        if (c.floorHeight !== level) return false;
        const x = i % out.width;
        return [x > 0 ? i - 1 : -1, x < out.width - 1 ? i + 1 : -1, i - out.width, i + out.width].every(
          (j) => !inside.has(j) || out.cells[j].floorHeight === level,
        );
      };
      const added = keepTheWay(
        out,
        r.area,
        furnished.things.filter((t) => {
          const i = Math.floor(t.y) * out.width + Math.floor(t.x);
          return !before.has(t.id) && inside.has(i) && flat(i);
        }),
      );
      furniture += added.length;
      if (added.length) out = { ...out, things: [...out.things, ...added] };
    }
  }
  return { floor: out, cells, walls: wallCount, furniture };
}

/** The cells a solid thing stands in or reaches into (none for one that can be walked through). */
function cellsTaken(floor: Floor, t: Thing): number[] {
  const r = solidRadius(t);
  if (r <= 0) return [];
  const out: number[] = [];
  const reach = Math.ceil(r);
  for (let y = Math.floor(t.y) - reach; y <= Math.floor(t.y) + reach; y++)
    for (let x = Math.floor(t.x) - reach; x <= Math.floor(t.x) + reach; x++)
      if (inBounds(floor, x, y) && ((x === Math.floor(t.x) && y === Math.floor(t.y)) || bodyReaches(t.x, t.y, r, { x, y }))) out.push(y * floor.width + x);
  return out;
}

/**
 * The new pieces of furniture that leave every way through a room open: each way in (a doorway,
 * an opening, a corridor) stays joined to every other and to everything the player goes to in the
 * room (the start, the exit, keys, pickups, switches), and nothing solid stands just inside a way
 * in or on such a thing. A piece that would block is left out. Ways the room joins stay joined in
 * the room itself, so every way across the map through it stays open too.
 */
function keepTheWay(floor: Floor, area: readonly number[], pieces: readonly Thing[]): Thing[] {
  if (!pieces.some((t) => solidRadius(t) > 0)) return [...pieces];
  const W = floor.width;
  const inside = new Set(area);
  const walkable = (i: number) => floor.cells[i]?.kind === 'floor' && !floor.cells[i].window;
  const near = (i: number) => {
    const x = i % W;
    return [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W].filter((j) => j >= 0 && j < floor.cells.length);
  };
  const ways = new Set<number>();
  for (const i of area) for (const j of near(i)) if (!inside.has(j) && walkable(j)) ways.add(j);
  const region = new Set([...area, ...ways]);
  const blocked = new Set<number>();
  for (const t of floor.things) for (const i of cellsTaken(floor, t)) blocked.add(i);
  // What must stay reachable: the ways in, and the cells of what the player goes to.
  const must = new Set(ways);
  for (const t of floor.things) {
    const i = Math.floor(t.y) * W + Math.floor(t.x);
    if (inside.has(i) && t.type !== 'decoration' && !blocked.has(i)) must.add(i);
  }
  const doorstep = new Set<number>();
  for (const w of ways) for (const j of near(w)) if (inside.has(j)) doorstep.add(j);
  const parts = () => {
    const part = new Map<number, number>();
    let id = 0;
    for (const s of region) {
      if (part.has(s) || blocked.has(s)) continue;
      const stack = [s];
      part.set(s, id);
      while (stack.length) {
        const i = stack.pop()!;
        for (const j of near(i)) if (region.has(j) && !blocked.has(j) && !part.has(j)) (part.set(j, id), stack.push(j));
      }
      id++;
    }
    return part;
  };
  const first = parts();
  const kept: Thing[] = [];
  for (const t of pieces) {
    const takes = cellsTaken(floor, t).filter((i) => !blocked.has(i));
    if (!takes.length) {
      kept.push(t);
      continue;
    }
    if (takes.some((i) => must.has(i) || doorstep.has(i))) continue;
    for (const i of takes) blocked.add(i);
    const now = parts();
    // Two things that were joined must still be joined.
    const leader = new Map<number, number>();
    let ok = true;
    for (const m of must) {
      const was = first.get(m);
      if (was === undefined) continue;
      const is = now.get(m);
      if (is === undefined) {
        ok = false;
        break;
      }
      const lead = leader.get(was);
      if (lead === undefined) leader.set(was, is);
      else if (lead !== is) {
        ok = false;
        break;
      }
    }
    if (ok) kept.push(t);
    else for (const i of takes) blocked.delete(i);
  }
  return kept;
}

/** The floor height most of a room stands at. */
function groundLevel(floor: Floor, area: readonly number[]): number {
  const count = new Map<number, number>();
  for (const i of area) count.set(floor.cells[i].floorHeight, (count.get(floor.cells[i].floorHeight) ?? 0) + 1);
  let best = 0;
  let most = -1;
  for (const [h, n] of count) if (n > most) [best, most] = [h, n];
  return best;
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
  // Missing: an id that names no texture, as the map checker counts them: 'open' (a hole) anywhere but a
  // floor and 'sky' anywhere but a ceiling are missing too.
  const hit = (s: Surface, id: string) => (from === null ? !!id && (id === OPEN ? s !== 'floor' : id === SKY ? s !== 'ceiling' : !exists(id)) : id === from);
  const swap = (s: Surface, id: string): string => {
    if (!want.has(s) || !hit(s, id)) return id;
    const next = target(s);
    // Step faces are counted below, only where one shows.
    if (next !== id && s !== 'step') counts[s]++;
    return next;
  };
  const cells = [...(o.cells ?? floor.cells.keys())];
  const out = updateCells(floor, cells, (c) => {
    if (c.kind === 'empty') return c;
    if (c.kind === 'wall') {
      const wall = swap('wall', c.wall);
      return wall === c.wall ? c : { ...c, wall };
    }
    const next: Cell = { ...c, wall: swap('step', c.wall), floor: swap('floor', c.floor), ceiling: swap('ceiling', c.ceiling) };
    if (c.door) next.door = { ...c.door, texture: swap('door', c.door.texture) };
    // Lava painted as lava whose picture is replaced: what hurts follows the new picture (none for a
    // floor that does not hurt), so a floor never burns without looking like it.
    if (next.floor !== c.floor && c.hazard && c.hazard !== 'none' && HAZARD_TEXTURES[c.floor] === c.hazard) delete next.hazard;
    return next;
  });
  // A floor cell's wall texture is only seen where it shows a face: a step, a raised or sunken floor, a lower
  // ceiling next to it, a window frame, a lift or the sides of a hole. Those are the step uses counted.
  for (const i of cells)
    if (out.cells[i] !== floor.cells[i] && floor.cells[i].kind === 'floor' && out.cells[i].wall !== floor.cells[i].wall && showsFace(floor, i)) counts.step++;
  return { floor: out, counts };
}

/**
 * Does this floor cell show its wall texture (see replaceTextures)? A face between two floor cells is drawn with the
 * texture of the cell whose side it is (the game's mesh): the higher floor's step, the lower ceiling's drop. So one
 * raised cell is one step use, not also each floor beside it (FXB-7: uses count cells, as on every other surface).
 */
function showsFace(floor: Floor, i: number): boolean {
  const c = floor.cells[i];
  if (c.window || c.lift || c.floor === OPEN) return true;
  const x = i % floor.width;
  for (const j of [x > 0 ? i - 1 : -1, x < floor.width - 1 ? i + 1 : -1, i - floor.width, i + floor.width]) {
    const n = j >= 0 ? floor.cells[j] : undefined;
    if (n?.kind === 'floor' && (n.floorHeight < c.floorHeight || n.ceilingHeight > c.ceilingHeight)) return true;
  }
  return false;
}
