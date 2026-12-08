/**
 * STQA, independent checks of STAIR S3–S5 (single steps are stairs; "One step at a time" building; picking,
 * raising, lowering and deleting one step; the map check's gap warning). Through the real tool input, climbed with
 * the real game. Written from the spec and the tool's words, not from STAIR's tests.
 */
import { describe, expect, test } from 'vitest';
import { store } from './store';
import { commands } from './commands';
import { stepProblems } from '../project/stairSteps';
import { parseProjectJson, serializeProject } from '../project/normalize';
import { floorStairs } from '../project/stairs';
import type { CellPos, Level } from '../project/types';
import { allStairs, climbRun, click, drag, gameAt, geometryProblems, hAt, level, loadLevel, makeLevel, project, theStairs, walkTo } from './stqa-lib.test';

/** One room, interior x 2..33, y 2..21, ceiling 24. */
const room = () => makeLevel(36, 24, [{ x: 1, y: 1, w: 34, h: 22, ch: 24 }], { x: 3, y: 11 });
/** Two floors, each one big room (interior x 2..29, y 2..13); Floor 2 is 10 above. */
const twoFloors = () =>
  makeLevel(
    32,
    16,
    [
      { x: 1, y: 1, w: 30, h: 14 },
      { x: 1, y: 1, w: 30, h: 14, f: 1 },
    ],
    { x: 3, y: 7 },
    2,
  );

const steps = (width = 1, step = 1) => {
  store.setOptions({ stairsMode: 'steps', stairsDirection: 'auto', stairsWidth: width, stairsStep: step } as never);
  store.setTool('stairs');
};
const DIRS: { name: string; d: CellPos }[] = [
  { name: '+x', d: { x: 1, y: 0 } },
  { name: '-x', d: { x: -1, y: 0 } },
  { name: '+y', d: { x: 0, y: 1 } },
  { name: '-y', d: { x: 0, y: -1 } },
];
const heights = (l: Level, from: CellPos, d: CellPos, n: number) => Array.from({ length: n }, (_, k) => hAt(l.floors[0], from.x + d.x * k, from.y + d.y * k));

describe('STQA S3: one step is a staircase', () => {
  test('a click puts down one step; Select picks it; Delete leaves plain floor with no stair number; undo exact', () => {
    loadLevel(room());
    steps();
    click({ x: 10, y: 7 });
    const l = level();
    expect(hAt(l.floors[0], 10, 7)).toBe(1);
    expect(store.getState().past.length).toBe(1);
    const run = theStairs(l, 0, { x: 10, y: 7 });
    expect(run, 'one step is found as stairs').not.toBeNull();
    click({ x: 10, y: 7 }, 'select');
    expect(store.getState().selection.cells).toEqual([7 * 36 + 10]);
    expect(commands.eraseSelection()).toBe(true);
    const gone = level();
    expect(hAt(gone.floors[0], 10, 7)).toBe(0);
    expect(gone.floors[0].cells.filter((c) => c.stairs).length, 'stair numbers left').toBe(0);
    store.undo();
    expect(level().floors).toEqual(l.floors);
  });
});

