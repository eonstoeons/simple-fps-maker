/**
 * SAV-3 (OLDBUG): the owner chose to pause editing during AI batches, 2026-12-07. While an AI or script
 * batch (an async sfm.batch) runs, the owner's changes are refused with a note (looking around goes on);
 * Stop ends it and takes back everything it changed; a batch that fails is taken back cleanly. Nothing
 * of the owner's is ever lost or mixed into the batch's changes.
 */
import { describe, expect, test } from 'vitest';
import { EditorStore, type EditorState } from './store';
import { createRoom, paintCells } from '../project/ops';
import { createProjectFromTemplate } from '../project/templates';
import type { Floor, Project } from '../project/types';

const look = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

function open(): EditorStore {
  const s = new EditorStore();
  const p = createProjectFromTemplate('SAV-3', 'empty');
  const inner = s as unknown as { state: EditorState };
  inner.state = { ...inner.state, screen: 'editor', project: p, savedProject: p, levelId: p.levels[0].id, floorId: p.levels[0].floors[0].id };
  return s;
}

const kind = (p: Project, x: number, y: number) => {
  const f = p.levels[0].floors[0];
  return f.cells[y * f.width + x].kind;
};

/** An AI request: its first change is made while its code runs, then it waits. */
function request(s: EditorStore, first: (f: Floor) => Floor) {
  const h = s.beginBatch('AI: request');
  s.runBatch(h, () => s.asScript(() => s.editFloor('AI step', first)));
  s.markBatchAsync(h);
  return h;
}
const later = (s: EditorStore, fn: (f: Floor) => Floor) => s.asScript(() => s.editFloor('AI step', fn));
const room = (x: number, y: number) => (f: Floor) => createRoom(f, { x, y, w: 6, h: 6 }, look);

