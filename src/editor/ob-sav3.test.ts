/**
 * SAV-3 (OLDBUG): an AI request (an async sfm.batch) fails while the owner works. Only the request's own
 * changes go: every step of the owner's stays as they made it, whole where it met the request's work.
 */
import { describe, expect, test } from 'vitest';
import { EditorStore, type EditorState } from './store';
import { createRoom, paintCells } from '../project/ops';
import { createPresetRoom, ROOM_PRESETS } from '../project/presets';
import { createProjectFromTemplate } from '../project/templates';
import { changedParts, onlyErases, withinReach } from './merge';
import { replaceLevel } from './store';
import type { Floor, Project } from '../project/types';

const look = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

function open(): EditorStore {
  const s = new EditorStore();
  const p = createProjectFromTemplate('SAV-3', 'empty');
  const inner = s as unknown as { state: EditorState };
  inner.state = { ...inner.state, screen: 'editor', project: p, savedProject: p, levelId: p.levels[0].id, floorId: p.levels[0].floors[0].id };
  return s;
}

const grid = (p: Project, x0 = 1, y0 = 2, x1 = 15, y1 = 11) => {
  const f = p.levels[0].floors[0];
  const out: string[] = [];
  for (let y = y0; y <= y1; y++) {
    let row = '';
    for (let x = x0; x <= x1; x++) {
      const k = f.cells[y * f.width + x].kind;
      row += k === 'empty' ? '.' : k[0];
    }
    out.push(row);
  }
  return out;
};
const things = (p: Project) => p.levels[0].floors[0].things.length;

/** The AI request: its first change is made while its code runs, then it waits (the owner may work). */
function request(s: EditorStore, first: (f: Floor) => Floor) {
  const h = s.beginBatch('AI: request');
  s.runBatch(h, () => s.asScript(() => s.editFloor('AI step', first)));
  s.markBatchAsync(h);
  return h;
}

const storage = ROOM_PRESETS.find((p) => /storage/i.test(p.id))?.id ?? ROOM_PRESETS[0].id;

