/**
 * LVLX probe (read-only measurement, skipped unless SFM_LVLX=1): what each generator setting produces now.
 * Env: SFM_LVLX_PART = 'a' (default matrix: complexity 1..5, default route) | 'b' (route exploring/complex at 3 and 5);
 *      SFM_LVLX_OUT = output json path; SFM_LVLX_SEEDS = seeds per cell (default 4).
 */
import { describe, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateMap } from './index';
import { canStep } from '../validate';
import { buildSpace, canStepSpans, cellSpan, type Space } from '../space';
import type { Cell, Level } from '../types';

const N4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const KEYBIT: Record<string, number> = { red: 1, blue: 2, yellow: 4 };
const REWARD = /^(pickup_|ammo_|weapon_|power_|key_|document|artifact|charger|medic_station)/;

interface St {
  W: number;
  H: number;
  N: number;
  floors: number;
  cell: (n: number) => Cell;
  space: Space | null;
}
const stackOf = (level: Level): St => {
  const W = level.width;
  const H = level.height;
  const N = W * H;
  const fl = level.floors;
  return { W, H, N, floors: fl.length, cell: (n) => fl[(n / N) | 0].cells[n % N], space: fl.length > 1 ? buildSpace(level) : null };
};
function across(st: St, n: number, out: number[]) {
  out.length = 0;
  const sp = st.space;
  if (!sp) return;
  const f = (n / st.N) | 0;
  const i = n % st.N;
  const x = i % st.W;
  const y = (i - x) / st.W;
  const s = cellSpan(sp, f, x, y);
  if (s < 0) return;
  for (let g = 0; g < st.floors; g++) {
    if (g === f) continue;
    if (cellSpan(sp, g, x, y) === s) out.push(g * st.N + i);
    for (const [dx, dy] of N4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= st.W || ny >= st.H) continue;
      const t = cellSpan(sp, g, nx, ny);
      if (t >= 0 && canStepSpans(sp, s, t)) out.push(g * st.N + ny * st.W + nx);
    }
  }
}
/** Neighbours one can walk to from node k (doors passable). */
function nbrs(st: St, k: number, out: number[]) {
  out.length = 0;
  const base = k - (k % st.N);
  const i = k % st.N;
  const x = i % st.W;
  const y = (i - x) / st.W;
  const a = st.cell(k);
  for (const [dx, dy] of N4) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= st.W || ny >= st.H) continue;
    const j = base + ny * st.W + nx;
    const b = st.cell(j);
    if (b.window || !canStep(a, b)) continue;
    out.push(j);
  }
  const o: number[] = [];
  across(st, k, o);
  for (const j of o) out.push(j);
}

