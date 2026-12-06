import { describe, expect, test } from 'vitest';
import { EditorStore, type EditorState } from '../editor/store';
import { createRoom, placeThing } from '../project/ops';
import { createProjectFromTemplate } from '../project/templates';
import { describeChanges } from './changes';

const look = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

/** A store with a project open (without browser storage). */
function openStore() {
  const s = new EditorStore();
  const p = createProjectFromTemplate('Batch test', 'empty');
  // Put the project in place directly: opening it the usual way loads its pictures, which needs a browser.
  const inner = s as unknown as { state: EditorState };
  inner.state = { ...inner.state, project: p, savedProject: p, levelId: p.levels[0].id, floorId: p.levels[0].floors[0].id };
  return { s, p };
}

const room = (s: EditorStore, x: number) => s.editFloor('Draw room', (f) => createRoom(f, { x, y: 2, w: 6, h: 6 }, look));

describe('store batches', () => {
  test('every change in a batch is one undo step with its label', () => {
    const { s, p } = openStore();
    s.beginBatch('AI: two rooms');
    room(s, 2);
    room(s, 10);
    expect(s.getState().past).toHaveLength(0);
    const before = s.endBatch(true);
    expect(before).toBe(p);
    expect(s.getState().past.map((e) => e.label)).toEqual(['AI: two rooms']);
    s.undo();
    expect(s.getState().project).toBe(p);
    s.redo();
    expect(s.getState().project).not.toBe(p);
  });

  test('a batch that is not kept puts everything back, with no undo step', () => {
    const { s, p } = openStore();
    room(s, 20);
    const after = s.getState().project;
    s.beginBatch('AI: oops');
    room(s, 2);
    room(s, 10);
    expect(s.endBatch(false)).toBeNull();
    expect(s.getState().project).toBe(after);
    expect(s.getState().past.map((e) => e.label)).toEqual(['Draw room']);
    expect(s.getState().past[0].project).toBe(p);
  });

  test('a failed inner batch undoes only its own changes', () => {
    const { s } = openStore();
    s.beginBatch('outer');
    room(s, 2);
    const mid = s.getState().project;
    s.beginBatch('inner');
    room(s, 10);
    s.endBatch(false);
    expect(s.getState().project).toBe(mid);
    expect(s.inBatch).toBe(true);
    s.endBatch(true);
    expect(s.inBatch).toBe(false);
    expect(s.getState().past.map((e) => e.label)).toEqual(['outer']);
  });

  test('undo and redo wait until the batch ends; a batch that changed nothing adds no step', () => {
    const { s } = openStore();
    room(s, 2);
    s.beginBatch('nothing');
    s.undo();
    expect(s.getState().past).toHaveLength(1);
    expect(s.endBatch(true)).toBeNull();
    expect(s.getState().past).toHaveLength(1);
  });
});

describe('describeChanges', () => {
  test('lists floors, cells and objects added, removed and changed', () => {
    const { s, p } = openStore();
    room(s, 2);
    s.editFloor('Place', (f) => placeThing(f, 'enemy_zombie', { x: 4, y: 4 }, 0, 'thg_z'));
    const mid = s.getState().project!;
    const rec = describeChanges('AI: test', p, mid);
    expect(rec.ok).toBe(true);
    expect(rec.floors).toHaveLength(1);
    const f = rec.floors[0];
    expect(f.status).toBe('changed');
    expect(f.cells.added).toBe(36);
    expect(f.cells.area).toEqual({ x: 2, y: 2, w: 6, h: 6 });
    expect(f.things.added).toEqual([{ id: 'thg_z', type: 'enemy_zombie', x: 4, y: 4 }]);
    s.editFloor('Remove', (fl) => ({ ...fl, things: [] }));
    const rec2 = describeChanges('AI: remove', mid, s.getState().project);
    expect(rec2.floors[0].things.removed.map((t) => t.id)).toEqual(['thg_z']);
    expect(rec2.floors[0].cells).toEqual({ added: 0, removed: 0, changed: 0, area: null });
  });
});
