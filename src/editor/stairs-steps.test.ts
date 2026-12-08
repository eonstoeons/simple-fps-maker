/**
 * The 3D staircase overhaul (STAIR) S4: the Stairs tool's "One step at a time" (project/stairSteps.ts), through the
 * real tool input (the map and the 3D view share it). A click puts down a step; a click in front of the top step
 * adds the next one, one higher, to the same staircase; a drag from the top step adds a step a cell. One undo step
 * each; refused with a reason; under Floor 2 they open it where a head needs the room and land on it.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { store } from './store';
import { click, drag, gameAt, hAt, level, loadLevel, makeLevel, walkTo } from './stqa-lib.test';
import { editFloor } from '../project/maps';
import { updateCells } from '../project/ops';
import { findStairs, floorStairs } from '../project/stairs';
import { OPEN, type Level } from '../project/types';

type Ghost = { label?: string; detail?: string; tone?: string; steps?: { x: number; y: number; top: number }[] };
const W = 30;
/** One room on the ground (inside x 2..27, y 2..13); with `two`, Floor 2 (10 up) has the same room. */
const room = (two = false): Level =>
  makeLevel(W, 16, [{ x: 1, y: 1, w: 28, h: 14 }, ...(two ? [{ x: 1, y: 1, w: 28, h: 14, f: 1 }] : [])], { x: 3, y: 3 }, two ? 2 : 1);
const row = (y: number, x0: number, x1: number) => Array.from({ length: x1 - x0 + 1 }, (_, k) => hAt(level().floors[0], x0 + k, y));
const lastGhost = (out: ReturnType<typeof drag>) => out.shown.filter((s) => s.ghost).at(-1)!.ghost as Ghost;
const lastLog = () => store.getState().log.at(-1)?.message ?? '';

