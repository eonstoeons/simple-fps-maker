/**
 * The 3D staircase overhaul (STAIR) S5: one step of a staircase. The first click with Select takes the staircase, a
 * second click on one of its steps takes just that step (the same step again: the whole staircase). With one step
 * selected, Delete takes only it out; Raise and Lower move it. A step that breaks the stairs (a gap, or too high)
 * is in the map check, with a fix that puts it back (one undo step, never by itself). Real tool input.
 */
import { describe, expect, it } from 'vitest';
import { store } from './store';
import { commands, selectedStep } from './commands';
import { fixFor, fixProblem } from './fixes';
import { click, drag, gameAt, hAt, level, loadLevel, makeLevel, walkTo } from './stqa-lib.test';
import { generateMap } from '../project/generator/index';
import { validateLevel } from '../project/validate';
import { stepProblems } from '../project/stairSteps';
import { floorStairs } from '../project/stairs';
import { editFloor } from '../project/maps';
import { updateCells } from '../project/ops';
import type { Level } from '../project/types';

const W = 30;
const room = (): Level => makeLevel(W, 16, [{ x: 1, y: 1, w: 28, h: 14 }], { x: 3, y: 3 });
/** Up stairs 1..5 along y 6 (x 8..12), `width` wide, dragged with the Stairs tool. */
function built(width = 1, step = 1) {
  loadLevel(room());
  store.setOptions({ stairsMode: 'drag', stairsDirection: 'up', stairsWidth: width, stairsStep: step });
  drag({ x: 8, y: 6 }, { x: 12, y: 6 }, { tool: 'stairs' });
  store.setTool('select');
  store.setSelection({ cells: [] });
}
const row = () => [7, 8, 9, 10, 11, 12, 13].map((x) => hAt(level().floors[0], x, 6));
const sel = () => [...store.getState().selection.cells].sort((a, b) => a - b);
const stepIds = () => validateLevel(level(), () => true).filter((p) => p.id.startsWith('stairs-step:'));