function measure(level: Level) {
  const st = stackOf(level);
  const { N, W } = st;
  const total = N * st.floors;
  const nodeOf = (f: number, x: number, y: number) => f * N + Math.floor(y) * W + Math.floor(x);
  let start = -1;
  let exit = -1;
  const keyBit = new Map<number, number>();
  const reward = new Set<number>();
  level.floors.forEach((fl, f) => {
    for (const t of fl.things) {
      const n = nodeOf(f, t.x, t.y);
      if (t.type === 'player_start' && start < 0) start = n;
      else if (t.type === 'exit' && exit < 0) exit = n;
      else if (t.type.startsWith('key_')) {
        keyBit.set(n, (keyBit.get(n) ?? 0) | (KEYBIT[t.type.slice(4)] ?? 0));
        reward.add(n);
      } else if (REWARD.test(t.type)) reward.add(n);
    }
    fl.cells.forEach((c, i) => {
      if (c.secret && c.kind === 'floor') reward.add(f * N + i);
    });
  });
  const isSecret = (n: number) => !!st.cell(n).secret;
  const out: Record<string, number | string | boolean> = { floorsTotal: st.floors };
  if (start < 0 || exit < 0) return { ...out, err: 'no start/exit' };
  // reachable walkable set (doors passable) + direct path
  const dist = new Int32Array(total).fill(-1);
  const par = new Int32Array(total).fill(-1);
  dist[start] = 0;
  const q = [start];
  const nb: number[] = [];
  for (let h = 0; h < q.length; h++) {
    const k = q[h];
    nbrs(st, k, nb);
    for (const j of nb)
      if (dist[j] < 0) {
        dist[j] = dist[k] + 1;
        par[j] = k;
        q.push(j);
      }
  }
  const reachable = q.length;
  if (dist[exit] < 0) return { ...out, err: 'exit unreachable', reachable };
  const direct = dist[exit];
  // keys tour: BFS over (node, mask)
  const S = total * 8;
  const d2 = new Int32Array(S).fill(-1);
  const p2 = new Int32Array(S).fill(-1);
  const m0 = start * 8 + (keyBit.get(start) ?? 0);
  d2[m0] = 0;
  const q2 = [m0];
  let endState = -1;
  for (let h = 0; h < q2.length && endState < 0; h++) {
    const s = q2[h];
    const k = s >> 3;
    const mask = s & 7;
    if (k === exit) {
      endState = s;
      break;
    }
    nbrs(st, k, nb);
    for (const j of nb) {
      const door = st.cell(j).door;
      if (door?.key && !(mask & KEYBIT[door.key])) continue;
      const ns = j * 8 + (mask | (keyBit.get(j) ?? 0));
      if (d2[ns] >= 0) continue;
      d2[ns] = d2[s] + 1;
      p2[ns] = s;
      q2.push(ns);
    }
  }
  const lockedExit = endState < 0;
  const tour = lockedExit ? -1 : d2[endState];
  // golden path nodes: the tour path when it exists (it includes the keys), else direct path
  const path: number[] = [];
  if (!lockedExit) for (let s = endState; s >= 0; s = p2[s]) path.push(s >> 3);
  else for (let k = exit; k >= 0; k = par[k]) path.push(k);
  path.reverse();
  const onPath = new Uint8Array(total);
  const pathIdx = new Int32Array(total).fill(-1);
  path.forEach((n, i) => {
    onPath[n] = 1;
    if (pathIdx[n] < 0) pathIdx[n] = i;
  });
  // distance from the golden path
  const dp = new Int32Array(total).fill(-1);
  const q3: number[] = [];
  for (let n = 0; n < total; n++) if (onPath[n]) (dp[n] = 0), q3.push(n);
  for (let h = 0; h < q3.length; h++) {
    const k = q3[h];
    nbrs(st, k, nb);
    for (const j of nb)
      if (dp[j] < 0) {
        dp[j] = dp[k] + 1;
        q3.push(j);
      }
  }
  // note: nbrs is directed (step-up limits) but dp is close enough; restrict to cells reachable from start
  let far = 0;
  const farSet = new Uint8Array(total);
  let reach = 0;
  for (let n = 0; n < total; n++)
    if (dist[n] >= 0) {
      reach++;
      if (dp[n] > 3 || dp[n] < 0) {
        far++;
        farSet[n] = 1;
      }
    }
  // pockets: components of far cells
  const comp = new Int32Array(total).fill(-1);
  let pockets = 0;
  let pocketsRewarded = 0;
  let pocketsEmpty = 0;
  let rewardsInPockets = 0;
  let secretPockets = 0;
  const pocketSizes: number[] = [];
  for (let n = 0; n < total; n++) {
    if (!farSet[n] || comp[n] >= 0) continue;
    const stack = [n];
    comp[n] = pockets;
    let size = 0;
    let rw = 0;
    let sec = false;
    while (stack.length) {
      const k = stack.pop()!;
      size++;
      if (reward.has(k)) rw++;
      if (isSecret(k)) sec = true;
      nbrs(st, k, nb);
      for (const j of nb.slice()) if (farSet[j] && comp[j] < 0) ((comp[j] = pockets), stack.push(j));
    }
    if (size >= 6) {
      // ignore crumbs
      pocketSizes.push(size);
      if (rw > 0) pocketsRewarded++;
      else pocketsEmpty++;
      rewardsInPockets += rw;
      if (sec) secretPockets++;
    }
    pockets++;
  }
  const realPockets = pocketSizes.length;
  // branches off the path: components of non-path reachable cells (size>=12), by the number of path clusters they touch
  const bcomp = new Int32Array(total).fill(-1);
  let spurs = 0;
  let spursEmpty = 0;
  let loops = 0;
  let junctionCells = 0;
  const clusterOf = (idxs: number[]) => {
    idxs.sort((a, b) => a - b);
    let c = 0;
    let last = -100;
    for (const i of idxs) {
      if (i - last > 3) c++;
      last = i;
    }
    return c;
  };
  const junc: number[] = [];
  for (let n = 0; n < total; n++) {
    if (dist[n] < 0 || onPath[n] || bcomp[n] >= 0) continue;
    const stack = [n];
    bcomp[n] = 1;
    let size = 0;
    let rw = 0;
    const touch: number[] = [];
    while (stack.length) {
      const k = stack.pop()!;
      size++;
      if (reward.has(k)) rw++;
      nbrs(st, k, nb);
      for (const j of nb.slice()) {
        if (onPath[j]) touch.push(pathIdx[j]);
        else if (dist[j] >= 0 && bcomp[j] < 0) ((bcomp[j] = 1), stack.push(j));
      }
    }
    if (size < 12 || !touch.length) continue;
    const cl = clusterOf(touch);
    junc.push(...touch);
    if (cl === 1) {
      spurs++;
      if (rw === 0) spursEmpty++;
    } else loops++;
  }
  junctionCells = clusterOf(junc);
  // floors
  const floorsUsed = new Set<number>();
  let changes = 0;
  path.forEach((n, i) => {
    floorsUsed.add((n / N) | 0);
    if (i && ((n / N) | 0) !== ((path[i - 1] / N) | 0)) changes++;
  });
  const floorsWalk = new Set<number>();
  for (let n = 0; n < total; n++) if (dist[n] >= 0) floorsWalk.add((n / N) | 0);
  const keysTotal = [...keyBit.values()].length;
  return {
    ...out,
    reachable: reach,
    direct,
    tour,
    lockedExit,
    backtrack: tour > 0 ? tour / Math.max(1, direct) : 1,
    keyPlaced: keysTotal,
    farShare: far / Math.max(1, reach),
    pockets: realPockets,
    pocketsRewarded,
    pocketsEmpty,
    secretPockets,
    rewardsInPockets,
    rewardsTotal: reward.size,
    rewardsOffPathShare: reward.size ? rewardsInPockets / reward.size : 0,
    spurs,
    spursEmpty,
    altLoops: loops,
    junctions: junctionCells,
    floorsWalkable: floorsWalk.size,
    floorsOnPath: floorsUsed.size,
    floorChanges: changes,
  };
}

