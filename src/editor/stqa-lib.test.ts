/**
 * STQA (staircase tester) shared helpers: load a map into the real editor store, drag with the real shared
 * tool input (src/editor/map/toolInput.ts: the map and the 3D view's Build mode both use it), and walk the
 * real game (headless Game: its own Mover, radius 0.24, height 6, step-up 2) over stairs.
 * Imported by the other stqa-*.test.ts files. Never a second collision system.
 */
import { describe, expect, test } from 'vitest';
import { store, type EditorState } from './store';
import { ToolInput, type ToolKeys } from './map/toolInput';
import { headlessGame } from '../project/playable/headless';
import { createLevel, createProject, DEFAULT_TEXTURES } from '../project/defaults';
import { addFloor, editFloor, setMapPlayerStart } from '../project/maps';
import { createRoom } from '../project/ops';
import { buildSpace, canStepSpans, columnIndex, spanAt, standHeight } from '../project/space';
import { findStairs, floorStairs, type StairRun } from '../project/stairs';
import { MAX_STEP_UP, PLAYER_HEIGHT, type CellPos, type Floor, type Level, type Project } from '../project/types';
import type { Game } from '../runtime/game';

const inner = () => store as unknown as { state: EditorState };
(store as unknown as { syncArt: () => void }).syncArt = () => {};

export const TEX = { wall: DEFAULT_TEXTURES.wall, floor: DEFAULT_TEXTURES.floor, ceiling: DEFAULT_TEXTURES.ceiling };
export const NO_KEYS: ToolKeys = { shift: false, ctrl: false, alt: false };

/** Put a project in the editor, its first map and floor being edited, with no history. */
export function load(p: Project, floor = 0): void {
  inner().state = {
    ...inner().state,
    screen: 'editor',
    project: p,
    savedProject: p,
    levelId: p.levels[0].id,
    floorId: p.levels[0].floors[floor].id,
    past: [],
    future: [],
    selection: { cells: [], things: [] },
    tool: 'stairs',
    options: { ...inner().state.options, stairsWidth: 1, stairsStep: 1, stairsDirection: 'auto' },
  };
}

export const project = (): Project => store.getState().project!;
export const level = (): Level => project().levels.find((l) => l.id === store.getState().levelId)!;
export const floorIdx = (): number => level().floors.findIndex((f) => f.id === store.getState().floorId);

/** A map with rooms on floor 0 (and floor 1 when `upper` is given). Rects include walls. */
export function makeLevel(
  w: number,
  h: number,
  rooms: { x: number; y: number; w: number; h: number; fh?: number; ch?: number; f?: number }[],
  start: CellPos,
  floors = 1,
): Level {
  let l = createLevel('STQA', w, h);
  for (let i = 1; i < floors; i++) l = addFloor(l, 'top').level;
  for (const r of rooms) l = editFloor(l, l.floors[r.f ?? 0].id, (f) => createRoom(f, r, { ...TEX, floorHeight: r.fh ?? 0, ceilingHeight: r.ch }));
  return setMapPlayerStart(l, l.floors[0].id, start, 0);
}

export function loadLevel(l: Level, floor = 0): void {
  load(createProject('STQA', l), floor);
}

export interface DragOut {
  /** Every preview shown during the drag (the floor it would make, and the ghost). */
  shown: { floor: Floor | null; ghost: unknown }[];
  changed: boolean;
}

/** Press at a, move through the cells to b, let go (done false: cancelled), with the real tool input. */
export function drag(a: CellPos, b: CellPos, o: { floorId?: string; done?: boolean; tool?: string; via?: CellPos[] } = {}): DragOut {
  const shown: DragOut['shown'] = [];
  if (o.tool) store.setTool(o.tool as never);
  const ti = new ToolInput((f, g) => shown.push({ floor: f, ghost: g }));
  const floorId = o.floorId ?? store.getState().floorId!;
  const pt = (c: CellPos) => ({ floorId, mx: c.x + 0.5, my: c.y + 0.5, cell: c });
  const before = store.getState().project;
  ti.press(pt(a), 0, NO_KEYS);
  for (const v of o.via ?? []) ti.move(pt(v), NO_KEYS);
  ti.move(pt(b), NO_KEYS);
  ti.release(o.done ?? true);
  return { shown, changed: store.getState().project !== before };
}

/** A click with the real tool input. */
export function click(c: CellPos, tool?: string): void {
  drag(c, c, { tool });
}

/** Floor height of a cell (or its kind when not floor). */
export const hAt = (f: Floor, x: number, y: number): number | string => {
  const c = f.cells[y * f.width + x];
  return c.kind === 'floor' ? (c.floor === 'open' ? 'open' : c.floorHeight) : c.kind;
};

/** Every staircase on every floor (floor index, run). */
export function allStairs(l: Level): { f: number; run: StairRun }[] {
  return l.floors.flatMap((fl, f) => floorStairs(fl).runs.map((run) => ({ f, run })));
}

/**
 * Geometry checks of one staircase, on the space model the game walks on: each stair rises 1..MAX_STEP_UP over
 * the one before, has a player's headroom, and stands where its cell says (what is drawn is what is walked on).
 */