describe('SAV-3: editing waits while an AI batch runs', () => {
  test('the owner’s edits, strokes, undo and redo are refused with one plain note; the request goes on', () => {
    const s = open();
    s.editFloor('Draw room', room(30, 2)); // the owner's work from before
    const mine = s.getState().project!;
    request(s, room(2, 2));
    expect(s.getState().working).toBe('AI: request');
    expect(s.editFloor('Draw room', room(10, 10))).toBe(false);
    s.beginStroke('Wall');
    s.strokeFloor((f) => paintCells(f, [{ x: 20, y: 20 }], { mode: 'wall', texture: 'wall_concrete' }));
    s.endStroke();
    s.undo();
    s.redo();
    const p = s.getState().project!;
    expect([kind(p, 10, 10), kind(p, 20, 20), kind(p, 2, 2), kind(p, 30, 2)]).toEqual(['empty', 'empty', 'wall', 'wall']);
    const notes = s.getState().log.filter((l) => /is still working/.test(l.message));
    expect(notes.map((l) => l.message)).toEqual(['"Draw room" was not done: "AI: request" is still working. Wait for it to finish, or press Stop.']);
    later(s, room(2, 12));
    expect(kind(s.getState().project!, 2, 12)).toBe('wall');
    expect(s.getState().past.map((e) => e.label)).toEqual(['Draw room']);
    expect(s.getState().past[0].project).not.toBe(mine);
  });

  test('it fails: everything it changed is taken back, the owner’s work from before stays, and editing works again', () => {
    const s = open();
    s.editFloor('Draw room', room(30, 2));
    const mine = s.getState().project!;
    const h = request(s, room(2, 2));
    later(s, room(2, 12));
    s.endBatch(false, h);
    expect(s.getState().project).toBe(mine);
    expect(s.getState().working).toBeNull();
    expect(s.getState().past.map((e) => e.label)).toEqual(['Draw room']);
    expect(s.editFloor('Draw room', room(10, 10))).toBe(true);
    s.undo();
    expect(s.getState().project).toBe(mine);
  });

  test('Stop: everything it changed is taken back at once, and what it does after that is refused', () => {
    const s = open();
    s.editFloor('Draw room', room(30, 2));
    const mine = s.getState().project!;
    const h = request(s, room(2, 2));
    s.stopBatch();
    expect(s.getState().project).toBe(mine);
    expect(s.getState().working).toBeNull();
    expect(s.getState().log.at(-1)?.message).toBe('Stopped "AI: request": everything it changed was taken back.');
    expect(s.replacedBatch).toBe('AI: request');
    expect(s.replacedBatchStopped).toBe(true);
    expect(later(s, room(2, 12))).toBe(false); // its function still runs: refused
    expect(s.editFloor('Draw room', room(10, 10))).toBe(true); // the owner edits again at once
    s.endBatch(true, h); // its function ends later: nothing changes
    expect(s.replacedBatch).toBeNull();
    expect([kind(s.getState().project!, 2, 2), kind(s.getState().project!, 2, 12), kind(s.getState().project!, 10, 10)]).toEqual(['empty', 'empty', 'wall']);
    expect(s.getState().past.map((e) => e.label)).toEqual(['Draw room', 'Draw room']);
  });

  test('a batch inside it fails: only its changes come out; the request goes on and ends as one undo step', () => {
    const s = open();
    const outer = s.beginBatch('AI: outer');
    s.runBatch(outer, () => s.asScript(() => s.editFloor('AI step', room(30, 3))));
    const inner = s.beginBatch('AI: inner');
    s.runBatch(inner, () => s.asScript(() => s.editFloor('AI step', room(2, 3))));
    s.markBatchAsync(inner);
    s.markBatchAsync(outer);
    later(s, room(2, 20)); // made by the inner one, waiting
    s.endBatch(false, inner);
    const p = s.getState().project!;
    expect([kind(p, 30, 3), kind(p, 2, 3), kind(p, 2, 20)]).toEqual(['wall', 'empty', 'empty']);
    later(s, room(14, 3));
    s.endBatch(true, outer);
    expect(s.getState().past.map((e) => e.label)).toEqual(['AI: outer']);
    s.undo();
    expect([kind(s.getState().project!, 30, 3), kind(s.getState().project!, 14, 3)]).toEqual(['empty', 'empty']);
  });

  test('holdEditing: a hold on one map refuses changes to that map (owner, script, stroke, undo), not to another map or the rest', () => {
    const s = open();
    const first = s.getState().project!.levels[0].id;
    s.editFloor('Draw room', room(2, 2));
    s.edit('Add map', (p) => ({ ...p, levels: [...p.levels, { ...p.levels[0], id: 'lvl_other', name: 'Other' }] }));
    const release = s.holdEditing({ reason: 'This map is locked.', levelId: first });
    expect(s.editHolds.map((h) => [h.levelId, h.scripts])).toEqual([[first, true]]);
    const before = s.getState().project!;
    expect(s.editFloor('Draw room', room(20, 2))).toBe(false);
    expect(s.asScript(() => s.editFloor('Draw room', room(20, 2)))).toBe(false);
    s.beginStroke('Wall');
    s.strokeFloor((f) => paintCells(f, [{ x: 30, y: 30 }], { mode: 'wall', texture: 'wall_concrete' }));
    s.endStroke();
    s.undo(); // would take the other map away: allowed (it does not touch the locked one)
    expect(s.getState().project!.levels.map((l) => l.id)).toEqual([first]);
    s.redo();
    s.undo();
    s.undo(); // would take back the room on the locked map: refused
    expect(kind(s.getState().project!, 2, 2)).toBe('wall');
    expect(s.edit('Rename', (p) => ({ ...p, name: 'Renamed' }))).toBe(true); // the rest of the project
    expect(s.getState().log.filter((l) => l.message === '"Draw room" was not done: This map is locked.')).toHaveLength(1);
    expect(before.levels[0]).toBe(s.getState().project!.levels[0]);
    release();
    expect(s.editFloor('Draw room', room(20, 2))).toBe(true);
  });

  test('addEditHoldRule: a rule read from the project (before and after the change) holds a map back, through undo; removed, editing goes on', () => {
    const s = open();
    const first = s.getState().project!.levels[0].id;
    s.editFloor('Draw room', room(2, 2));
    const seen: [string, boolean, string | undefined][] = [];
    // Locked when the project's name starts with "Locked": renaming is allowed, changes to the map are not.
    const remove = s.addEditHoldRule((before, after, levelId) => {
      seen.push([before.name, after === null, levelId]);
      if (!before.name.startsWith('Locked')) return null;
      if (after && after.levels.find((l) => l.id === first) === before.levels.find((l) => l.id === first)) return null;
      return 'This map is locked.';
    });
    expect(s.editFloor('Draw room', room(20, 2))).toBe(true); // not locked yet
    expect(s.edit('Lock', (p) => ({ ...p, name: 'Locked' }))).toBe(true);
    expect(s.editFloor('Draw room', room(30, 2))).toBe(false);
    expect(s.getState().log.at(-1)?.message).toBe('"Draw room" was not done: This map is locked.');
    s.beginStroke('Wall');
    s.strokeFloor((f) => paintCells(f, [{ x: 40, y: 40 }], { mode: 'wall', texture: 'wall_concrete' }));
    s.endStroke();
    expect(kind(s.getState().project!, 40, 40)).toBe('empty');
    expect(seen.at(-1)).toEqual(['Locked', true, first]); // a stroke starting: no "after"
    expect(s.edit('Rename', (p) => ({ ...p, name: 'Locked map' }))).toBe(true); // renaming is allowed
    s.undo(); // the rename back: allowed
    s.undo(); // the lock itself (a rename): allowed
    expect(s.getState().project!.name).toBe('SAV-3');
    s.undo(); // the room at 20, 2: not locked here
    expect(kind(s.getState().project!, 20, 2)).toBe('empty');
    s.redo();
    // Locked by what the project holds (as a file opened locked would be): undo that changes the map waits.
    const inner = s as unknown as { state: EditorState };
    inner.state = { ...inner.state, project: { ...inner.state.project!, name: 'Locked' } };
    s.undo();
    expect(kind(s.getState().project!, 20, 2)).toBe('wall');
    expect(seen.at(-1)?.slice(0, 2)).toEqual(['Locked', false]);
    remove();
    s.undo();
    expect(kind(s.getState().project!, 20, 2)).toBe('empty');
  });

  test('DQA-6: a script’s step held back is counted with why (so its sfm call answers false); the owner’s is not', () => {
    const s = open();
    const release = s.holdEditing({ reason: 'This map is locked.', levelId: s.getState().project!.levels[0].id });
    expect(s.editFloor('Draw room', room(2, 2))).toBe(false); // the owner's: told on screen, not counted
    expect(s.scriptHeld).toEqual({ times: 0, why: '' });
    expect(s.asScript(() => s.editFloor('Draw room', room(2, 2)))).toBe(false);
    expect(s.asScript(() => s.editFloor('Draw room', room(2, 2)))).toBe(false); // the note is said once; both count
    expect(s.scriptHeld).toEqual({ times: 2, why: 'This map is locked.' });
    release();
    expect(s.asScript(() => s.editFloor('Draw room', room(2, 2)))).toBe(true);
    expect(s.scriptHeld.times).toBe(2);
  });
});
