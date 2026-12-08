/**
 * VQA multi-floor traversal (spec 5.B, 8 "vertical architecture" and "automated gameplay"). For one map:
 *
 *   targets   one spot on every storey band the player can reach (8 steps a band, 6+ cells), on every floor layer, and
 *             beside both ends of every lift: the farthest plain floor cell (no door, lift, window, water, hazard,
 *             thing; full headroom; 3 of 4 sides flat and open) by steps from the start.
 *   toTarget  the bot (the real game, walking only: a generated map must never need a jump) plays a copy of the map
 *             whose exits are replaced by one exit on the target: can a player physically get there?
 *   back      the bot plays a copy whose start is moved onto the target, to the map's own exit: having got there, can
 *             they still finish (no one-way trap, no softlock)?
 *   islands   walkable places (floor, full headroom, 4+ cells) the player can never reach, doors counted open,
 *             teleporters followed, and what is on them (a key, an exit, a checkpoint, an enemy, a pickup).
 *   traps     reachable places from which neither the start nor an exit can be walked back to (doors open,
 *             teleporters followed): one-way drops into dead ends.
 *
 * Batch (env-gated, seeded, resumable): VQA_FLOORS=1 VQA_FROM=i VQA_N=n VQA_OUT=name VQA_BUDGET_S=s [VQA_EXTRA={...}]
 * writes .agents/vqa/<name>.jsonl, one line per map. Campaign and co-op, every size.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '../../music/rng';
import { codeFrom, generateMap, SETTING_IDS, type GenOptions } from '../generator';
import { allThemes } from '../generator/catalog';
import { LAYOUT_IDS } from '../generator/archetypes';
import { createLevel, EMPTY_CELL } from '../defaults';
import { addFloor, editFloor, findPlayerStart, setMapPlayerStart } from '../maps';
import { createRoom, createStairs, updateCells } from '../ops';
import { floorHazard } from '../powers';
import { buildSpace, canStepSpans, cellSpan, columnIndex, spanAt, standHeight, SPAN_ROOF, type Space } from '../space';
import { playBot } from '../playable/bot';
import type { Story } from '../story';
import { MAX_STEP_UP, PLAYER_HEIGHT, type Difficulty, type Level, type Thing } from '../types';

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

export interface Target {
  kind: string;
  f: number;
  x: number;
  y: number;
  z: number;
  span: number;
  steps: number;
}

export interface StartAt {
  f: number;
  x: number;
  y: number;
  z: number;
  span: number;
}

export function startOf(level: Level, space: Space): StartAt | null {
  const s = findPlayerStart(level);
  if (!s) return null;
  const f = level.floors.indexOf(s.floor);
  const z = standHeight(space, f, s.thing.x, s.thing.y);
  return { f, x: s.thing.x, y: s.thing.y, z, span: spanAt(space, Math.floor(s.thing.x), Math.floor(s.thing.y), z + 0.01) };
}

/** Teleporter pad span -> destination span. */
export function teleportEdges(level: Level, space: Space): Map<number, number> {
  const dests = new Map<string, { t: Thing; f: number }>();
  level.floors.forEach((fl, f) => fl.things.forEach((t) => t.type === 'teleport_dest' && dests.set(t.id, { t, f })));
  const out = new Map<number, number>();
  level.floors.forEach((fl, f) =>
    fl.things.forEach((t) => {
      if (t.type !== 'teleporter' || typeof t.props.to !== 'string') return;
      const d = dests.get(t.props.to);
      if (!d) return;
      const a = cellSpan(space, f, Math.floor(t.x), Math.floor(t.y));
      const b = cellSpan(space, d.f, Math.floor(d.t.x), Math.floor(d.t.y));
      if (a >= 0 && b >= 0) out.set(a, b);
    }),
  );
  return out;
}

/** Steps from `from` spans to every span (-1: never), walking by the game's step rules, doors open, teleporters followed. `reverse`: steps TO them. */
export function stepsFrom(space: Space, from: readonly number[], tele: Map<number, number>, reverse = false): Int32Array {
  const d = new Int32Array(space.spanCount).fill(-1);
  const q: number[] = [];
  for (const s of from)
    if (s >= 0 && d[s] < 0) {
      d[s] = 0;
      q.push(s);
    }
  const back = new Map<number, number[]>();
  if (reverse) for (const [a, b] of tele) back.set(b, [...(back.get(b) ?? []), a]);
  for (let h = 0; h < q.length; h++) {
    const s = q[h];
    const c = space.column[s];
    const x = c % space.width;
    const y = (c - x) / space.width;
    const push = (t: number) => {
      if (d[t] < 0) {
        d[t] = d[s] + 1;
        q.push(t);
      }
    };
    if (!reverse) {
      const t = tele.get(s);
      if (t !== undefined) {
        push(t);
        continue; // the pad moves the player at once
      }
    } else for (const a of back.get(s) ?? []) push(a);
    for (const [dx, dy] of N4) {
      const nc = columnIndex(space, x + dx, y + dy);
      if (nc < 0) continue;
      for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++) {
        if (reverse ? tele.has(t) || !canStepSpans(space, t, s) : !canStepSpans(space, s, t)) continue;
        push(t);
      }
    }
  }
  return d;
}

