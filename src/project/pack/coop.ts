/**
 * Co-op on campaign maps (owner spec Part 10): starts for the other players next to the player start, on the same
 * floor and level, on open floor that can be walked to from the start, a step apart, facing the same way. A
 * campaign map keeps its single-player balance; the game scales the enemies for more players (Co-op settings).
 */
import { makeId } from '../ids';
import { findPlayerStart } from '../maps';
import { canStep } from '../validate';
import type { Level, Thing } from '../types';

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** How many co-op starts a campaign map gets (the start itself is the first player's). */
export const COOP_STARTS = 3;

/** The map with co-op starts next to its player start (unchanged when it has them already or has no start). */
export function addCoopStarts(level: Level, want = COOP_STARTS): Level {
  if (level.floors.some((f) => f.things.some((t) => t.type === 'start_coop'))) return level;
  const found = findPlayerStart(level);
  if (!found) return level;
  const { floor, thing: start } = found;
  const W = floor.width;
  const H = floor.height;
  const sx = Math.floor(start.x);
  const sy = Math.floor(start.y);
  if (sx < 0 || sy < 0 || sx >= W || sy >= H) return level;
  const taken = new Set(floor.things.map((t) => Math.floor(t.y) * W + Math.floor(t.x)));
  const home = floor.cells[sy * W + sx];
  // Open floor near the start, in walking order (never through a door, a secret or a hazard).
  const dist = new Map<number, number>([[sy * W + sx, 0]]);
  const queue = [sy * W + sx];
  const picked: number[] = [];
  while (queue.length && picked.length < want) {
    const at = queue.shift()!;
    const d = dist.get(at)!;
    if (d >= 6) break;
    const x = at % W;
    const y = (at - x) / W;
    for (const [dx, dy] of N4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const k = ny * W + nx;
      if (dist.has(k)) continue;
      const a = floor.cells[at];
      const b = floor.cells[k];
      if (!canStep(a, b) || b.door || b.secret || (b.hazard && b.hazard !== 'none') || b.lift) continue;
      dist.set(k, d + 1);
      queue.push(k);
      const level = Math.abs(b.floorHeight - home.floorHeight) < 0.01;
      const spaced = picked.every((p) => Math.abs((p % W) - nx) + Math.abs(Math.floor(p / W) - ny) >= 1);
      if (level && !b.water && !taken.has(k) && spaced && picked.length < want) picked.push(k);
    }
  }
  if (!picked.length) return level;
  const add: Thing[] = picked.map((k) => ({
    id: makeId('thg'),
    type: 'start_coop',
    x: (k % W) + 0.5,
    y: Math.floor(k / W) + 0.5,
    angle: start.angle,
    props: {},
  }));
  return { ...level, floors: level.floors.map((f) => (f === floor ? { ...f, things: [...f.things, ...add] } : f)) };
}

/** Co-op starts on the map (all floors). */
export const coopStartCount = (level: Level): number => level.floors.reduce((n, f) => n + f.things.filter((t) => t.type === 'start_coop').length, 0);
