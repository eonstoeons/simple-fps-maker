/**
 * "Hand-made feel": a 0–10 score of how much a map plays like one a person built, from the map alone (so the built-in
 * template maps can be scored the same way, which is how its weights are set). Twelve parts, each 0–1: loops, height,
 * light contrast, space contrast, a coherent look, landmarks, pacing, fairness, supplies, exploration, way-finding and
 * flow. The generator keeps the score and its parts with the map, and tries again below the bar.
 */
import { canStep } from '../validate';
import { isEnemy } from '../things';
import { buildSpace, canStepSpans, cellSpan, type Space } from '../space';
import type { Cell, Difficulty, Level, Thing } from '../types';
import { RULES, ammoShareFor, suppliesFor, type GenMode } from './rules';

export type ScorePart = keyof typeof RULES.score;

export interface Score {
  /** 0–10, one decimal. */
  total: number;
  parts: Record<ScorePart, number>;
}

const N4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const walk = (c: Cell | undefined) => !!c && c.kind === 'floor' && !c.window && c.floor !== 'open';

/**
 * VERT: the map's floors as one list of cells: node f * N + i is cell i of floor f (N = width * height). With one floor
 * this is the floor's own cells, so a one-floor map scores exactly as before.
 */
interface Stack {
  W: number;
  H: number;
  N: number;
  /** The cell of a node. */
  cell: (n: number) => Cell;
  floors: number;
  /** The space of the whole stack (only for maps with more than one floor: how its floors join). */
  space: Space | null;
}

function stackOf(level: Level): Stack {
  const W = level.width;
  const H = level.height;
  const N = W * H;
  const fl = level.floors;
  return { W, H, N, floors: fl.length, cell: (n: number) => fl[(n / N) | 0].cells[n % N], space: fl.length > 1 ? buildSpace(level) : null };
}

/** Nodes on other floors one walks to from node n (the same column joined, or the next column): only with a space. */
function across(st: Stack, n: number, out: number[]): void {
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

/** Parts of the map that read as one space: same floor texture, no step too high, doors their own little parts. */
function regions(level: Level, st: Stack) {
  const { W, N } = st;
  const reg = new Int32Array(N * st.floors).fill(-1);
  const sizes: number[] = [];
  for (let f = 0; f < st.floors; f++) {
    const cells = level.floors[f].cells;
    const base = f * N;
    for (let i = 0; i < cells.length; i++) {
      if (reg[base + i] >= 0 || !walk(cells[i])) continue;
      const id = sizes.length;
      let n = 0;
      const q = [i];
      reg[base + i] = id;
      while (q.length) {
        const k = q.pop()!;
        n++;
        const a = cells[k];
        const x = k % W;
        const y = (k - x) / W;
        for (const [dx, dy] of N4) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= st.H) continue;
          const j = ny * W + nx;
          const b = cells[j];
          if (reg[base + j] >= 0 || !walk(b)) continue;
          if (!!a.door !== !!b.door || a.door || b.floor !== a.floor || Math.abs(b.floorHeight - a.floorHeight) > 2) continue;
          reg[base + j] = id;
          q.push(j);
        }
      }
      sizes.push(n);
    }
  }
  // Links between parts the player can walk between (on one floor, and from floor to floor).
  const edges = new Set<string>();
  const add = (p: number, q: number) => {
    if (p < 0 || q < 0 || p === q) return;
    edges.add(`${Math.min(p, q)},${Math.max(p, q)}`);
  };
  const other: number[] = [];
  for (let f = 0; f < st.floors; f++) {
    const cells = level.floors[f].cells;
    const base = f * N;
    for (let i = 0; i < cells.length; i++) {
      if (reg[base + i] < 0) continue;
      const x = i % W;
      const y = (i - x) / W;
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
      ]) {
        const j = (y + dy) * W + x + dx;
        if (x + dx >= W || y + dy >= st.H || reg[base + j] < 0 || reg[base + j] === reg[base + i]) continue;
        if (!canStep(cells[i], cells[j]) && !canStep(cells[j], cells[i])) continue;
        add(reg[base + i], reg[base + j]);
      }
      across(st, base + i, other);
      for (const o of other) add(reg[base + i], reg[o]);
    }
  }
  return { reg, sizes, edges: [...edges].map((e) => e.split(',').map(Number) as [number, number]) };
}

