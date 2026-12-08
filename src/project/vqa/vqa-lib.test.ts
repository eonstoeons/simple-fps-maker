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
import { columnIndex, reachableSpans, spanAt, SPAN_ROOF, SPAN_SKY, type Space } from '../space';
import { isBossThing, isFoe } from '../rules';
import type { Game } from '../../runtime/game';
import type { Body, Mover } from '../../runtime/player';
import type { Story } from '../story';
import type { Difficulty, Level, Thing } from '../types';

export const GROUP_GAP = 3;

interface GEnemy {
  id: string;
  x: number;
  y: number;
  z: number;
  span: number;
  body: Body;
  def: { radius: number; moves?: string };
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
  bad: { inWall: number; inBody: number; onDoor: number; onStep: number; unreachable: number; cannotWalkToStart: number; atStart: number };
  badList: EnemyBad[];
  fliers: number;
  height: { range: number; storeys: number; stacked: number; stackedRoofed: number; floorsUsed: number; elevatedFoes: number; foesOverFoes: number };
  startSpan: number;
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
  const bad = { inWall: 0, inBody: 0, onDoor: 0, onStep: 0, unreachable: 0, cannotWalkToStart: 0, atStart: 0 };
  let fliers = 0;
  let elevatedFoes = 0;
  let foesOverFoes = 0;
  for (const e of foes) {
    const ref = byId.get(e.id)!;
    const why: string[] = [];
    const flies = e.def.moves === 'fly';
    if (flies) fliers++;
    if (!flies && !I.mover.probe(e.x, e.y, e.z, e.body.r)) why.push('in-wall');
    for (const b of I.bodies) {
      if (b === e.body || !b.solid || b.fighter) continue;
      if (Math.hypot(b.x - e.x, b.y - e.y) < b.r + e.body.r - 0.02 && b.z < e.z + e.body.h && b.z + b.h > e.z) {
        why.push('in-body');
        break;
      }
    }
    const cx = Math.floor(e.x);
    const cy = Math.floor(e.y);
    const cell = level.floors[ref.f]?.cells[cy * level.width + cx];
    if (cell?.door) why.push('on-door');
    if (onRiser(level, ref.f, cx, cy)) why.push('on-step');
    const s = spanAt(space, cx, cy, e.z + 0.01);
    if (s < 0 || !reach[s]) why.push('unreachable');
    else if (!flies && nav.dist[s] === FAR) why.push('cannot-walk-to-start');
    if (Math.hypot(e.x - p.x, e.y - p.y) < 3 && Math.abs(e.z - p.z) <= 4) why.push('at-start');
    if (e.z - z0 >= 4) elevatedFoes++;
    const col = columnIndex(space, cx, cy);
    if (colRoofed.has(col)) foesOverFoes++;
    for (const w of why) {
      const k = (
        { 'in-wall': 'inWall', 'in-body': 'inBody', 'on-door': 'onDoor', 'on-step': 'onStep', unreachable: 'unreachable', 'cannot-walk-to-start': 'cannotWalkToStart', 'at-start': 'atStart' } as const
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
  };
}

it('VQA lib: measures a plain generated-like map without throwing', async () => {
  const { generateMap } = await import('../generator');
  const r = generateMap({ mode: 'campaign', size: 'small', code: 'VQAA-0001', difficulty: 'medium' });
  const m = measureMap(r.level, undefined, 'medium');
  expect(m.walkCells).toBeGreaterThan(50);
  expect(m.startSpan).toBeGreaterThanOrEqual(0);
}, 60_000);
