import { describe, expect, test } from 'vitest';
import { DEFAULT_TEXTURES, createLevel } from '../../project/defaults';
import { createRoom, setPlayerStart } from '../../project/ops';
import type { Level } from '../../project/types';
import {
  EDGE,
  FLY_KEYS,
  FLY_SPEED,
  PITCH_LIMIT,
  RESET_KEY,
  boundsOf,
  cameraAtCell,
  cameraForApi,
  clampCamera,
  flyStep,
  groundAt,
  groundCamera,
  lookBy,
  nextViewMode,
  outsideMap,
  overviewCamera,
  rebuildNeed,
  rebuildWait,
  renderCamera,
  sameCells,
  settleCamera,
  waitEnds,
  wheelStep,
  type ViewCamera,
} from './camera';
import { cameraFor, frameGround, view3d } from './state';
import { HEIGHT_STEPS_PER_WALL } from '../../project/types';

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

  test('the keys: W A S D move, E and Space go up, Q goes down, R resets', () => {
    expect(FLY_KEYS).toMatchObject({ w: 'forward', s: 'back', a: 'left', d: 'right', e: 'up', ' ': 'up', q: 'down' });
    expect(RESET_KEY).toBe('r');
    expect(flyStep(at(), { up: true }, 1).z).toBeGreaterThan(5);
    expect(flyStep(at({ z: 50 }), { down: true }, 1).z).toBeLessThan(50);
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

  test('the arrow keys turn 90° a second (Shift twice that), look up and down, and do not move the camera', () => {
    expect(FLY_KEYS.arrowright).toBe('turnRight');
    expect(FLY_KEYS.arrowleft).toBe('turnLeft');
    expect(FLY_KEYS.arrowup).toBe('lookUp');
    expect(FLY_KEYS.arrowdown).toBe('lookDown');
    near(flyStep(at(), { turnRight: true }, 1).yaw, Math.PI / 2);
    near(flyStep(at(), { turnLeft: true }, 0.5).yaw, 2 * Math.PI - Math.PI / 4);
    near(flyStep(at(), { turnRight: true, fast: true }, 0.5).yaw, Math.PI / 2);
    near(flyStep(at(), { lookUp: true }, 0.5).pitch, Math.PI / 4);
    near(flyStep(at(), { lookDown: true }, 0.5).pitch, -Math.PI / 4);
    expect(flyStep(at(), { lookUp: true }, 10).pitch).toBe(PITCH_LIMIT);
    const c = flyStep(at(), { turnRight: true, lookUp: true }, 0.3);
    expect([c.x, c.y, c.z]).toEqual([10, 10, 5]);
  });
});

