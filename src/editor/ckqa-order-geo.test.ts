/**
 * CKQA Block 7: checkpoint numbers along routes that climb, ride and loop (ORD-06, CHR-15): a ledge reached only by
 * stairs at the far end, the same ledge reached by a lift, stairs up to the next floor (checkpoints right above each
 * other), and a loop with a short and a long way round. Built with the script API in the editor, numbered by the live
 * numbering, then compared with the game and with the project saved and opened again. Keys hold the floor.
 */
import { writeFileSync } from 'node:fs';
import { beforeEach, describe, expect, test } from 'vitest';
import { store, type EditorState } from './store';
import { flushCheckpointOrder, orderStatus, startCheckpointOrdering } from './checkpointOrder';
import { automation as sfm } from '../api/automation';
import { headlessGame } from '../project/playable/headless';
import { normalizeProject } from '../project/normalize';
import { createLevel, createProject } from '../project/defaults';
import type { Level, Project } from '../project/types';

const inner = () => store as unknown as { state: EditorState };
(store as unknown as { syncArt: () => void }).syncArt = () => {};

function load(p: Project): void {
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
}
const project = (): Project => store.getState().project!;
const level = (): Level => project().levels.find((l) => l.id === store.getState().levelId)!;
const key = (f: number, x: number, y: number) => `${f}:${Math.floor(x)},${Math.floor(y)}`;

