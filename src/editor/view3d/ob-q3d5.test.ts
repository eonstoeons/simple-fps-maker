import { describe, expect, test } from 'vitest';
import { DEFAULT_TEXTURES, createLevel } from '../../project/defaults';
import { createRoom } from '../../project/ops';
import { buildSpace } from '../../project/space';
import type { Level } from '../../project/types';
import { UNIT } from '../../runtime/mesh';
import { pickFace, type Ray } from './pick';

/**
 * Q3D-5 (DQA-2): the top stair of stairs from the ground floor is level with Floor 2's floor. The space model gives
 * that one surface to the ground floor; from Floor 2 it is Floor 2's own floor.
 */
function stairsUp(upOpen: boolean): Level {
  const level = createLevel('Q3D-5', 20, 12);
  const ground = createRoom(level.floors[0], { x: 2, y: 2, w: 8, h: 6 }, { ...DEFAULT_TEXTURES, floorHeight: 0, ceilingHeight: 8 });
  const up = createRoom({ ...level.floors[0], id: 'upstairs', name: 'Floor 2', elevation: 12 }, { x: 2, y: 2, w: 8, h: 6 }, { ...DEFAULT_TEXTURES, floorHeight: 0, ceilingHeight: 8 });
  const i = 4 * ground.width + 4;
  // The top stair: a ground-floor cell raised to Floor 2's floor, its ceiling Floor 2's.
  const cells = ground.cells.map((c, k) => (k === i && c.kind === 'floor' ? { ...c, floorHeight: 12, ceilingHeight: 20 } : c));
  const upCells = up.cells.map((c, k) => (k === i && c.kind === 'floor' && upOpen ? { ...c, floor: 'open' } : c));
  return { ...level, floors: [{ ...ground, cells }, { ...up, cells: upCells }] };
}
const down: Ray = { o: [4.5, 15 * UNIT, 4.5], d: [0, -1, 0] };

describe('Q3D-5: a floor level with the floor of the storey being edited', () => {
  test('from Floor 2, the solid floor over the top stair is Floor 2s; from the ground floor, the stair', () => {
    const level = stairsUp(false);
    const space = buildSpace(level);
    expect(pickFace(level, space, down, undefined, 1)).toMatchObject({ face: 'floor', floor: 1, cell: { x: 4, y: 4 }, bottom: 12 });
    expect(pickFace(level, space, down, undefined, 0)).toMatchObject({ face: 'floor', floor: 0, cell: { x: 4, y: 4 } });
    expect(pickFace(level, space, down)).toMatchObject({ face: 'floor', floor: 0 });
  });

  test('Floor 2 open over the top stair: the stair is what is seen, from any storey', () => {
    const level = stairsUp(true);
    const space = buildSpace(level);
    expect(pickFace(level, space, down, undefined, 1)).toMatchObject({ face: 'floor', floor: 0, cell: { x: 4, y: 4 } });
  });

  test('a plain Floor 2 floor elsewhere is still Floor 2s, whichever storey is edited', () => {
    const level = stairsUp(false);
    const space = buildSpace(level);
    const ray: Ray = { o: [6.5, 15 * UNIT, 5.5], d: [0, -1, 0] };
    for (const editing of [-1, 0, 1]) expect(pickFace(level, space, ray, undefined, editing)).toMatchObject({ face: 'floor', floor: 1, cell: { x: 6, y: 5 } });
  });
});
