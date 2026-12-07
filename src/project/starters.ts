/**
 * Starter markers for new maps made for a section of the Maps panel (spec 1 §5.5): a Horde map gets a player start and
 * two Horde entries, an Arena map four Deathmatch starts, a Campaign or Co-op map a player start. Only what a map is
 * short of is added, each on a free cell where the player can walk, spread apart, so running it again adds nothing and
 * starts never overlap. They are ordinary markers: they can be moved or deleted like any other.
 */
import { freeCell, startSpot } from './fixes';
import { makeId } from './ids';
import { findPlayerStart } from './maps';
import { typesForNew, type NewMapKind } from './mapTypes';
import { buildSpace, cellSpan } from './space';
import type { Floor, Level, Thing, ThingType } from './types';

/** Markers a new map of a kind starts with, by type: how many of each it should have. */
export function starterNeeds(kind: NewMapKind): Partial<Record<ThingType, number>> {
  switch (kind) {
    case 'horde':
      return { player_start: 1, horde_spawn: 2 };
    case 'arena':
      return { player_start: 1, start_dm: 4 };
    default:
      return { player_start: 1 };
  }
}

/** Open floor where the player can walk from the start on the start's floor (or the first free spot), as cells. */
function walkable(level: Level): { floor: Floor; cells: number[]; from: number } | null {
  const found = findPlayerStart(level);
  const spot = found ? { floorId: found.floor.id, x: Math.floor(found.thing.x), y: Math.floor(found.thing.y) } : startSpot(level);
  if (!spot) return null;
  const floor = level.floors.find((f) => f.id === spot.floorId)!;
  const f = level.floors.indexOf(floor);
  const space = buildSpace(level);
  const W = floor.width;
  const from = spot.y * W + spot.x;
  const seen = new Uint8Array(floor.cells.length);
  const out: number[] = [];
  const stack = [from];
  seen[from] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    out.push(i);
    const x = i % W;
    const y = (i - x) / W;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= floor.height) continue;
      const j = ny * W + nx;
      const c = floor.cells[j];
      if (seen[j] || c.kind !== 'floor' || c.window || (c.door && (c.door.key || c.door.remote)) || cellSpan(space, f, nx, ny) < 0) continue;
      seen[j] = 1;
      stack.push(j);
    }
  }
  return { floor, cells: out, from };
}

/**
 * Free cells spread as far apart as they can be (from each other, from the player start and from what is already
 * placed), where the player can walk to. Never on a cell that already has something on it, so starts never overlap.
 */
export function spreadSpots(level: Level, n: number): { floorId: string; x: number; y: number }[] {
  const w = walkable(level);
  if (!w || n <= 0) return [];
  const W = w.floor.width;
  const free = w.cells.filter((i) => freeCell(w.floor, i % W, Math.floor(i / W)));
  // Away from walls first: cells with open floor all round.
  const open = (i: number) => {
    const x = i % W;
    const y = Math.floor(i / W);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const c = w.floor.cells[(y + dy) * W + x + dx];
        if (x + dx < 0 || y + dy < 0 || x + dx >= W || y + dy >= w.floor.height || !c || c.kind !== 'floor') return false;
      }
    return true;
  };
  const roomy = free.filter(open);
  const pool = roomy.length >= n ? roomy : free;
  const taken: { x: number; y: number }[] = w.floor.things.map((t) => ({ x: Math.floor(t.x), y: Math.floor(t.y) }));
  if (!taken.length) taken.push({ x: w.from % W, y: Math.floor(w.from / W) });
  const out: { floorId: string; x: number; y: number }[] = [];
  const used = new Set<number>();
  for (let k = 0; k < n; k++) {
    let best = -1;
    let bestD = -1;
    for (const i of pool) {
      if (used.has(i)) continue;
      const x = i % W;
      const y = Math.floor(i / W);
      let d = Infinity;
      for (const t of taken) d = Math.min(d, (t.x - x) ** 2 + (t.y - y) ** 2);
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best < 0) break;
    used.add(best);
    const x = best % W;
    const y = Math.floor(best / W);
    taken.push({ x, y });
    out.push({ floorId: w.floor.id, x, y });
  }
  return out;
}

/** How many of each marker the map has. */
export function markerCount(level: Level, type: ThingType): number {
  return level.floors.reduce((n, f) => n + f.things.filter((t) => t.type === type).length, 0);
}

/**
 * The map with the markers a kind of map starts with: only those it is short of (running it again adds nothing), each
 * on its own free cell. They are ordinary markers: they can be moved or deleted like any other.
 */
export function addStarterMarkers(level: Level, kind: NewMapKind): { level: Level; added: Partial<Record<ThingType, number>> } {
  const needs = starterNeeds(kind);
  const added: Partial<Record<ThingType, number>> = {};
  let out = level;
  if ((needs.player_start ?? 0) > 0 && !findPlayerStart(out)) {
    const s = startSpot(out);
    if (s) {
      out = withThing(out, s.floorId, { id: makeId('thg'), type: 'player_start', x: s.x + 0.5, y: s.y + 0.5, angle: 0, props: {} });
      added.player_start = 1;
    }
  }
  for (const type of Object.keys(needs) as ThingType[]) {
    if (type === 'player_start') continue;
    const short = (needs[type] ?? 0) - markerCount(out, type);
    if (short <= 0) continue;
    const spots = spreadSpots(out, short);
    for (const s of spots) out = withThing(out, s.floorId, { id: makeId('thg'), type, x: s.x + 0.5, y: s.y + 0.5, angle: 0, props: {} });
    if (spots.length) added[type] = spots.length;
  }
  return { level: out, added };
}

function withThing(level: Level, floorId: string, t: Thing): Level {
  return { ...level, floors: level.floors.map((f) => (f.id === floorId ? { ...f, things: [...f.things, t] } : f)) };
}

/** A new map made ready for its kind: its types, and its starter markers. */
export function prepareNewMap(level: Level, kind: NewMapKind = 'map'): Level {
  return addStarterMarkers({ ...level, modes: typesForNew(kind) }, kind).level;
}