describe('never lost', () => {
  /** A 20 × 10 map with a room whose floor is 3 steps up, and a second floor 12 steps up. */
  function twoFloors(): Level {
    const level = createLevel('Two', 20, 10);
    const ground = createRoom(level.floors[0], { x: 2, y: 2, w: 8, h: 6 }, { ...DEFAULT_TEXTURES, floorHeight: 3, ceilingHeight: 12 });
    return { ...level, floors: [ground, { ...ground, id: 'up', elevation: 12 }] };
  }

  test('the ground is the lowest floor: its floor where it has floor, else its 0, also round the map', () => {
    const level = twoFloors();
    expect(groundAt(level, 4.5, 4.5)).toBe(3);
    expect(groundAt(level, 15.5, 5.5)).toBe(0);
    expect(groundAt(level, -3, 50)).toBe(0);
  });

  test('the camera cannot go under the lowest floor or off the map: it is kept there', () => {
    const level = twoFloors();
    let c = clampCamera(at({ x: -500, y: 900, z: -9999, pitch: 3 }), level);
    expect(c.x).toBe(-EDGE);
    expect(c.y).toBe(10 + EDGE);
    expect(c.z).toBe(1);
    expect(c.pitch).toBe(PITCH_LIMIT);
    // Over the raised room: at least a step over its floor.
    expect(clampCamera(at({ x: 4.5, y: 4.5, z: 0 }), level).z).toBe(4);
    // Flying down for a long time stops on the ground.
    c = at({ x: 4.5, y: 4.5, z: 40 });
    for (let i = 0; i < 100; i++) c = clampCamera(flyStep(c, { down: true, fast: true }, 0.1), level);
    expect(c.z).toBe(4);
    // Flying away for a long time stops at the edge.
    c = at({ x: 4.5, y: 4.5, z: 40, yaw: Math.PI });
    for (let i = 0; i < 100; i++) c = clampCamera(flyStep(c, { forward: true, fast: true }, 0.1), level);
    expect(c.x).toBe(-EDGE);
    // Not a number (a bad script): somewhere on the map.
    c = clampCamera({ x: NaN, y: 5, z: Infinity, yaw: NaN, pitch: 0 }, level);
    expect(Number.isFinite(c.x) && Number.isFinite(c.z) && Number.isFinite(c.yaw)).toBe(true);
  });

  test('Reset view: high over the middle of what is built, looking down at it, over the map', () => {
    const level = twoFloors();
    const c = overviewCamera(level);
    // The room is x 2..9, y 2..7: its middle is 6, 5; the camera is south of it, looking north and down.
    near(c.x, 6);
    expect(c.y).toBeGreaterThan(5);
    expect(c.y).toBeLessThanOrEqual(10 + EDGE);
    near(c.yaw, (3 * Math.PI) / 2);
    expect(c.pitch).toBeLessThan(-0.5);
    expect(c.z).toBeGreaterThan(40);
    expect(outsideMap(c, level)).toBe(false);
    // An empty map: its middle.
    near(overviewCamera(createLevel('E', 30, 20)).x, 15);
  });

  test('the first time, or off the map (the map was made smaller): Reset view; else kept out of the ground', () => {
    const level = twoFloors();
    expect(settleCamera(null, level)).toEqual(overviewCamera(level));
    expect(outsideMap(at({ x: 60 }), level)).toBe(true);
    expect(settleCamera(at({ x: 60 }), level)).toEqual(overviewCamera(level));
    expect(settleCamera(at({ x: 4.5, y: 4.5, z: 2 }), level)).toEqual(at({ x: 4.5, y: 4.5, z: 4 }));
    expect(settleCamera(at(), level)).toEqual(at());
  });
});

