/**
 * STQA stress: seeded, resumable batches of stairs built with the real tool input (map and 3D share it), each
 * checked for geometry, preview = result, undo/redo, climbing with the real game, select + delete, save/load and
 * the exported package. Results go one line per case to .agents/stqa/stress-<kind>.jsonl; cases already there are
 * skipped, so a batch is resumed by running it again. Only runs when STQA_STRESS is set:
 *   STQA_STRESS=drag STQA_FROM=0 STQA_TO=50 STQA_BUDGET=480 npx vitest run src/editor/stqa-stress.test.ts
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { store } from './store';
import { commands } from './commands';
import { buildPackage, readPackage } from '../project/package';
import { forGame } from '../project/exporting';
import { parseProjectJson, serializeProject } from '../project/normalize';
import { editFloor } from '../project/maps';
import { updateCells } from '../project/ops';
import { buildSpace, standHeight } from '../project/space';
import { floorStairs } from '../project/stairs';
import { putStepBack, stepOf, stepProblems } from '../project/stairSteps';
import { MAX_STEP_UP, type CellPos, type Level } from '../project/types';
import { allStairs, climbRun, click, drag, gameAt, geometryProblems, hAt, level, loadLevel, makeLevel, project, rng, surfaces, theStairs, walkTo } from './stqa-lib.test';

const KIND = process.env.STQA_STRESS ?? '';
const FROM = Number(process.env.STQA_FROM ?? 0);
const TO = Number(process.env.STQA_TO ?? 20);
const BUDGET = Number(process.env.STQA_BUDGET ?? 480) * 1000;
const OUT = `.agents/stqa/stress-${KIND}.jsonl`;
const W = 36;
const H = 20;

interface Case {
  i: number;
  layout: 'flat' | 'raised' | 'twofloor' | 'sunk';
  side: 'e' | 'w' | 'n' | 's';
  high: number;
  width: number;
  step: number;
  dir: 'auto' | 'up' | 'down';
  a: CellPos;
  b: CellPos;
}

/** The i-th case: a layout and a drag, from its own seed. */
export function dragCase(i: number): Case {
  const r = rng(i * 7919 + 13);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const layout = pick(['flat', 'raised', 'raised', 'twofloor', 'sunk'] as const);
  const side = pick(['e', 'w', 'n', 's'] as const);
  const high = 1 + Math.floor(r() * 12);
  const width = 1 + Math.floor(r() * 4);
  const step = 1 + Math.floor(r() * 2);
  const dir = r() < 0.7 ? 'auto' : pick(['up', 'down'] as const);
  // A drag inside the room (interior x 2..33, y 2..17), mostly towards the raised (or sunk) side.
  const len = 1 + Math.floor(r() * 15);
  const toward = layout !== 'flat' && r() < 0.7 ? side : pick(['e', 'w', 'n', 's'] as const);
  const ux = toward === 'e' ? 1 : toward === 'w' ? -1 : 0;
  const uy = toward === 's' ? 1 : toward === 'n' ? -1 : 0;
  const clampX = (x: number) => Math.max(2, Math.min(33, x));
  const clampY = (y: number) => Math.max(2, Math.min(17, y));
  // End near the far wall on that side for the raised/sunk layouts (into or just before the other height).
  const endAlong = ux > 0 ? 28 + Math.floor(r() * 6) : ux < 0 ? 7 - Math.floor(r() * 6) : uy > 0 ? 13 + Math.floor(r() * 5) : 6 - Math.floor(r() * 5);
  const cross = ux ? clampY(3 + Math.floor(r() * 14)) : clampX(3 + Math.floor(r() * 30));
  let b: CellPos = ux ? { x: clampX(endAlong), y: cross } : { x: cross, y: clampY(endAlong) };
  if (layout === 'flat' || toward !== side) b = ux ? { x: clampX(4 + Math.floor(r() * 28)), y: cross } : { x: cross, y: clampY(4 + Math.floor(r() * 12)) };
  const a = { x: clampX(b.x - ux * len), y: clampY(b.y - uy * len) };
  // A slightly crooked drag now and then (the hand is not exact).
  if (r() < 0.25) b = ux ? { x: b.x, y: clampY(b.y + (r() < 0.5 ? -1 : 1)) } : { x: clampX(b.x + (r() < 0.5 ? -1 : 1)), y: b.y };
  return { i, layout, side, high, width, step, dir, a, b };
}

