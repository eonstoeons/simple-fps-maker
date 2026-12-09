/**
 * LVX (owner's level-design brief: a clear main way, little backtracking): how far a campaign or co-op map makes the
 * player walk. The direct walk is the shortest from the start to the exit with every door open; the tour is the
 * shortest that picks up each key a locked door needs, in the best order, before going through it. Their difference is
 * the detour the keys cost. Measured on the ground floor (the keys, the start and the exit of a generated map are all
 * there; storeys are optional), walking as the editor's own check does (canStep), windows shut, switches ignored.
 */
import { canStep } from '../validate';
import type { Level } from '../types';

const KEYBIT: Record<string, number> = { red: 1, blue: 2, yellow: 4 };

export interface KeyRoute {
  /** Cells walked from the start to the exit, every door open. */
  direct: number;
  /** Cells walked from the start to the exit picking up the keys the locked doors need. */
  tour: number;
}

/** The map's key route on its ground floor, or null when it cannot be measured there (no start or exit, a goal above). */
export function keyRoute(level: Level): KeyRoute | null {
  const f = level.floors[0];
  if (!f) return null;
  const W = level.width;
  const H = level.height;
  const N = W * H;
  const at = (t: { x: number; y: number }) => Math.floor(t.y) * W + Math.floor(t.x);
  const start = f.things.find((t) => t.type === 'player_start');
  const exit = f.things.find((t) => t.type === 'exit');
  if (!start || !exit) return null;
  // A key or exit on a floor above: not measured here (the caller keeps the map as it is).
  for (let k = 1; k < level.floors.length; k++) if (level.floors[k].things.some((t) => t.type === 'exit' || t.type.startsWith('key_'))) return null;
  const keyAt = new Map<number, number>();
  for (const t of f.things) if (t.type.startsWith('key_')) keyAt.set(at(t), (keyAt.get(at(t)) ?? 0) | (KEYBIT[t.type.slice(4)] ?? 0));
  const s0 = at(start);
  const goal = at(exit);
  const walk = (withKeys: boolean): number => {
    const dist = new Int32Array(N * 8).fill(-1);
    const first = s0 * 8 + (withKeys ? (keyAt.get(s0) ?? 0) : 7);
    dist[first] = 0;
    const q = [first];
    for (let h = 0; h < q.length; h++) {
      const s = q[h];
      const k = s >> 3;
      if (k === goal) return dist[s];
      const mask = s & 7;
      const a = f.cells[k];
      const x = k % W;
      const y = (k - x) / W;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        const b = f.cells[j];
        if (!b || b.window || !canStep(a, b)) continue;
        const lock = b.door?.key ? (KEYBIT[b.door.key] ?? 0) : 0;
        if (lock && !(mask & lock)) continue;
        const ns = j * 8 + (mask | (keyAt.get(j) ?? 0));
        if (dist[ns] >= 0) continue;
        dist[ns] = dist[s] + 1;
        q.push(ns);
      }
    }
    return -1;
  };
  const direct = walk(false);
  const tour = walk(true);
  if (direct < 0 || tour < 0) return null;
  return { direct, tour };
}

/**
 * Too roundabout for the map's Layout setting: Straightforward allows a short detour for its key (a side room off the
 * way on), Exploring a longer one; Complex is meant to send the player back and forth (no limit). A detour counts only
 * when it is both long in cells and long against the direct walk, so a small map's short walk is not held against it.
 */
export function tooRoundabout(level: Level, route: string | undefined): boolean {
  const cap = route === 'complex' ? null : route === 'exploring' ? { cells: 60, ratio: 2 } : { cells: 30, ratio: 1.5 };
  if (!cap) return false;
  const r = keyRoute(level);
  if (!r || r.direct <= 0) return false;
  return r.tour - r.direct > cap.cells && r.tour / r.direct > cap.ratio;
}