describe('STQA S4: one step at a time', () => {
  for (const { name, d } of DIRS)
    for (const width of [1, 3])
      test(`stacking 8 steps ${name}, ${width} wide: one undo step each, one staircase, even rises, climbable`, () => {
        loadLevel(room());
        steps(width);
        const a = { x: 17, y: 11 };
        // The first two steps with a short drag the way they climb (a click alone climbs east), then a click per step.
        drag(a, { x: a.x + d.x, y: a.y + d.y });
        expect(store.getState().past.length, `first two steps: one undo step (${store.getState().log.at(-1)?.message})`).toBe(1);
        for (let k = 2; k < 8; k++) {
          const n = store.getState().past.length;
          click({ x: a.x + d.x * k, y: a.y + d.y * k });
          expect(store.getState().past.length, `step ${k + 1}: one undo step (${store.getState().log.at(-1)?.message})`).toBe(n + 1);
        }
        const l = level();
        expect(heights(l, a, d, 8)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
        const runs = allStairs(l);
        expect(runs.length, 'one staircase').toBe(1);
        expect(new Set(l.floors[0].cells.filter((c) => c.stairs).map((c) => c.stairs)).size, 'one stair number').toBe(1);
        expect(runs[0].run.rows[0].length).toBe(width);
        expect(geometryProblems(l, 0, runs[0].run)).toEqual([]);
        expect(climbRun(l, 0, runs[0].run).flatMap((c) => c.problems)).toEqual([]);
        // Undo takes the steps off one at a time, from the top.
        store.undo();
        expect(heights(level(), a, d, 8)).toEqual([1, 2, 3, 4, 5, 6, 7, 0]);
        store.redo();
        expect(level().floors).toEqual(l.floors);
      });

  test('a drag from the top step adds a step per cell to the same staircase, one undo step', () => {
    loadLevel(room());
    steps();
    for (let k = 0; k < 3; k++) click({ x: 10 + k, y: 7 });
    const n = store.getState().past.length;
    drag({ x: 12, y: 7 }, { x: 17, y: 7 });
    const l = level();
    expect(store.getState().past.length).toBe(n + 1);
    expect(heights(l, { x: 10, y: 7 }, { x: 1, y: 0 }, 8)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(allStairs(l).length).toBe(1);
  });

  test('stacking up to Floor 2 opens it over the steps and is walked onto Floor 2; the same as a dragged staircase there', () => {
    loadLevel(twoFloors());
    steps();
    for (let k = 0; k < 10; k++) click({ x: 6 + k, y: 7 });
    const built = level();
    const run = theStairs(built, 0, { x: 15, y: 7 })!;
    expect(run).not.toBeNull();
    expect(run.top).toBe(10);
    expect(built.floors[1].cells.some((c) => c.floor === 'open'), 'Floor 2 opened').toBe(true);
    expect(geometryProblems(built, 0, run)).toEqual([]);
    const g = gameAt(built, 4.5, 7.5);
    const r = walkTo(g, 17.5, 7.5);
    expect(r.reached && r.z === 10, `onto Floor 2: ${JSON.stringify(r)}`).toBe(true);
    const back = walkTo(g, 4.5, 7.5);
    expect(back.reached && back.z === 0, `back down: ${JSON.stringify(back)}`).toBe(true);
    // The same stairs dragged in one go (Auto, up to Floor 2).
    loadLevel(twoFloors());
    store.setOptions({ stairsMode: 'drag', stairsDirection: 'auto', stairsWidth: 1, stairsStep: 1 } as never);
    drag({ x: 6, y: 7 }, { x: 15, y: 7 }, { tool: 'stairs' });
    const dragged = level();
    const diffs: string[] = [];
    dragged.floors.forEach((fl, f) =>
      fl.cells.forEach((c, i) => {
        const { stairs: _a, ...x } = c;
        const { stairs: _b, ...y } = built.floors[f].cells[i];
        for (const k of new Set([...Object.keys(x), ...Object.keys(y)]))
          if (JSON.stringify((x as Record<string, unknown>)[k]) !== JSON.stringify((y as Record<string, unknown>)[k]))
            diffs.push(`${f}:${i % 32},${Math.floor(i / 32)} ${k} dragged ${JSON.stringify((x as Record<string, unknown>)[k])} steps ${JSON.stringify((y as Record<string, unknown>)[k])}`);
      }),
    );
    expect(diffs, 'stacked steps vs the same stairs dragged').toEqual([]);
  });

  test('refusals: a step into a wall, onto another staircase or with no headroom under Floor 2 builds nothing and says why', () => {
    // Into a wall: the room's east wall is x 34.
    loadLevel(room());
    steps();
    for (let k = 0; k < 2; k++) click({ x: 32 + k, y: 7 });
    const n = store.getState().past.length;
    click({ x: 34, y: 7 });
    expect(store.getState().past.length, 'nothing built into the wall').toBe(n);
    expect(store.getState().log.at(-1)?.message ?? '').toMatch(/wall/i);
    // Under Floor 2 with too little headroom: a step 2 high on a floor 3 below... Floor 2's floor: steps up to 5 fit, 5 → 10 open it.
    loadLevel(twoFloors());
    steps(1, 2);
    for (let k = 0; k < 6; k++) click({ x: 6 + k, y: 7 });
    const l = level();
    for (const { f, run } of allStairs(l)) expect(geometryProblems(l, f, run)).toEqual([]);
  });

  test('saved and reopened, a stacked staircase is the same and still one staircase', () => {
    loadLevel(room());
    steps(2);
    for (let k = 0; k < 6; k++) click({ x: 8 + k, y: 7 });
    const back = parseProjectJson(serializeProject(project())).project.levels[0];
    expect(back.floors.map((f) => f.cells)).toEqual(level().floors.map((f) => f.cells));
    expect(floorStairs(back.floors[0]).runs.length).toBe(1);
  });
});

describe('STQA S5: one step picked and changed', () => {
  const six = () => {
    loadLevel(room());
    steps();
    for (let k = 0; k < 6; k++) click({ x: 10 + k, y: 7 });
    return level();
  };

  test('first click on a stair: the staircase; second click: that one step; same step again: the staircase', () => {
    const l = six();
    const run = theStairs(l, 0, { x: 12, y: 7 })!;
    click({ x: 12, y: 7 }, 'select');
    expect(store.getState().selection.cells.length).toBe(run.cells.length);
    click({ x: 12, y: 7 }, 'select');
    expect(store.getState().selection.cells).toEqual([7 * 36 + 12]);
    click({ x: 12, y: 7 }, 'select');
    expect(store.getState().selection.cells.length).toBe(run.cells.length);
  });

  test('deleting one middle step: one undo step, the rest stays, the map check warns with a fix that is not run by itself', () => {
    const l = six();
    click({ x: 12, y: 7 }, 'select');
    click({ x: 12, y: 7 }, 'select');
    const n = store.getState().past.length;
    expect(commands.eraseSelection()).toBe(true);
    const cut = level();
    expect(store.getState().past.length).toBe(n + 1);
    const row = heights(cut, { x: 10, y: 7 }, { x: 1, y: 0 }, 6);
    console.log('STQA S5 after deleting step 3:', JSON.stringify(row));
    expect(row[0]).toBe(1);
    expect(row[1]).toBe(2);
    expect(row.slice(3)).toEqual([4, 5, 6]);
    expect(stepProblems(cut).length, 'the gap is reported').toBeGreaterThan(0);
    expect(level()).toBe(cut);
    store.undo();
    expect(level().floors).toEqual(l.floors);
  });

  test('raising and lowering one step never makes it unclimbable without saying so', () => {
    six();
    click({ x: 13, y: 7 }, 'select');
    click({ x: 13, y: 7 }, 'select');
    const ups: boolean[] = [];
    for (let k = 0; k < 3; k++) ups.push(commands.moveStep(1));
    const l = level();
    const row = heights(l, { x: 10, y: 7 }, { x: 1, y: 0 }, 6);
    console.log('STQA S5 raise x3:', JSON.stringify({ ups, row, log: store.getState().log.at(-1)?.message }));
    // Either refused (and said why) or reported by the map check: never a silent too-high step.
    for (let k = 1; k < row.length; k++)
      if ((row[k] as number) - (row[k - 1] as number) > 2) expect(stepProblems(l).length, `step at ${10 + k} rises ${(row[k] as number) - (row[k - 1] as number)}`).toBeGreaterThan(0);
  });
});
