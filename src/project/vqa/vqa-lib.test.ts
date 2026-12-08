/**
 * VQA (independent tester, round "enemy density and multi-level buildings"): the measuring tools every vqa-* probe
 * uses. Everything is judged with the game's OWN code: the headless Game (playable/headless.ts), its space (space.ts),
 * its collision (Mover.probe), its enemy distance map (runtime/nav.ts) and the bot (playable/bot.ts). Never a second
 * model. Nothing here changes a map.
 *
 * measureMap(level, …) says, for one generated map:
 *   enemies   what the game actually puts in (after its difficulty thinning and its doorway nudge), per 100 walkable
 *             cells, in groups (single-link within GROUP_GAP cells, same height give or take a storey), the gaps
 *             between groups, how many are near the start;
 *   bad       enemies inside walls (Mover.probe with the enemy's own radius), inside another enemy or a solid prop,
 *             on a door cell, on a stair riser, on a span the player cannot reach, on a span from which a walking
 *             enemy cannot walk to the player's start;
 *   height    the walkable spans reachable from the start (doors counted open): their height range, how many storeys
 *             (8 steps each) they cover, how many columns have two or more reachable spans (something walkable above
 *             something walkable), and how many of those have a roof (an indoor room above a room, not a rooftop).
 */
import { it, expect } from 'vitest';
import { headlessGame } from '../playable/headless';
import { FAR, Nav } from '../../runtime/nav';
import { canStepSpans, cellSpan, columnIndex, reachableSpans, spanAt, SPAN_ROOF, SPAN_SKY, type Space } from '../space';
import { isBossThing, isFoe } from '../rules';
import type { Game } from '../../runtime/game';
import type { Body, Mover } from '../../runtime/player';
import type { Story } from '../story';
import { AMMO_PICKUP, WEAPON_AMMO, WEAPON_PICKUP_AMMO } from '../rules';
import type { Difficulty, Level, Thing } from '../types';

