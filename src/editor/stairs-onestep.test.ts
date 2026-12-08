/**
 * The 3D staircase overhaul (STAIR) S3: a staircase of one stair. A numbered stair cell (or a row of them, up to 4
 * wide) standing 1 or 2 above the floor round it is stairs: Select takes it whole, the Eraser flattens it back to
 * the floor (it no longer removes the floor under it), and old projects that have one open byte for byte as saved.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { store } from './store';
import { commands } from './commands';
import { click, hAt, level, loadLevel, makeLevel } from './stqa-lib.test';
import { createProject } from '../project/defaults';
import { editFloor } from '../project/maps';
import { updateCells } from '../project/ops';
import { parseProjectJson, serializeProject } from '../project/normalize';
import { buildSpace } from '../project/space';
import { deadEndStairs, findStairs, floorStairs } from '../project/stairs';
import type { Level } from '../project/types';

const W = 30;
/** One room (interior 2..27, 2..13), with the cells listed raised to h and numbered n (no number: n 0). */
function withStep(cells: { x: number; y: number }[], h = 1, n = 7): Level {
  const l = makeLevel(W, 16, [{ x: 1, y: 1, w: 28, h: 14 }], { x: 3, y: 3 });
  return editFloor(l, l.floors[0].id, (f) =>
    updateCells(
      f,
      cells.map((p) => p.y * W + p.x),
      (c) => ({ ...c, floorHeight: h, ...(n ? { stairs: n } : {}) }),
    ),
  );
}

describe('STAIR S3: a staircase of one stair', () => {
  beforeEach(() => store.setOptions({ stairsDirection: 'auto', stairsWidth: 1, stairsStep: 1 }));

  it('one numbered stair is stairs: one step, its own cell, found from it and listed on its floor', () => {
    const l = withStep([{ x: 10, y: 6 }]);
    const run = findStairs(l.floors[0], { x: 10, y: 6 })!;
    expect(run).not.toBeNull();
    expect(run.cells).toEqual([6 * W + 10]);
    expect(run.steps).toBe(1);
    expect([run.base, run.bottom, run.top]).toEqual([0, 0, 1]);
    expect(floorStairs(l.floors[0]).runs.length).toBe(1);
    // In a room it leads somewhere both ways: the map check has nothing to say.
    expect(deadEndStairs(l, buildSpace(l))).toEqual([]);
  });

  it('a row of numbered stairs at one height is one stair across', () => {
    const l = withStep(
      [0, 1, 2].map((k) => ({ x: 10 + k, y: 6 })),
      2,
    );
    const run = findStairs(l.floors[0], { x: 11, y: 6 })!;
    expect(run.cells).toEqual([0, 1, 2].map((k) => 6 * W + 10 + k));
    expect(run.axis).toBe('y');
    expect(run.top).toBe(2);
    // Wider than stairs can be (16 lanes) it is not: a raised strip.
    const wide = withStep(
      [...Array(17)].map((_, k) => ({ x: 6 + k, y: 6 })),
      2,
    );
    expect(findStairs(wide.floors[0], { x: 11, y: 6 })).toBeNull();
  });

  it('not stairs: a raised cell with no number (old maps), too high a step, or numbered cells that are not one row', () => {
    expect(findStairs(withStep([{ x: 10, y: 6 }], 1, 0).floors[0], { x: 10, y: 6 })).toBeNull();
    expect(findStairs(withStep([{ x: 10, y: 6 }], 3).floors[0], { x: 10, y: 6 })).toBeNull();
    const block = withStep([
      { x: 10, y: 6 },
      { x: 11, y: 6 },
      { x: 10, y: 7 },
    ]);
    expect(findStairs(block.floors[0], { x: 10, y: 6 })).toBeNull();
  });

  it('a Select click takes the whole stair; the Eraser flattens it back to the floor, the floor stays', () => {
    loadLevel(withStep([0, 1].map((k) => ({ x: 10 + k, y: 6 }))));
    click({ x: 10, y: 6 }, 'select');
    expect([...store.getState().selection.cells].sort((a, b) => a - b)).toEqual([6 * W + 10, 6 * W + 11]);
    store.setSelection({ cells: [] });
    const before = store.getState().past.length;
    click({ x: 10, y: 6 }, 'erase');
    const f = level().floors[0];
    expect([hAt(f, 10, 6), hAt(f, 11, 6)]).toEqual([0, 0]);
    expect(f.cells[6 * W + 10].stairs).toBeUndefined();
    expect(f.cells[6 * W + 11].stairs).toBeUndefined();
    expect(store.getState().past.length).toBe(before + 1);
  });

  it('Remove stairs on one stair works the same, one undo step', () => {
    loadLevel(withStep([{ x: 10, y: 6 }]));
    expect(commands.removeStairs({ x: 10, y: 6 })).toBe(true);
    expect(hAt(level().floors[0], 10, 6)).toBe(0);
    store.undo();
    expect(hAt(level().floors[0], 10, 6)).toBe(1);
  });

  it('short stairs are found from their top stair too, when the floor past it is 1 or 2 lower (STAIR-12)', () => {
    // Steps 1 and 2 (numbered), level floor 0 before and after them: from the top stair the floor past it looked
    // like the stairs going on down, and nothing was found there.
    const l = withStep([{ x: 10, y: 6 }]);
    const two = editFloor(l, l.floors[0].id, (f) => updateCells(f, [6 * W + 11], (c) => ({ ...c, floorHeight: 2, stairs: 7 })));
    const fromBottom = findStairs(two.floors[0], { x: 10, y: 6 })!;
    const fromTop = findStairs(two.floors[0], { x: 11, y: 6 })!;
    expect(fromTop).not.toBeNull();
    expect(fromTop.cells).toEqual(fromBottom.cells);
    expect(fromTop.cells).toEqual([6 * W + 10, 6 * W + 11]);
    expect([fromTop.axis, fromTop.climb, fromTop.top]).toEqual(['x', 1, 2]);
    // Unnumbered (old maps), the same.
    const old = editFloor(two, two.floors[0].id, (f) => updateCells(f, [6 * W + 10, 6 * W + 11], ({ stairs: _s, ...c }) => c));
    expect(findStairs(old.floors[0], { x: 11, y: 6 })?.top).toBe(2);
  });

  it('an old project with a one-cell numbered stair opens unchanged, byte for byte, and its stair shows as stairs', () => {
    const p = createProject('Old', withStep([{ x: 10, y: 6 }], 2));
    const text = serializeProject(p);
    const { project, repairs } = parseProjectJson(text);
    expect(repairs).toEqual([]);
    expect(serializeProject(project)).toBe(text);
    expect(findStairs(project.levels[0].floors[0], { x: 10, y: 6 })?.steps).toBe(1);
  });
});