function stored(l: Level = level()): Record<string, number> {
  const out: Record<string, number> = {};
  l.floors.forEach((f, i) => {
    for (const t of f.things) if (t.type === 'checkpoint') out[key(i, t.x, t.y)] = t.props.order as number;
  });
  return out;
}
function played(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of headlessGame(level()).state().checkpoints) out[key(c.floor, c.x, c.y)] = c.n;
  return out;
}
function reopened(): Record<string, number> {
  const r = normalizeProject(JSON.parse(JSON.stringify(project())));
  return stored(r.project.levels.find((x) => x.id === level().id)!);
}
/** Numbers once the live numbering has run; the same in the editor, the game and a reopened project. */
function agree(): Record<string, number> {
  flushCheckpointOrder();
  const st = orderStatus(level().id);
  expect(st?.state, `numbering: ${st?.why}`).toBe('ok');
  const s = stored();
  expect(played()).toEqual(s);
  expect(reopened()).toEqual(s);
  return s;
}
const rect = (x0: number, y0: number, x1: number, y1: number) => {
  const out: { x: number; y: number }[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};
const cp = (x: number, y: number) => expect(sfm.placeThing(x, y, 'checkpoint'), JSON.stringify(sfm.lastError())).toBeTruthy();

/** Place in every given order (a fresh map each time): the numbers by place must be the same every time. */
function sameEveryOrder(build: () => void, spots: [number, number, number][], orders: number[][]): Record<string, number> {
  let first: Record<string, number> | null = null;
  for (const o of orders) {
    load(createProject('Order geo', createLevel('Map 1', 72, 24)));
    startCheckpointOrdering();
    flushCheckpointOrder();
    build();
    for (const i of o) {
      const [f, x, y] = spots[i];
      sfm.switchFloor(f);
      cp(x, y);
    }
    sfm.switchFloor(0);
    const got = agree();
    if (first) expect(got, `placed in the order ${o.join(',')}`).toEqual(first);
    else first = got;
  }
  return first!;
}
const ORDERS = [
  [0, 1, 2, 3],
  [3, 2, 1, 0],
  [2, 0, 3, 1],
];

/**
 * One room (inside x 3..60, y 3..18). South half low; north half (y 10..18) a ledge one wall high (8 steps, too high to
 * climb or jump). The way up is at the east end, x 57..60, rows 10..12: stairs (2, 4, 6) or a lift. Start (4, 5) low,
 * exit (4, 15) on the ledge, right above the start: the way goes east, up, and back west.
 */
function ledge(up: 'stairs' | 'lift'): void {
  sfm.createRoom(2, 2, 60, 18, { roomHeight: 24 });
  sfm.select([...rect(3, 10, 56, 18), ...rect(57, 13, 60, 18)]);
  expect(sfm.setHeights({ floorHeight: 8 })).toBe(true);
  if (up === 'stairs')
    for (const [row, h] of [
      [10, 2],
      [11, 4],
      [12, 6],
    ] as const) {
      sfm.select(rect(57, row, 60, row));
      expect(sfm.setHeights({ floorHeight: h })).toBe(true);
    }
  else expect(sfm.setLift(rect(57, 10, 60, 12), { to: 8, touch: true }), JSON.stringify(sfm.lastError())).toBe(true);
  sfm.placePlayerStart(4, 5, 0);
  sfm.placeThing(4, 15, 'exit');
}
// Low near the start, low far, high far, high near (right above the first one).
const LEDGE: [number, number, number][] = [
  [0, 12, 5],
  [0, 45, 5],
  [0, 45, 15],
  [0, 12, 15],
];

beforeEach(() => {
  load(createProject('Order geo', createLevel('Map 1', 72, 24)));
  startCheckpointOrdering();
  flushCheckpointOrder();
});

describe('CKQA Block 7: numbers along routes that climb, ride and loop', () => {
  test('a ledge reached by stairs at the far end: low near, low far, high far, high near (not by distance from the start)', () => {
    const got = sameEveryOrder(() => ledge('stairs'), LEDGE, ORDERS);
    expect(got).toEqual({ '0:12,5': 1, '0:45,5': 2, '0:45,15': 3, '0:12,15': 4 });
  });

  test('the same ledge reached by a lift: the ride counts as the way up', () => {
    const got = sameEveryOrder(() => ledge('lift'), LEDGE, ORDERS);
    expect(got).toEqual({ '0:12,5': 1, '0:45,5': 2, '0:45,15': 3, '0:12,15': 4 });
  });

  test('stairs up to the next floor: checkpoints right above each other on two floors get their own numbers, by the way through', () => {
    const SPOTS: [number, number, number][] = [
      [0, 14, 7],
      [0, 35, 7],
      [1, 35, 7],
      [1, 14, 7],
    ];
    const got = sameEveryOrder(
      () => {
        // Ground: a hall (inside x 3..60, y 3..8), the start at the west end; stairs at x 48..52 (rows 4..5) climb
        // east to the floor above. Upper floor: the same hall, the exit at its west end (above the start).
        sfm.createRoom(2, 2, 60, 8);
        sfm.placePlayerStart(4, 5, 0);
        expect(sfm.addFloor('top')).toBeTruthy();
        sfm.switchFloor(1);
        sfm.createRoom(2, 2, 60, 8);
        sfm.placeThing(4, 6, 'exit');
        sfm.switchFloor(0);
        expect(sfm.createStairs({ x: 48, y: 4 }, { x: 52, y: 4 }, { direction: 'next-floor', stepHeight: 2, width: 2 }), JSON.stringify(sfm.lastError())).toBe(true);
      },
      SPOTS,
      ORDERS,
    );
    expect(got).toEqual({ '0:14,7': 1, '0:35,7': 2, '1:35,7': 3, '1:14,7': 4 });
  });

  test('a loop with a short and a long way round: the short way is numbered in order; the long way gets one fixed number, whatever the placing order', () => {
    const SPOTS: [number, number, number][] = [
      [0, 25, 4],
      [0, 40, 4],
      [0, 30, 17],
      [0, 50, 17],
    ];
    const got = sameEveryOrder(
      () => {
        // West room (inside 3..8 x 3..18) and east room (55..60 x 3..18), joined by a corridor along the top (rows 3..5)
        // and one along the bottom (rows 15..17). Start top-left, exit top-right: the top corridor is the short way.
        sfm.createRoom(2, 2, 8, 18);
        sfm.createRoom(54, 2, 8, 18);
        expect(sfm.connect({ x: 6, y: 4 }, { x: 57, y: 4 }, { width: 3 }), JSON.stringify(sfm.lastError())).toBe(true);
        expect(sfm.connect({ x: 6, y: 16 }, { x: 57, y: 16 }, { width: 3 }), JSON.stringify(sfm.lastError())).toBe(true);
        sfm.placePlayerStart(4, 4, 0);
        sfm.placeThing(59, 4, 'exit');
      },
      SPOTS,
      ORDERS,
    );
    expect(got['0:25,4']).toBeLessThan(got['0:40,4']);
    expect(Object.values(got).sort()).toEqual([1, 2, 3, 4]);
    writeFileSync('.agents/ckqa/loop.json', JSON.stringify({ numbers: got, warnings: orderStatus(level().id)?.warnings ?? [] }, null, 1));
  });
});
