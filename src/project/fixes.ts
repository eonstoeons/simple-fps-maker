/**
 * Where the Problems panel's one-click fixes put things: a missing player
 * start, a missing exit, a key the player cannot reach. Pure: the editor
 * places them with its usual commands (editor/fixes.ts).
 */
import { allPlayerStarts } from './maps';
import { floorHazard } from './powers';
import { buildSpace, canStepSpans, cellSpan, columnIndex, type Space } from './space';
import { OPEN, PLAYER_HEIGHT, type Floor, type Level } from './types';
import { progressReach, teleportLinks } from './validate';

export interface Spot {
  floorId: string;
  x: number;
  y: number;
}

/**
 * A floor cell where something can stand: open floor (not a door, window,
 * lift, hole, water, secret area or a floor that hurts), with room to stand,
 * and nothing placed on it yet.
 */
export function freeCell(floor: Floor, x: number, y: number): boolean {
  const c = floor.cells[y * floor.width + x];
  if (!c || c.kind !== 'floor' || c.floor === OPEN || c.door || c.window || c.lift || c.water || c.secret || floorHazard(c)) return false;
  if (c.ceilingHeight - c.floorHeight < PLAYER_HEIGHT) return false;
  return !floor.things.some((t) => Math.floor(t.x) === x && Math.floor(t.y) === y);
}

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/**
 * Where a missing player start goes: in the first room (the open area round
 * the first free cell, row by row), on the preferred floor if it has one,
 * away from doorways and as near the middle of the room as possible.
 */
export function startSpot(level: Level, preferFloorId?: string): Spot | null {
  const space = buildSpace(level);
  const floors = [...level.floors].sort((a, b) => Number(b.id === preferFloorId) - Number(a.id === preferFloorId));
  for (const floor of floors) {
    const f = level.floors.indexOf(floor);
    const W = floor.width;
    const ok = (x: number, y: number) => {
      if (!freeCell(floor, x, y)) return false;
      const sp = cellSpan(space, f, x, y);
      return sp >= 0 && space.top[sp] - space.bottom[sp] >= PLAYER_HEIGHT;
    };
    let first = -1;
    for (let i = 0; i < floor.cells.length && first < 0; i++) if (ok(i % W, Math.floor(i / W))) first = i;
    if (first < 0) continue;
    // The room: open floor joined to it, up to doors.
    const inRoom = new Uint8Array(floor.cells.length);
    const room: number[] = [];
    const stack = [first];
    inRoom[first] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      room.push(i);
      for (const [dx, dy] of N4) {
        const x = (i % W) + dx;
        const y = Math.floor(i / W) + dy;
        if (x < 0 || y < 0 || x >= W || y >= floor.height) continue;
        const j = y * W + x;
        const c = floor.cells[j];
        if (inRoom[j] || c.kind !== 'floor' || c.door || c.window || c.floor === OPEN) continue;
        inRoom[j] = 1;
        stack.push(j);
      }
    }
    const mx = room.reduce((s, i) => s + (i % W), 0) / room.length;
    const my = room.reduce((s, i) => s + Math.floor(i / W), 0) / room.length;
    // Open floor all round (not a doorway or a corridor) first, then nearest the middle.
    const inside = (x: number, y: number) => {
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= floor.height || !inRoom[ny * W + nx]) return false;
        }
      return true;
    };
    let best: { i: number; score: number } | null = null;
    for (const i of room) {
      const x = i % W;
      const y = Math.floor(i / W);
      if (!ok(x, y)) continue;
      const score = (inside(x, y) ? 0 : 1e6) + (x - mx) ** 2 + (y - my) ** 2;
      if (!best || score < best.score) best = { i, score };
    }
    if (best) return { floorId: floor.id, x: best.i % W, y: Math.floor(best.i / W) };
  }
  return null;
}

/**
 * Walking steps from the player start to every span the player can really
 * get to (locked doors open only once their key is reachable, as in the map
 * checks); -1 elsewhere. Null without a usable player start.
 */
function stepsFromStart(level: Level, space: Space): Int32Array | null {
  const start = allPlayerStarts(level)[0];
  if (!start) return null;
  const f = level.floors.indexOf(start.floor);
  const s = cellSpan(space, f, Math.floor(start.thing.x), Math.floor(start.thing.y));
  if (s < 0) return null;
  const { reach } = progressReach(level, space, s);
  const tele = teleportLinks(level, space);
  const dist = new Int32Array(space.spanCount).fill(-1);
  dist[s] = 0;
  const queue = [s];
  for (let q = 0; q < queue.length; q++) {
    const a = queue[q];
    const c = space.column[a];
    const x = c % space.width;
    const y = (c - x) / space.width;
    const next: number[] = [];
    for (const [dx, dy] of N4) {
      const nc = columnIndex(space, x + dx, y + dy);
      if (nc < 0) continue;
      for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++) if (canStepSpans(space, a, t)) next.push(t);
    }
    for (const t of tele) if (t.from === a) next.push(t.to);
    for (const t of next)
      if (dist[t] < 0 && reach[t]) {
        dist[t] = dist[a] + 1;
        queue.push(t);
      }
  }
  return dist;
}

/**
 * The free cell farthest (by walking) from the player start among those the
 * player can get to now: where a missing exit goes, or a key for a door the
 * player cannot open yet (it ends up before that door). Null without a start.
 */
export function farthestSpot(level: Level): Spot | null {
  const space = buildSpace(level);
  const dist = stepsFromStart(level, space);
  if (!dist) return null;
  let best: { spot: Spot; d: number } | null = null;
  level.floors.forEach((floor, f) => {
    for (let i = 0; i < floor.cells.length; i++) {
      const x = i % floor.width;
      const y = Math.floor(i / floor.width);
      if (floor.cells[i].kind !== 'floor') continue;
      const sp = cellSpan(space, f, x, y);
      if (sp < 0 || dist[sp] < 0 || (best && dist[sp] <= best.d) || !freeCell(floor, x, y)) continue;
      best = { spot: { floorId: floor.id, x, y }, d: dist[sp] };
    }
  });
  return (best as { spot: Spot } | null)?.spot ?? null;
}
