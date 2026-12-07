import { describe, expect, test } from 'vitest';
import { DEFAULT_TEXTURES, createLevel } from '../../project/defaults';
import { createRoom } from '../../project/ops';
import { buildSpace } from '../../project/space';
import type { Level } from '../../project/types';
import { UNIT } from '../../runtime/mesh';
import type { ViewCamera } from './camera';
import { at, pickFace, pickPillar, pickSurface, project, rayPillar, screenRay, snapSpot, turnStep, wheelTurn, type Ray } from './pick';

const near = (a: number, b: number, digits = 6) => expect(a).toBeCloseTo(b, digits);
const cam = (over: Partial<ViewCamera> = {}): ViewCamera => ({ x: 5.5, y: 5.5, z: 5, yaw: 0, pitch: 0, ...over });

/** A room (x 2..9, y 2..7, walls round it) on the ground, the same room on a second floor 12 steps up. */
function twoStoreys(): Level {
  const level = createLevel('Pick', 20, 12);
  const ground = createRoom(level.floors[0], { x: 2, y: 2, w: 8, h: 6 }, { ...DEFAULT_TEXTURES, floorHeight: 0, ceilingHeight: 8 });
  return { ...level, floors: [ground, { ...ground, id: 'upstairs', name: 'Floor 2', elevation: 12 }] };
}
const ray = (o: [number, number, number], d: [number, number, number]): Ray => {
  const l = Math.hypot(...d);
  return { o: [o[0], o[1] * UNIT, o[2]], d: [d[0] / l, d[1] / l, d[2] / l] };
};

describe('the ray under the pointer', () => {
  test('the middle of the picture is straight ahead, and a spot on the ray shows where the pointer is', () => {
    const c = cam({ yaw: 0.7, pitch: -0.3 });
    const mid = screenRay(c, 400, 250, 800, 500);
    near(mid.d[0], Math.cos(0.7) * Math.cos(-0.3));
    near(mid.d[1], Math.sin(-0.3));
    near(mid.d[2], Math.sin(0.7) * Math.cos(-0.3));
    for (const [px, py] of [
      [10, 20],
      [790, 480],
      [600, 100],
    ]) {
      const r = screenRay(c, px, py, 800, 500);
      const p = project(c, at(r, 7), 800, 500)!;
      near(p.x, px, 4);
      near(p.y, py, 4);
    }
    // Right of the middle is to the camera's right: looking east, that is south (+y).
    expect(screenRay(cam(), 700, 250, 800, 500).d[2]).toBeGreaterThan(0);
    // Above the middle looks up.
    expect(screenRay(cam(), 400, 10, 800, 500).d[1]).toBeGreaterThan(0);
    expect(project(cam(), [0, 0, 5.5], 800, 500)).toBeNull(); // behind
  });
});