describe('where the camera stands', () => {
  function roomLevel(): Level {
    const level = createLevel('Test', 24, 16);
    let floor = createRoom(level.floors[0], { x: 2, y: 2, w: 8, h: 6 }, { ...DEFAULT_TEXTURES, floorHeight: 3, ceilingHeight: 12 });
    floor = setPlayerStart(floor, { x: 4, y: 4 }, 90);
    return { ...level, floors: [floor] };
  }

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

describe('the 3D view coming up: over the middle of what is built on the floor being edited, close', () => {
  const room = (level: Level, rect: { x: number; y: number; w: number; h: number }, f = 0, floorHeight = 0): Level => ({
    ...level,
    floors: level.floors.map((fl, i) => (i === f ? createRoom(fl, rect, { ...DEFAULT_TEXTURES, floorHeight }) : fl)),
  });
  /** Where the camera's line of sight meets the floor at height `base` (it looks north, along -y). */
  const lookingAt = (c: ViewCamera, base: number) => ({ x: c.x, y: c.y - (c.z - base) / HEIGHT_STEPS_PER_WALL / Math.tan(-c.pitch) });

  test('one room off to a side of a big map: over the middle of its floor, a few walls up, looking at it a little down; far closer than Reset view', () => {
    // Floor cells x 21..28, y 5..10 of a 60 x 50 map: their middle is 25, 8 (the map's is 30, 25).
    const level = room(createLevel('A', 60, 50), { x: 20, y: 4, w: 10, h: 8 });
    const c = groundCamera(level, 0)!;
    const sees = lookingAt(c, 0);
    near(sees.x, 25);
    near(sees.y, 8);
    near(c.yaw, (3 * Math.PI) / 2);
    // A little down (not straight down from the sky), two to four walls over the floor, a few cells off.
    expect(c.pitch).toBeLessThan(-0.3);
    expect(c.pitch).toBeGreaterThan(-0.8);
    expect(c.z).toBeGreaterThanOrEqual(2 * HEIGHT_STEPS_PER_WALL);
    expect(c.z).toBeLessThanOrEqual(4 * HEIGHT_STEPS_PER_WALL);
    expect(Math.hypot(c.x - 25, c.y - 8)).toBeLessThan(8);
    const far = overviewCamera(level);
    expect(c.z).toBeLessThan(far.z);
    expect(outsideMap(c, level)).toBe(false);
  });

  test('the middle between two rooms is empty space: over the floor cell nearest it instead; on a raised floor, from that floor', () => {
    // Floor x 2..7, y 2..5 (at height 4) and x 31..34, y 21..24: the middle (18.5, 13.5) is empty; 7, 5 is the nearest floor.
    const level = room(room(createLevel('B', 40, 30), { x: 1, y: 1, w: 8, h: 6 }, 0, 4), { x: 30, y: 20, w: 6, h: 6 });
    const c = groundCamera(level, 0)!;
    const sees = lookingAt(c, 4);
    near(sees.x, 7.5);
    near(sees.y, 5.5);
    // A bigger built area: a little higher (four walls at most) over that floor's height.
    expect(c.z - 4).toBeLessThanOrEqual(4 * HEIGHT_STEPS_PER_WALL);
    expect(c.z - 4).toBeGreaterThan(2 * HEIGHT_STEPS_PER_WALL);
  });

  test('a floor with another above it: framed under that floor; the upper floor framed on its own', () => {
    const one = room(createLevel('C', 30, 20), { x: 2, y: 2, w: 8, h: 6 });
    const level: Level = { ...one, floors: [one.floors[0], { ...one.floors[0], id: 'up', elevation: 10 }] };
    const low = groundCamera(level, 0)!;
    expect(low.z).toBeLessThan(10);
    expect(low.z).toBeGreaterThanOrEqual(2);
    near(lookingAt(low, 0).x, 6);
    near(lookingAt(low, 0).y, 5);
    // Still a little down (closer instead of flatter).
    expect(low.pitch).toBeLessThan(-0.3);
    // A floor above with nothing built over that spot: the usual few walls up.
    const open: Level = { ...one, floors: [one.floors[0], { ...createLevel('D', 30, 20).floors[0], id: 'up', elevation: 10 }] };
    expect(groundCamera(open, 0)).toEqual(groundCamera(one, 0));
    const up = groundCamera(level, 1)!;
    expect(up.z).toBeGreaterThanOrEqual(10 + 2 * HEIGHT_STEPS_PER_WALL);
    near(lookingAt(up, 10).y, 5);
  });

  test('a floor with no floor: no framing, the camera stays as it was (the first look is Reset view, as before)', () => {
    const empty = createLevel('E', 30, 20);
    expect(groundCamera(empty, 0)).toBeNull();
    expect(groundCamera(empty, 3)).toBeNull();
    const kept = at({ x: 3, y: 4, z: 20 });
    view3d.setCamera(empty.id, kept);
    expect(frameGround(empty, 0)).toBeNull();
    expect(view3d.camera(empty.id)).toEqual(kept);
    expect(cameraFor(createLevel('E2', 30, 20))).toEqual(overviewCamera(createLevel('E3', 30, 20)));
    // With floor built: the first look and each time the view comes up are the framing (not the overview).
    const level = room(createLevel('F', 60, 50), { x: 20, y: 4, w: 10, h: 8 });
    expect(cameraFor(level, 0)).toEqual(groundCamera(level, 0));
    view3d.setCamera(level.id, overviewCamera(level));
    expect(frameGround(level, 0)).toEqual(groundCamera(level, 0));
    expect(view3d.camera(level.id)).toEqual(groundCamera(level, 0));
  });
});