/** A plain spot to stand on span s (see the top of the file), or null. */
export function plainSpot(level: Level, space: Space, s: number): { f: number; x: number; y: number } | null {
  if (space.flags[s] & SPAN_ROOF) return null;
  const c = space.column[s];
  const x = c % space.width;
  const y = (c - x) / space.width;
  const f = space.floorOf[s];
  const fl = level.floors[f];
  const cell = fl?.cells[c];
  if (!cell || cell.kind !== 'floor' || cell.door || cell.lift || cell.window || cell.water || floorHazard(cell)) return null;
  if (cellSpan(space, f, x, y) !== s) return null;
  if (space.top[s] - space.bottom[s] < PLAYER_HEIGHT) return null;
  if (fl.things.some((t) => Math.floor(t.x) === x && Math.floor(t.y) === y)) return null;
  let open = 0;
  for (const [dx, dy] of N4) {
    const nc = columnIndex(space, x + dx, y + dy);
    if (nc < 0) continue;
    for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++)
      if (Math.abs(space.bottom[t] - space.bottom[s]) < 0.01 && canStepSpans(space, s, t) && canStepSpans(space, t, s)) {
        open++;
        break;
      }
  }
  return open >= 3 ? { f, x, y } : null;
}

export function floorTargets(level: Level, space: Space, start: StartAt, steps: Int32Array): Target[] {
  const out = new Map<number, Target>();
  const add = (kind: string, s: number) => {
    const p = plainSpot(level, space, s);
    if (!p || out.has(s)) return false;
    out.set(s, { kind, ...p, z: space.bottom[s], span: s, steps: steps[s] });
    return true;
  };
  // Storey bands.
  const bands = new Map<number, number[]>();
  for (let s = 0; s < space.spanCount; s++) {
    if (steps[s] < 0 || space.flags[s] & SPAN_ROOF) continue;
    const k = Math.floor((space.bottom[s] - start.z + 4) / 8);
    const l = bands.get(k);
    if (l) l.push(s);
    else bands.set(k, [s]);
  }
  for (const [k, list] of [...bands].sort((a, b) => a[0] - b[0])) {
    if (list.length < 6) continue;
    for (const s of [...list].sort((a, b) => steps[b] - steps[a])) if (add(`band ${k >= 0 ? '+' : ''}${k}`, s)) break;
  }
  // Floor layers.
  if (level.floors.length > 1)
    for (let f = 0; f < level.floors.length; f++) {
      const list: number[] = [];
      for (let s = 0; s < space.spanCount; s++) if (steps[s] >= 0 && space.floorOf[s] === f && !(space.flags[s] & SPAN_ROOF)) list.push(s);
      for (const s of list.sort((a, b) => steps[b] - steps[a])) if (add(`floor ${f}`, s)) break;
    }
  // Both ends of each lift (at most 4 lifts).
  let lifts = 0;
  const liftSeen = new Set<number>();
  for (let s = 0; s < space.spanCount && lifts < 4; s++) {
    if (steps[s] < 0 || Number.isNaN(space.liftTop[s]) || liftSeen.has(s)) continue;
    lifts++;
    const c = space.column[s];
    const x = c % space.width;
    const y = (c - x) / space.width;
    // The lift's own cells (joined) are passed over next time.
    const stack = [s];
    liftSeen.add(s);
    while (stack.length) {
      const a = stack.pop()!;
      const ac = space.column[a];
      const ax = ac % space.width;
      const ay = (ac - ax) / space.width;
      for (const [dx, dy] of N4) {
        const nc = columnIndex(space, ax + dx, ay + dy);
        if (nc < 0) continue;
        for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++)
          if (!liftSeen.has(t) && !Number.isNaN(space.liftTop[t]) && Math.abs(space.bottom[t] - space.bottom[a]) < 0.01) {
            liftSeen.add(t);
            stack.push(t);
          }
      }
    }
    let top = false;
    let bottom = false;
    for (const [dx, dy] of N4) {
      const nc = columnIndex(space, x + dx, y + dy);
      if (nc < 0) continue;
      for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++) {
        if (!Number.isNaN(space.liftTop[t])) continue;
        if (!top && Math.abs(space.bottom[t] - space.liftTop[s]) <= MAX_STEP_UP && add(`lift ${x},${y} top`, t)) top = true;
        if (!bottom && Math.abs(space.bottom[t] - space.bottom[s]) <= MAX_STEP_UP && add(`lift ${x},${y} bottom`, t)) bottom = true;
      }
    }
  }
  return [...out.values()];
}