/** The level of a case: one big room; part of it raised or sunk on one side, or a second floor over all of it. */
export function caseLevel(c: Case): Level {
  if (c.layout === 'twofloor')
    return makeLevel(
      W,
      H,
      [
        { x: 1, y: 1, w: W - 2, h: H - 2 },
        { x: 1, y: 1, w: W - 2, h: H - 2, f: 1 },
      ],
      { x: 2, y: 2 },
      2,
    );
  let l = makeLevel(W, H, [{ x: 1, y: 1, w: W - 2, h: H - 2, ch: 24 }], { x: 2, y: 2 });
  if (c.layout === 'flat') return l;
  const h = c.layout === 'raised' ? c.high : -c.high;
  const cells: number[] = [];
  for (let y = 2; y <= 17; y++)
    for (let x = 2; x <= 33; x++) {
      const inside = c.side === 'e' ? x >= 28 : c.side === 'w' ? x <= 7 : c.side === 's' ? y >= 14 : y <= 5;
      if (inside) cells.push(y * W + x);
    }
  l = editFloor(l, l.floors[0].id, (f) => updateCells(f, cells, (x) => ({ ...x, floorHeight: h })));
  return l;
}

const done = new Set<number>();
if (KIND && existsSync(OUT))
  for (const line of readFileSync(OUT, 'utf8').split('\n'))
    if (line.trim()) {
      try {
        done.add((JSON.parse(line) as { i: number }).i);
      } catch {
        /* a half-written line from a killed run: that case runs again */
      }
    }

interface Result {
  i: number;
  c: unknown;
  built: boolean;
  label: string;
  staircases: number;
  counts: { geometry: number; climbs: number; select: number; del: number; save: number; exp: number; undo: number; ops: number; steps: number };
  problems: string[];
}

async function runCase(c: Case): Promise<Result> {
  const res: Result = { i: c.i, c, built: false, label: '', staircases: 0, counts: blank(), problems: [] };
  const P = res.problems;
  loadLevel(caseLevel(c));
  store.setOptions({ stairsDirection: c.dir, stairsWidth: c.width, stairsStep: c.step });
  const before = level();
  const out = drag(c.a, c.b, { tool: 'stairs' });
  // The preview last shown before letting go (letting go clears it: the last call shows nothing).
  const lastGhost = (out.shown.filter((s) => s.ghost).at(-1)?.ghost ?? null) as { label?: string; tone?: string } | null;
  res.label = lastGhost?.label ?? '';
  const preview = out.shown.filter((s) => s.floor).at(-1)?.floor ?? null;
  const fEdit = level().floors.findIndex((f) => f.id === store.getState().floorId);
  if (!out.changed) {
    if (lastGhost?.tone !== 'invalid') {
      const said = store.getState().log.at(-1)?.message ?? '';
      if (!said) P.push(`nothing built and no reason shown (preview "${res.label}")`);
    }
    return res;
  }
  res.built = true;
  const after = level();
  if (lastGhost?.tone === 'invalid') P.push(`built although the preview said it was invalid ("${res.label}")`);
  // The preview is what gets built (on the floor being edited).
  if (preview && JSON.stringify(preview.cells) !== JSON.stringify(after.floors[fEdit].cells)) {
    const diffs = preview.cells.flatMap((x, k) => (JSON.stringify(x) !== JSON.stringify(after.floors[fEdit].cells[k]) ? [`${k % W},${Math.floor(k / W)}`] : []));
    P.push(`preview differs from what was built at ${diffs.slice(0, 6).join(' ')}${diffs.length > 6 ? ` (+${diffs.length - 6})` : ''}`);
  }
  // One undo step, exactly back; redo exactly again.
  if (store.getState().past.length !== 1) P.push(`${store.getState().past.length} undo steps for one drag`);
  store.undo();
  if (JSON.stringify(level().floors) !== JSON.stringify(before.floors)) P.push('undo did not put the map back exactly');
  store.redo();
  if (JSON.stringify(level().floors) !== JSON.stringify(after.floors)) P.push('redo did not build the same stairs again');
  res.counts.undo++;
  await inspect(res, before, after, fEdit, c.i);
  return res;
}

