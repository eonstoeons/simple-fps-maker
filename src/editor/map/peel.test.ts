import { describe, expect, it } from 'vitest';
import { createLevel } from '../../project/defaults';
import { createRoom, createStairs, placeDoor, placeThing } from '../../project/ops';
import { replaceFloor } from '../../project/maps';
import type { Level } from '../../project/types';
import { peelCell, PEEL_FLOOR_TEXT } from './peel';

const BRUSH = { floor: 'floor_concrete', ceiling: 'ceil_panels' };

function room(): Level {
  const level = createLevel('Peel', 24, 24);
  let f = createRoom(level.floors[0], { x: 2, y: 2, w: 16, h: 12 }, { wall: 'wall_concrete', floor: 'floor_wood', ceiling: 'ceil_panels' });
  f = placeThing(f, 'enemy_zombie', { x: 6, y: 6 });
  f = placeDoor(f, { x: 8, y: 2 }, { texture: 'door_metal', key: null });
  f = createStairs(f, { x: 4, y: 10 }, { x: 8, y: 10 }, { direction: 'up', width: 1, stepHeight: 1, floor: 'floor_wood', ceiling: 'ceil_panels', wall: 'wall_concrete', step: 'trim_step' });
  return replaceFloor(level, f);
}

/** Peel cell (x, y) of floor 0 until nothing is left: the kinds of the layers, top first. */
function peelAll(level: Level, x: number, y: number): string[] {
  const out: string[] = [];
  for (let n = 0; n < 8; n++) {
    const p = peelCell(level, 0, { x, y }, BRUSH);
    if (!p) break;
    out.push(p.kind);
    level = p.edit(level);
  }
  return out;
}

describe('the Eraser, one layer at a time', () => {
  it('takes objects, then the bare floor last', () => {
    expect(peelAll(room(), 6, 6)).toEqual(['objects', 'floor']);
  });
  it('a door leaves a doorway, then the floor', () => {
    expect(peelAll(room(), 8, 2)).toEqual(['door', 'floor']);
  });
  it('a wall opens up to floor like the floor beside it, then the floor', () => {
    const level = room();
    const p = peelCell(level, 0, { x: 2, y: 6 }, BRUSH)!;
    expect(p.kind).toBe('wall');
    const c = p.edit(level).floors[0].cells[6 * 24 + 2];
    expect([c.kind, c.floor, c.floorHeight]).toEqual(['floor', 'floor_wood', 0]);
    expect(peelAll(level, 2, 6)).toEqual(['wall', 'floor']);
  });
  it('stairs flatten as a whole, then the floor; the hover words for the last layer', () => {
    const level = room();
    const p = peelCell(level, 0, { x: 6, y: 10 }, BRUSH)!;
    expect(p.kind).toBe('stairs');
    expect(p.cells?.length).toBeGreaterThanOrEqual(4);
    const flat = p.edit(level).floors[0];
    expect([4, 5, 6, 7, 8].map((x) => flat.cells[10 * 24 + x].floorHeight)).toEqual([0, 0, 0, 0, 0]);
    expect(peelCell(p.edit(level), 0, { x: 6, y: 10 }, BRUSH)?.text).toBe(PEEL_FLOOR_TEXT);
  });
  it('empty space has nothing to take', () => {
    expect(peelCell(room(), 0, { x: 20, y: 20 }, BRUSH)).toBeNull();
  });
});

describe('the 3D view deletes (one rule for the Eraser, Delete and the menu)', () => {
  it('an outer wall becomes empty space (the edge of the level), nothing is built behind it', () => {
    const level = room();
    const p = peelCell(level, 0, { x: 2, y: 6 }, BRUSH, { x: 3, y: 6 }, '3d')!;
    expect(p.kind).toBe('wall');
    expect(p.text).toMatch(/outer wall/);
    const after = p.edit(level).floors[0];
    expect(after.cells[6 * after.width + 2].kind).toBe('empty');
    expect(after.cells[6 * after.width + 1].kind).toBe('empty');
    // Every other cell is as it was.
    expect(after.cells.filter((c, i) => c !== level.floors[0].cells[i]).length).toBe(1);
  });
  it('a wall between two open floors opens up to floor', () => {
    let level = room();
    // A wall across the room at x 12.
    const f = level.floors[0];
    level = replaceFloor(level, { ...f, cells: f.cells.map((c, i) => (i % f.width === 12 && Math.floor(i / f.width) === 6 ? { ...c, kind: 'wall' as const } : c)) });
    const p = peelCell(level, 0, { x: 12, y: 6 }, BRUSH, null, '3d')!;
    expect(p.text).toBe('Erase: this wall (it opens up to floor)');
    expect(p.edit(level).floors[0].cells[6 * f.width + 12]).toMatchObject({ kind: 'floor', floor: 'floor_wood' });
  });
  it('without its objects layer (a selected cell): the cell itself', () => {
    expect(peelCell(room(), 0, { x: 6, y: 6 }, BRUSH, null, '3d', false)?.kind).toBe('floor');
    expect(peelCell(room(), 0, { x: 6, y: 6 }, BRUSH, null, '3d')?.kind).toBe('objects');
  });
  it('the map keeps its own rule (an outer wall opens up to floor there)', () => {
    const level = room();
    expect(peelCell(level, 0, { x: 2, y: 6 }, BRUSH)?.edit(level).floors[0].cells[6 * 24 + 2].kind).toBe('floor');
  });
});