export interface Island {
  cells: number;
  zMin: number;
  zMax: number;
  floors: number[];
  things: string[];
}

/** Walkable places the player can never reach (4+ cells), with what is on them. */
export function islands(level: Level, space: Space, steps: Int32Array): Island[] {
  const ok = (s: number) => {
    const f = space.floorOf[s];
    const c = space.column[s];
    const cell = level.floors[f]?.cells[c];
    return !(space.flags[s] & SPAN_ROOF) && !!cell && cell.kind === 'floor' && !cell.window && space.top[s] - space.bottom[s] >= PLAYER_HEIGHT && cellSpan(space, f, c % space.width, Math.floor(c / space.width)) === s;
  };
  const seen = new Uint8Array(space.spanCount);
  const thingAt = new Map<number, string[]>();
  level.floors.forEach((fl, f) =>
    fl.things.forEach((t) => {
      // Scenery is not a reason to get somewhere.
      if (t.type === 'decoration' || t.type.startsWith('sign')) return;
      const s = cellSpan(space, f, Math.floor(t.x), Math.floor(t.y));
      if (s >= 0) thingAt.set(s, [...(thingAt.get(s) ?? []), t.type]);
    }),
  );
  const out: Island[] = [];
  for (let s0 = 0; s0 < space.spanCount; s0++) {
    if (seen[s0] || steps[s0] >= 0 || !ok(s0)) continue;
    const comp: number[] = [s0];
    seen[s0] = 1;
    for (let h = 0; h < comp.length; h++) {
      const s = comp[h];
      const c = space.column[s];
      const x = c % space.width;
      const y = (c - x) / space.width;
      for (const [dx, dy] of N4) {
        const nc = columnIndex(space, x + dx, y + dy);
        if (nc < 0) continue;
        for (let t = space.first[nc]; t < space.first[nc] + space.count[nc]; t++)
          if (!seen[t] && steps[t] < 0 && ok(t) && (canStepSpans(space, s, t) || canStepSpans(space, t, s))) {
            seen[t] = 1;
            comp.push(t);
          }
      }
    }
    const things = comp.flatMap((s) => thingAt.get(s) ?? []);
    if (comp.length < 4 && !things.length) continue;
    const zs = comp.map((s) => space.bottom[s]);
    out.push({ cells: comp.length, zMin: Math.min(...zs), zMax: Math.max(...zs), floors: [...new Set(comp.map((s) => space.floorOf[s]))], things });
  }
  return out;
}

/** Reachable spans from which neither the start nor any exit can be walked to (doors open, teleporters followed). */
export function traps(level: Level, space: Space, start: StartAt, steps: Int32Array, tele: Map<number, number>): { cells: number; sample: string[] } {
  const exits: number[] = [start.span];
  level.floors.forEach((fl, f) => fl.things.forEach((t) => t.type === 'exit' && exits.push(cellSpan(space, f, Math.floor(t.x), Math.floor(t.y)))));
  const home = stepsFrom(space, exits, tele, true);
  let cells = 0;
  const sample: string[] = [];
  for (let s = 0; s < space.spanCount; s++)
    if (steps[s] >= 0 && home[s] < 0 && !(space.flags[s] & SPAN_ROOF)) {
      cells++;
      const c = space.column[s];
      if (sample.length < 5) sample.push(`(${c % space.width}, ${Math.floor(c / space.width)}, z ${space.bottom[s]})`);
    }
  return { cells, sample };
}

export function withExitAt(level: Level, t: Target): Level {
  return {
    ...level,
    floors: level.floors.map((fl, f) => {
      const rest = fl.things.filter((q) => q.type !== 'exit');
      if (f === t.f) rest.push({ id: 'vqa-exit', type: 'exit', x: t.x + 0.5, y: t.y + 0.5, angle: 0, props: {} });
      return rest.length === fl.things.length && f !== t.f ? fl : { ...fl, things: rest };
    }),
  };
}