const blank = (): Result['counts'] => ({ geometry: 0, climbs: 0, select: 0, del: 0, save: 0, exp: 0, undo: 0, ops: 0, steps: 0 });

/**
 * Checks of a map with new stairs (`after`, from `before`): every staircase's geometry on the game's space, climbed with
 * the real game where there is floor before its bottom, one click selects it, Delete takes it all (no stair numbers, no
 * heights or openings left), undo brings it back exactly; saved and reopened (even seeds) or exported (odd).
 */
async function inspect(res: Result, before: Level, after: Level, fEdit: number, seed: number): Promise<void> {
  const P = res.problems;
  const stairs = allStairs(after);
  res.staircases = stairs.length;
  if (!stairs.length) P.push('the map changed but no staircase is found on it');
  for (const { f, run } of stairs) {
    res.counts.geometry++;
    for (const g of geometryProblems(after, f, run)) P.push(`geometry: ${g}`);
    // Climb it when there is floor to start from before the bottom stair, within a step of it.
    const fl = after.floors[f];
    const b0 = run.rows[0][0];
    const ux = run.axis === 'x' ? run.climb : 0;
    const uy = run.axis === 'y' ? run.climb : 0;
    const fx = (b0 % fl.width) - ux;
    const fy = Math.floor(b0 / fl.width) - uy;
    const space = buildSpace(after);
    const zb = standHeight(space, f, (b0 % fl.width) + 0.5, Math.floor(b0 / fl.width) + 0.5);
    const start = surfaces(after, fx, fy).filter((h) => h <= zb && zb - h <= MAX_STEP_UP);
    const startCell = fl.cells[fy * fl.width + fx];
    if (!start.length || !startCell || startCell.kind !== 'floor') continue;
    for (const cl of climbRun(after, f, run, { lanes: 'ends', run: seed % 3 === 0 })) {
      res.counts.climbs++;
      P.push(...cl.problems);
    }
  }
  // Select with one click on a stair of the first staircase, then Delete: nothing of it is left; undo exactly back.
  const first = stairs.find((s) => s.f === fEdit) ?? null;
  if (first) {
    const fl = after.floors[first.f];
    const pickI = first.run.cells[Math.floor((seed * 31) % first.run.cells.length)];
    store.setSelection({ cells: [] });
    click({ x: pickI % fl.width, y: Math.floor(pickI / fl.width) }, 'select');
    res.counts.select++;
    const sel = [...store.getState().selection.cells].sort((x, y) => x - y);
    if (JSON.stringify(sel) !== JSON.stringify([...first.run.cells].sort((x, y) => x - y)))
      P.push(`a click on stair ${pickI % fl.width},${Math.floor(pickI / fl.width)} selected ${sel.length} cells, the staircase has ${first.run.cells.length}`);
    store.setSelection({ cells: first.run.cells });
    const n = store.getState().past.length;
    if (commands.eraseSelection()) {
      res.counts.del++;
      if (store.getState().past.length !== n + 1) P.push(`Delete took ${store.getState().past.length - n} undo steps`);
      const gone = level();
      const left = floorStairs(gone.floors[first.f]).runs.length;
      const was = floorStairs(before.floors[first.f]).runs.length;
      if (left !== was) P.push(`after Delete ${left} staircases are on the floor (${was} before building)`);
      const orphans = gone.floors[first.f].cells.filter((x, k) => x.stairs && !before.floors[first.f].cells[k].stairs).length;
      if (orphans) P.push(`after Delete ${orphans} cells still carry the stair number`);
      // Where there was floor before the stairs: the same floor height again, and no opening left upstairs.
      before.floors.forEach((fb, f) => {
        const bad: string[] = [];
        fb.cells.forEach((x, k) => {
          const y = gone.floors[f].cells[k];
          if (x.kind !== 'floor') return;
          const was2 = `${x.floor === 'open' ? 'open' : 'solid'}:${x.floorHeight}`;
          const now = `${y.kind === 'floor' && y.floor === 'open' ? 'open' : y.kind === 'floor' ? 'solid' : y.kind}:${y.floorHeight}`;
          if (was2 !== now) bad.push(`${k % fb.width},${Math.floor(k / fb.width)} ${was2}->${now}`);
        });
        if (bad.length) P.push(`after Delete floor ${f} differs from before the stairs at ${bad.slice(0, 4).join(' ')}${bad.length > 4 ? ` (+${bad.length - 4})` : ''}`);
      });
      store.undo();
      if (JSON.stringify(level().floors) !== JSON.stringify(after.floors)) P.push('undo after Delete did not bring the stairs back exactly');
    } else P.push('Delete on the selected staircase changed nothing');
  }
  // Save and open again; and the exported game's package (every other case).
  if (seed % 2 === 0) {
    res.counts.save++;
    const back = parseProjectJson(serializeProject(project())).project.levels[0];
    if (JSON.stringify(back.floors.map((f) => f.cells)) !== JSON.stringify(level().floors.map((f) => f.cells))) P.push('saved and reopened: cells differ');
    if (allStairs(back).length !== stairs.length) P.push('saved and reopened: a different number of staircases');
  } else {
    res.counts.exp++;
    const back = (await readPackage(await buildPackage(forGame(project())))).project.levels[0];
    if (JSON.stringify(back.floors.map((f) => f.cells)) !== JSON.stringify(level().floors.map((f) => f.cells))) P.push('exported package: cells differ');
  }
}

