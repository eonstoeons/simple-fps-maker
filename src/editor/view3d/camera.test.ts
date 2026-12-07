import { describe, expect, test } from 'vitest';
import { DEFAULT_TEXTURES, createLevel } from '../../project/defaults';
import { createRoom, setPlayerStart } from '../../project/ops';
import type { Level } from '../../project/types';
import {
  FLY_SPEED,
  PITCH_LIMIT,
  boundsOf,
  cameraAtCell,
  cameraForApi,
  clampCamera,
  flyStep,
  lookBy,
  nextViewMode,
  rebuildNeed,
  rebuildWait,
  renderCamera,
  sameCells,
  startCamera,
  waitEnds,
  wheelStep,
  type ViewCamera,
} from './camera';

const at = (over: Partial<ViewCamera> = {}): ViewCamera => ({ x: 10, y: 10, z: 5, yaw: 0, pitch: 0, ...over });
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('view modes', () => {
  test('the shortcut goes Map, Map + 3D, 3D and round again', () => {
    expect(nextViewMode('map')).toBe('split');
    expect(nextViewMode('split')).toBe('3d');
    expect(nextViewMode('3d')).toBe('map');
  });
});

describe('flying', () => {
  test('W goes the way the camera looks, D to its right, E straight up', () => {
    // Looking east: forward is +x.
    let c = flyStep(at(), { forward: true }, 1);
    near(c.x, 10 + FLY_SPEED);
    near(c.y, 10);
    // Looking south (+y): right is west (−x).
    c = flyStep(at({ yaw: Math.PI / 2 }), { right: true }, 1);
    near(c.x, 10 - FLY_SPEED);
    near(c.y, 10);
    // Up: 8 height steps a cell.
    c = flyStep(at(), { up: true }, 0.5);
    near(c.z, 5 + FLY_SPEED * 0.5 * 8);
    // Shift is faster; opposite keys cancel.
    expect(flyStep(at(), { forward: true, fast: true }, 1).x - 10).toBeGreaterThan(FLY_SPEED * 2);
    expect(flyStep(at(), { forward: true, back: true }, 1)).toEqual(at());
  });

  test('looking down, W also goes down', () => {
    const c = flyStep(at({ pitch: -0.5 }), { forward: true }, 1);
    expect(c.z).toBeLessThan(5);
    expect(c.x).toBeGreaterThan(10);
  });

  test('the wheel moves about a cell a notch, forward when rolled away', () => {
    near(wheelStep(at(), -100).x, 11);
    near(wheelStep(at(), 100).x, 9);
    near(wheelStep(at(), -100, true).x, 13);
  });
});

describe('looking', () => {
  test('dragging right turns right, dragging up looks up, never past straight up or down', () => {
    const c = lookBy(at(), 100, -100);
    expect(c.yaw).toBeGreaterThan(0);
    expect(c.pitch).toBeGreaterThan(0);
    expect(lookBy(at(), 0, -100000).pitch).toBe(PITCH_LIMIT);
    expect(lookBy(at(), 0, 100000).pitch).toBe(-PITCH_LIMIT);
    // Turning left past east comes round to just under a full turn.
    expect(lookBy(at(), -10, 0).yaw).toBeGreaterThan(Math.PI);
  });

  test('the camera stays near the map', () => {
    const b = { w: 20, h: 10, low: -40, high: 100 };
    const c = clampCamera(at({ x: -500, y: 900, z: 9999, pitch: 3 }), b);
    expect(c.x).toBe(-16);
    expect(c.y).toBe(26);
    expect(c.z).toBe(100);
    expect(c.pitch).toBe(PITCH_LIMIT);
  });
});

