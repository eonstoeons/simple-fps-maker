/**
 * Starter markers for new maps made for a section of the Maps panel (spec 1 §5.5): a Horde map gets a player start and
 * two Horde entries, an Arena map four Deathmatch starts and two starts for each team (red on one side, blue on the
 * other), a Campaign or Co-op map a player start. Only what a map is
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
      return { player_start: 1, start_dm: 4, start_red: 2, start_blue: 2 };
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
export function spreadSpots(level: Level, n: number, side?: Side): { floorId: string; x: number; y: number }[] {
  const w = walkable(level);
  if (!w || n <= 0) return [];
  const W = w.floor.width;
  const all = w.cells.filter((i) => freeCell(w.floor, i % W, Math.floor(i / W)));
  // One side of the walkable area (along its longer way): the red team's half, or the blue team's.
  const half = side ? sideOf(all, W) : null;
  const free = half ? all.filter((i) => half(i) === side) : all;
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

/** Which half of the walkable area a team's starts go in: 'low' (left or top) or 'high' (right or bottom). */
export type Side = 'low' | 'high';

function sideOf(cells: number[], W: number): (i: number) => Side {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const i of cells) {
    const x = i % W;
    const y = Math.floor(i / W);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const wide = x1 - x0 >= y1 - y0;
  const mid = wide ? (x0 + x1) / 2 : (y0 + y1) / 2;
  return (i) => ((wide ? i % W : Math.floor(i / W)) < mid ? 'low' : 'high');
}

/** The middle of the walkable area, for starts to face. */
function middle(level: Level): { x: number; y: number } | null {
  const w = walkable(level);
  if (!w || !w.cells.length) return null;
  let x = 0;
  let y = 0;
  for (const i of w.cells) {
    x += i % w.floor.width;
    y += Math.floor(i / w.floor.width);
  }
  return { x: x / w.cells.length, y: y / w.cells.length };
}

/** The angle (0 east, 90 south, in steps of 90) from a cell toward a point. */
const facing = (x: number, y: number, to: { x: number; y: number } | null): number =>
  to ? (((Math.round(Math.atan2(to.y - y, to.x - x) / (Math.PI / 2)) * 90) % 360) + 360) % 360 : 0;

/** How many of each marker the map has. */
export function markerCount(level: Level, type: ThingType): number {
  return level.floors.reduce((n, f) => n + f.things.filter((t) => t.type === type).length, 0);
}

/**
 * The map with the markers a kind of map starts with: only those it is short of (running it again adds nothing), each
 * on its own free cell. They are ordinary markers: they can be moved or deleted like any other.
 */
export function addStarterMarkers(level: Level, kind: NewMapKind, only?: readonly ThingType[]): { level: Level; added: Partial<Record<ThingType, number>> } {
  const all = starterNeeds(kind);
  // Only some of the kinds (a fix adds just the starts it is about).
  const needs: Partial<Record<ThingType, number>> = only ? Object.fromEntries(Object.entries(all).filter(([t]) => only.includes(t as ThingType))) : all;
  const toward = middle(level);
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
    // Red starts on one side, blue on the other; every start faces the middle.
    const spots = spreadSpots(out, short, type === 'start_red' ? 'low' : type === 'start_blue' ? 'high' : undefined);
    for (const s of spots)
      out = withThing(out, s.floorId, {
        id: makeId('thg'),
        type,
        x: s.x + 0.5,
        y: s.y + 0.5,
        angle: type === 'horde_spawn' ? 0 : facing(s.x, s.y, toward),
        props: {},
      });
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