describe.skipIf(KIND !== 'drag')('STQA stress: drag-built stairs', () => {
  test(`cases ${FROM}..${TO - 1}`, { timeout: BUDGET + 60_000 }, async () => {
    mkdirSync('.agents/stqa', { recursive: true });
    const t0 = Date.now();
    let ran = 0;
    for (let i = FROM; i < TO; i++) {
      if (done.has(i)) continue;
      if (Date.now() - t0 > BUDGET) break;
      let res: Result;
      try {
        res = await runCase(dragCase(i));
      } catch (e) {
        res = { i, c: dragCase(i), built: false, label: '', staircases: 0, counts: blank(), problems: [`CRASH: ${String(e).slice(0, 300)}`] };
      }
      appendFileSync(OUT, `${JSON.stringify(res)}\n`);
      ran++;
    }
    console.log(`STQA stress drag: ran ${ran} new cases in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    expect(ran + done.size).toBeGreaterThanOrEqual(0);
  });
});

interface StepCase {
  i: number;
  layout: 'flat' | 'twofloor';
  d: CellPos;
  width: number;
  step: number;
  n: number;
  a: CellPos;
  extend: number | null;
  op: 'raise' | 'lower' | 'delete';
  times: number;
  pick: number;
}

/** The i-th "One step at a time" case: a staircase stacked step by step (a short drag for the first two, then a click per step, now and then a drag from the top step for the rest), then one step picked and raised, lowered or deleted. */
export function stepCase(i: number): StepCase {
  const r = rng(i * 104729 + 7);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const layout = r() < 0.7 ? 'flat' : 'twofloor';
  const d = pick([
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 },
  ] as const);
  const width = 1 + Math.floor(r() * 4);
  const step = r() < 0.75 ? 1 : 2;
  const n = 2 + Math.floor(r() * 13);
  // Interior x 2..33, y 2..17. The cell behind the first step is floor; mostly room for all n steps, now and then on into the wall.
  const into = r() < 0.15;
  const span = into ? 0 : n - 1;
  // Forward: a from 3 (2 behind it) to hi - span; backward: a from hi - 1 (hi behind it) down to 2 + span.
  const along = (fwd: number, hi: number) => (fwd > 0 ? 3 + Math.floor(r() * Math.max(1, hi - span - 2)) : hi - 1 - Math.floor(r() * Math.max(1, hi - 2 - span)));
  const a = d.x ? { x: along(d.x, 33), y: 4 + Math.floor(r() * 12) } : { x: 4 + Math.floor(r() * 28), y: along(d.y, 17) };
  const extend = r() < 0.3 && n > 3 ? 2 + Math.floor(r() * (n - 2)) : null;
  const op = pick(['raise', 'raise', 'lower', 'delete', 'delete'] as const);
  return { i, layout, d, width, step, n, a, extend, op, times: 1 + Math.floor(r() * 3), pick: Math.floor(r() * n) };
}

async function runStepCase(c: StepCase): Promise<Result> {
  const res: Result = { i: c.i, c, built: false, label: '', staircases: 0, counts: blank(), problems: [] };
  const P = res.problems;
  loadLevel(caseLevel({ layout: c.layout } as Case));
  store.setOptions({ stairsMode: 'steps', stairsDirection: 'auto', stairsWidth: c.width, stairsStep: c.step } as never);
  store.setTool('stairs');
  const before = level();
  const at = (k: number): CellPos => ({ x: c.a.x + c.d.x * k, y: c.a.y + c.d.y * k });
  const h = (k: number) => Number(hAt(level().floors[0], at(k).x, at(k).y));
  let placed = 0;
  let actions = 0;
  // One action (a click or a drag) that should put down steps placed..upTo: one undo step, each a rise of `step`; or nothing, with a reason.
  const act = (what: string, fn: () => unknown, upTo: number): boolean => {
    const n0 = store.getState().past.length;
    const said0 = store.getState().log.at(-1);
    fn();
    const n1 = store.getState().past.length;
    const said = store.getState().log.at(-1);
    if (n1 === n0) {
      if (said === said0) P.push(`${what}: nothing built and nothing said`);
      else res.label = said?.message ?? '';
      return false;
    }
    actions++;
    if (n1 !== n0 + 1) P.push(`${what}: ${n1 - n0} undo steps`);
    for (let k = placed; k <= upTo; k++) {
      const rise = h(k) - (k === 0 ? 0 : h(k - 1));
      if (rise !== c.step) P.push(`${what}: step ${k + 1} at ${at(k).x},${at(k).y} rises ${rise}, not ${c.step}`);
    }
    res.counts.steps += upTo + 1 - placed;
    placed = upTo + 1;
    return true;
  };
  if (act('first two steps (a short drag)', () => drag(at(0), at(1)), 1))
    for (let k = 2; k < c.n; k++) {
      if (c.extend === k) {
        act(`a drag from the top step to step ${c.n}`, () => drag(at(k - 1), at(c.n - 1)), c.n - 1);
        break;
      }
      if (!act(`a click for step ${k + 1}`, () => click(at(k)), k)) break;
    }
  if (!placed) return res;
  res.built = true;
  const after = level();
  // Undo takes it all back, an action at a time; redo puts it all back.
  for (let k = 0; k < actions; k++) store.undo();
  if (JSON.stringify(level().floors) !== JSON.stringify(before.floors)) P.push(`${actions} undos did not put the map back exactly`);
  for (let k = 0; k < actions; k++) store.redo();
  if (JSON.stringify(level().floors) !== JSON.stringify(after.floors)) P.push(`${actions} redos did not build the same steps again`);
  res.counts.undo++;
  if (stepProblems(after).length) P.push(`the map check warns about freshly stacked steps: ${JSON.stringify(stepProblems(after)).slice(0, 200)}`);
  if (allStairs(after).filter((s) => s.f === 0).length !== 1) P.push(`${allStairs(after).filter((s) => s.f === 0).length} staircases on the floor after stacking one`);
  await inspect(res, before, after, 0, c.i);
  // One step picked (two clicks), then raised, lowered or deleted: one undo step each, or refused with a reason; a step
  // a player can no longer climb is reported by the map check; Fix it puts a deleted step back; undo exact.
  const run = theStairs(after, 0, c.a);
  if (!run) {
    P.push('no staircase found at the first step');
    return res;
  }
  const p = at(Math.min(c.pick, placed - 1));
  const fl = after.floors[0];
  store.setSelection({ cells: [] });
  click(p, 'select');
  click(p, 'select');
  const want = stepOf(fl, run, p.y * fl.width + p.x)?.row ?? [];
  const sel = [...store.getState().selection.cells].sort((x, y) => x - y);
  if (JSON.stringify(sel) !== JSON.stringify([...want].sort((x, y) => x - y))) {
    P.push(`two clicks on step ${p.x},${p.y} selected ${sel.length} cells, that step has ${want.length}`);
    return res;
  }
  res.counts.ops++;
  const n0 = store.getState().past.length;
  let did = 0;
  for (let t = 0; t < (c.op === 'delete' ? 1 : c.times); t++) {
    const said0 = store.getState().log.at(-1);
    const ok = c.op === 'delete' ? commands.deleteStep() : commands.moveStep(c.op === 'raise' ? 1 : -1);
    if (!ok) {
      if (store.getState().log.at(-1) === said0) P.push(`${c.op} step refused and nothing said`);
      break;
    }
    did++;
  }
  if (store.getState().past.length !== n0 + did) P.push(`${did} ${c.op}s took ${store.getState().past.length - n0} undo steps`);
  const changed = level();
  const warned = stepProblems(changed);
  // Walked with the real game from the floor behind the first step to the top step, along the first step's lane.
  const top = at(placed - 1);
  const zTop = Number(hAt(changed.floors[0], top.x, top.y));
  const g = gameAt(changed, at(-1).x + 0.5, at(-1).y + 0.5, 0);
  const w = walkTo(g, top.x + 0.5, top.y + 0.5);
  res.counts.climbs++;
  const up = w.reached && w.z === zTop;
  if (!up && !warned.length) P.push(`after ${did} ${c.op}(s) of step ${p.x},${p.y} the stairs cannot be walked up (${JSON.stringify({ reached: w.reached, z: w.z, zTop, x: +w.x.toFixed(2), y: +w.y.toFixed(2) })}) and the map check says nothing`);
  if (up && warned.length) P.push(`NOTE the map check warns (${warned.length}) after ${did} ${c.op}(s) of step ${p.x},${p.y}, but the stairs were walked up`);
  if (c.op === 'delete' && did && warned.length) {
    const fixed = putStepBack(changed, warned[0]);
    const hs = (l: Level) => l.floors[0].cells.map((x) => x.floorHeight).join();
    if (hs(fixed) !== hs(after)) P.push('Fix it did not put the deleted step back at its height');
  }
  for (let k = 0; k < did; k++) store.undo();
  if (JSON.stringify(level().floors) !== JSON.stringify(after.floors)) P.push(`undo after ${c.op} did not put the steps back exactly`);
  return res;
}

describe.skipIf(KIND !== 'steps')('STQA stress: stairs one step at a time', () => {
  test(`cases ${FROM}..${TO - 1}`, { timeout: BUDGET + 60_000 }, async () => {
    mkdirSync('.agents/stqa', { recursive: true });
    const t0 = Date.now();
    let ran = 0;
    for (let i = FROM; i < TO; i++) {
      if (done.has(i)) continue;
      if (Date.now() - t0 > BUDGET) break;
      let res: Result;
      try {
        res = await runStepCase(stepCase(i));
      } catch (e) {
        res = { i, c: stepCase(i), built: false, label: '', staircases: 0, counts: blank(), problems: [`CRASH: ${String(e).slice(0, 300)}`] };
      }
      appendFileSync(OUT, `${JSON.stringify(res)}\n`);
      ran++;
    }
    console.log(`STQA stress steps: ran ${ran} new cases in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    expect(ran + done.size).toBeGreaterThanOrEqual(0);
  });
});

describe('STQA stress: the case maker', () => {
  test('cases are the same for the same seed and stay inside the room', () => {
    for (let i = 0; i < 200; i++) {
      const c = dragCase(i);
      expect(dragCase(i)).toEqual(c);
      for (const p of [c.a, c.b]) {
        expect(p.x).toBeGreaterThanOrEqual(2);
        expect(p.x).toBeLessThanOrEqual(33);
        expect(p.y).toBeGreaterThanOrEqual(2);
        expect(p.y).toBeLessThanOrEqual(17);
      }
    }
  });
  test('step cases are the same for the same seed; the first step and the cell behind it are inside the room', () => {
    for (let i = 0; i < 300; i++) {
      const c = stepCase(i);
      expect(stepCase(i)).toEqual(c);
      for (const p of [c.a, { x: c.a.x - c.d.x, y: c.a.y - c.d.y }]) {
        expect(p.x).toBeGreaterThanOrEqual(2);
        expect(p.x).toBeLessThanOrEqual(33);
        expect(p.y).toBeGreaterThanOrEqual(2);
        expect(p.y).toBeLessThanOrEqual(17);
      }
    }
  });
});
