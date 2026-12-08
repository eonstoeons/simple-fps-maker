/**
 * ARENA: measuring arenas on the finished map (cells and things), the way a player meets them: routes between the major
 * areas, dead ends, starts that see each other, how many horde entries one spot watches, floor levels, and the team
 * fairness check (each side's walk to the middle, to strong weapons, armour and health, and how exposed its starts are),
 * reported against a stated tolerance.
 */
import type { Floor, Level, Thing } from '../../types';
import type { Plan } from '../plan';
import { cellSight, isStrong } from '../spawns';
import { walkDistance } from '../horde';

/** Two sides are fair when each walk differs by at most this share of the longer one, or this many cells. */
export const FAIR = { share: 0.1, cells: 2, exposure: 0.05 };

/** A clear straight line on the plan (walls and closed doors block; heights ignored, as a top-down critic sees it). */
export function flatSight(f: Floor, a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  const W = f.width;
  const x0 = Math.floor(a.x) + 0.5;
  const y0 = Math.floor(a.y) + 0.5;
  const x1 = Math.floor(b.x) + 0.5;
  const y1 = Math.floor(b.y) + 0.5;
  const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2);
  let lx = -1;
  let ly = -1;
  for (let s = 1; s < n; s++) {
    const x = Math.floor(x0 + ((x1 - x0) * s) / n);
    const y = Math.floor(y0 + ((y1 - y0) * s) / n);
    if (x === lx && y === ly) continue;
    const see = (cx: number, cy: number) => {
      const c = f.cells[cy * W + cx];
      return !!c && c.kind === 'floor' && !c.door && c.ceilingHeight - c.floorHeight > 1;
    };
    if (lx >= 0 && x !== lx && y !== ly && !see(x, ly) && !see(lx, y)) return false;
    lx = x;
    ly = y;
    if (x === Math.floor(b.x) && y === Math.floor(b.y)) return true;
    if (!see(x, y)) return false;
  }
  return true;
}

/** Floor heights the walkable floor stands on (each with at least `min` cells). */
export function levels(f: Floor, min = 6): number[] {
  const t = new Map<number, number>();
  for (const c of f.cells) if (c.kind === 'floor' && !c.window && c.stairs === undefined) t.set(c.floorHeight, (t.get(c.floorHeight) ?? 0) + 1);
  return [...t]
    .filter(([, n]) => n >= min)
    .map(([h]) => h)
    .sort((a, b) => a - b);
}

/** Areas of the plan with fewer than two ways in (dead ends). */
export function deadEnds(plan: Plan): number[] {
  return plan.areas
    .filter((a) => new Set(plan.links.filter((l) => l.a === a.id || l.b === a.id).map((l) => (l.a === a.id ? l.b : l.a))).size < 2)
    .map((a) => a.id);
}

/** Separate routes (sharing no area) between two groups of areas, over the plan's links (capped at 8). */
export function routes(plan: Plan, from: Set<number>, to: Set<number>): number {
  const N = plan.areas.length;
  const S = 2 * N;
  const T = 2 * N + 1;
  const cap = new Map<string, number>();
  const adj: number[][] = Array.from({ length: 2 * N + 2 }, () => []);
  const add = (u: number, v: number, c: number) => {
    const k = `${u},${v}`;
    if (!cap.has(k)) {
      adj[u].push(v);
      adj[v].push(u);
      if (!cap.has(`${v},${u}`)) cap.set(`${v},${u}`, 0);
    }
    cap.set(k, (cap.get(k) ?? 0) + c);
  };
  const BIG = 1e6;
  for (const a of plan.areas) add(2 * a.id, 2 * a.id + 1, from.has(a.id) || to.has(a.id) ? BIG : 1);
  for (const l of plan.links) {
    add(2 * l.a + 1, 2 * l.b, BIG);
    add(2 * l.b + 1, 2 * l.a, BIG);
  }
  for (const id of from) add(S, 2 * id, BIG);
  for (const id of to) add(2 * id + 1, T, BIG);
  let flow = 0;
  for (let it = 0; it < 8; it++) {
    const prev = new Map<number, number>([[S, -1]]);
    const q = [S];
    while (q.length && !prev.has(T)) {
      const u = q.shift()!;
      for (const v of adj[u]) if (!prev.has(v) && (cap.get(`${u},${v}`) ?? 0) > 0) (prev.set(v, u), q.push(v));
    }
    if (!prev.has(T)) break;
    for (let v = T; v !== S; v = prev.get(v)!) {
      const u = prev.get(v)!;
      cap.set(`${u},${v}`, cap.get(`${u},${v}`)! - 1);
      cap.set(`${v},${u}`, (cap.get(`${v},${u}`) ?? 0) + 1);
    }
    flow++;
  }
  return flow;
}

/** Which side of the map an area lies towards (north, east, south, west), or 'middle' for the hub. */
export function quarter(plan: Plan, id: number): string {
  const a = plan.areas[id];
  if (a.role === 'hub') return 'middle';
  const x = a.rect.x + a.rect.w / 2 - plan.W / 2;
  const y = a.rect.y + a.rect.h / 2 - plan.H / 2;
  return Math.abs(x) / plan.W > Math.abs(y) / plan.H ? (x < 0 ? 'west' : 'east') : y < 0 ? 'north' : 'south';
}