export function withStartAt(level: Level, t: Target): Level {
  return setMapPlayerStart(level, level.floors[t.f].id, { x: t.x, y: t.y });
}

export interface Traversal {
  targets: (Target & { to: { finished: boolean; why?: string; s: number }; back: { finished: boolean; why?: string; s: number } })[];
  islands: Island[];
  traps: { cells: number; sample: string[] };
  bands: number;
  ms: number;
}

/** Every target, there and back, with the real bot. `jump`: let the bot jump (default false: walking only). */
export function traverse(level: Level, story: Story | undefined, difficulty: Difficulty, coop = false, jump = false, maxTargets = 8): Traversal {
  const t0 = performance.now();
  const space = buildSpace(level);
  const start = startOf(level, space);
  if (!start || start.span < 0) return { targets: [], islands: [], traps: { cells: 0, sample: [] }, bands: 0, ms: 0 };
  const tele = teleportEdges(level, space);
  const steps = stepsFrom(space, [start.span], tele);
  const targets = floorTargets(level, space, start, steps).slice(0, maxTargets);
  const run = (l: Level) => {
    const b = playBot(l, { story, difficulty, maxSeconds: 600, coop, jump });
    return { finished: b.finished, ...(b.finished ? {} : { why: b.reason }), s: Math.round(b.seconds) };
  };
  return {
    targets: targets.map((t) => ({ ...t, to: run(withExitAt(level, t)), back: run(withStartAt(level, t)) })),
    islands: islands(level, space, steps),
    traps: traps(level, space, start, steps, tele),
    bands: new Set(targets.filter((t) => t.kind.startsWith('band')).map((t) => t.kind)).size,
    ms: Math.round(performance.now() - t0),
  };
}

// ---- self-tests: the harness must find a connected upper floor, and must flag a disconnected one ----

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
export function twoStorey(connected: boolean): Level {
  let level = createLevel('vqa2', 16, 16);
  level = addFloor(level, 'top').level;
  const [f0, f1] = level.floors;
  level = editFloor(level, f0.id, (f) => {
    const room = createRoom(f, { x: 0, y: 0, w: 16, h: 16 }, { ...tex, ceilingHeight: 8 });
    return connected
      ? createStairs(room, { x: 3, y: 4 }, { x: 7, y: 4 }, { width: 1, stepHeight: 2, direction: 'up', step: 'trim_step', ...tex, targetHeight: f1.elevation })
      : room;
  });
  // A real stairwell: the floor above is open over the stairs (as the editor's and the generator's flights are).
  level = editFloor(level, f1.id, (f) => {
    const room = createRoom(f, { x: 0, y: 0, w: 16, h: 16 }, { ...tex, ceilingHeight: 8 });
    return connected ? updateCells(room, [3, 4, 5, 6, 7].map((x) => 4 * room.width + x), () => EMPTY_CELL) : room;
  });
  level = setMapPlayerStart(level, level.floors[0].id, { x: 12, y: 12 });
  const f0b = level.floors[0];
  level = { ...level, floors: [{ ...f0b, things: [...f0b.things, { id: 'ex', type: 'exit', x: 13.5, y: 2.5, angle: 0, props: {} }] }, level.floors[1]] };
  return level;
}

/** A tall hall with a platform at 16 steps (x 13..18) reachable only by a 2x2 lift at x 11..12 that rises to `to`. */
export function liftHall(to: number): Level {
  let level = createLevel('vqal', 20, 12);
  let f = createRoom(level.floors[0], { x: 0, y: 0, w: 20, h: 12 }, { ...tex, ceilingHeight: 26 });
  const idx = (x0: number, x1: number, y0: number, y1: number) => {
    const out: number[] = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push(y * f.width + x);
    return out;
  };
  f = updateCells(f, idx(13, 18, 1, 10), (c) => ({ ...c, floorHeight: 16 }));
  f = updateCells(f, idx(11, 12, 5, 6), (c) => ({ ...c, lift: { to, wait: 3, speed: 16, touch: true } }));
  level = { ...level, floors: [{ ...f, things: [...f.things, { id: 'ex', type: 'exit', x: 2.5, y: 9.5, angle: 0, props: {} }] }] };
  return setMapPlayerStart(level, level.floors[0].id, { x: 3, y: 3 });
}