/** Walking distance (in cells) from the start to every cell (node); -1 where it cannot get. */
function distances(level: Level, st: Stack): Int32Array {
  const { W, N } = st;
  const d = new Int32Array(N * st.floors).fill(-1);
  const sf = level.floors.findIndex((fl) => fl.things.some((t) => t.type === 'player_start'));
  if (sf < 0) return d;
  const s = level.floors[sf].things.find((t) => t.type === 'player_start')!;
  const i0 = sf * N + Math.floor(s.y) * W + Math.floor(s.x);
  const c0 = st.cell(i0);
  if (!walk(c0) && c0?.kind !== 'floor') return d;
  d[i0] = 0;
  const q = [i0];
  const other: number[] = [];
  for (let h = 0; h < q.length; h++) {
    const k = q[h];
    const base = k - (k % N);
    const i = k % N;
    const x = i % W;
    const y = (i - x) / W;
    for (const [dx, dy] of N4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= st.H) continue;
      const j = base + ny * W + nx;
      if (d[j] >= 0 || !canStep(st.cell(k), st.cell(j))) continue;
      d[j] = d[k] + 1;
      q.push(j);
    }
    across(st, k, other);
    for (const j of other) {
      if (d[j] >= 0) continue;
      d[j] = d[k] + 1;
      q.push(j);
    }
  }
  return d;
}

const SUPPLY = /^(pickup_|ammo_|weapon_|power_)/;

