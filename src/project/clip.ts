/**
 * Copy and paste parts of a map: cells (with their heights, textures, doors,
 * lifts and everything else) and the objects standing in them. A copied part
 * remembers its shape, so an L-shaped selection pastes as an L.
 */
import { makeId } from './ids';
import type { Cell, CellPos, Floor, Thing } from './types';

export interface ClipThing extends Omit<Thing, 'links'> {
  /** Linked doors and lifts inside the copied part (relative to its top-left). */
  links?: CellPos[];
  /** Linked doors and lifts outside it (map positions, kept as they are). */
  outside?: CellPos[];
}

export interface MapClip {
  w: number;
  h: number;
  /** Row by row; null where the copied part has a hole (cells that were not selected). */
  cells: (Cell | null)[];
  /** Objects with positions relative to the top-left of the part. */
  things: ClipThing[];
}

/**
 * Copy the given cells (indices on the floor) and objects. Objects standing in
 * a copied cell come along; the player start never does (a map has one).
 */
export function copyArea(floor: Floor, cells: readonly number[], thingIds: readonly string[] = []): MapClip | null {
  const W = floor.width;
  const picked = new Set(cells.filter((i) => i >= 0 && i < floor.cells.length));
  const things = floor.things.filter((t) => t.type !== 'player_start' && (thingIds.includes(t.id) || picked.has(Math.floor(t.y) * W + Math.floor(t.x))));
  // Objects selected on their own bring their cells' outline into the part (but not the cells).
  const spots = [...picked].map((i) => ({ x: i % W, y: Math.floor(i / W) }));
  for (const t of things) spots.push({ x: Math.floor(t.x), y: Math.floor(t.y) });
  if (!spots.length) return null;
  // A loop, not Math.min(...spots): a big map's whole floor is too many arguments for one call.
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of spots) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const out: (Cell | null)[] = [];
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      out.push(picked.has(i) ? structuredClone(floor.cells[i]) : null);
    }
  const inside = (p: CellPos) => p.x >= x0 && p.y >= y0 && p.x <= x1 && p.y <= y1 && picked.has(p.y * W + p.x);
  return {
    w,
    h,
    cells: out,
    things: things.map((t) => {
      const { links, ...rest } = structuredClone(t);
      const c: ClipThing = { ...rest, x: t.x - x0, y: t.y - y0 };
      const inLinks = (links ?? []).filter(inside).map((l) => ({ x: l.x - x0, y: l.y - y0 }));
      const outLinks = (links ?? []).filter((l) => !inside(l));
      if (inLinks.length) c.links = inLinks;
      if (outLinks.length) c.outside = outLinks;
      return c;
    }),
  };
}

/**
 * Paste a copied part with its top-left corner at `at`. Cells off the edge of
 * the floor are left out. Objects already standing where cells land are
 * removed (the player start stays). Pasted objects get new ids; a teleporter
 * copied with its destination leads to the new destination.
 */
export function pasteArea(floor: Floor, clip: MapClip, at: CellPos): { floor: Floor; cells: number[]; things: string[] } {
  const W = floor.width;
  const H = floor.height;
  const cells = floor.cells.slice();
  const landed = new Set<number>();
  for (let dy = 0; dy < clip.h; dy++)
    for (let dx = 0; dx < clip.w; dx++) {
      const c = clip.cells[dy * clip.w + dx];
      const x = at.x + dx;
      const y = at.y + dy;
      if (!c || x < 0 || y < 0 || x >= W || y >= H) continue;
      cells[y * W + x] = structuredClone(c);
      landed.add(y * W + x);
    }
  const kept = floor.things.filter((t) => t.type === 'player_start' || !landed.has(Math.floor(t.y) * W + Math.floor(t.x)));
  const ids = new Map<string, string>();
  for (const t of clip.things) ids.set(t.id, makeId('thg'));
  const added: Thing[] = [];
  for (const t of clip.things) {
    const x = t.x + at.x;
    const y = t.y + at.y;
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const { links, outside, ...rest } = structuredClone(t);
    const thing: Thing = { ...rest, id: ids.get(t.id)!, x, y };
    const all = [...(links ?? []).map((l) => ({ x: l.x + at.x, y: l.y + at.y })), ...(outside ?? [])].filter((l) => l.x >= 0 && l.y >= 0 && l.x < W && l.y < H);
    if (all.length) thing.links = all;
    if (thing.type === 'teleporter' && typeof thing.props.to === 'string' && ids.has(thing.props.to))
      thing.props = { ...thing.props, to: ids.get(thing.props.to)! };
    added.push(thing);
  }
  return { floor: { ...floor, cells, things: [...kept, ...added] }, cells: [...landed].sort((a, b) => a - b), things: added.map((t) => t.id) };
}
