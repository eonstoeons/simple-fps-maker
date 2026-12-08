/**
 * MPH: cover on deathmatch, team and horde maps. Open rings and yards let one spot see most of the map (one player
 * holds it, everyone else is shot crossing it). After the things are placed, the longest sight lines across the map are
 * found and broken with blocks of wall (pillars, crates, low walls in the room's own wall texture) where most of them
 * cross, so fights happen at mixed ranges: some long lanes stay, most of the map is mid and close range.
 *
 * Never on a walking lane, a doorway, stairs, a lift, water, a hurting floor, a thing or beside one; the map stays in one
 * piece (every cell that was reachable still is). Team maps get blocks on the red half, mirrored to the blue half.
 * Deterministic: the same map gives the same blocks.
 */
import type { Rng } from '../../music/rng';
import { EMPTY_CELL } from '../defaults';
import { floorHazard } from '../powers';
import type { Cell, Floor } from '../types';
import type { Built } from './geometry';
import type { Plan } from './plan';
import { cellSight } from './spawns';

/** Tests turn the pass off to measure the maps without it. */
export const COVER_PASS = { on: true };

/** A sight line this long (cells) or longer is a long one. */
const LONG = 12;
/** A block must break at least this many long lines to be worth it. */
const WORTH = 6;

export interface CoverResult {
  floor: Floor;
  blocks: number;
}