describe('what the ray meets', () => {
  const level = twoStoreys();
  const space = buildSpace(level);

  test('looking down in the ground floor room: its floor', () => {
    const h = pickSurface(space, ray([5.5, 5, 5.5], [0, -1, 0]))!;
    expect(h).toMatchObject({ kind: 'floor', roof: false });
    near(h.x, 5.5);
    near(h.z, 0);
    expect(space.floorOf[h.span]).toBe(0);
  });

  test('looking down in the room upstairs: its floor, on Floor 2', () => {
    const h = pickSurface(space, ray([4.25, 17, 3.75], [0.1, -1, 0.05]))!;
    expect(h.kind).toBe('floor');
    near(h.z, 12);
    expect(space.floorOf[h.span]).toBe(1);
  });

  test('looking east across the room: the wall at its east side; up: the ceiling', () => {
    const h = pickSurface(space, ray([4.5, 3, 4.5], [1, 0, 0]))!;
    expect(h.kind).toBe('wall');
    near(h.x, 9);
    near(h.z, 3);
    const c = pickSurface(space, ray([4.5, 3, 4.5], [0, 1, 0]))!;
    expect(c.kind).toBe('ceiling');
    near(c.z, 8);
  });

  test('from high above: the roof; where nothing is built, nothing; from inside a wall it looks past it', () => {
    const roof = pickSurface(space, ray([5.5, 200, 5.5], [0, -1, 0]))!;
    expect(roof).toMatchObject({ kind: 'floor', roof: true });
    expect(roof.z).toBeGreaterThanOrEqual(20); // over the ceiling upstairs (at 20)
    expect(pickSurface(space, ray([15.5, 200, 5.5], [0, -1, 0]))).toBeNull();
    // Far off the map, looking away from it.
    expect(pickSurface(space, ray([-30, 5, 5], [-1, 0, 0]))).toBeNull();
    // From off the map, looking at it: the west wall.
    const w = pickSurface(space, ray([-30, 3, 4.5], [1, 0, 0]))!;
    expect(w.kind).toBe('wall');
    near(w.x, 2);
    // The camera inside the west wall, looking east: the east wall.
    near(pickSurface(space, ray([2.5, 3, 4.5], [1, 0, 0]))!.x, 9);
  });

  test('an object: an upright cylinder, met from the side, from above, or missed', () => {
    const p = { x: 5, y: 5, r: 0.3, y0: 0, y1: 1 };
    near(rayPillar(ray([2, 4, 5], [1, 0, 0]), p)!, 2.7);
    expect(rayPillar(ray([2, 12, 5], [1, 0, 0]), p)).toBeNull(); // over it
    expect(rayPillar(ray([2, 4, 6], [1, 0, 0]), p)).toBeNull(); // beside it
    near(rayPillar(ray([5.1, 16, 5], [0, -1, 0]), p)!, 1); // from above: its top
    const nearest = pickPillar(ray([2, 4, 5], [1, 0, 0]), [{ ...p, x: 8 }, p, { ...p, x: 12 }])!;
    expect(nearest.index).toBe(1);
  });
});

describe('snapping', () => {
  test('a spot: the middle of its cell on the grid; free, where it is', () => {
    expect(snapSpot(3.2, 7.9, true)).toEqual({ x: 3.5, y: 7.5 });
    expect(snapSpot(3.2345, 7.9, false)).toEqual({ x: 3.23, y: 7.9 });
  });

  test('turning with [ and ]: 45° steps on the grid (back onto them from in between), 5° free', () => {
    expect(turnStep(0, 1, true)).toBe(45);
    expect(turnStep(315, 1, true)).toBe(0);
    expect(turnStep(0, -1, true)).toBe(315);
    expect(turnStep(10, 1, true)).toBe(45);
    expect(turnStep(10, -1, true)).toBe(0);
    expect(turnStep(10, 1, false)).toBe(15);
    expect(turnStep(2, -1, false)).toBe(357);
  });

  test('turning with the wheel: a notch is 45° on the grid; free, smooth', () => {
    expect(wheelTurn(0, 100, true, 0)).toEqual({ angle: 45, carry: 0 });
    let w = wheelTurn(0, 30, true, 0);
    expect(w.angle).toBe(0);
    w = wheelTurn(w.angle, 30, true, w.carry);
    expect(w.angle).toBe(45);
    const f = wheelTurn(90, 35, false, 0);
    expect(f.angle).toBe(93);
    near(f.carry, 0.5);
    expect(wheelTurn(1, -20, false, 0).angle).toBe(359);
  });
});

