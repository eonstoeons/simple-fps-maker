/**
 * The 3D staircase overhaul (STAIR S6): sfm.addStep, the script call for the Stairs tool's "One step at a time".
 * Each call is one step and one undo step; refusals answer false and say why; it builds what the clicks build.
 */
import { describe, expect, test } from 'vitest';
import { store, type EditorState } from '../editor/store';
import { commands } from '../editor/commands';
import { automation as sfm } from './automation';
import { createProjectFromTemplate } from '../project/templates';
import { findStairs } from '../project/stairs';

const inner = () => store as unknown as { state: EditorState };
(store as unknown as { syncArt: () => void }).syncArt = () => {};

function fresh() {
  const p = createProjectFromTemplate('API', 'empty');
  inner().state = {
    ...inner().state,
    screen: 'editor',
    project: p,
    savedProject: p,
    levelId: p.levels[0].id,
    floorId: p.levels[0].floors[0].id,
    past: [],
    future: [],
  };
  // One long room (inside x 3..28, y 5..12).
  sfm.createRoom(2, 4, 28, 10);
  sfm.placePlayerStart(5, 10, 0);
}
const row = (y: number, from: number, to: number) => {
  const f = store.floor!;
  return Array.from({ length: to - from + 1 }, (_, k) => f.cells[y * f.width + from + k].floorHeight);
};

describe('sfm.addStep', () => {
  test('three calls: one staircase of three steps, one undo step each', () => {
    fresh();
    const before = store.getState().past.length;
    for (const x of [8, 9, 10]) expect(sfm.addStep({ x, y: 8 })).toBe(true);
    expect(row(8, 7, 11)).toEqual([0, 1, 2, 3, 0]);
    expect(store.getState().past.length - before).toBe(3);
    const run = findStairs(store.floor!, { x: 9, y: 8 })!;
    expect([run.steps, run.top, run.cells.length]).toEqual([3, 3, 3]);
    store.undo();
    expect(row(8, 7, 11)).toEqual([0, 1, 2, 0, 0]);
  });

  test('the same steps as the same clicks with the tool (heights, ceilings, staircase numbers)', () => {
    const shape = () => store.floor!.cells.map((c) => [c.kind, c.floorHeight, c.ceilingHeight, c.stairs ?? 0]);
    fresh();
    for (const x of [8, 9, 10]) sfm.addStep({ x, y: 8 }, { width: 2 });
    const byApi = shape();
    fresh();
    store.setOptions({ stairsMode: 'steps', stairsWidth: 2, stairsStep: 1 });
    for (const x of [8, 9, 10]) commands.addSteps({ x, y: 8 }, { x, y: 8 });
    expect(shape()).toEqual(byApi);
    expect(row(8, 7, 11)).toEqual([0, 1, 2, 3, 0]);
  });

  test('refused with a reason: a wall, off the map, a step of another staircase; nothing changes', () => {
    fresh();
    const before = JSON.stringify(store.getState().project);
    expect(sfm.addStep({ x: 2, y: 8 })).toBe(false);
    expect(sfm.lastError()?.message).toMatch(/wall/i);
    expect(sfm.addStep({ x: 200, y: 8 })).toBe(false);
    expect(sfm.lastError()?.code).toBe('off_map');
    expect(JSON.stringify(store.getState().project)).toBe(before);
    sfm.createStairs({ x: 14, y: 6 }, { x: 14, y: 10 });
    sfm.addStep({ x: 12, y: 8 });
    // In front of the first step (x 13): it would climb onto a step of the other staircase.
    const had = JSON.stringify(store.floor!.cells);
    expect(sfm.addStep({ x: 14, y: 8 })).toBe(false);
    expect(sfm.lastError()?.code).toBe('failed');
    expect(sfm.lastError()?.message).toMatch(/No step was added at \(14, 8\)/);
    expect(JSON.stringify(store.floor!.cells)).toBe(had);
  });

  test('wrong input throws, naming what is allowed', () => {
    fresh();
    expect(() => sfm.addStep({ x: 8, y: 8 }, { width: 5 })).toThrow(/width must be 1 to 4/);
    expect(() => sfm.addStep({ x: 8, y: 8 }, { stepHeight: 3 as 1 })).toThrow(/stepHeight/);
  });
});