/** The fewest separate routes between any two major parts of the map (the middle and the four sides). */
export function fewestRoutes(plan: Plan): { routes: number; between: string } {
  const groups = new Map<string, Set<number>>();
  for (const a of plan.areas) {
    if (a.archetype === 'gate' || a.rect.w * a.rect.h < 30) continue;
    const q = quarter(plan, a.id);
    if (!groups.has(q)) groups.set(q, new Set());
    groups.get(q)!.add(a.id);
  }
  let best = { routes: Infinity, between: '' };
  const keys = [...groups.keys()];
  for (let i = 0; i < keys.length; i++)
    for (let j = i + 1; j < keys.length; j++) {
      const r = routes(plan, groups.get(keys[i])!, groups.get(keys[j])!);
      if (r < best.routes) best = { routes: r, between: `${keys[i]}-${keys[j]}` };
    }
  return best.routes === Infinity ? { routes: 0, between: '' } : best;
}

/** Share of start pairs (foes) in a straight top-down line of sight of each other. */
export function startsInSight(f: Floor): number {
  const team = f.things.some((t) => t.type === 'start_red');
  const s = f.things.filter((t) => (team ? t.type === 'start_red' || t.type === 'start_blue' : t.type === 'start_dm'));
  let pairs = 0;
  let seen = 0;
  for (let i = 0; i < s.length; i++)
    for (let j = i + 1; j < s.length; j++) {
      if (team && s[i].type === s[j].type) continue;
      pairs++;
      if (flatSight(f, s[i], s[j])) seen++;
    }
  return pairs ? seen / pairs : 0;
}

/** Horde: the most entries one spot on the floor sees (within 25 cells, top-down), and how many entries there are. */
export function entryWatch(f: Floor, flat = true): { most: number; entries: number } {
  const entries = f.things.filter((t) => t.type === 'horde_spawn');
  let most = 0;
  for (let y = 1; y < f.height - 1; y += 2)
    for (let x = 1; x < f.width - 1; x += 2) {
      const c = f.cells[y * f.width + x];
      if (c.kind !== 'floor' || c.window) continue;
      let k = 0;
      for (const e of entries)
        if (Math.hypot(e.x - x - 0.5, e.y - y - 0.5) <= 25 && (flat ? flatSight(f, { x, y }, e) : cellSight(f, x + 0.5, y + 0.5, e.x, e.y))) k++;
      most = Math.max(most, k);
    }
  return { most, entries: entries.length };
}

export interface SideReport {
  /** Walk (cells) from the side's starts (the nearest start) to: the middle, the nearest strong item, armour, health. */
  middle: number;
  strong: number;
  armour: number;
  health: number;
  /** Share of the floor that sees one of the side's starts (spawn exposure). */
  exposure: number;
}

export interface Fairness {
  red: SideReport;
  blue: SideReport;
  /** What differs by more than the tolerance, in plain words (empty: fair). */
  unfair: string[];
  ok: boolean;
}

/** The team fairness check (owner spec 8.2), on any team map: each side measured the same way, compared within FAIR. */
export function teamFairness(level: Level): Fairness {
  const f = level.floors[0];
  const W = f.width;
  const hill = f.things.find((t) => t.type === 'mp_hill');
  const mid = hill ?? { x: W / 2, y: f.height / 2 };
  const strong = f.things.filter((t) => isStrong(t));
  const armour = f.things.filter((t) => t.type === 'pickup_armor' || t.type === 'pickup_helmet' || t.type === 'pickup_battery');
  const health = f.things.filter((t) => t.type === 'pickup_health' || t.type === 'pickup_medkit');
  const samples: { x: number; y: number }[] = [];
  for (let y = 1; y < f.height - 1; y += 2)
    for (let x = 1; x < W - 1; x += 2) if (f.cells[y * W + x].kind === 'floor') samples.push({ x: x + 0.5, y: y + 0.5 });
  const side = (type: string): SideReport => {
    const starts = f.things.filter((t) => t.type === type);
    const walks = starts.map((s) => walkDistance(f, Math.floor(s.x), Math.floor(s.y)));
    const near = (list: readonly Pick<Thing, 'x' | 'y'>[]) => {
      let best = Infinity;
      for (const w of walks) for (const t of list) best = Math.min(best, w[Math.floor(t.y) * W + Math.floor(t.x)]);
      return best >= 1e8 ? -1 : best;
    };
    // The middle cell itself may be raised: the nearest cell round it that is walked to.
    const middle = near([mid, { x: mid.x - 1, y: mid.y }, { x: mid.x, y: mid.y - 1 }, { x: mid.x - 1, y: mid.y - 1 }]);
    let seen = 0;
    for (const p of samples) if (starts.some((s) => cellSight(f, p.x, p.y, s.x, s.y))) seen++;
    return { middle, strong: near(strong), armour: near(armour), health: near(health), exposure: samples.length ? seen / samples.length : 0 };
  };
  const red = side('start_red');
  const blue = side('start_blue');
  const unfair: string[] = [];
  const words: Record<keyof SideReport, string> = {
    middle: 'the middle',
    strong: 'the nearest strong weapon or power-up',
    armour: 'armour',
    health: 'health',
    exposure: '',
  };
  for (const k of ['middle', 'strong', 'armour', 'health'] as const) {
    const a = red[k];
    const b = blue[k];
    if (a < 0 && b < 0) continue;
    if (a < 0 || b < 0) {
      unfair.push(`${a < 0 ? 'Red' : 'Blue'} team cannot reach ${words[k]}.`);
      continue;
    }
    const d = Math.abs(a - b);
    if (d > Math.max(FAIR.cells, FAIR.share * Math.max(a, b)))
      unfair.push(`${a < b ? 'Red' : 'Blue'} team has a shorter way to ${words[k]} (${Math.min(a, b)} against ${Math.max(a, b)} steps).`);
  }
  if (Math.abs(red.exposure - blue.exposure) > FAIR.exposure)
    unfair.push(`${red.exposure > blue.exposure ? 'Red' : 'Blue'} team's starts can be seen from more of the map.`);
  return { red, blue, unfair, ok: unfair.length === 0 };
}