/** A short fingerprint (FNV-1a over the JSON). */
export function fingerprint(v: unknown): string {
  const s = JSON.stringify(v);
  let h = 2166136261;
  for (let k = 0; k < s.length; k++) {
    h ^= s.charCodeAt(k);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

/** Fingerprints of a map: all of it, its build (floors' cells and heights), all things, the enemies alone. */
export function fingerprints(level: Level): { level: string; build: string; things: string; foes: string } {
  return {
    level: fingerprint(level),
    build: fingerprint(level.floors.map((f) => [f.elevation, f.width, f.height, f.cells])),
    things: fingerprint(level.floors.map((f) => f.things)),
    foes: fingerprint(level.floors.map((f) => f.things.filter((t) => t.type.startsWith('enemy_')))),
  };
}

export const GROUP_GAP = 3;
/** The game's walking width for big creatures (game.ts WALK_RADIUS). */
const WALK_RADIUS = 0.45;

interface GEnemy {
  id: string;
  x: number;
  y: number;
  z: number;
  span: number;
  body: Body;
  def: { id: string; radius: number; moves?: string; attacks?: { kind: string }[] };
  mode: string;
}
interface GInner {
  player: { x: number; y: number; z: number };
  mover: Mover;
  bodies: Body[];
  enemies: GEnemy[];
  space: Space;
}
export const ginner = (g: Game) => g as unknown as GInner;

export interface EnemyBad {
  id: string;
  type: string;
  f: number;
  x: number;
  y: number;
  z: number;
  why: string[];
}

export interface MapMeasure {
  floors: number;
  w: number;
  h: number;
  placedFoes: number;
  placedOnDiff: number;
  bosses: number;
  ambush: number;
  hidden: number;
  game: number;
  walkCells: number;
  per100: number;
  groups: number;
  groupMax: number;
  groupMean: number;
  /** For each group, the distance to the nearest other group (closest members), sorted. */
  gaps: number[];
  near6: number;
  near10: number;
  bad: { inWall: number; inBody: number; inProp: number; onDoor: number; onStairs: number; onStep: number; unreachable: number; cannotWalkToStart: number; atStart: number };
  badList: EnemyBad[];
  fliers: number;
  height: { range: number; storeys: number; stacked: number; stackedRoofed: number; floorsUsed: number; elevatedFoes: number; foesOverFoes: number };
  startSpan: number;
  res: Resources;
  /** Share of the walkable cells open to the sky. */
  outdoor: number;
  /** "Small rooms don't fill up": per enemy, the enemies among the cells within 4 steps of it (walls respected); per map the worst. */
  crowd: { worst: number; worstCells: number; crowded: number };
  /** Groups of 3+: how many, how many with 2+ enemy types, how many with both close-range and ranged attackers. */
  mix: { big: number; twoTypes: number; twoRoles: number };
  /** Along the shortest walk from the start to an exit (doors open): cells, cells with no enemy within 6, the longest such run, runs of 10+. */
  quiet: { path: number; quietCells: number; longest: number; runs10: number };
}

/**
 * Supplies as the game put them in (its own pickups on this difficulty), against the enemies' total health as the game
 * made them. ammoDamage: every ammunition pickup's amount (AMMO_PICKUP, a weapon pickup's WEAPON_PICKUP_AMMO) times the
 * best damage per round (damage x pellets, the game's own weapon defs) of a weapon that uses it and that the player
 * starts with or can pick up on this map; ammunition no weapon on the map uses counts 0 (and is listed in `deadAmmo`).
 */
export interface Resources {
  enemyHealth: number;
  ammoDamage: number;
  /** ammoDamage / enemyHealth (Infinity with no enemies). */
  ratio: number;
  ammoPickups: number;
  healthPickups: number;
  armorPickups: number;
  weaponPickups: number;
  deadAmmo: string[];
  /** Pickups the player cannot reach (doors open). */
  unreachable: number;
  /** Pickups inside a wall (the player's body would not fit on them). */
  inWall: number;
}

interface GPickup {
  type: string;
  x: number;
  y: number;
  z: number;
  taken: boolean;
}

function resourcesOf(g: Game, foes: { stats?: { health: number } }[], reach: Uint8Array): Resources {
  const G = g as unknown as { pickups: GPickup[]; defs: Record<string, { damage: number; pellets: number }>; owned: Set<string> | string[]; space: Space; mover: Mover };
  const have = new Set<string>(G.owned ? [...G.owned] : []);
  for (const p of G.pickups) if (p.type.startsWith('weapon_')) have.add(p.type.slice(7));
  const per = new Map<string, number>();
  for (const w of have) {
    const t = (WEAPON_AMMO as Record<string, string | null>)[w];
    const d = G.defs[w];
    if (!t || !d) continue;
    per.set(t, Math.max(per.get(t) ?? 0, d.damage * (d.pellets || 1)));
  }
  let ammoDamage = 0;
  const dead = new Set<string>();
  const r: Resources = { enemyHealth: 0, ammoDamage: 0, ratio: 0, ammoPickups: 0, healthPickups: 0, armorPickups: 0, weaponPickups: 0, deadAmmo: [], unreachable: 0, inWall: 0 };
  for (const p of G.pickups) {
    if (p.taken) continue;
    let t: string | null = null;
    let n = 0;
    if (p.type.startsWith('ammo_')) {
      t = p.type.slice(5);
      n = (AMMO_PICKUP as Record<string, number>)[t] ?? 0;
      r.ammoPickups++;
    } else if (p.type.startsWith('weapon_')) {
      const w = p.type.slice(7);
      t = (WEAPON_AMMO as Record<string, string | null>)[w] ?? null;
      n = (WEAPON_PICKUP_AMMO as Record<string, number>)[w] ?? 0;
      r.weaponPickups++;
    } else if (/health|vial|medkit|mega/.test(p.type)) r.healthPickups++;
    else if (/armor|helmet|battery/.test(p.type)) r.armorPickups++;
    if (t && n) {
      const d = per.get(t) ?? 0;
      if (!d) dead.add(t);
      ammoDamage += n * d;
    }
    const s = spanAt(G.space, Math.floor(p.x), Math.floor(p.y), p.z + 0.01);
    if (s < 0 || !reach[s]) r.unreachable++;
    if (!G.mover.probe(p.x, p.y, p.z, 0.05)) r.inWall++;
  }
  r.enemyHealth = foes.reduce((s, e) => s + (e.stats?.health ?? 0), 0);
  r.ammoDamage = Math.round(ammoDamage);
  r.ratio = r.enemyHealth ? Math.round((ammoDamage / r.enemyHealth) * 100) / 100 : Infinity;
  r.deadAmmo = [...dead];
  return r;
}

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/** Is the cell's floor one rise (1–2 steps) off a 4-neighbour's: a stair or a step edge. */
function onRiser(level: Level, f: number, x: number, y: number): boolean {
  const fl = level.floors[f];
  if (!fl) return false;
  const c = fl.cells[y * fl.width + x];
  if (!c || c.kind !== 'floor') return false;
  if (c.stairs !== undefined) return true;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= fl.width || ny >= fl.height) continue;
    const n = fl.cells[ny * fl.width + nx];
    if (n.kind !== 'floor' || n.door || n.window) continue;
    const d = Math.abs(n.floorHeight - c.floorHeight);
    if (d >= 1 && d <= 2) return true;
  }
  return false;
}

