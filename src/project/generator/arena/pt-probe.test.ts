// TEMP playtest probe (arena-pt). Deleted before handback.
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import type { Cell, Floor, Thing } from '../../types';
import { allThemes, themeKit } from '../catalog';
import { generateMap, type GenOptions } from '../index';
import { cellSight } from '../spawns';
import type { SizeId } from '../rules';

const OUT = '.agents/arena-pt';
const SIZES: SizeId[] = ['small', 'medium', 'large', 'huge'];
const STRONG = (t: string) => /^power_/.test(t) || /^weapon_(shotgun|double|rifle|minigun|rocket|grenade|sniper|plasma|smg|magnum)/.test(t);
const ARMOR = (t: string) => /armou?r|mega/.test(t);
const HEALTH = (t: string) => /health|medkit|stim/.test(t);

interface G {
  W: number;
  H: number;
  c: Cell[];
}
const walkable = (c: Cell | undefined) => !!c && c.kind === 'floor' && !c.window;

function bfs(g: G, src: number[], h: number, reverse = false): Int32Array {
  const d = new Int32Array(g.W * g.H).fill(-1);
  const q: number[] = [];
  for (const s of src) if (d[s] < 0) (d[s] = 0), q.push(s);
  for (let qi = 0; qi < q.length; qi++) {
    const i = q[qi];
    const x = i % g.W;
    const y = (i - x) / g.W;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= g.W || ny >= g.H) continue;
      const j = ny * g.W + nx;
      if (d[j] >= 0) continue;
      const a = reverse ? g.c[j] : g.c[i];
      const b = reverse ? g.c[i] : g.c[j];
      if (!walkable(a) || !walkable(b)) continue;
      const lift = !!a.lift || !!b.lift;
      if (!lift && b.floorHeight - a.floorHeight > 2) continue;
      if (!b.door && b.ceilingHeight - b.floorHeight < h) continue;
      if (!a.door && !b.door && Math.min(a.ceilingHeight, b.ceilingHeight) - Math.max(a.floorHeight, b.floorHeight) < h) continue;
      d[j] = d[i] + 1;
      q.push(j);
    }
  }
  return d;
}

/** Top-down sight: walls and doors block, heights ignored. */
function flat(g: G, ax: number, ay: number, bx: number, by: number): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * 3));
  for (let k = 1; k < n; k++) {
    const t = k / n;
    const c = g.c[Math.floor(ay + (by - ay) * t) * g.W + Math.floor(ax + (bx - ax) * t)];
    if (!c || (c.kind !== 'floor' && !c.window) || c.door) return false;
  }
  return true;
}

const cellOf = (f: Floor, t: { x: number; y: number }) => Math.floor(t.y) * f.width + Math.floor(t.x);
const xy = (f: Floor, i: number) => `(${i % f.width},${Math.floor(i / f.width)})`;

