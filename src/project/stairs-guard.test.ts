/**
 * Guard for the 3D staircase overhaul (STAIR, 2026-12-08): stairs that climb to the floor above, and stairs with no
 * solid floor over them, are built exactly as before the overhaul. The generator's stairwells (VERT, storeys.ts:
 * width 2, tall steps, an opening floor brush, up to the next floor), the sfm API's "next floor" stairs and the
 * editor's drags up to Floor 2. Each result is hashed; the hashes were taken on the code before any change
 * (tag pre-3d-staircase-builder).
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from './defaults';
import { addFloor, editFloor, setMapPlayerStart } from './maps';
import { createRoom, updateCells, type StairsOptions } from './ops';
import { buildStairs, stairsUpTo } from './stairs';
import { FLOOR_SPACING, OPEN, type Floor, type Level } from './types';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const S: StairsOptions = { width: 1, stepHeight: 1, direction: 'up', floor: 'floor_tile', ceiling: 'ceil_panels', wall: 'wall_brick', step: 'trim_step' };
const on = (l: Level, f: number, fn: (fl: Floor) => Floor) => editFloor(l, l.floors[f].id, fn);

function twoStoreys(): Level {
  let l = addFloor(createLevel('t', 30, 16), 'top', 'Floor 2').level;
  l = on(l, 0, (f) => createRoom(f, { x: 0, y: 0, w: 28, h: 14 }, tex));
  l = on(l, 1, (f) => createRoom(f, { x: 0, y: 0, w: 28, h: 14 }, tex));
  return setMapPlayerStart(l, l.floors[0].id, { x: 2, y: 2 }, 0);
}

/** FNV-1a over the cells and things of every floor (ids left out: they are random). */
function hash(l: Level): string {
  const s = JSON.stringify(l.floors.map((f) => [f.elevation, f.cells, f.things.map((t) => [t.type, t.x, t.y, t.angle])]));
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}

function cases(): Record<string, Level> {
  const out: Record<string, Level> = {};
  const l = twoStoreys();
  // The generator's stairwell call (storeys.ts): 2 wide, steps of 2, the opening brush, exactly up to the next floor.
  out.generator = buildStairs(
    l,
    0,
    { x: 6, y: 6 },
    { x: 10, y: 6 },
    {
      width: 2,
      stepHeight: 2,
      direction: 'up',
      floor: OPEN,
      ceiling: 'ceil_panels',
      wall: 'wall_concrete',
      step: 'trim_step',
      targetHeight: FLOOR_SPACING,
    },
  ).level;
  // The sfm API's "next floor" stairs (automation.ts createStairs).
  out.api = buildStairs(l, 0, { x: 4, y: 9 }, { x: 5, y: 9 }, { ...S, targetHeight: FLOOR_SPACING }).level;
  // The editor's drag up to Floor 2 (handStairs on Auto): low steps 1 wide, tall steps 3 wide.
  const upTo = stairsUpTo(l, 0, { x: 4, y: 7 }, { x: 15, y: 7 });
  out.dragLow = buildStairs(l, 0, { x: 4, y: 7 }, { x: 15, y: 7 }, { ...S, meet: true, upTo }).level;
  out.dragTall3 = buildStairs(l, 0, { x: 4, y: 7 }, { x: 15, y: 7 }, { ...S, width: 3, stepHeight: 2, meet: true, upTo }).level;
  // Stairs that stay low under Floor 2 (top + 8 within the storey): nothing to cap.
  const low = on(l, 0, (f) => updateCells(f, [3 * 30 + 12, 3 * 30 + 13], (c) => ({ ...c, floorHeight: 2 })));
  out.lowUnder = buildStairs(low, 0, { x: 8, y: 3 }, { x: 12, y: 3 }, { ...S, meet: true }).level;
  // One floor only: stairs up to a platform at 6 (no floor above to cap against).
  let one = createLevel('t', 30, 16);
  one = on(one, 0, (f) => createRoom(f, { x: 0, y: 0, w: 28, h: 14 }, tex));
  one = on(one, 0, (f) => updateCells(f, [6 * 30 + 20, 6 * 30 + 21, 6 * 30 + 22], (c) => ({ ...c, floorHeight: 6 })));
  out.single = buildStairs(one, 0, { x: 10, y: 6 }, { x: 20, y: 6 }, { ...S, meet: true }).level;
  return out;
}

const BEFORE: Record<string, string> = {
  generator: '34f6c64e',
  api: 'e0041b4e',
  dragLow: '72e21440',
  dragTall3: 'c27bcbe0',
  lowUnder: 'c1217b23',
  single: '15906b0a',
};

describe('stairs built as before the overhaul', () => {
  it('up to the floor above, low under it, and with nothing above: the same cells', () => {
    const got = Object.fromEntries(Object.entries(cases()).map(([k, l]) => [k, hash(l)]));
    if (!Object.keys(BEFORE).length) console.log(JSON.stringify(got));
    expect(got).toEqual(BEFORE);
  });
});