/** Measure one map in the real game, played alone on difficulty d. */
export function measureMap(level: Level, story: Story | undefined, d: Difficulty): MapMeasure {
  const g = headlessGame(level, { story, difficulty: d });
  try {
    return measureGame(level, g, d);
  } finally {
    try {
      g.stop();
    } catch {
      /* headless: nothing to stop */
    }
  }
}

export function measureGame(level: Level, g: Game, d: Difficulty): MapMeasure {
  const I = ginner(g);
  const space = I.space;
  const byId = new Map<string, { t: Thing; f: number }>();
  let placedFoes = 0;
  let placedOnDiff = 0;
  let bosses = 0;
  let ambush = 0;
  let hidden = 0;
  level.floors.forEach((fl, f) => {
    for (const t of fl.things) {
      byId.set(t.id, { t, f });
      if (!isFoe(t)) continue;
      placedFoes++;
      if (t.props[d] === false) continue;
      placedOnDiff++;
      if (isBossThing(t)) bosses++;
      if (t.props.ambush === true) ambush++;
      if (t.props.hidden === true) hidden++;
    }
  });
  const p = I.player;
  const startSpan = spanAt(space, Math.floor(p.x), Math.floor(p.y), p.z + 0.01);
  const reach = reachableSpans(space, startSpan);
  // Walkable cells: reachable spans, roofs included (a rooftop you can walk to is somewhere to fight).
  let walkCells = 0;
  const zs: number[] = [];
  const colCount = new Map<number, number>();
  const colRoofed = new Map<number, number>();
  const floorsUsed = new Set<number>();
  for (let s = 0; s < space.spanCount; s++) {
    if (!reach[s]) continue;
    walkCells++;
    zs.push(space.bottom[s]);
    floorsUsed.add(space.floorOf[s]);
    const c = space.column[s];
    colCount.set(c, (colCount.get(c) ?? 0) + 1);
  }
  // A column with two reachable spans: count it roofed when the UPPER reachable span is not open air (sky or roof).
  let stacked = 0;
  let stackedRoofed = 0;
  for (const [c, n] of colCount) {
    if (n < 2) continue;
    stacked++;
    let upper = -1;
    for (let s = space.first[c]; s < space.first[c] + space.count[c]; s++) if (reach[s]) upper = s;
    if (upper >= 0 && !(space.flags[upper] & (SPAN_ROOF | SPAN_SKY))) stackedRoofed++;
    colRoofed.set(c, 1);
  }
  const z0 = p.z;
  const storeyOf = new Map<number, number>();
  for (const z of zs) {
    const k = Math.floor((z - z0 + 4) / 8);
    storeyOf.set(k, (storeyOf.get(k) ?? 0) + 1);
  }
  const storeys = [...storeyOf.values()].filter((n) => n >= 6).length;
  const range = zs.length ? Math.max(...zs) - Math.min(...zs) : 0;

  // Enemies as the game made them.
  const foes = I.enemies.filter((e) => {
    const t = byId.get(e.id)?.t;
    return !!t && isFoe(t);
  });
  const nav = new Nav(space, 'walk');
  nav.build(startSpan, () => false, 1 << 20);
  const badList: EnemyBad[] = [];
  const bad = { inWall: 0, inBody: 0, inProp: 0, onDoor: 0, onStairs: 0, onStep: 0, unreachable: 0, cannotWalkToStart: 0, atStart: 0 };
  let fliers = 0;
  let elevatedFoes = 0;
  let foesOverFoes = 0;
  for (const e of foes) {
    const ref = byId.get(e.id)!;
    const why: string[] = [];
    const flies = e.def.moves === 'fly';
    if (flies) fliers++;
    // The game walks big creatures as if WALK_RADIUS (0.45) wide (game.ts moveEnemy / moveCreature): judge with that.
    if (!flies && !I.mover.probe(e.x, e.y, e.z, Math.min(e.body.r, WALK_RADIUS))) why.push('in-wall');
    const foeBodies = new Set(I.enemies.map((q) => q.body));
    for (const b of I.bodies) {
      if (b === e.body || !b.solid || b.fighter) continue;
      // Overlapping by more than 0.1 of a cell (full sizes, as shots and bodies meet them).
      if (Math.hypot(b.x - e.x, b.y - e.y) < b.r + e.body.r - 0.1 && b.z < e.z + e.body.h && b.z + b.h > e.z) {
        why.push(foeBodies.has(b) ? 'in-enemy' : 'in-prop');
        break;
      }
    }
    const cx = Math.floor(e.x);
    const cy = Math.floor(e.y);
    const cell = level.floors[ref.f]?.cells[cy * level.width + cx];
    if (cell?.door) why.push('on-door');
    if (cell && cell.kind === 'floor' && cell.stairs !== undefined) why.push('on-stairs');
    else if (onRiser(level, ref.f, cx, cy)) why.push('on-step');
    const s = spanAt(space, cx, cy, e.z + 0.01);
    if (s < 0 || !reach[s]) why.push('unreachable');
    else if (!flies && nav.dist[s] === FAR) why.push('cannot-walk-to-start');
    if (Math.hypot(e.x - p.x, e.y - p.y) < 3 && Math.abs(e.z - p.z) <= 4) why.push('at-start');
    if (e.z - z0 >= 4) elevatedFoes++;
    const col = columnIndex(space, cx, cy);
    if (colRoofed.has(col)) foesOverFoes++;
    for (const w of why) {
      const k = (
        {
          'in-wall': 'inWall',
          'in-enemy': 'inBody',
          'in-prop': 'inProp',
          'on-door': 'onDoor',
          'on-stairs': 'onStairs',
          'on-step': 'onStep',
          unreachable: 'unreachable',
          'cannot-walk-to-start': 'cannotWalkToStart',
          'at-start': 'atStart',
        } as const
      )[w as 'in-wall'];
      if (k) bad[k]++;
    }
    if (why.length && why.some((w) => w !== 'on-step')) badList.push({ id: e.id, type: ref.t.type, f: ref.f, x: round(e.x), y: round(e.y), z: round(e.z), why });
  }

  // Groups: single link within GROUP_GAP cells and 6 steps of height.
  const n = foes.length;
  const parent = foes.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const near = (a: GEnemy, b: GEnemy) => Math.hypot(a.x - b.x, a.y - b.y);
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) if (near(foes[i], foes[j]) <= GROUP_GAP && Math.abs(foes[i].z - foes[j].z) <= 6) parent[find(i)] = find(j);
  const groupsOf = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const l = groupsOf.get(r);
    if (l) l.push(i);
    else groupsOf.set(r, [i]);
  }
  const groups = [...groupsOf.values()];
  const gaps: number[] = [];
  for (const a of groups) {
    let best = Infinity;
    for (const b of groups) {
      if (a === b) continue;
      for (const i of a) for (const j of b) best = Math.min(best, near(foes[i], foes[j]));
    }
    if (Number.isFinite(best)) gaps.push(round(best, 1));
  }
  gaps.sort((x, y) => x - y);
  const extra = layoutMeasures(level, space, reach, startSpan, foes, groups);
  return {
    floors: level.floors.length,
    w: level.width,
    h: level.height,
    placedFoes,
    placedOnDiff,
    bosses,
    ambush,
    hidden,
    game: n,
    walkCells,
    per100: walkCells ? round((n * 100) / walkCells) : 0,
    groups: groups.length,
    groupMax: groups.reduce((m, gr) => Math.max(m, gr.length), 0),
    groupMean: groups.length ? round(n / groups.length) : 0,
    gaps,
    near6: foes.filter((e) => Math.hypot(e.x - p.x, e.y - p.y) < 6).length,
    near10: foes.filter((e) => Math.hypot(e.x - p.x, e.y - p.y) < 10).length,
    bad,
    badList,
    fliers,
    height: { range, storeys, stacked, stackedRoofed, floorsUsed: floorsUsed.size, elevatedFoes, foesOverFoes },
    startSpan,
    res: resourcesOf(g, foes as unknown as { stats?: { health: number } }[], reach),
    ...extra,
  };
}

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
const roleOf = (e: GEnemy) => {
  const k = new Set((e.def.attacks ?? []).map((a) => (a.kind === 'melee' || a.kind === 'leap' ? 'close' : 'ranged')));
  return k.size === 2 ? 'both' : ([...k][0] ?? 'none');
};

