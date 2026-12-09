/**
 * STAIRS: staircases stacked on staircases, through the real Stairs tool input (the map and the 3D view share it).
 * A drag pressed on a stair already built starts the new stairs in the next cell, one step above that stair: a
 * staircase of its own (its own number), never covering the stairs it stands on or any other. Three stacked make a
 * switchback the player walks up and down; on stairs up to Floor 2 the next ones are built on Floor 2 up to Floor 3.
 * Deleting one of a stack (Remove stairs, the 3D view's Delete staircase) takes only it. Saved, opened again and
 * exported, the stack is the same and is walked up. A drag pressed on plain floor is as before (stairs-drag.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { store } from './store';
import { commands } from './commands';
import { climbRun, drag, gameAt, geometryProblems, hAt, level, loadLevel, makeLevel, project, walkTo } from './stqa-lib.test';
import { floorStairs, findStairs } from '../project/stairs';
import { changeStairs, stackedOn } from '../project/stairsEdit';
import { normalizeProject, serializeProject } from '../project/normalize';
import { forGame } from '../project/exporting';
import type { Level } from '../project/types';

const W = 30;
type Ghost = { label?: string };
/** One room on the ground (inside x 2..27, y 2..13). */
const room = (): Level => makeLevel(W, 16, [{ x: 1, y: 1, w: 28, h: 14 }], { x: 3, y: 3 });
/** The same room on three floors (10 apart). */
const tower = (): Level =>
  makeLevel(
    W,
    16,
    [
      { x: 1, y: 1, w: 28, h: 14 },
      { x: 1, y: 1, w: 28, h: 14, f: 1 },
      { x: 1, y: 1, w: 28, h: 14, f: 2 },
    ],
    { x: 3, y: 3 },
    3,
  );
const row = (f: number, y: number, x0: number, x1: number) => Array.from({ length: x1 - x0 + 1 }, (_, k) => hAt(level().floors[f], x0 + k, y));
const col = (f: number, x: number, y0: number, y1: number) => Array.from({ length: y1 - y0 + 1 }, (_, k) => hAt(level().floors[f], x, y0 + k));
const lastLabel = (out: ReturnType<typeof drag>) => (out.shown.filter((s) => s.ghost).at(-1)!.ghost as Ghost).label ?? '';
const lastLog = () => store.getState().log.at(-1)?.message ?? '';
const cellsJson = (f = 0) => JSON.stringify(level().floors[f].cells);
const start = (l: Level, o: Partial<{ stairsStep: number; stairsWidth: number; stairsDirection: 'auto' | 'up' | 'down' | 'next-floor' }> = {}) => {
  loadLevel(l);
  store.setOptions({ stairsMode: 'drag', stairsDirection: 'auto', stairsWidth: 1, stairsStep: 1, ...o });
  store.setTool('stairs');
};
/** Three flights, each stacked on the top of the one before: east 0 → 6, south 6 → 12, west 12 → 18. */
function switchback(): void {
  start(room());
  drag({ x: 5, y: 6 }, { x: 10, y: 6 });
  drag({ x: 10, y: 6 }, { x: 10, y: 12 });
  drag({ x: 10, y: 12 }, { x: 4, y: 12 });
}