function probe(o: Partial<GenOptions>, deep: boolean): string[] {
  const out: string[] = [];
  const tag = `${o.mode}|${o.theme}|${o.size}|${o.code}${o.hordeStyle ? '|' + o.hordeStyle : ''}${o.hybrid ? '|hybrid' : ''}`;
  let r;
  try {
    r = generateMap(o);
  } catch (e) {
    return [`${tag} THROW ${(e as Error).message}`];
  }
  const f = r.level.floors[0];
  const g: G = { W: f.width, H: f.height, c: f.cells };
  if (!r.ok || r.check.failures.length) out.push(`${tag} NOTOK ok=${r.ok} ${r.check.failures.slice(0, 3).join(' / ')}`);
  const th = f.things;
  const starts = th.filter((t) => /^(start_dm|start_red|start_blue|player_start|start_coop)$/.test(t.type));
  const pStart = th.find((t) => t.type === 'player_start') ?? starts[0];
  if (!pStart) return [...out, `${tag} NOSTART`];
  const reach = bfs(g, [cellOf(f, pStart)], 6);
  const back = bfs(g, [cellOf(f, pStart)], 6, true);
  let floorN = 0;
  let unreach = 0;
  let trap = 0;
  let ex1 = -1;
  let ex2 = -1;
  for (let i = 0; i < f.cells.length; i++) {
    if (!walkable(f.cells[i])) continue;
    floorN++;
    if (reach[i] < 0) (unreach++, ex1 < 0 && (ex1 = i));
    else if (back[i] < 0) (trap++, ex2 < 0 && (ex2 = i));
  }
  if (unreach > 0) out.push(`${tag} UNREACH ${unreach}/${floorN} cells e.g. ${xy(f, ex1)} h=${f.cells[ex1].floorHeight} ceil=${f.cells[ex1].ceilingHeight}`);
  if (trap > 0) out.push(`${tag} TRAP ${trap} cells reachable but no way back e.g. ${xy(f, ex2)}`);
  for (const t of th) {
    const i = cellOf(f, t);
    const c = f.cells[i];
    if (!walkable(c)) out.push(`${tag} INWALL ${t.type} at ${xy(f, i)} kind=${c?.kind}`);
    else if (t.type !== 'horde_spawn' && !/^enemy_/.test(t.type) && reach[i] < 0) out.push(`${tag} THING-UNREACH ${t.type} at ${xy(f, i)}`);
  }
  const eye = (t: Thing) => [Math.floor(t.x) + 0.5, Math.floor(t.y) + 0.5] as const;
  // Deathmatch starts.
  const dm = th.filter((t) => t.type === 'start_dm');
  if (dm.length > 1) {
    let seen = 0;
    let seenNear = 0;
    let flatSeen = 0;
    let minWalk = 1e9;
    let worst = '';
    for (let a = 0; a < dm.length; a++) {
      const da = bfs(g, [cellOf(f, dm[a])], 6);
      for (let b = a + 1; b < dm.length; b++) {
        const [ax, ay] = eye(dm[a]);
        const [bx, by] = eye(dm[b]);
        const s = cellSight(f, ax, ay, bx, by);
        const dist = Math.hypot(ax - bx, ay - by);
        const w = da[cellOf(f, dm[b])];
        if (s) (seen++, dist <= 20 && seenNear++, (worst = `${xy(f, cellOf(f, dm[a]))}<->${xy(f, cellOf(f, dm[b]))} d=${dist.toFixed(1)}`));
        if (flat(g, ax, ay, bx, by)) flatSeen++;
        if (w >= 0 && w < minWalk) minWalk = w;
      }
    }
    out.push(`${tag} DM n=${dm.length} sight3d=${seen} near=${seenNear} flat=${flatSeen} minWalk=${minWalk} ${worst}`);
  }
  // Team.
  const red = th.filter((t) => t.type === 'start_red');
  const blue = th.filter((t) => t.type === 'start_blue');
  if (red.length && blue.length) {
    let rb = 0;
    for (const a of red) for (const b of blue) if (cellSight(f, ...eye(a), ...eye(b))) rb++;
    const dr = bfs(g, red.map((t) => cellOf(f, t)), 6);
    const db = bfs(g, blue.map((t) => cellOf(f, t)), 6);
    const mid = th.filter((t) => /^(mp_hill|mp_point)$/.test(t.type));
    const midCell = mid.length ? cellOf(f, mid[0]) : Math.floor(f.height / 2) * f.width + Math.floor(f.width / 2);
    let seeMid = 0;
    for (const a of [...red, ...blue]) if (cellSight(f, ...eye(a), Math.floor(midCell % f.width) + 0.5, Math.floor(midCell / f.width) + 0.5)) seeMid++;
    const parts: string[] = [];
    for (const m of mid) parts.push(`${m.type}@${xy(f, cellOf(f, m))} r${dr[cellOf(f, m)]}/b${db[cellOf(f, m)]}`);
    for (const fl of th.filter((t) => /^flag_/.test(t.type))) parts.push(`${fl.type} r${dr[cellOf(f, fl)]}/b${db[cellOf(f, fl)]}`);
    const sideSum = (pred: (t: string) => boolean) => {
      let rs = 0;
      let bs = 0;
      let rc = 0;
      let bc = 0;
      for (const t of th.filter((x) => pred(x.type))) {
        const i = cellOf(f, t);
        rs += dr[i];
        bs += db[i];
        if (dr[i] + 2 < db[i]) rc++;
        else if (db[i] + 2 < dr[i]) bc++;
      }
      return `${rs}/${bs}(${rc}r:${bc}b)`;
    };
    // mirror check: best of flipX, flipY, rot180
    const tf = [
      (x: number, y: number) => [f.width - x, y],
      (x: number, y: number) => [x, f.height - y],
      (x: number, y: number) => [f.width - x, f.height - y],
    ];
    let best = 1e9;
    let bestK = -1;
    tf.forEach((T, k) => {
      let mis = 0;
      for (let y = 0; y < f.height; y++)
        for (let x = 0; x < f.width; x++) {
          const [mx, my] = T(x + 0.5, y + 0.5);
          const a = f.cells[y * f.width + x];
          const b = f.cells[Math.floor(my) * f.width + Math.floor(mx)];
          if (a.kind !== b.kind || (a.kind === 'floor' && (a.floorHeight !== b.floorHeight || a.ceilingHeight !== b.ceilingHeight))) mis++;
        }
      if (mis < best) (best = mis), (bestK = k);
    });
    let thingMis = 0;
    const misEx: string[] = [];
    if (bestK >= 0) {
      const T = tf[bestK];
      const swap = (t: string) => t.replace('red', '#').replace('blue', 'red').replace('#', 'blue');
      for (const t of th) {
        if (/^enemy_/.test(t.type)) continue;
        const [mx, my] = T(t.x, t.y);
        const ok = th.some((u) => u.type === swap(t.type) && Math.hypot(u.x - mx, u.y - my) < 1.01);
        if (!ok) (thingMis++, misEx.length < 3 && misEx.push(`${t.type}${xy(f, cellOf(f, t))}`));
      }
    }
    out.push(
      `${tag} TEAM red=${red.length} blue=${blue.length} redSeesBlue=${rb} startsSeeMid=${seeMid} midWalk r${dr[midCell]}/b${db[midCell]} ${parts.join(' ')} strong=${sideSum(STRONG)} armor=${sideSum(ARMOR)} health=${sideSum(HEALTH)} mirrorCellsOff=${best}(k${bestK}) thingsOff=${thingMis} ${misEx.join(',')}`,
    );
  }
  // Horde.
  const entries = th.filter((t) => t.type === 'horde_spawn');
  if (entries.length) {
    const kit = themeKit(allThemes().find((t) => t.id === r.resolved.theme)!);
    const foeH = Math.max(...kit.foes.filter((x) => !x.flies).map((x) => x.height), 0);
    const bossH = Math.max(...kit.bosses.filter((x) => !x.flies).map((x) => x.height), 0);
    const ps = cellOf(f, pStart);
    const parts: string[] = [];
    let blocked = 0;
    let inSight = 0;
    for (const e of entries) {
      const h = e.props.boss ? Math.max(bossH, foeH) : foeH;
      const d = bfs(g, [cellOf(f, e)], h);
      const d7 = bfs(g, [cellOf(f, e)], 7);
      const s = cellSight(f, ...eye(e), ...eye(pStart));
      if (s) inSight++;
      if (d[ps] < 0) blocked++;
      parts.push(`${xy(f, cellOf(f, e))}${e.props.boss ? 'B' : ''}:h${h} w${d[ps]}${d7[ps] < 0 ? ' (h7 blocked)' : ''}${s ? ' SEEN' : ''}`);
    }
    out.push(`${tag} HORDE n=${entries.length} foeH=${foeH} bossH=${bossH} blocked=${blocked} seenByStart=${inSight} ${parts.join(' ')}`);
  }
  // Camping: best single spot for seeing starts / entries / the floor.
  if (deep) {
    const targets: number[] = [];
    const fl: number[] = [];
    for (let i = 0; i < f.cells.length; i++) if (walkable(f.cells[i]) && reach[i] >= 0) fl.push(i);
    const step = Math.max(1, Math.floor(fl.length / 140));
    for (let k = 0; k < fl.length; k += step) targets.push(fl[k]);
    const watch = [...dm, ...red, ...blue, ...entries];
    const ostep = fl.length > 2500 ? 2 : 1;
    let bestCov = 0;
    let bestCovAt = -1;
    let bestW = 0;
    let bestWAt = -1;
    let sumCov = 0;
    let nObs = 0;
    for (let k = 0; k < fl.length; k += ostep) {
      const i = fl[k];
      const ox = (i % f.width) + 0.5;
      const oy = Math.floor(i / f.width) + 0.5;
      let cov = 0;
      for (const j of targets) if (cellSight(f, ox, oy, (j % f.width) + 0.5, Math.floor(j / f.width) + 0.5)) cov++;
      let w = 0;
      for (const t of watch) if (cellSight(f, ox, oy, ...eye(t))) w++;
      sumCov += cov;
      nObs++;
      if (cov > bestCov) (bestCov = cov), (bestCovAt = i);
      if (w > bestW) (bestW = w), (bestWAt = i);
    }
    out.push(
      `${tag} CAMP floorSeen best=${((100 * bestCov) / targets.length).toFixed(0)}% at ${xy(f, bestCovAt)} h=${f.cells[bestCovAt]?.floorHeight} mean=${((100 * sumCov) / nObs / targets.length).toFixed(0)}% | watched best=${bestW}/${watch.length} at ${bestWAt >= 0 ? xy(f, bestWAt) : '-'} h=${bestWAt >= 0 ? f.cells[bestWAt].floorHeight : '-'}`,
    );
  }
  return out;
}