describe('SAV-3: a failed request takes back only its own changes', () => {
  test('a furnished room drawn over the waiting request’s room is whole, furniture and all, as drawn on its own', () => {
    const alone = open();
    alone.editFloor('Draw storage', (f) => createPresetRoom(f, { x: 6, y: 3, w: 8, h: 7 }, storage, look));
    const s = open();
    const h = request(s, (f) => createRoom(f, { x: 2, y: 3, w: 8, h: 6 }, look));
    s.editFloor('Draw storage', (f) => createPresetRoom(f, { x: 6, y: 3, w: 8, h: 7 }, storage, look));
    expect(grid(s.getState().project!)).not.toEqual(grid(alone.getState().project!));
    s.endBatch(false, h);
    expect(grid(s.getState().project!)).toEqual(grid(alone.getState().project!));
    expect(things(s.getState().project!)).toBe(things(alone.getState().project!));
    s.undo();
    expect(grid(s.getState().project!).join('')).not.toContain('w');
  });

  test('a batch inside the request fails while the owner’s room overlaps its room: the owner’s room is whole; the outer request goes on', () => {
    const alone = open();
    alone.editFloor('Draw room', (f) => createRoom(f, { x: 6, y: 3, w: 8, h: 7 }, look));
    const s = open();
    const outer = s.beginBatch('AI: outer');
    s.runBatch(outer, () => s.asScript(() => s.editFloor('AI step', (f) => createRoom(f, { x: 30, y: 3, w: 6, h: 6 }, look))));
    const inner = s.beginBatch('AI: inner');
    s.runBatch(inner, () => s.asScript(() => s.editFloor('AI step', (f) => createRoom(f, { x: 2, y: 3, w: 8, h: 6 }, look))));
    s.markBatchAsync(inner);
    s.markBatchAsync(outer);
    s.editFloor('Draw room', (f) => createRoom(f, { x: 6, y: 3, w: 8, h: 7 }, look));
    s.endBatch(false, inner);
    expect(grid(s.getState().project!)).toEqual(grid(alone.getState().project!));
    expect(grid(s.getState().project!, 30, 3, 35, 8).join('')).toContain('w'); // the outer request's room stays
    s.endBatch(false, outer);
    expect(grid(s.getState().project!)).toEqual(grid(alone.getState().project!));
    expect(grid(s.getState().project!, 30, 3, 35, 8).join('')).not.toContain('w');
    s.undo(); // the owner's room: back to an empty map, with nothing of the request
    expect(grid(s.getState().project!).join('') + grid(s.getState().project!, 30, 3, 35, 8).join('')).not.toMatch(/[wf]/);
  });

  test('the owner erases what the request drew (over part of their own room): when it fails, their room is as before the request, and they are told', () => {
    const s = open();
    s.editFloor('Draw room', (f) => createRoom(f, { x: 2, y: 3, w: 10, h: 8 }, look));
    const mine = grid(s.getState().project!, 1, 2, 22, 12);
    const h = request(s, (f) => createRoom(f, { x: 8, y: 5, w: 12, h: 6 }, look));
    const rect: { x: number; y: number }[] = [];
    for (let y = 5; y <= 10; y++) for (let x = 8; x <= 19; x++) rect.push({ x, y });
    s.editFloor('Erase', (f) => paintCells(f, rect, { mode: 'erase' }));
    s.endBatch(false, h);
    expect(grid(s.getState().project!, 1, 2, 22, 12)).toEqual(mine);
    expect(s.getState().log.at(-1)?.message).toContain('that erasing went with it');
  });

  test('a fill-like step next to the request’s change keeps exactly what it changed (it is not done again over a bigger area)', () => {
    const s = open();
    s.editFloor('Draw room', (f) => createRoom(f, { x: 2, y: 2, w: 20, h: 8 }, look));
    const at = (x: number, y: number) => {
      const f = s.getState().project!.levels[0].floors[0];
      return f.cells[y * f.width + x].floor;
    };
    const half: { x: number; y: number }[] = [];
    for (let y = 3; y <= 8; y++) for (let x = 13; x <= 20; x++) half.push({ x, y });
    const h = request(s, (f) => paintCells(f, half, { mode: 'floor', texture: 'floor_wood', ceiling: 'ceil_panels' }));
    // The owner's fill reads the map: on the map without the request's paint it would fill the whole room.
    const fill = (f: Floor) => {
      const cells: { x: number; y: number }[] = [];
      for (let y = 3; y <= 8; y++) for (let x = 3; x <= 20; x++) if (f.cells[y * f.width + x].floor === 'floor_concrete') cells.push({ x, y });
      return paintCells(f, cells, { mode: 'floor', texture: 'floor_tiles', ceiling: 'ceil_panels' });
    };
    s.editFloor('Fill', fill);
    s.endBatch(false, h);
    expect([at(5, 5), at(12, 5), at(13, 5), at(20, 5)]).toEqual(['floor_tiles', 'floor_tiles', 'floor_concrete', 'floor_concrete']);
  });

  test('a step whose function gives what it made then (not what it would make now) is not done again: the request’s erase still comes out', () => {
    const s = open();
    s.editFloor('Draw rooms', (f) => createRoom(createRoom(f, { x: 2, y: 2, w: 8, h: 8 }, look), { x: 14, y: 2, w: 8, h: 8 }, look));
    const both = grid(s.getState().project!, 1, 1, 22, 10);
    const roomA: { x: number; y: number }[] = [];
    for (let y = 2; y <= 9; y++) for (let x = 2; x <= 9; x++) roomA.push({ x, y });
    const h = request(s, (f) => paintCells(f, roomA, { mode: 'erase' }));
    const floor = s.getState().project!.levels[0].floors[0];
    const roomB: { x: number; y: number }[] = [];
    for (let y = 3; y <= 8; y++) for (let x = 15; x <= 20; x++) roomB.push({ x, y });
    const made = paintCells(floor, roomB, { mode: 'floor', texture: 'floor_tiles', ceiling: 'ceil_panels' });
    s.editFloor('Restyle', () => made); // what it made then, whatever floor it is given
    s.endBatch(false, h);
    expect(grid(s.getState().project!, 1, 1, 22, 10)).toEqual(both);
    const f = s.getState().project!.levels[0].floors[0];
    expect(f.cells[5 * f.width + 17].floor).toBe('floor_tiles');
  });

  test('the request fails during a paint stroke: what the stroke painted stays, it goes on, and Ctrl+Z never brings the request’s room back', () => {
    const s = open();
    s.editFloor('Draw room', (f) => createRoom(f, { x: 2, y: 2, w: 20, h: 8 }, look));
    const h = request(s, (f) => createRoom(f, { x: 2, y: 14, w: 6, h: 6 }, look));
    const wall = (x: number) => (f: Floor) => paintCells(f, [{ x, y: 5 }], { mode: 'wall', texture: 'wall_concrete' });
    s.beginStroke('Wall');
    for (let x = 4; x <= 10; x++) s.strokeFloor(wall(x));
    s.endBatch(false, h);
    for (let x = 11; x <= 18; x++) s.strokeFloor(wall(x));
    s.endStroke();
    const row = () => grid(s.getState().project!, 2, 5, 21, 5)[0];
    const ai = () => grid(s.getState().project!, 2, 14, 2, 14)[0];
    expect({ row: row(), ai: ai() }).toEqual({ row: `wf${'w'.repeat(15)}ffw`, ai: '.' });
    s.undo();
    expect({ row: row(), ai: ai() }).toEqual({ row: `w${'f'.repeat(18)}w`, ai: '.' });
  });

  test('the owner draws on a map the request added: that map stays with their room, and they are told', () => {
    const s = open();
    const h = s.beginBatch('AI: request');
    let id = '';
    s.runBatch(h, () =>
      s.asScript(() =>
        s.edit('Add map', (p) => {
          const copy = { ...p.levels[0], id: 'lvl_fromtheai', name: 'Map from the AI' };
          id = copy.id;
          return { ...p, levels: [...p.levels, copy] };
        }),
      ),
    );
    s.markBatchAsync(h);
    s.edit(
      'Draw room',
      (p) => replaceLevel(p, id, (l) => ({ ...l, floors: [createRoom(l.floors[0], { x: 4, y: 4, w: 8, h: 6 }, look), ...l.floors.slice(1)] })),
      id,
    );
    s.endBatch(false, h);
    const p = s.getState().project!;
    expect(p.levels.find((l) => l.id === id)?.floors[0].cells.some((c) => c.kind === 'wall')).toBe(true);
    expect(s.getState().log.at(-1)?.message).toContain('kept with them');
  });

  test('changedParts, onlyErases and withinReach', () => {
    const p = createProjectFromTemplate('Parts', 'empty');
    const f = p.levels[0].floors[0];
    const q = replaceLevel(p, p.levels[0].id, (l) => ({ ...l, floors: [createRoom(f, { x: 2, y: 2, w: 4, h: 4 }, look)] }));
    const made = changedParts(p, q);
    expect(made).toHaveLength(16);
    expect(made.every((c) => c.cell && c.x! >= 2 && c.x! <= 5)).toBe(true);
    expect(changedParts({ ...p, updatedAt: 1 }, { ...p, updatedAt: 2 })).toEqual([]);
    const erased = changedParts(q, p);
    expect(onlyErases(erased)).toBe(true);
    expect(onlyErases(made)).toBe(false);
    expect(withinReach(made.slice(0, 3), made)).toBe(true);
    const far = replaceLevel(p, p.levels[0].id, (l) => ({ ...l, floors: [createRoom(f, { x: 30, y: 30, w: 4, h: 4 }, look)] }));
    expect(withinReach(changedParts(p, far), made)).toBe(false);
  });
});