/** Score a map. `mode`: which rules it is judged by (versus maps have no pacing to judge). */
export function scoreLevel(level: Level, mode: GenMode = 'campaign', difficulty: Difficulty = 'medium'): Score {
  const f = level.floors[0];
  const W = f.width;
  const versus = mode === 'deathmatch' || mode === 'team' || mode === 'horde';
  // VERT: every floor counts (the ground's cells and things first; one floor scores as before).
  const st = stackOf(level);
  const allCells: Cell[] = level.floors.length === 1 ? f.cells : level.floors.flatMap((fl) => fl.cells);
  const cells: Cell[] = [];
  const elev: number[] = [];
  for (const fl of level.floors)
    for (const c of fl.cells)
      if (walk(c)) {
        cells.push(c);
        elev.push(fl.elevation);
      }
  const open = Math.max(1, cells.length);
  const { reg, sizes, edges } = regions(level, st);
  const bigIds = sizes.map((n, i) => (n >= 6 ? i : -1)).filter((i) => i >= 0);
  const big = new Set(bigIds);
  const dist = distances(level, st);
  const thingFloor = new Map<Thing, number>();
  const things = level.floors.flatMap((fl, fi) => fl.things.map((t) => (thingFloor.set(t, fi), t)));
  const at = (t: Thing) => (thingFloor.get(t) ?? 0) * st.N + Math.floor(t.y) * W + Math.floor(t.x);

  // Loops: the region graph's independent cycles (edges − parts + 1), for its size.
  const V = sizes.length;
  const cycles = Math.max(0, edges.length - V + 1);
  const loops = clamp01(cycles / Math.max(1.5, bigIds.length / (versus ? 3 : 5)));

  // Height: how many storeys (4-step bands) hold a real share of the floor.
  const bands = new Map<number, number>();
  cells.forEach((c, k) => bands.set(Math.round((c.floorHeight + elev[k]) / 4), (bands.get(Math.round((c.floorHeight + elev[k]) / 4)) ?? 0) + 1));
  const held = [...bands.values()].filter((n) => n >= open * 0.04).length;
  const height = clamp01((held - 1) / 2);

  // Light: bright and dark taking turns (the spread of light levels, and both ends present).
  const lights = cells.map((c) => c.light);
  const mean = lights.reduce((a, b) => a + b, 0) / open;
  const sd = Math.sqrt(lights.reduce((a, b) => a + (b - mean) ** 2, 0) / open);
  const dark = lights.filter((l) => l < mean - 10).length / open;
  const bright = lights.filter((l) => l > mean + 10).length / open;
  const light = clamp01(sd / 14) * 0.6 + clamp01(Math.min(dark, bright) / 0.08) * 0.4;

  // Space: big and small spaces, low and high ceilings.
  const bs = bigIds.map((i) => sizes[i]);
  const bm = bs.reduce((a, b) => a + b, 0) / Math.max(1, bs.length);
  const cv = bs.length > 1 ? Math.sqrt(bs.reduce((a, b) => a + (b - bm) ** 2, 0) / bs.length) / bm : 0;
  const heads = new Set(cells.filter((c) => c.ceiling !== 'sky').map((c) => Math.round((c.ceilingHeight - c.floorHeight) / 4)));
  const outdoor = cells.some((c) => c.ceiling === 'sky') ? 1 : 0;
  const space = clamp01(cv / 0.8) * 0.5 + clamp01((heads.size + outdoor - 1) / 3) * 0.5;

  // Cohesion: a small palette, used consistently (not one texture everywhere, not a different one in every room).
  const walls = new Map<string, number>();
  for (const c of allCells) if (c.kind === 'wall') walls.set(c.wall, (walls.get(c.wall) ?? 0) + 1);
  const floors = new Set(cells.map((c) => c.floor));
  const T = [...walls.values()].filter((n) => n >= 6).length;
  const perPart = (T + floors.size) / Math.max(1, bigIds.length);
  const cohesion = (T < 2 ? 0.4 : T <= 12 ? 1 : clamp01(1 - (T - 12) / 12)) * (perPart > 2.5 ? 0.7 : 1);

  // Landmarks and detail: big pieces and props, enough to remember places by, not clutter.
  const deco = things.filter((t) => t.type === 'decoration' || t.type === 'document' || t.type === 'sign').length;
  const per100 = (deco * 100) / open;
  const landmarks = clamp01(per100 / 2.5) * (per100 > 25 ? 0.7 : 1);

  // Pacing: enemies few near the start, more towards the end (campaign and co-op).
  const foes = things.filter((t) => isEnemy(t.type) && dist[at(t)] >= 0);
  const far = Math.max(1, ...Array.from(dist));
  let pacing = 0.7;
  if (!versus && foes.length >= 3) {
    const bins = [0, 0, 0, 0, 0];
    for (const t of foes) bins[Math.min(4, Math.floor((dist[at(t)] / (far + 1)) * 5))]++;
    const firstShare = bins[0] / foes.length;
    const mx = 2;
    const my = foes.length / 5;
    let num = 0;
    let den = 0;
    bins.forEach((b, k) => {
      num += (k - mx) * (b - my);
      den += (k - mx) ** 2;
    });
    const slope = num / den / Math.max(1, my);
    pacing = clamp01(0.5 + slope) * 0.6 + (firstShare < 0.15 ? 0.4 : firstShare < 0.3 ? 0.2 : 0);
  }

  // Fairness: no enemy right at the start, supplies before the fights.
  const s = things.find((t) => t.type === 'player_start');
  const nearStart = s ? foes.filter((t) => Math.hypot(t.x - s.x, t.y - s.y) < 6).length : 0;
  const supplies = things.filter((t) => SUPPLY.test(t.type) && dist[at(t)] >= 0);
  const before = foes.filter((e) => supplies.some((p) => dist[at(p)] <= dist[at(e)])).length;
  let fairness = foes.length ? clamp01((before / foes.length) * (nearStart ? 0.6 : 1)) : 0.8;
  if (versus) {
    // Spawn safety: starts out of sight of each other up close, and of the power items.
    const starts = things.filter((t) => t.type.startsWith('start_') || t.type === 'player_start');
    const power = things.filter((t) => t.type.startsWith('power_'));
    const clear = (a: { x: number; y: number }, b: { x: number; y: number }) => {
      const n = Math.max(Math.abs(Math.floor(b.x) - Math.floor(a.x)), Math.abs(Math.floor(b.y) - Math.floor(a.y)));
      for (let k = 1; k < n; k++) {
        const c = f.cells[Math.floor(a.y + ((b.y - a.y) * k) / n) * W + Math.floor(a.x + ((b.x - a.x) * k) / n)];
        if (!c || c.kind !== 'floor' || c.door) return false;
      }
      return true;
    };
    const safe = starts.filter(
      (p) =>
        !starts.some((q) => q !== p && Math.hypot(q.x - p.x, q.y - p.y) < 8 && clear(p, q)) &&
        !power.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 12 && clear(p, q)),
    ).length;
    fairness = starts.length ? safe / starts.length : 0.5;
  }

  // Supplies: pickups for the fights, neither starving nor flooding.
  const ammo = things.filter((t) => t.type.startsWith('ammo_') || t.type.startsWith('weapon_')).length;
  const health = things.filter((t) => t.type.startsWith('pickup_')).length;
  const ratio = foes.length ? (ammo + health) / foes.length : versus ? 1 : 0;
  // Easy has many more supplies for each enemy by design: that is not a flood.
  const plenty = Math.max(1, ammoShareFor(mode, difficulty) / RULES.ammoShare);
  // Hard and Insane have fewer by design: that is not starving.
  const lean = Math.min(1, suppliesFor(mode, difficulty)?.amount ?? 1);
  const supply = versus
    ? clamp01((ammo + health) / (Math.max(4, bigIds.length) * lean))
    : ratio < 0.25 * lean
      ? ratio / (0.25 * lean)
      : ratio <= 1.6 * plenty
        ? 1
        : clamp01(1 - (ratio - 1.6 * plenty) / 2);

  // Exploration: secrets, rewards off the main way, notes.
  const secretCells = allCells.filter((c) => c.kind === 'floor' && c.secret).length;
  const secrets = secretCells ? new Set(allCells.map((c, i) => (c.kind === 'floor' && c.secret ? reg[i] : -1)).filter((r) => r >= 0)).size : 0;
  const notes = things.filter((t) => t.type === 'document').length;
  const degree = new Map<number, number>();
  for (const [a, b] of edges) {
    degree.set(a, (degree.get(a) ?? 0) + 1);
    degree.set(b, (degree.get(b) ?? 0) + 1);
  }
  const sideRewards = things.filter((t) => SUPPLY.test(t.type) && (degree.get(reg[at(t)]) ?? 0) === 1 && big.has(reg[at(t)])).length;
  const exploration = versus ? 0.7 : clamp01(secrets / 2) * 0.45 + clamp01(sideRewards / 3) * 0.35 + clamp01(notes) * 0.2;

  // Way-finding: the exit reachable and lit; the way marked by light; something seen before it is reached.
  const exit = things.find((t) => t.type === 'exit');
  const exitLit = exit ? st.cell(at(exit)).light >= mean : false;
  const windows = allCells.filter((c) => c.kind === 'floor' && c.window).length;
  const keyLit = things.filter((t) => t.type.startsWith('key_')).every((t) => st.cell(at(t)).light >= mean - 2);
  const navigation = versus
    ? clamp01(things.filter((t) => t.type.startsWith('start_') || t.type === 'horde_spawn').length / 6) * 0.6 + (deco ? 0.4 : 0)
    : (exit && dist[at(exit)] >= 0 ? 0.4 : 0) + (exitLit ? 0.2 : 0) + (keyLit ? 0.2 : 0) + (windows || per100 >= 1.5 ? 0.2 : 0);

  // Flow: few dead ends (none in versus maps).
  const parts = bigIds.length || 1;
  const deadEnds = bigIds.filter((i) => (degree.get(i) ?? 0) <= 1).length / parts;
  const flow = versus ? clamp01(1 - deadEnds * 2.5) : clamp01(1 - Math.max(0, deadEnds - 0.35) * 2);

  const p: Record<ScorePart, number> = { loops, height, light, space, cohesion, landmarks, pacing, fairness, supplies: supply, exploration, navigation, flow };
  const w = RULES.score;
  let sum = 0;
  let wsum = 0;
  for (const k of Object.keys(w) as ScorePart[]) {
    sum += w[k] * p[k];
    wsum += w[k];
  }
  const parts2 = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Math.round(v * 100) / 100])) as Record<ScorePart, number>;
  return { total: Math.round((sum / wsum) * 100) / 10, parts: parts2 };
}

