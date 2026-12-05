import { describe, expect, it } from 'vitest';
import { createLevel } from './defaults';
import { createCorridor, createRoom, createStairs, paintCells, placeDoor, setPlayerStart } from './ops';
import { buildTemplateLevel } from './templates';
import { canStep, reachableFromStart, validateLevel } from './validate';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const known = (id: string) => !id.startsWith('missing');
const ids = (l: ReturnType<typeof createLevel>) => validateLevel(l, known).map((p) => p.id.split(':')[0]);

describe('validateLevel', () => {
  it('asks for floor and a player start on an empty map', () => {
    expect(ids(createLevel('t', 10, 10))).toEqual(['no-start', 'no-floor']);
  });

  it('is happy with the starter templates', () => {
    for (const t of ['starter-room', 'two-rooms'] as const) {
      const problems = validateLevel(buildTemplateLevel(t), () => true);
      expect(problems.filter((p) => p.severity !== 'info'), t).toEqual([]);
    }
  });

  it('flags a start inside a wall', () => {
    let l = createRoom(createLevel('t', 10, 10), { x: 0, y: 0, w: 5, h: 5 }, tex);
    l = setPlayerStart(l, { x: 0, y: 0 });
    expect(ids(l)).toContain('start-in-wall');
  });

  it('finds rooms that are not connected', () => {
    let l = createLevel('t', 30, 10);
    l = createRoom(l, { x: 0, y: 0, w: 6, h: 6 }, tex);
    l = createRoom(l, { x: 10, y: 0, w: 6, h: 6 }, tex);
    l = setPlayerStart(l, { x: 2, y: 2 });
    const p = validateLevel(l, known).find((q) => q.id.startsWith('unreachable'))!;
    expect(p.cells).toHaveLength(16);
    expect(p.at).toEqual({ x: 11, y: 1 });
    l = createCorridor(l, { x: 3, y: 3 }, { x: 12, y: 3 }, { ...tex, width: 1, bend: 'horizontal-first' });
    expect(ids(l)).not.toContain('unreachable');
  });

  it('treats a ledge higher than 2 steps as unreachable but stairs as fine', () => {
    let l = createLevel('t', 30, 10);
    l = createRoom(l, { x: 0, y: 0, w: 6, h: 7 }, tex);
    l = createRoom(l, { x: 9, y: 0, w: 6, h: 7 }, { ...tex, floorHeight: 4, ceilingHeight: 12 });
    l = createCorridor(l, { x: 3, y: 3 }, { x: 11, y: 3 }, { ...tex, width: 1, bend: 'horizontal-first', floorHeight: 0 });
    l = setPlayerStart(l, { x: 2, y: 2 });
    expect(ids(l)).toContain('unreachable');
    l = createStairs(l, { x: 6, y: 3 }, { x: 9, y: 3 }, {
      width: 1, stepHeight: 1, direction: 'up', floor: 'floor_concrete', ceiling: 'ceil_panels', wall: 'wall_concrete', step: 'trim_step',
    });
    expect(ids(l)).not.toContain('unreachable');
  });

  it('can drop down but not climb back up a high ledge', () => {
    const lowCell = { kind: 'floor', floorHeight: 0, ceilingHeight: 16 } as never;
    const highCell = { kind: 'floor', floorHeight: 5, ceilingHeight: 13 } as never;
    expect(canStep(highCell, lowCell)).toBe(true);
    expect(canStep(lowCell, highCell)).toBe(false);
  });

  it('warns about missing textures, low ceilings and doors outside walls', () => {
    let l = createRoom(createLevel('t', 12, 12), { x: 0, y: 0, w: 8, h: 8 }, { ...tex, floor: 'missing_floor' });
    l = setPlayerStart(l, { x: 2, y: 2 });
    l = placeDoor(l, { x: 4, y: 4 }, { texture: 'door_metal', key: null });
    l = { ...l, cells: l.cells.map((c, i) => (i === 5 * 12 + 5 ? { ...c, ceilingHeight: c.floorHeight + 2 } : c)) };
    const found = ids(l);
    expect(found).toContain('missing-texture');
    expect(found).toContain('low-ceiling');
    expect(found).toContain('door-frame');
  });

  it('notes floor that touches empty space', () => {
    let l = paintCells(createLevel('t', 8, 8), [{ x: 3, y: 3 }], { mode: 'floor', texture: 'floor_concrete', ceiling: 'ceil_panels' });
    l = setPlayerStart(l, { x: 3, y: 3 });
    expect(ids(l)).toEqual(['open-to-void']);
    expect(reachableFromStart(l)![3 * 8 + 3]).toBe(1);
  });
});