export function geometryProblems(l: Level, f: number, run: StairRun): string[] {
  const out: string[] = [];
  const fl = l.floors[f];
  const space = buildSpace(l);
  const W = fl.width;
  const xy = (i: number) => `${i % W},${Math.floor(i / W)}`;
  let prev: number | null = null;
  for (const row of run.rows) {
    const hs = new Set(row.map((i) => (fl.cells[i].kind === 'floor' ? fl.cells[i].floorHeight : NaN)));
    if (hs.size !== 1) out.push(`stair row ${row.map(xy).join(' ')} has uneven heights ${[...hs]}`);
    const h = [...hs][0];
    if (prev !== null && (h - prev < 1 || h - prev > MAX_STEP_UP)) out.push(`stair at ${xy(row[0])} rises ${h - prev} (from ${prev} to ${h})`);
    prev = h;
    for (const i of row) {
      const c = fl.cells[i];
      if (c.kind !== 'floor') continue;
      const x = i % W;
      const y = Math.floor(i / W);
      const stand = standHeight(space, f, x + 0.5, y + 0.5);
      if (Math.abs(stand - (fl.elevation + c.floorHeight)) > 1e-6)
        out.push(`stair ${x},${y} is drawn at ${fl.elevation + c.floorHeight} but walked on at ${stand}`);
      // Headroom in the game's own space: the span the stair's floor is in (a floor above level with it is one surface).
      const sp = spanAt(space, x, y, fl.elevation + c.floorHeight);
      const room = sp < 0 ? 0 : space.top[sp] - space.bottom[sp];
      if (room < PLAYER_HEIGHT) out.push(`stair ${x},${y} has ${room} headroom (needs ${PLAYER_HEIGHT})`);
    }
  }
  return out;
}

export interface WalkResult {
  reached: boolean;
  /** Where it ended. */
  x: number;
  y: number;
  z: number;
  maxZ: number;
  minZ: number;
  seconds: number;
  /** Stopped moving for half a second, short of the goal. */
  stuck: boolean;
}

/** Walk the real game's player from where it is to (tx, ty), facing that way, holding forward (run: holding run). */
export function walkTo(game: Game, tx: number, ty: number, o: { run?: boolean; limit?: number; strafe?: number } = {}): WalkResult {
  const p = game.player;
  const STEP = 0.05;
  const limit = o.limit ?? Math.hypot(tx - p.x, ty - p.y) / 2 + 3;
  let maxZ = p.z;
  let minZ = p.z;
  let t = 0;
  let still = 0;
  let stuck = false;
  for (; t < limit; t += STEP) {
    const d = Math.hypot(tx - p.x, ty - p.y);
    if (d < 0.15) break;
    p.yaw = Math.atan2(ty - p.y, tx - p.x);
    const x0 = p.x;
    const y0 = p.y;
    // Slow down near the goal so it does not overshoot.
    game.simulate({ forward: Math.min(1, d / 0.3), run: !!o.run, strafe: o.strafe ?? 0 }, STEP);
    maxZ = Math.max(maxZ, p.z);
    minZ = Math.min(minZ, p.z);
    if (Math.hypot(p.x - x0, p.y - y0) < 0.002) still += STEP;
    else still = 0;
    if (still >= 0.5) {
      stuck = true;
      break;
    }
  }
  // Let it land.
  game.simulate({}, 0.3);
  return { reached: Math.hypot(tx - p.x, ty - p.y) < 0.2, x: p.x, y: p.y, z: p.z, maxZ: Math.max(maxZ, p.z), minZ: Math.min(minZ, p.z), seconds: t, stuck };
}

/** A game of the map with the player put down at (x, y) on floor f. */
export function gameAt(l: Level, x: number, y: number, f = 0): Game {
  const g = headlessGame(l);
  g.teleport(x, y, f);
  g.simulate({}, 0.2);
  return g;
}

/** The middle of a cell. */
export const mid = (i: number, W: number) => ({ x: (i % W) + 0.5, y: Math.floor(i / W) + 0.5 });

/**
 * Where a player's feet rest at (x, y) after landing from a jump at height z: the Mover stands on the highest floor
 * under its whole footprint (radius 0.24) that is not above z + a step, so near a stair's edge that is the higher stair.
 */
export function feetAt(g: Game, x: number, y: number, z: number): number | null {
  const pr = (g as unknown as { mover: { probe(x: number, y: number, z: number): { floor: number } | null } }).mover?.probe(x, y, z);
  return pr ? pr.floor : null;
}

/** Stand height (absolute) of the walkable surface of a cell on floor f, as the game sees it. */
export function standAt(l: Level, f: number, x: number, y: number): number {
  return standHeight(buildSpace(l), f, x, y);
}

/** The heights a walker could stand at in column (x, y): the bottom of each span there with a player's room. */
export function surfaces(l: Level, x: number, y: number): number[] {
  const space = buildSpace(l);
  const c = y * space.width + x;
  if (x < 0 || y < 0 || x >= space.width || y >= space.height) return [];
  const out: number[] = [];
  for (let k = space.first[c]; k < space.first[c] + space.count[c]; k++) if (space.top[k] - space.bottom[k] >= PLAYER_HEIGHT) out.push(space.bottom[k]);
  return out;
}