export function coverPass(f: Floor, built: Pick<Built, 'lane' | 'owner' | 'looks'>, plan: Plan, rng: Rng): CoverResult {
  const W = f.width;
  const H = f.height;
  const half = plan.mirrored ? Math.floor(W / 2) - 2 : W;
  const cells = f.cells.slice();
  const walkable = (c: Cell | undefined) => !!c && c.kind === 'floor';
  // Cells near a thing, a door or a window are kept clear (one cell round).
  const keep = new Uint8Array(W * H);
  const guard = (x: number, y: number, r: number) => {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const X = x + dx;
        const Y = y + dy;
        if (X >= 0 && Y >= 0 && X < W && Y < H) keep[Y * W + X] = 1;
      }
  };
  for (const t of f.things) guard(Math.floor(t.x), Math.floor(t.y), 1);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = cells[y * W + x];
      if (c.door || c.window || c.lift || c.stairs) guard(x, y, 2);
    }
  // A block cell: plain floor inside an area, off the lanes, two cells from the area's own walls, level with its neighbours.
  const fits = (x: number, y: number) => {
    if (x < 2 || y < 2 || x >= Math.min(W - 2, half) || y >= H - 2) return false;
    const k = y * W + x;
    const c = cells[k];
    if (!walkable(c) || keep[k] || built.lane[k] || built.owner[k] < 0 || c.water || floorHazard(c)) return false;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const n = cells[(y + dy) * W + x + dx];
        if (!walkable(n) || Math.abs(n.floorHeight - c.floorHeight) > 0) return false;
      }
    return true;
  };
  // The long sight lines: between sample spots on the walkable floor, rasterised into the cells they cross.
  const samples: number[] = [];
  for (let y = 1; y < H - 1; y += 3) for (let x = 1; x < W - 1; x += 3) if (walkable(cells[y * W + x])) samples.push(y * W + x);
  const lines: number[][] = [];
  const count = new Int32Array(W * H);
  const view = { ...f, cells };
  for (let i = 0; i < samples.length; i++)
    for (let j = i + 1; j < samples.length; j++) {
      const a = samples[i];
      const b = samples[j];
      const ax = (a % W) + 0.5;
      const ay = Math.floor(a / W) + 0.5;
      const bx = (b % W) + 0.5;
      const by = Math.floor(b / W) + 0.5;
      const d = Math.hypot(bx - ax, by - ay);
      if (d < LONG || !cellSight(view, ax, ay, bx, by)) continue;
      const list: number[] = [];
      const n = Math.ceil(d * 2);
      let last = -1;
      for (let s = 1; s < n; s++) {
        const c = Math.floor(ay + ((by - ay) * s) / n) * W + Math.floor(ax + ((bx - ax) * s) / n);
        if (c !== last) list.push((last = c));
      }
      const id = lines.length;
      lines.push(list);
      for (const c of list) count[c]++;
      void id;
    }
  const broken = new Uint8Array(lines.length);
  const byCell = new Map<number, number[]>();
  lines.forEach((l, id) => {
    for (const c of l) {
      if (!count[c]) continue;
      let arr = byCell.get(c);
      if (!arr) byCell.set(c, (arr = []));
      arr.push(id);
    }
  });
  // How many cells are walkable from a cell (4 ways, steps of up to 2), to keep the map in one piece.
  const reachCount = (from: number) => {
    const seen = new Uint8Array(W * H);
    const q = [from];
    seen[from] = 1;
    let n = 0;
    while (q.length) {
      const c = q.pop()!;
      n++;
      const x = c % W;
      const y = (c - x) / W;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const j = (y + dy) * W + x + dx;
        if (x + dx < 0 || y + dy < 0 || x + dx >= W || y + dy >= H || seen[j]) continue;
        const nc = cells[j];
        if (!walkable(nc) || Math.abs(nc.floorHeight - cells[c].floorHeight) > 2) continue;
        seen[j] = 1;
        q.push(j);
      }
    }
    return n;
  };
  const start = f.things.find((t) => t.type === 'player_start');
  const startCell = start ? Math.floor(start.y) * W + Math.floor(start.x) : samples[0];
  let reachable = startCell !== undefined ? reachCount(startCell) : 0;
  // Budget: a block for about every 110 open cells (the mirrored half counts once), at most 3 per area.
  let open = 0;
  for (let i = 0; i < W * H; i++) if (walkable(cells[i]) && i % W < half) open++;
  const budget = Math.max(2, Math.min(16, Math.round(open / 110)));
  const perArea = new Map<number, number>();
  const placed: { x: number; y: number }[] = [];
  const shapes: [number, number][][] = [
    [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ],
    [
      [0, 0],
      [1, 0],
      [2, 0],
    ],
    [
      [0, 0],
      [0, 1],
      [0, 2],
    ],
    [[0, 0]],
  ];
  for (let b = 0; b < budget; b++) {
    // The cell most long lines cross that a block fits on.
    let best = -1;
    let bestN = WORTH - 1;
    for (const [c, ids] of byCell) {
      let n = 0;
      for (const id of ids) if (!broken[id]) n++;
      if (n > bestN || (n === bestN && best >= 0 && c < best)) {
        const x = c % W;
        const y = (c - x) / W;
        if (!fits(x, y) || (perArea.get(built.owner[c]) ?? 0) >= 3 || placed.some((p) => Math.hypot(p.x - x, p.y - y) < 5)) continue;
        best = c;
        bestN = n;
      }
    }
    if (best < 0) break;
    const bx = best % W;
    const by = (best - bx) / W;
    // A shape that fits (a square, a short wall either way, or a pillar), picked by the code among those that fit.
    const ok = shapes.filter((sh) => sh.every(([dx, dy]) => fits(bx + dx, by + dy)));
    const sh = ok.length ? ok[Math.min(ok.length - 1, Math.floor(rng.next() * Math.min(ok.length, 2)))] : null;
    if (!sh) {
      keep[best] = 1;
      b--;
      continue;
    }
    const area = built.owner[best];
    const wall = built.looks[area]?.wall ?? cells[best].wall;
    const before = sh.map(([dx, dy]) => cells[(by + dy) * W + bx + dx]);
    for (const [dx, dy] of sh) cells[(by + dy) * W + bx + dx] = { ...EMPTY_CELL, kind: 'wall', wall };
    const now = startCell !== undefined ? reachCount(startCell) : 0;
    if (startCell !== undefined && now !== reachable - sh.length) {
      // It cut the map: put it back, never here again.
      sh.forEach(([dx, dy], k) => (cells[(by + dy) * W + bx + dx] = before[k]));
      keep[best] = 1;
      b--;
      continue;
    }
    reachable = now;
    for (const [dx, dy] of sh) {
      const c = (by + dy) * W + bx + dx;
      for (const id of byCell.get(c) ?? []) broken[id] = 1;
      guard(bx + dx, by + dy, 1);
    }
    perArea.set(area, (perArea.get(area) ?? 0) + 1);
    placed.push({ x: bx, y: by });
  }
  return { floor: { ...f, cells }, blocks: placed.length };
}