/** Plain names for the parts (the Generate screen's breakdown). */
export const SCORE_NAMES: Record<ScorePart, string> = {
  loops: 'Loops',
  height: 'Height',
  light: 'Light and dark',
  space: 'Big and small spaces',
  cohesion: 'A clear look',
  landmarks: 'Landmarks',
  pacing: 'Pacing',
  fairness: 'Fairness',
  supplies: 'Supplies',
  exploration: 'Exploration',
  navigation: 'Finding the way',
  flow: 'Flow',
};

/** Plain words for the weak parts of a map (shown under the score; empty when nothing stands out). */
export function diagnose(score: Score, mode: GenMode = 'campaign'): string[] {
  const versus = mode === 'deathmatch' || mode === 'team' || mode === 'horde';
  const why: Record<ScorePart, string> = {
    loops: versus ? 'Few loops: players meet head-on with nowhere to circle round.' : 'Mostly one-way: few loops or second routes back to places already seen.',
    height: 'Mostly flat: little height to fight from or look down on.',
    light: 'The light is much the same everywhere: little contrast between bright and dark places.',
    space: 'The spaces are much the same size and height.',
    cohesion: 'The look is either very plain or changes too often from room to room.',
    landmarks: 'Few landmarks or details to remember places by.',
    pacing: 'The fights do not build up: they are as hard near the start as near the end.',
    fairness: versus ? 'Some starts are in sight of each other or of a power item.' : 'Some fights come before any supplies, or right at the start.',
    supplies: 'Supplies are short or too plentiful for the enemies.',
    exploration: 'Little to find off the main way: few secrets, side rewards or notes.',
    navigation: versus ? 'Few starts or landmarks to find the way by.' : 'The exit or the keys are hard to see: little light or few views ahead.',
    flow: versus ? 'There are dead ends: places with one way in.' : 'Many dead ends.',
  };
  return (Object.keys(score.parts) as ScorePart[])
    .filter((k) => score.parts[k] < 0.5)
    .sort((a, b) => score.parts[a] - score.parts[b])
    .map((k) => why[k]);
}