export interface Climb {
  lane: number;
  up: WalkResult;
  off: WalkResult | null;
  down: WalkResult | null;
  problems: string[];
}

/**
 * Walk one staircase with the real game, on each lane: from the cell before its bottom stair up to its top stair,
 * off the top onto the cell past it (when that is somewhere to stand within a step), back onto the top stair (when
 * it can be climbed back), and down to where it started. Every stop is checked against the surface there.
 */
export function climbRun(l: Level, f: number, run: StairRun, o: { run?: boolean; lanes?: 'all' | 'middle' | 'ends' } = {}): Climb[] {
  const fl = l.floors[f];
  const W = fl.width;
  const ux = run.axis === 'x' ? run.climb : 0;
  const uy = run.axis === 'y' ? run.climb : 0;
  const bottom = run.rows[0];
  const top = run.rows[run.rows.length - 1];
  const all = bottom.map((_, k) => k);
  const lanes = o.lanes === 'middle' ? [Math.floor(bottom.length / 2)] : o.lanes === 'ends' ? [...new Set([0, bottom.length - 1])] : all;
  const out: Climb[] = [];
  const space = buildSpace(l);
  for (const k of lanes) {
    const b = mid(bottom[k], W);
    const t = mid(top[k], W);
    const from = { x: b.x - ux, y: b.y - uy };
    const past = { x: t.x + ux, y: t.y + uy };
    const problems: string[] = [];
    const g = gameAt(l, from.x, from.y, f);
    const z0 = g.player.z;
    const zTop = standHeight(space, f, t.x, t.y);
    const up = walkTo(g, t.x, t.y, { run: o.run });
    const at = (r: WalkResult) => `(${r.x.toFixed(2)}, ${r.y.toFixed(2)}, z ${r.z.toFixed(2)})${r.stuck ? ' stuck' : ''}`;
    if (!up.reached) problems.push(`lane ${k}: going up stopped at ${at(up)}`);
    else if (Math.abs(up.z - zTop) > 0.05) problems.push(`lane ${k}: on the top stair the feet are at ${up.z.toFixed(2)}, the stair is at ${zTop}`);
    if (up.minZ < z0 - 0.05) problems.push(`lane ${k}: fell to ${up.minZ.toFixed(2)} on the way up (started at ${z0})`);
    let off: WalkResult | null = null;
    let down: WalkResult | null = null;
    if (up.reached) {
      // Off the top: onto the highest surface past it the game lets a player step to from the top stair (the space
      // model's own rule, canStepSpans: within a step up, any drop, a player's room through the gap). None: a dead end.
      const px = Math.floor(past.x);
      const py = Math.floor(past.y);
      const sTop = spanAt(space, Math.floor(t.x), Math.floor(t.y), zTop);
      const col = columnIndex(space, px, py);
      const there: number[] = [];
      if (sTop >= 0 && col >= 0) for (let q = space.first[col]; q < space.first[col] + space.count[col]; q++) if (canStepSpans(space, sTop, q)) there.push(space.bottom[q]);
      if (there.length) {
        const want = Math.max(...there);
        off = walkTo(g, past.x, past.y, { run: o.run });
        if (!off.reached) problems.push(`lane ${k}: walking off the top stopped at ${at(off)}`);
        else if (Math.abs(off.z - want) > 0.05) problems.push(`lane ${k}: off the top the feet are at ${off.z.toFixed(2)}, the floor there is ${want}`);
        if (off.reached && want >= zTop - MAX_STEP_UP) {
          const back = walkTo(g, t.x, t.y, { run: o.run });
          if (!back.reached) problems.push(`lane ${k}: stepping back onto the top stair stopped at ${at(back)}`);
        } else if (off.reached) g.teleport(t.x, t.y, f);
      }
      down = walkTo(g, from.x, from.y, { run: o.run });
      if (!down.reached) problems.push(`lane ${k}: going down stopped at ${at(down)}`);
      else if (Math.abs(down.z - z0) > 0.05) problems.push(`lane ${k}: back at the bottom the feet are at ${down.z.toFixed(2)}, not ${z0}`);
    }
    out.push({ lane: k, up, off, down, problems });
  }
  return out;
}

/** The one staircase drawn (the only one on floor f, or the one at pos). */
export function theStairs(l: Level, f: number, pos?: CellPos): StairRun | null {
  const fl = l.floors[f];
  if (pos) return findStairs(fl, pos);
  const runs = floorStairs(fl).runs;
  return runs.length === 1 ? runs[0] : null;
}

/** Seeded random numbers (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('stqa helpers', () => {
  test('a plain room loads into the editor and the game walks across it', () => {
    loadLevel(makeLevel(20, 12, [{ x: 1, y: 1, w: 18, h: 10 }], { x: 3, y: 5 }));
    const g = gameAt(level(), 3.5, 5.5);
    const r = walkTo(g, 15.5, 5.5);
    expect(r.reached).toBe(true);
    expect(r.z).toBe(0);
  });
});