function layoutMeasures(level: Level, space: Space, reach: Uint8Array, startSpan: number, foes: GEnemy[], groups: number[][]) {
  // Outdoor share.
  let walk = 0;
  let sky = 0;
  for (let s = 0; s < space.spanCount; s++)
    if (reach[s]) {
      walk++;
      if (space.flags[s] & (SPAN_SKY | SPAN_ROOF)) sky++;
    }
  const spanOfFoe = foes.map((e) => spanAt(space, Math.floor(e.x), Math.floor(e.y), e.z + 0.01));
  const foesBySpan = new Map<number, number>();
  for (const s of spanOfFoe) if (s >= 0) foesBySpan.set(s, (foesBySpan.get(s) ?? 0) + 1);
  // Crowding: cells within 4 steps (either way), the enemies on them.
  const near = (s0: number, steps: number) => {
    const seen = new Map<number, number>([[s0, 0]]);
    const q = [s0];
    for (let h = 0; h < q.length; h++) {
      const s = q[h];
      const d = seen.get(s)!;
      if (d >= steps) continue;
      const c = space.column[s];
      const x = c % space.width;
      const y = (c - x) / space.width;
      for (const [dx, dy] of N4) {
        const nc = columnIndex(space, x + dx, y + dy);
        if (nc < 0) continue;
        for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++)
          if (!seen.has(t) && (canStepSpans(space, s, t) || canStepSpans(space, t, s))) {
            seen.set(t, d + 1);
            q.push(t);
          }
      }
    }
    return q;
  };
  let worst = 0;
  let worstCells = 0;
  let crowded = 0;
  for (const s of spanOfFoe) {
    if (s < 0) continue;
    const cells = near(s, 4);
    const n = cells.reduce((m, t) => m + (foesBySpan.get(t) ?? 0), 0);
    const per10 = (n * 10) / cells.length;
    if (per10 > worst) {
      worst = Math.round(per10 * 100) / 100;
      worstCells = cells.length;
    }
    if (per10 >= 2) crowded++;
  }
  // Mix inside groups of 3+.
  const big = groups.filter((gr) => gr.length >= 3);
  const mix = {
    big: big.length,
    twoTypes: big.filter((gr) => new Set(gr.map((i) => foes[i].def.id)).size >= 2).length,
    twoRoles: big.filter((gr) => {
      const r = new Set(gr.map((i) => roleOf(foes[i])));
      return r.has('both') || (r.has('close') && r.has('ranged'));
    }).length,
  };
  // Quiet stretches along the shortest walk start -> exit.
  const exits = new Set<number>();
  level.floors.forEach((fl, f) => fl.things.forEach((t) => t.type === 'exit' && exits.add(cellSpan(space, f, Math.floor(t.x), Math.floor(t.y)))));
  const quiet = { path: 0, quietCells: 0, longest: 0, runs10: 0 };
  if (startSpan >= 0 && exits.size) {
    const parent = new Int32Array(space.spanCount).fill(-2);
    parent[startSpan] = -1;
    const q = [startSpan];
    let end = -1;
    for (let h = 0; h < q.length && end < 0; h++) {
      const s = q[h];
      if (exits.has(s)) {
        end = s;
        break;
      }
      const c = space.column[s];
      const x = c % space.width;
      const y = (c - x) / space.width;
      for (const [dx, dy] of N4) {
        const nc = columnIndex(space, x + dx, y + dy);
        if (nc < 0) continue;
        for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++)
          if (parent[t] === -2 && canStepSpans(space, s, t)) {
            parent[t] = s;
            q.push(t);
          }
      }
    }
    const path: number[] = [];
    for (let s = end; s >= 0; s = parent[s]) path.push(s);
    path.reverse();
    quiet.path = path.length;
    let run = 0;
    for (const s of path) {
      const c = space.column[s];
      const x = (c % space.width) + 0.5;
      const y = Math.floor(c / space.width) + 0.5;
      const busy = foes.some((e) => Math.hypot(e.x - x, e.y - y) < 6 && Math.abs(e.z - space.bottom[s]) <= 8);
      if (!busy) {
        quiet.quietCells++;
        run++;
        if (run === 10) quiet.runs10++;
        quiet.longest = Math.max(quiet.longest, run);
      } else run = 0;
    }
  }
  return { outdoor: walk ? Math.round((sky / walk) * 100) / 100 : 0, crowd: { worst, worstCells, crowded }, mix, quiet };
}

it('VQA lib: measures a plain generated-like map without throwing', async () => {
  const { generateMap } = await import('../generator');
  const r = generateMap({ mode: 'campaign', size: 'small', code: 'VQAA-0001', difficulty: 'medium' });
  const m = measureMap(r.level, undefined, 'medium');
  expect(m.walkCells).toBeGreaterThan(50);
  expect(m.startSpan).toBeGreaterThanOrEqual(0);
}, 60_000);
