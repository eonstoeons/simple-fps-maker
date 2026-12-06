/** Water: saving and loading, editor patches, where swimmers can go, and swimming. */
import { describe, expect, it } from 'vitest';
import { createLevel, createProject } from './defaults';
import { editFloor, setMapPlayerStart } from './maps';
import { normalizeProject, serializeProject } from './normalize';
import { cellsEqual, createRoom, updateCells } from './ops';
import { buildSpace, canStepSpans, cellSpan } from './space';
import { type Floor, type Level } from './types';
import { reachableFromStart } from './validate';
import { DEEP_DEPTH, SHALLOW_DEPTH, currentAngle, patchWater } from './water';
import { Mover } from '../runtime/player';
import { underWater, waterIn } from '../runtime/water';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const on = (l: Level, fn: (f: Floor) => Floor) => editFloor(l, l.floors[0].id, fn);
const idx = (l: Level, x: number, y: number) => y * l.floors[0].width + x;
const area = (l: Level, x0: number, x1: number, y0: number, y1: number) => {
  const out: number[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push(idx(l, x, y));
  return out;
};

/**
 * A 16 × 8 room (inside x 1..14, y 1..6), ceiling 24. A pool at x 5..8, y 2..5:
 * its floor 16 steps down, full of water up to the room's floor (deep). A shallow
 * channel at x 10..11 (water 3 deep on the room's floor).
 */
function pool(): Level {
  let l = on(createLevel('t', 16, 8), (f) => createRoom(f, { x: 0, y: 0, w: 16, h: 8 }, tex));
  l = on(l, (f) => updateCells(f, area(l, 1, 14, 1, 6), (c) => (c.kind === 'floor' ? { ...c, ceilingHeight: 24 } : c)));
  l = on(l, (f) => updateCells(f, area(l, 5, 8, 2, 5), (c) => ({ ...c, floorHeight: -16, water: { depth: 16, color: 'clear' } })));
  l = on(l, (f) => updateCells(f, area(l, 10, 11, 1, 6), (c) => ({ ...c, water: { depth: 3, color: 'murky' } })));
  return setMapPlayerStart(l, l.floors[0].id, { x: 1, y: 1 });
}

describe('water data', () => {
  it('is kept through save and load', () => {
    const l = pool();
    l.floors[0].cells[idx(l, 6, 3)].water = { depth: 16, color: 'blood', current: { angle: 90, speed: 2.5 }, hazard: 'acid', sink: true };
    const p = createProject('Wet', l);
    const back = normalizeProject(JSON.parse(serializeProject(p))).project.levels[0];
    expect(back.floors[0].cells[idx(l, 6, 3)].water).toEqual({ depth: 16, color: 'blood', current: { angle: 90, speed: 2.5 }, hazard: 'acid', sink: true });
    expect(back.floors[0].cells[idx(l, 10, 2)].water).toEqual({ depth: 3, color: 'murky' });
    expect(back.floors[0].cells[idx(l, 2, 2)].water).toBeUndefined();
  });

  it('repairs odd values and drops water where it cannot be', () => {
    const p = createProject('Wet', pool());
    const raw = JSON.parse(serializeProject(p));
    // Cells as a plain list (as old saves and hand-written files have them).
    const cells = JSON.parse(JSON.stringify(p.levels[0].floors[0].cells));
    raw.levels[0].floors[0].cells = cells;
    const w = 16;
    const at = (x: number, y: number) => cells[y * w + x];
    at(5, 2).water = { depth: 999, color: 'green', current: { angle: -90, speed: 99 }, hazard: 'fire', sink: 'yes' };
    at(6, 2).water = { depth: 0, color: 'clear' };
    at(7, 2).water = { depth: 2.6, current: { angle: 10, speed: 0 } };
    at(0, 0).water = { depth: 3, color: 'clear' }; // a wall
    const back = normalizeProject(raw).project.levels[0].floors[0].cells;
    expect(back[2 * w + 5].water).toEqual({ depth: 64, color: 'clear', current: { angle: 270, speed: 8 } });
    expect(back[2 * w + 6].water).toBeUndefined();
    expect(back[2 * w + 7].water).toEqual({ depth: 3, color: 'clear' });
    expect(back[0].water).toBeUndefined();
  });

  it('changes only what a patch names', () => {
    const shallow = patchWater(undefined, {});
    expect(shallow).toEqual({ depth: SHALLOW_DEPTH, color: 'clear' });
    const deep = patchWater(shallow, { depth: 'deep', color: 'sewer', current: { angle: -90, speed: 1.25 }, hazard: 'slime', sink: true });
    expect(deep).toEqual({ depth: DEEP_DEPTH, color: 'sewer', current: { angle: 270, speed: 1.3 }, hazard: 'slime', sink: true });
    expect(patchWater(deep, { current: null, hazard: null, sink: false })).toEqual({ depth: DEEP_DEPTH, color: 'sewer' });
    expect(patchWater(deep, { depth: 500 }).depth).toBe(64);
    expect(currentAngle('north')).toBe(270);
    expect(currentAngle('South')).toBe(90);
    expect(currentAngle(45)).toBe(45);
  });

  it('counts as a change to a cell', () => {
    const l = pool();
    const a = l.floors[0].cells[idx(l, 6, 3)];
    expect(cellsEqual(a, { ...a, water: { depth: 16, color: 'clear' } })).toBe(true);
    expect(cellsEqual(a, { ...a, water: { depth: 16, color: 'murky' } })).toBe(false);
    expect(cellsEqual(a, { ...a, water: { depth: 16, color: 'clear', current: { angle: 0, speed: 1 } } })).toBe(false);
    const { water: _w, ...dry } = a;
    expect(cellsEqual(a, dry)).toBe(false);
  });
});

describe('where swimmers can go', () => {
  it('lets the player swim up and climb out of a deep pool, but not out of a dry pit', () => {
    const l = pool();
    const space = buildSpace(l);
    const s = cellSpan(space, 0, 6, 3);
    expect(space.waterTop[s]).toBe(0);
    expect(space.swimTop[s]).toBe(-2);
    // Shallow water: a surface, but nobody swims in it.
    const ch = cellSpan(space, 0, 10, 3);
    expect(space.waterTop[ch]).toBe(3);
    expect(Number.isNaN(space.swimTop[ch])).toBe(true);
    // Out of the pool onto the floor beside it.
    expect(canStepSpans(space, s, cellSpan(space, 0, 4, 3))).toBe(true);
    expect(reachableFromStart(l, space)![0][idx(l, 13, 5)]).toBe(1);
    // Drained, the pit is a trap: the far side is still reachable around it, but not from inside.
    const dry = on(l, (f) => updateCells(f, area(l, 5, 8, 2, 5), (c) => ({ ...c, water: undefined })));
    const drySpace = buildSpace(dry);
    expect(canStepSpans(drySpace, cellSpan(drySpace, 0, 6, 3), cellSpan(drySpace, 0, 4, 3))).toBe(false);
  });

  it('lets someone wading haul themselves up a side higher than a step', () => {
    // The channel dug 3 down (as painting water does): its side is 3 steps, one more than a step.
    let l = pool();
    l = on(l, (f) => updateCells(f, area(l, 10, 11, 1, 6), (c) => ({ ...c, floorHeight: -3 })));
    const space = buildSpace(l);
    const ch = cellSpan(space, 0, 10, 3);
    expect(space.climbTop[ch]).toBe(-2);
    expect(canStepSpans(space, ch, cellSpan(space, 0, 9, 3))).toBe(true);
    const mover = new Mover(space, () => []);
    const p = { x: 10.5, y: 3.5, z: -3, vz: 0, onGround: true };
    for (let i = 0; i < 30; i++) mover.move(p, -0.05, 0, 1 / 60, null, space.climbTop[ch] - p.z);
    expect(p.z).toBe(0);
    expect(p.x).toBeLessThan(10);
    // Without the water, the same side is too high.
    const dry = on(l, (f) => updateCells(f, area(l, 10, 11, 1, 6), (c) => ({ ...c, water: undefined })));
    const drySpace = buildSpace(dry);
    expect(canStepSpans(drySpace, cellSpan(drySpace, 0, 10, 3), cellSpan(drySpace, 0, 9, 3))).toBe(false);
  });

  it('joins an underwater passage to the pool it opens off', () => {
    // A passage at x 9, y 3: floor −16, ceiling −8 (8 tall), flooded right up to the pool's surface.
    let l = pool();
    l = on(l, (f) => updateCells(f, [idx(l, 9, 3)], (c) => ({ ...c, floorHeight: -16, ceilingHeight: -8, water: { depth: 16, color: 'clear' } })));
    const space = buildSpace(l);
    const p = cellSpan(space, 0, 9, 3);
    expect(space.waterTop[p]).toBe(0);
    // Flooded to the ceiling: a swimmer fits only with their head under.
    expect(space.swimTop[p]).toBe(-14);
    expect(canStepSpans(space, cellSpan(space, 0, 8, 3), p)).toBe(true);
    expect(underWater(space, 9.5, 3.5, -10)).not.toBeNull();
  });
});

describe('swimming', () => {
  it('floats up to the top, climbs out and stays out', () => {
    const space = buildSpace(pool());
    const mover = new Mover(space, () => []);
    const p = { x: 6.5, y: 3.5, z: -12, vz: 12, onGround: false };
    const w = waterIn(space, p.x, p.y, p.z)!;
    expect(w.deep).toBe(true);
    for (let i = 0; i < 120; i++) mover.swim(p, 0, 0, 1 / 60, w.swimTop);
    expect(p.z).toBeCloseTo(-2);
    // Swim west to the edge: at the top, the floor beside the pool is within a step.
    for (let i = 0; i < 90 && p.x > 4.4; i++) mover.swim(p, -0.05, 0, 1 / 60, w.swimTop);
    expect(p.x).toBeLessThan(4.5);
    expect(p.z).toBe(0);
    expect(waterIn(space, p.x, p.y, p.z)).toBeNull();
  });

  it('cannot float above the surface or below the floor', () => {
    const space = buildSpace(pool());
    const mover = new Mover(space, () => []);
    const p = { x: 6.5, y: 3.5, z: -5, vz: -40, onGround: false };
    for (let i = 0; i < 60; i++) mover.swim(p, 0, 0, 1 / 60, -2);
    expect(p.z).toBe(-16);
    expect(p.onGround).toBe(true);
    p.vz = 40;
    for (let i = 0; i < 60; i++) mover.swim(p, 0, 0, 1 / 60, -2);
    expect(p.z).toBe(-2);
  });

  it('knows shallow water from deep, and dry land', () => {
    const space = buildSpace(pool());
    expect(waterIn(space, 10.5, 3.5, 0)).toMatchObject({ deep: false, top: 3 });
    expect(waterIn(space, 2.5, 3.5, 0)).toBeNull();
    expect(waterIn(space, 6.5, 3.5, -16)).toMatchObject({ deep: true, top: 0 });
    // Feet at the surface are out of the water.
    expect(waterIn(space, 6.5, 3.5, 0)).toBeNull();
  });
});