describe('where the camera stands', () => {
  function roomLevel(): Level {
    const level = createLevel('Test', 24, 16);
    let floor = createRoom(level.floors[0], { x: 2, y: 2, w: 8, h: 6 }, { ...DEFAULT_TEXTURES, floorHeight: 3, ceilingHeight: 12 });
    floor = setPlayerStart(floor, { x: 4, y: 4 }, 90);
    return { ...level, floors: [floor] };
  }

  test('it starts at the player start, at eye height, facing the same way', () => {
    const level = roomLevel();
    const c = startCamera(level);
    near(c.x, 4.5);
    near(c.y, 4.5);
    expect(c.z).toBe(level.floors[0].cells[4 * 24 + 4].floorHeight + 5);
    near(c.yaw, Math.PI / 2);
    expect(c.pitch).toBe(0);
  });

  test('without a player start it looks down over the map', () => {
    const level = createLevel('Empty', 30, 20);
    const c = startCamera(level);
    expect(c.pitch).toBeLessThan(0);
    expect(c.x).toBe(15);
  });

  test('"Jump to map spot" stands on that cell at eye height, keeping the way it looks', () => {
    const level = roomLevel();
    const c = cameraAtCell(level.floors[0], 6, 5, { yaw: 1, pitch: -0.2 });
    expect(c).toEqual({ x: 6.5, y: 5.5, z: level.floors[0].cells[5 * 24 + 6].floorHeight + 5, yaw: 1, pitch: -0.2 });
    // On a wall or empty space: the floor's own 0 plus eye height.
    expect(cameraAtCell(level.floors[0], 20, 14, { yaw: 0, pitch: 0 }).z).toBe(5);
  });

  test('the renderer and the API get it in their own units', () => {
    const c = at({ z: 8, yaw: Math.PI, pitch: -Math.PI / 18 });
    expect(renderCamera(c).eye).toEqual([10, 1, 10]);
    expect(cameraForApi(c)).toEqual({ x: 10, y: 10, z: 8, yaw: 180, pitch: -10 });
    expect(boundsOf(createLevel('B', 40, 30))).toMatchObject({ w: 40, h: 30 });
  });
});

describe('when to build again', () => {
  const level = createLevel('A', 16, 16);
  const assets: unknown[] = [];
  const from = (l: Level | null, a: unknown = assets, pictures = 0) => ({ level: l, assets: a, pictures });

  test('the first time and on another map: at once', () => {
    expect(rebuildNeed(null, from(level))).toBe('now');
    expect(rebuildNeed(from(level), from(createLevel('B', 16, 16)))).toBe('now');
  });

  test('a change to the map or its pictures: soon; anything else: not at all', () => {
    const edited = { ...level, floors: [...level.floors] };
    expect(rebuildNeed(from(level), from(edited))).toBe('soon');
    expect(rebuildNeed(from(level), from(level, []))).toBe('soon');
    expect(rebuildNeed(from(level), from(level, assets, 1))).toBe('soon');
    expect(rebuildNeed(from(level), from(level))).toBe('none');
  });

  test('moving a thing or changing the sky keeps the same cells; painting does not', () => {
    const things = { ...level, floors: level.floors.map((f) => ({ ...f, things: [] })) };
    expect(sameCells(level, things)).toBe(true);
    expect(sameCells(level, { ...level, environment: { ...level.environment, fogDensity: 90 } })).toBe(true);
    expect(sameCells(level, { ...level, floors: level.floors.map((f) => ({ ...f, cells: [...f.cells] })) })).toBe(false);
    expect(sameCells(level, { ...level, floors: level.floors.map((f) => ({ ...f, elevation: f.elevation + 2 })) })).toBe(false);
    expect(sameCells(null, level)).toBe(false);
  });

  test('the wait: 200 ms, longer after a slow build, never past four waits from the first change', () => {
    expect(rebuildWait(5)).toBe(200);
    expect(rebuildWait(300)).toBe(600);
    expect(rebuildWait(99999)).toBe(2000);
    expect(waitEnds(1000, 1000, 200)).toBe(1200);
    expect(waitEnds(1000, 1500, 200)).toBe(1700);
    // A long stroke still shows as it goes.
    expect(waitEnds(1000, 1900, 200)).toBe(1800);
  });
});