it('arena playtest probe 2 (options)', () => {
  if (process.env.PT_SET !== '2') return;
  mkdirSync(OUT, { recursive: true });
  const themes = allThemes().map((t) => t.id);
  const lines: string[] = [];
  const codes = ['PT03-CCCC', 'PT04-K7QM', 'PT05-29XA', 'PT06-ZZZZ'];
  let n = 0;
  for (const theme of themes)
    for (const code of codes) {
      const size = SIZES[(n >> 2) % 4];
      for (const hordeStyle of ['arena', 'laststand', 'barricade', 'stages', 'boss']) lines.push(...probe({ mode: 'horde', theme, size, code, hordeStyle }, false));
      lines.push(...probe({ mode: 'deathmatch', theme, size, code, hybrid: true }, false));
      lines.push(...probe({ mode: 'horde', theme, size, code, hybrid: true }, false));
      lines.push(...probe({ mode: 'deathmatch', theme, size: SIZES[(n + 1) % 4], code }, false));
      lines.push(...probe({ mode: 'team', theme, size: SIZES[(n + 2) % 4], code }, false));
      n++;
    }
  writeFileSync(`${OUT}/probe2.txt`, lines.join('\n') + `\nruns=${n}\n`);
}, 1_500_000);

it('arena playtest probe', () => {
  if (process.env.PT_SET === '2') return;
  mkdirSync(OUT, { recursive: true });
  const themes = allThemes().map((t) => t.id);
  const lines: string[] = [`themes=${themes.length}`];
  const codes = ['PT01-AAAA', 'PT02-BQ7Z'];
  const t0 = Date.now();
  let n = 0;
  for (const theme of themes)
    for (const size of SIZES)
      for (const code of codes) {
        const deep = code === codes[0] && (size === 'medium' || size === 'large');
        lines.push(...probe({ mode: 'deathmatch', theme, size, code }, deep));
        lines.push(...probe({ mode: 'team', theme, size, code }, deep));
        lines.push(...probe({ mode: 'horde', theme, size, code }, deep));
        n += 3;
      }
  writeFileSync(`${OUT}/probe1.txt`, lines.join('\n') + `\nmaps=${n} ms=${Date.now() - t0}\n`);
}, 1_500_000);