describe('STAIRS: stacked staircases', () => {
  it('three flights stacked one on another: each its own staircase, a step above the stair it stands on, the ones below untouched; one undo step each', () => {
    start(room());
    drag({ x: 5, y: 6 }, { x: 10, y: 6 });
    expect(row(0, 6, 4, 11)).toEqual([0, 1, 2, 3, 4, 5, 6, 0]);
    const first = cellsJson();
    const n = store.getState().past.length;
    const two = drag({ x: 10, y: 6 }, { x: 10, y: 12 });
    expect(lastLabel(two)).toBe('6 steps up (height 6 → 12) · stacked on the stairs at 10, 6');
    expect(col(0, 10, 6, 13)).toEqual([6, 7, 8, 9, 10, 11, 12, 0]);
    // The first flight is exactly as it was (only the cells of the new one changed).
    const f = level().floors[0];
    const changed = f.cells.flatMap((c, i) => (JSON.stringify(c) !== JSON.stringify(JSON.parse(first)[i]) ? [i] : []));
    expect(changed.map((i) => `${i % W},${Math.floor(i / W)}`)).toEqual(['10,7', '10,8', '10,9', '10,10', '10,11', '10,12']);
    const three = drag({ x: 10, y: 12 }, { x: 4, y: 12 });
    expect(lastLabel(three)).toBe('6 steps up (height 12 → 18) · stacked on the stairs at 10, 12');
    expect(row(0, 12, 3, 11)).toEqual([0, 18, 17, 16, 15, 14, 13, 12, 0]);
    expect(store.getState().past.length).toBe(n + 2);
    const { runs } = floorStairs(level().floors[0]);
    expect(runs.length).toBe(3);
    expect(new Set(runs.map((r) => level().floors[0].cells[r.rows[0][0]].stairs)).size).toBe(3);
    for (const r of runs) {
      expect(geometryProblems(level(), 0, r)).toEqual([]);
      expect(climbRun(level(), 0, r).flatMap((c) => c.problems)).toEqual([]);
    }
    // The player walks up all three and back down, without stopping.
    const g = gameAt(level(), 4.5, 6.5);
    const path: [number, number, number][] = [
      [10.5, 6.5, 6],
      [10.5, 12.5, 12],
      [4.5, 12.5, 18],
      [10.5, 12.5, 12],
      [10.5, 6.5, 6],
      [4.5, 6.5, 0],
    ];
    for (const [x, y, z] of path) {
      const r = walkTo(g, x, y);
      expect(r.reached && Math.abs(r.z - z) < 0.05, `to ${x}, ${y}: ${JSON.stringify(r)}`).toBe(true);
    }
  });

  it('stacked straight on and from a middle step; refused, with nothing built, where they would cover stairs or have no direction', () => {
    start(room());
    drag({ x: 5, y: 6 }, { x: 10, y: 6 });
    const on = drag({ x: 10, y: 6 }, { x: 15, y: 6 });
    expect(lastLabel(on)).toBe('5 steps up (height 6 → 11) · stacked on the stairs at 10, 6');
    expect(row(0, 6, 4, 16)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0]);
    expect(floorStairs(level().floors[0]).runs.length).toBe(2);
    expect(climbRun(level(), 0, findStairs(level().floors[0], { x: 13, y: 6 })!).flatMap((c) => c.problems)).toEqual([]);
    store.undo();
    // From the middle step (height 4), north: a branch climbing from it.
    drag({ x: 8, y: 6 }, { x: 8, y: 2 });
    expect(col(0, 8, 2, 6)).toEqual([8, 7, 6, 5, 4]);
    expect(row(0, 6, 4, 11)).toEqual([0, 1, 2, 3, 4, 5, 6, 0]);
    store.undo();
    const before = cellsJson();
    // Back down along the stairs: they would cover them.
    const back = drag({ x: 8, y: 6 }, { x: 6, y: 6 });
    expect(back.changed).toBe(false);
    expect(lastLabel(back)).toBe('They would cover the stairs at 7, 6: drag away from those stairs');
    expect(lastLog()).toBe('Nothing was built: they would cover the stairs at 7, 6: drag away from those stairs.');
    // A click on a stair: no way to go, nothing built (before, it sank that stair to one step).
    const click = drag({ x: 8, y: 6 }, { x: 8, y: 6 });
    expect(click.changed).toBe(false);
    expect(cellsJson()).toBe(before);
    // A drag pressed on plain floor beside the stairs is a drag as before (not stacked).
    expect(lastLabel(drag({ x: 12, y: 9 }, { x: 16, y: 9 }, { done: false }))).toBe('5 steps up (height 0 → 5)');
    // Direction Down from the top stair: down to the floor round them, a step a cell.
    store.setOptions({ stairsDirection: 'down' });
    const down = drag({ x: 10, y: 6 }, { x: 10, y: 12 });
    expect(lastLabel(down)).toBe('6 steps down (height 6 → 0) · stacked on the stairs at 10, 6');
    expect(col(0, 10, 6, 13)).toEqual([6, 5, 4, 3, 2, 1, 0, 0]);
    expect(row(0, 6, 4, 11)).toEqual([0, 1, 2, 3, 4, 5, 6, 0]);
  });

  it('on stairs up to Floor 2, the next stairs are built on Floor 2 up to Floor 3 (pressed on the top stair or on the floor it comes up onto); walked from the ground to Floor 3', () => {
    start(tower(), { stairsStep: 2 });
    drag({ x: 4, y: 6 }, { x: 12, y: 6 });
    expect(row(0, 6, 7, 13)).toEqual([0, 2, 4, 6, 8, 10, 0]);
    const ground = cellsJson(0);
    const up = drag({ x: 12, y: 6 }, { x: 12, y: 12 });
    expect(lastLabel(up)).toBe('5 steps up to Floor 3 (height 0 → 10) · opens Floor 3 above them: 1 × 3 · stacked on the stairs at 12, 6 (on Floor 2)');
    // Built on Floor 2 from the cell past the top stair; the floor the stairs come up onto stays.
    expect(col(1, 12, 6, 12)).toEqual([0, 0, 2, 4, 6, 8, 10]);
    expect(cellsJson(0)).toBe(ground);
    expect(col(2, 12, 9, 12).filter((h) => h === 'open').length).toBe(3);
    const built = JSON.stringify(level().floors.map((f) => f.cells));
    const g = gameAt(level(), 3.5, 6.5, 0);
    for (const [x, y, z] of [
      [12.5, 6.5, 10],
      [12.5, 12.5, 20],
    ]) {
      const r = walkTo(g, x, y);
      expect(r.reached && Math.abs(r.z - z) < 0.05, `to ${x}, ${y}: ${JSON.stringify(r)}`).toBe(true);
    }
    // The same drag with Floor 2 being edited, pressed on its floor over the top stair: the same stairs.
    store.undo();
    store.switchFloor(level().floors[1].id);
    drag({ x: 12, y: 6 }, { x: 12, y: 12 });
    expect(JSON.stringify(level().floors.map((f) => f.cells))).toBe(built);
  });

  it('deleting the middle one of three takes only it: the stairs below and above stay exactly as they were, it says the upper ones have no way on now; one undo puts it back', () => {
    switchback();
    // A staircase elsewhere in the room, not part of the stack.
    drag({ x: 16, y: 9 }, { x: 21, y: 9 });
    const before = cellsJson();
    const middle = findStairs(level().floors[0], { x: 10, y: 9 })!;
    expect(commands.removeStairs({ x: 10, y: 9 })).toBe(true);
    const was = JSON.parse(before) as unknown[];
    const now = level().floors[0].cells;
    const changed = now.flatMap((c, i) => (JSON.stringify(c) !== JSON.stringify(was[i]) ? [i] : []));
    expect(changed.sort((a, b) => a - b)).toEqual([...middle.cells].sort((a, b) => a - b));
    // Its cells are the room's floor again, with no staircase number.
    for (const i of middle.cells) expect([now[i].floorHeight, now[i].stairs]).toEqual([0, undefined]);
    expect(col(0, 10, 6, 13)).toEqual([6, 0, 0, 0, 0, 0, 0, 0]);
    expect(row(0, 12, 3, 10)).toEqual([0, 18, 17, 16, 15, 14, 13, 0]);
    expect(floorStairs(level().floors[0]).runs.length).toBe(3);
    expect(lastLog()).toBe('The stairs stacked on them stay, now with no way onto them at 9, 12: build stairs up to them again, or Undo.');
    store.undo();
    expect(cellsJson()).toBe(before);
    // The bottom one: the two stacked on it stay.
    expect(commands.removeStairs({ x: 7, y: 6 })).toBe(true);
    expect(col(0, 10, 6, 13)).toEqual([0, 7, 8, 9, 10, 11, 12, 0]);
    expect(row(0, 12, 3, 10)).toEqual([0, 18, 17, 16, 15, 14, 13, 12]);
    expect(row(0, 6, 4, 10)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('turning a stacked flight is refused with how to do it; the bottom one still turns', () => {
    start(room());
    drag({ x: 5, y: 6 }, { x: 10, y: 6 });
    drag({ x: 10, y: 6 }, { x: 10, y: 12 });
    const f = level().floors[0];
    const second = findStairs(f, { x: 10, y: 9 })!;
    expect(stackedOn(f, second)).toEqual({ x: 10, y: 6 });
    const t = changeStairs(level(), 0, second, { turn: 1 }, 'wall_concrete');
    expect(t.ok).toBe(false);
    expect(t.ok ? '' : t.why).toBe(
      'These stairs are stacked on the stairs at 10, 6: to turn, move or resize them, delete them and drag them again from a stair.',
    );
    const bottom = findStairs(f, { x: 7, y: 6 })!;
    expect(stackedOn(f, bottom)).toBeNull();
    const turned = changeStairs(level(), 0, bottom, { turn: 1 }, 'wall_concrete');
    expect(turned.ok, turned.ok ? '' : turned.why).toBe(true);
    // Turn around (the map's menu, Properties): refused too, with the same advice; nothing changes.
    const before = cellsJson();
    expect(commands.turnStairs({ x: 10, y: 9 })).toBe(false);
    expect(lastLog()).toBe('The stairs did not turn: they are stacked on the stairs at 10, 6. Delete them and drag them again from a stair.');
    expect(cellsJson()).toBe(before);
  });

  it('saved and opened again, and in the exported game: the same stacked stairs, walked up to the top', () => {
    switchback();
    const p = project();
    const reopened = normalizeProject(JSON.parse(serializeProject(p))).project;
    const exported = normalizeProject(JSON.parse(serializeProject(forGame(p)))).project;
    for (const q of [reopened, exported]) {
      const l = q.levels.find((x) => x.id === level().id)!;
      expect(JSON.stringify(l.floors[0].cells)).toBe(cellsJson());
      expect(floorStairs(l.floors[0]).runs.length).toBe(3);
      const g = gameAt(l, 4.5, 6.5);
      for (const [x, y] of [
        [10.5, 6.5],
        [10.5, 12.5],
        [4.5, 12.5],
      ])
        walkTo(g, x, y);
      expect(g.player.z).toBe(18);
    }
  });
});