describe('STAIR S5: one step selected, raised, lowered, deleted; the map check puts it back', () => {
  it('first click: the staircase; second click on a step: that step; the same step again: the staircase', () => {
    built(2);
    const all = floorStairs(level().floors[0])
      .runs[0].cells.slice()
      .sort((a, b) => a - b);
    click({ x: 10, y: 6 });
    expect(sel()).toEqual(all);
    click({ x: 10, y: 7 });
    expect(sel()).toEqual([6 * W + 10, 7 * W + 10]);
    expect(selectedStep(level().floors[0], sel())).toMatchObject({ n: 3, of: 5 });
    click({ x: 11, y: 6 });
    expect(sel()).toEqual([6 * W + 11, 7 * W + 11]);
    click({ x: 11, y: 7 });
    expect(sel()).toEqual(all);
    // A click off the stairs, then on them: the staircase first again.
    click({ x: 20, y: 10 });
    click({ x: 11, y: 6 });
    expect(sel()).toEqual(all);
  });

  it('Delete with a step in the middle selected: only it goes (a gap), one undo step; the map check puts it back', () => {
    built();
    const before = level();
    click({ x: 10, y: 6 });
    click({ x: 10, y: 6 });
    const n = store.getState().past.length;
    expect(commands.eraseSelection()).toBe(true);
    expect(row()).toEqual([0, 1, 2, 0, 4, 5, 0]);
    expect(store.getState().past.length).toBe(n + 1);
    const probs = stepIds();
    expect(probs.map((p) => p.id)).toEqual(['stairs-step:0:10,6']);
    expect(probs[0].message).toBe('Stairs have a gap: step 3 of 5 is down at height 0, so they cannot be climbed past it.');
    expect(fixFor(probs[0])).toBe('Put the step back at the height named here. One undo step: Ctrl+Z takes it back.');
    // Never by itself: the stairs stay broken until Fix it is clicked.
    expect(row()).toEqual([0, 1, 2, 0, 4, 5, 0]);
    expect(fixProblem(probs[0])).toBe('Step 3 is back at height 3. Ctrl+Z takes it back.');
    expect(row()).toEqual([0, 1, 2, 3, 4, 5, 0]);
    expect(stepIds()).toEqual([]);
    expect(walkTo(gameAt(level(), 6.5, 6.5), 12.5, 6.5).z).toBe(5);
    store.undo();
    expect(row()).toEqual([0, 1, 2, 0, 4, 5, 0]);
    store.undo();
    expect(level().floors).toEqual(before.floors);
  });

  it('Delete on the top or bottom step: the stairs are one shorter, nothing for the map check', () => {
    built();
    click({ x: 12, y: 6 });
    click({ x: 12, y: 6 });
    expect(commands.eraseSelection()).toBe(true);
    expect(row()).toEqual([0, 1, 2, 3, 4, 0, 0]);
    expect(level().floors[0].cells[6 * W + 12].stairs).toBeUndefined();
    expect(floorStairs(level().floors[0]).runs[0].cells.length).toBe(4);
    expect(stepIds()).toEqual([]);
  });

  it('Raise and Lower move one step; too far, the map check says so and puts it back', () => {
    built();
    click({ x: 10, y: 6 });
    click({ x: 10, y: 6 });
    expect(commands.moveStep(1)).toBe(true);
    expect(row()).toEqual([0, 1, 2, 4, 4, 5, 0]);
    expect(stepIds()).toEqual([]);
    expect(commands.moveStep(1)).toBe(true);
    expect(row()).toEqual([0, 1, 2, 5, 4, 5, 0]);
    const probs = stepIds();
    expect(probs.map((p) => p.message)).toEqual(['Step 3 of 5 of stairs is at height 5: too far from the steps beside it to climb.']);
    fixProblem(probs[0]);
    expect(row()).toEqual([0, 1, 2, 3, 4, 5, 0]);
    expect(commands.moveStep(-1)).toBe(true);
    expect(row()).toEqual([0, 1, 2, 2, 4, 5, 0]);
  });

  it('no false alarms: stairs dragged every way (Auto with level floor first, up, down, tall, wide) and generated maps', () => {
    let l = room();
    loadLevel(l);
    const drags: [Partial<{ stairsDirection: 'auto' | 'up' | 'down'; stairsWidth: number; stairsStep: number }>, [number, number], [number, number]][] = [
      [{ stairsDirection: 'up' }, [3, 3], [12, 3]],
      [{ stairsDirection: 'down', stairsStep: 2, stairsWidth: 2 }, [3, 5], [10, 5]],
      [{ stairsDirection: 'up', stairsWidth: 3 }, [20, 4], [20, 12]],
      [{ stairsDirection: 'auto', stairsWidth: 4 }, [14, 9], [14, 13]],
    ];
    for (const [o, a, b] of drags) {
      store.setOptions({ stairsMode: 'drag', stairsDirection: 'up', stairsWidth: 1, stairsStep: 1, ...o });
      drag({ x: a[0], y: a[1] }, { x: b[0], y: b[1] }, { tool: 'stairs' });
    }
    l = level();
    expect(floorStairs(l.floors[0]).runs.length).toBeGreaterThanOrEqual(3);
    expect(stepProblems(l)).toEqual([]);
    // Auto, across a room to a floor 8 up: level numbered floor first, then the stairs (STQA's staircase).
    let p = makeLevel(40, 16, [{ x: 1, y: 1, w: 38, h: 14, ch: 16 }], { x: 4, y: 7 });
    const raised: number[] = [];
    for (let y = 2; y <= 13; y++) for (let x = 27; x <= 37; x++) raised.push(y * 40 + x);
    p = editFloor(p, p.floors[0].id, (f) => updateCells(f, raised, (c) => ({ ...c, floorHeight: 8 })));
    loadLevel(p);
    store.setOptions({ stairsMode: 'drag', stairsDirection: 'auto', stairsWidth: 2, stairsStep: 1 });
    drag({ x: 12, y: 7 }, { x: 26, y: 7 }, { tool: 'stairs' });
    expect(level().floors[0].cells[7 * 40 + 12].stairs).toBeTruthy();
    expect(stepProblems(level())).toEqual([]);
    for (const mode of ['campaign', 'horde'] as const)
      for (const seed of ['stairs-1', 'stairs-2', 'stairs-3']) {
        const g = generateMap({ mode, seed, size: 'medium' } as never).level;
        expect(stepProblems(g), `${mode} ${seed}`).toEqual([]);
      }
  });
});