describe('the face a tool acts on', () => {
  const level = twoStoreys();
  const space = buildSpace(level);

  test('a wall seen from inside the room: the wall cell, the open cell in front, and the way to the wall', () => {
    const cases: [[number, number, number], { cell: object; front: object; toward: number }][] = [
      [[1, 0, 0.01], { cell: { x: 9, y: 4 }, front: { x: 8, y: 4 }, toward: 0 }],
      [[-1, 0, 0.01], { cell: { x: 2, y: 4 }, front: { x: 3, y: 4 }, toward: 180 }],
      [[0.01, 0, 1], { cell: { x: 4, y: 7 }, front: { x: 4, y: 6 }, toward: 90 }],
      [[0.01, 0, -1], { cell: { x: 4, y: 2 }, front: { x: 4, y: 3 }, toward: 270 }],
    ];
    for (const [d, want] of cases) {
      const f = pickFace(level, space, ray([4.5, 3, 4.5], d))!;
      expect(f, JSON.stringify(d)).toMatchObject({ face: 'wall', floor: 0, ...want });
      expect([f.bottom, f.top]).toEqual([0, 8]);
    }
  });

  test('upstairs: the wall, the floor and the ceiling belong to Floor 2', () => {
    expect(pickFace(level, space, ray([4.5, 15, 4.5], [1, 0, 0.01]))).toMatchObject({ face: 'wall', floor: 1, cell: { x: 9, y: 4 }, bottom: 12, top: 20 });
    expect(pickFace(level, space, ray([4.5, 15, 4.5], [0.01, -1, 0]))).toMatchObject({ face: 'floor', floor: 1, cell: { x: 4, y: 4 } });
    expect(pickFace(level, space, ray([4.5, 15, 4.5], [0.01, 1, 0]))).toMatchObject({ face: 'ceiling', floor: 1, cell: { x: 4, y: 4 } });
    // The ground floor's ceiling, seen from below: Floor 1's.
    expect(pickFace(level, space, ray([4.5, 3, 4.5], [0.01, 1, 0]))).toMatchObject({ face: 'ceiling', floor: 0 });
  });
});

describe('the edge of the level (empty space beside open space, the map border): met where the game draws it', () => {
  // A room x 2..9, y 2..7 with its west wall (x 2) erased to empty space: the floor at x 3 meets empty space.
  const base = twoStoreys();
  const ground = base.floors[0];
  const cells = ground.cells.map((c, i) => (i % ground.width === 2 && Math.floor(i / ground.width) === 4 ? { ...c, kind: 'empty' as const } : c));
  const level: Level = { ...base, floors: [{ ...ground, cells }] };
  const space = buildSpace(level);

  test('looking west through the gap in the wall: the face over empty space, not what is beyond it', () => {
    const h = pickFace(level, space, ray([6.5, 4, 4.5], [-1, -0.05, 0]))!;
    expect(h).toMatchObject({ face: 'wall', edge: true, cell: { x: 2, y: 4 }, front: { x: 3, y: 4 }, toward: 180, floor: 0 });
    near(h.x, 3);
    // A real wall next to it is still a wall.
    expect(pickFace(level, space, ray([6.5, 4, 5.5], [-1, -0.05, 0]))).toMatchObject({ face: 'wall', edge: false, cell: { x: 2, y: 5 } });
  });

  test('the map border beside open floor is the edge too, with its cell off the map', () => {
    const open = createLevel('Edge', 6, 4);
    const f = { ...open.floors[0], cells: open.floors[0].cells.map((c) => ({ ...c, kind: 'floor' as const })) };
    const l2: Level = { ...open, floors: [f] };
    const h = pickFace(l2, buildSpace(l2), ray([3.5, 4, 1.5], [1, 0, 0]))!;
    expect(h).toMatchObject({ face: 'wall', edge: true, cell: { x: 6, y: 1 }, toward: 0 });
  });

  test('from high above, a ray still goes down past empty space to the floor', () => {
    // Down past the empty column at x 1 and the gap at x 2 (no face is drawn over a rooftop): onto the room's roof.
    expect(pickFace(level, space, ray([1.5, 60, 4.5], [0.05, -1, 0]))).toMatchObject({ face: 'floor', roof: true, edge: undefined });
    expect(pickFace(level, space, ray([5.5, 60, 4.5], [0.01, -1, 0]))).toMatchObject({ face: 'floor' });
  });
});