const run = process.env.SFM_LVLX ? describe : describe.skip;
run('LVLX probe', () => {
  it('measures the matrix', { timeout: 20 * 60 * 1000 }, () => {
    const part = process.env.SFM_LVLX_PART ?? 'a';
    const seeds = Number(process.env.SFM_LVLX_SEEDS ?? 4);
    const themes = (process.env.SFM_LVLX_THEMES ?? 'horror,military,scifi').split(',');
    const sizes = (process.env.SFM_LVLX_SIZES ?? 'small,medium,large').split(',');
    const combos: { complexity: number; route?: string }[] =
      part === 'a'
        ? [1, 2, 3, 4, 5].map((complexity) => ({ complexity }))
        : [3, 5].flatMap((complexity) => ['exploring', 'complex'].map((route) => ({ complexity, route })));
    const rows: Record<string, unknown>[] = [];
    const t0 = Date.now();
    for (const theme of themes)
      for (const size of sizes)
        for (const c of combos)
          for (let s = 0; s < seeds; s++) {
            const code = `LVX${s}-${theme.slice(0, 2).toUpperCase()}${size[0].toUpperCase()}${c.complexity}${c.route ? c.route[0].toUpperCase() : 'D'}`.toUpperCase().replace(/[^A-Z0-9-]/g, 'X');
            const base = Date.now();
            try {
              const r = generateMap({ mode: 'campaign', theme, size: size as 'small', complexity: c.complexity, ...(c.route ? { route: c.route as 'exploring' } : {}), code } as never);
              const p = r.score.parts;
              rows.push({
                theme, size, complexity: c.complexity, route: c.route ?? 'default', code,
                ok: r.check.ok, failures: r.check.failures.length, simplified: !!r.simplified, repaired: r.repaired?.length ?? 0,
                keys: r.summary.keys, secrets: r.summary.secrets, levels: r.summary.levels, enemies: r.summary.enemies,
                total: r.score.total, navigation: p.navigation, flow: p.flow, exploration: p.exploration, loops: p.loops, height: p.height,
                ms: Date.now() - base,
                ...measure(r.level),
              });
            } catch (e) {
              rows.push({ theme, size, complexity: c.complexity, route: c.route ?? 'default', code, throw: String(e).slice(0, 200) });
            }
          }
    const out = process.env.SFM_LVLX_OUT ?? join(tmpdir(), `lvlx-${part}.json`);
    writeFileSync(out, JSON.stringify(rows));
    console.log(`LVLX wrote ${rows.length} rows to ${out} in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  });
});