describe('VQA traversal harness', () => {
  it('rides a lift to a platform and back (targets at both lift ends and on the platform)', () => {
    const r = traverse(liftHall(16), undefined, 'medium');
    // The platform (z 16, only reached by the lift) is a target, as a storey band or the lift's top.
    expect(r.targets.some((t) => t.z === 16)).toBe(true);
    for (const t of r.targets) {
      expect(t.to.finished, `${t.kind} to: ${t.to.why}`).toBe(true);
      expect(t.back.finished, `${t.kind} back: ${t.back.why}`).toBe(true);
    }
  }, 60_000);
  it('flags a platform whose lift stops 4 steps short as an island', () => {
    const r = traverse(liftHall(12), undefined, 'medium');
    expect(r.targets.some((t) => t.z === 16)).toBe(false);
    expect(r.islands.some((i) => i.zMin === 16 && i.cells >= 50)).toBe(true);
  }, 60_000);
  it('finds and walks to the floor above a staircase, and back to the exit', () => {
    const r = traverse(twoStorey(true), undefined, 'medium');
    const up = r.targets.filter((t) => t.f === 1);
    expect(up.length).toBeGreaterThan(0);
    for (const t of r.targets) {
      expect(t.to.finished, `${t.kind} to: ${t.to.why}`).toBe(true);
      expect(t.back.finished, `${t.kind} back: ${t.back.why}`).toBe(true);
    }
    expect(r.islands.filter((i) => i.cells > 20)).toEqual([]);
  }, 60_000);
  it('flags an upper floor with no way up as an island, and picks no target on it', () => {
    const r = traverse(twoStorey(false), undefined, 'medium');
    expect(r.targets.some((t) => t.f === 1)).toBe(false);
    expect(r.islands.some((i) => i.floors.includes(1) && i.cells > 100)).toBe(true);
  }, 60_000);
});

// ---- the batch ----

const ON = process.env.VQA_FLOORS === '1';
const FROM = Number(process.env.VQA_FROM ?? 0);
const N = Number(process.env.VQA_N ?? 0);
const BUDGET = Number(process.env.VQA_BUDGET_S ?? 470) * 1000;
const DIR = process.env.VQA_DIR ?? '.agents/vqa';
const OUT = `${DIR}/${process.env.VQA_OUT ?? 'floors'}.jsonl`;
const EXTRA = process.env.VQA_EXTRA ? (JSON.parse(process.env.VQA_EXTRA) as Partial<GenOptions>) : {};
const DIFFS: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];
const SIZES = ['small', 'medium', 'large', 'huge'] as const;

export function floorsOptions(i: number): Partial<GenOptions> {
  const rng = new Rng(3301 + i * 104729);
  const themes = allThemes().map((t) => t.id);
  return {
    theme: rng.chance(0.1) ? 'random' : rng.pick(themes),
    mode: rng.chance(0.25) ? 'coop' : 'campaign',
    setting: rng.chance(0.3) ? 'random' : rng.pick(SETTING_IDS),
    size: SIZES[i % 4],
    complexity: rng.int(1, 5),
    difficulty: rng.pick(DIFFS),
    boss: rng.chance(0.3),
    maze: rng.chance(0.08),
    layout: rng.chance(0.5) ? 'auto' : rng.pick(LAYOUT_IDS),
    route: rng.pick(['straightforward', 'straightforward', 'exploring', 'complex'] as const),
    code: codeFrom(rng.u32()),
    ...EXTRA,
  };
}

it.skipIf(!ON || !N)(
  'VQA floors batch: every storey, floor layer and lift end, there and back',
  () => {
    mkdirSync(DIR, { recursive: true });
    const have = new Set<number>();
    if (existsSync(OUT))
      for (const line of readFileSync(OUT, 'utf8').split('\n'))
        try {
          if (line.trim()) have.add(JSON.parse(line).i);
        } catch {
          /* cut line */
        }
    const t0 = performance.now();
    for (let i = FROM; i < FROM + N; i++) {
      if (have.has(i)) continue;
      if (performance.now() - t0 > BUDGET) break;
      const o = floorsOptions(i);
      const g0 = performance.now();
      let line: Record<string, unknown>;
      try {
        const r = generateMap(o);
        const genMs = Math.round(performance.now() - g0);
        const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
        const tr = r.ok ? traverse(r.level, story, o.difficulty!, o.mode === 'coop') : null;
        line = { i, opts: o, ok: r.ok, genMs, floors: r.level.floors.length, levels: r.summary.levels, tr };
      } catch (err) {
        line = { i, opts: o, crash: String((err as Error)?.stack ?? err).slice(0, 800) };
      }
      appendFileSync(OUT, JSON.stringify(line) + '\n');
    }
  },
  60 * 60 * 1000,
);