describe('STAIR S4: one step at a time', () => {
  beforeEach(() => undefined);
  const start = (l: Level, o: Partial<{ stairsWidth: number; stairsStep: number }> = {}) => {
    loadLevel(l);
    store.setOptions({ stairsMode: 'steps', stairsDirection: 'auto', stairsWidth: 1, stairsStep: 1, ...o });
    store.setTool('stairs');
  };

  it('a click puts down one step; clicks in front of the top step stack the next ones on the same staircase, one undo step each', () => {
    start(room());
    const shown = drag({ x: 8, y: 6 }, { x: 8, y: 6 });
    expect(lastGhost(shown).label).toBe('1 step up (height 0 → 1) · click in front of it for the next');
    expect(row(6, 7, 9)).toEqual([0, 1, 0]);
    const n = store.getState().past.length;
    for (let x = 9; x <= 14; x++) click({ x, y: 6 });
    expect(store.getState().past.length).toBe(n + 6);
    expect(row(6, 7, 15)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 0]);
    const f = level().floors[0];
    expect(new Set([8, 9, 10, 11, 12, 13, 14].map((x) => f.cells[6 * W + x].stairs)).size).toBe(1);
    const run = findStairs(f, { x: 11, y: 6 })!;
    expect(run.cells.length).toBe(7);
    expect(floorStairs(f).runs.length).toBe(1);
    // The player walks up them to the top step.
    const r = walkTo(gameAt(level(), 6.5, 6.5), 14.5, 6.5);
    expect(r.reached && r.z === 7, JSON.stringify(r)).toBe(true);
    store.undo();
    expect(row(6, 13, 15)).toEqual([6, 0, 0]);
  });

  it('the preview of the next step says which step it is, and shows it at its height', () => {
    start(room());
    click({ x: 8, y: 6 });
    click({ x: 9, y: 6 });
    const g = lastGhost(drag({ x: 10, y: 6 }, { x: 10, y: 6 }, { done: false }));
    expect(g.label).toBe('Step 3 of these stairs (height 2 → 3)');
    expect(g.steps!.map((q) => [q.x, q.y, q.top])).toEqual([[10, 6, 3]]);
    expect(row(6, 10, 10)).toEqual([0]);
  });

  it('tall steps rise 2; 2 wide, both lanes go on together; a single step goes on either side across its row', () => {
    start(room(), { stairsStep: 2, stairsWidth: 2 });
    click({ x: 8, y: 6 });
    expect([row(6, 8, 8), row(7, 8, 8)]).toEqual([[2], [2]]);
    click({ x: 9, y: 7 });
    expect([row(6, 8, 10), row(7, 8, 10)]).toEqual([
      [2, 4, 0],
      [2, 4, 0],
    ]);
    expect(findStairs(level().floors[0], { x: 9, y: 6 })!.cells.length).toBe(4);
    // A single cell: the next step may go north.
    start(room());
    click({ x: 8, y: 8 });
    click({ x: 8, y: 7 });
    expect([hAt(level().floors[0], 8, 8), hAt(level().floors[0], 8, 7)]).toEqual([1, 2]);
    expect(findStairs(level().floors[0], { x: 8, y: 7 })!.axis).toBe('y');
  });

  it('a drag from the top step adds a step a cell (one undo step), as the preview showed', () => {
    start(room());
    click({ x: 8, y: 6 });
    click({ x: 9, y: 6 });
    const n = store.getState().past.length;
    const out = drag({ x: 9, y: 6 }, { x: 13, y: 6 });
    const g = lastGhost(out);
    expect(g.label).toBe('Steps 3–6 of these stairs (height 2 → 6)');
    expect(g.detail).toBe('4 cells long, 1 wide · from 10, 6 to 13, 6');
    const preview = out.shown.filter((s) => s.floor).at(-1)!.floor!;
    expect(level().floors[0].cells).toEqual(preview.cells);
    expect(row(6, 8, 14)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(store.getState().past.length).toBe(n + 1);
    expect(floorStairs(level().floors[0]).runs.length).toBe(1);
  });

  it('refused with a reason, nothing built: a wall, a door, another staircase, a lower step; the stairs reaching a raised floor', () => {
    let l = room();
    l = editFloor(l, l.floors[0].id, (f) => updateCells(f, [6 * W + 11], (c) => ({ ...c, kind: 'wall' })));
    start(l);
    click({ x: 9, y: 6 });
    click({ x: 10, y: 6 });
    const before = level();
    click({ x: 11, y: 6 });
    expect(lastLog()).toBe('Nothing was built: a wall is in the way at 11, 6.');
    expect(level()).toBe(before);
    click({ x: 9, y: 6 });
    expect(lastLog()).toBe('This is step 1 of 2: add steps from the top step, or click in front of it.');
    expect(level()).toBe(before);
    // Another staircase in the way of a drag from the top step: refused, red, nothing built.
    start(room());
    click({ x: 6, y: 6 });
    click({ x: 7, y: 6 });
    click({ x: 10, y: 6 });
    const two = level();
    expect(floorStairs(two.floors[0]).runs.length).toBe(2);
    const out = drag({ x: 7, y: 6 }, { x: 12, y: 6 });
    expect(lastGhost(out).tone).toBe('invalid');
    expect(lastGhost(out).label).toBe("Another staircase's step is at 10, 6");
    expect(lastLog()).toBe("Nothing was built: another staircase's step is at 10, 6.");
    expect(level()).toBe(two);
    // A raised floor at 3 ahead: the steps reach it, and stop there.
    let p = room();
    p = editFloor(p, p.floors[0].id, (f) =>
      updateCells(
        f,
        [12, 13, 14].map((x) => 6 * W + x),
        (c) => ({ ...c, floorHeight: 3 }),
      ),
    );
    start(p);
    click({ x: 9, y: 6 });
    drag({ x: 9, y: 6 }, { x: 14, y: 6 });
    expect(row(6, 8, 13)).toEqual([0, 1, 2, 3, 3, 3]);
    click({ x: 12, y: 6 });
    expect(lastLog()).toBe('The floor in front is already at height 3: the stairs reach it.');
  });

  it('under Floor 2: Floor 2 opens over the steps as over dragged stairs, the step level with it lands on it, none goes higher; walked up', () => {
    start(room(true));
    click({ x: 6, y: 6 });
    drag({ x: 6, y: 6 }, { x: 15, y: 6 });
    expect(row(6, 6, 15)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const up = level().floors[1];
    const opened = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15].filter((x) => up.cells[6 * W + x].floor === OPEN);
    // As over stairs dragged up to Floor 2: it opens over every step whose ceiling (a wall's height over it) would pass
    // its floor, steps 3..9; the step at 10 is level with Floor 2's floor, which stays over it.
    expect(opened).toEqual([8, 9, 10, 11, 12, 13, 14]);
    // The steps below it keep their ceilings under Floor 2's floor (no unseen hole upstairs).
    expect([6, 7, 8].map((x) => level().floors[0].cells[6 * W + x].ceilingHeight)).toEqual([9, 10, 11]);
    // The same as the stairs dragged there in one go (Drag a staircase, Auto), apart from the staircase number.
    const stacked = level();
    start(room(true));
    store.setOptions({ stairsMode: 'drag', stairsDirection: 'auto', stairsWidth: 1, stairsStep: 1 });
    drag({ x: 6, y: 6 }, { x: 15, y: 6 }, { tool: 'stairs' });
    const plain = (l: typeof stacked) => l.floors.map((f) => f.cells.map(({ stairs: _s, ...c }) => c));
    expect(plain(level())).toEqual(plain(stacked));
    start(stacked);
    click({ x: 16, y: 6 });
    expect(lastLog()).toBe("Nothing was built: Floor 2's floor is at height 10 over 16, 6: the steps can go up to it, no higher.");
    const g = gameAt(level(), 4.5, 6.5);
    const r = walkTo(g, 18.5, 6.5);
    expect(r.reached && r.z === 10, JSON.stringify(r)).toBe(true);
  });

  it('under Floor 2, click by click: the same stairs as one drag (steps already there open up when the next needs it), walked up and back down', () => {
    start(room(true));
    click({ x: 6, y: 6 });
    drag({ x: 6, y: 6 }, { x: 15, y: 6 });
    const once = level();
    start(room(true));
    for (let x = 6; x <= 15; x++) click({ x, y: 6 });
    expect(level().floors.map((f) => f.cells)).toEqual(once.floors.map((f) => f.cells));
    const g = gameAt(level(), 4.5, 6.5);
    expect(walkTo(g, 18.5, 6.5).z).toBe(10);
    const back = walkTo(g, 4.5, 6.5);
    expect(back.reached && back.z === 0, JSON.stringify(back)).toBe(true);
  });

  it('"Drag a staircase" (the default) is as before: a drag from the top of stairs makes stairs of its own', () => {
    loadLevel(room());
    store.setOptions({ stairsMode: 'drag', stairsDirection: 'up', stairsWidth: 1, stairsStep: 1 });
    expect(store.getState().options.stairsMode).toBe('drag');
    drag({ x: 6, y: 6 }, { x: 9, y: 6 }, { tool: 'stairs' });
    expect(row(6, 6, 9)).toEqual([1, 2, 3, 4]);
  });
});
