/**
 * SPWN-ED: the editor's spawn tools through the real store, the same functions the Problems panel buttons call
 * (spawnCheck.ts) and the sfm calls: Check spawn points, the Problems entry (why, nearest safe spot, Fix it), Fix spawn
 * points (asks first, one undo step, said in Activity), Undo spawn fix, and the recheck after a change of shape.
 */
import { beforeEach, describe, expect, test } from 'vitest';
import { store, type EditorState } from './store';
import { canUndoSpawnFix, checkSpawnPoints, fixSpawnPoints, SPAWN_FIX_LABEL, undoSpawnFix } from './spawnCheck';
import { flushSpawnWatch, startSpawnWatch } from './spawnWatch';
import { spawnMarks } from './spawnMarks';
import { automation as sfm } from '../api/automation';
import { createLevel, createProject } from '../project/defaults';
import type { Level, Project, Thing } from '../project/types';

const inner = () => store as unknown as { state: EditorState };
(store as unknown as { syncArt: () => void }).syncArt = () => {};
type Any = (...a: unknown[]) => unknown;
const call = <T>(name: string, ...args: unknown[]) => (sfm as unknown as Record<string, Any>)[name](...args) as T;

function load(p: Project): void {
  inner().state = {
    ...inner().state,
    screen: 'editor',
    project: p,
    savedProject: p,
    levelId: p.levels[0].id,
    floorId: p.levels[0].floors[0].id,
    past: [],
    future: [],
    dialog: null,
  };
}
const level = (): Level => store.getState().project!.levels.find((l) => l.id === store.getState().levelId)!;
const start = (): Thing => level().floors[0].things.find((t) => t.type === 'player_start')!;
const moveStart = (x: number, y: number) =>
  store.editFloor('Move object', (f) => ({ ...f, things: f.things.map((t) => (t.type === 'player_start' ? { ...t, x, y } : t)) }));
const logText = () => store.getState().log.map((e) => e.message);
interface Prob {
  id: string;
  severity: string;
  message: string;
  hint?: string;
  fix?: string | null;
}
const spawnProbs = () => call<Prob[]>('problems').filter((p) => p.id.startsWith('spawn-unsafe:'));

/** A room, inside x 5..18, y 5..12 (walls at 4 and 19), the start in the middle and an exit. */
beforeEach(() => {
  load(createProject('Spawn editor', createLevel('Map 1', 32, 24)));
  sfm.createRoom(4, 4, 16, 10, { roomHeight: 8 });
  sfm.placePlayerStart(10, 8, 0);
  sfm.placeThing(17, 11, 'exit');
  inner().state = { ...inner().state, past: [], log: [] };
});

describe('SPWN-ED editor: check, explain, suggest', () => {
  test('a safe map: Check spawn points says so and lists no problem', () => {
    const said = checkSpawnPoints();
    expect(said).toMatch(/^All 1 spawn point is safe/);
    expect(spawnProbs()).toEqual([]);
    expect(spawnMarks.bad.size).toBe(0);
  });

  test('a start against a wall: a plain-English problem with the reason, the nearest safe spot and a Fix it; a red ring', () => {
    moveStart(5.0, 8.5);
    const ps = spawnProbs();
    expect(ps).toHaveLength(1);
    expect(ps[0].severity).toBe('error');
    expect(ps[0].message).toBe('The player start at (5, 8) is not safe. The player would be partly inside a wall.');
    expect(ps[0].hint).toMatch(/^Nearest safe spot: \(\d+, \d+\), \d+ steps? away\. "Fix it" moves it there/);
    expect(ps[0].fix).toBeTruthy();
    const said = checkSpawnPoints();
    expect(said).toMatch(/^1 of 1 spawn point is not safe/);
    expect([...spawnMarks.bad.keys()]).toEqual([start().id]);
    // The map is not changed by checking.
    expect(start().x).toBe(5.0);
  });

  test('a start on a floor that hurts is a warning, not an error (the game still moves the player off it)', () => {
    store.editFloor('Paint lava', (f) => ({
      ...f,
      cells: f.cells.map((c, i) => (i === 8 * f.width + 10 ? { ...c, floor: 'floor_lava', hazard: 'lava' } : c)),
    }));
    const ps = spawnProbs();
    expect(ps).toHaveLength(1);
    expect(ps[0].severity).toBe('warning');
    expect(ps[0].message).toMatch(/The floor here hurts/);
  });
});

describe('SPWN-ED editor: repair is never silent and is one undo step', () => {
  test('Fix spawn points asks first and changes nothing until answered; then moves it, says so, and Undo spawn fix puts it back', () => {
    moveStart(5.0, 8.5);
    const depth = store.getState().past.length;
    expect(fixSpawnPoints()).toBe('asked');
    const dlg = store.getState().dialog as { kind: string; title: string; message: string; onConfirm: () => void } | null;
    expect(dlg?.kind).toBe('confirm');
    expect(dlg?.title).toBe('Move a spawn point?');
    expect(dlg?.message).toMatch(/The player start: from \(5, 8\) to \(\d+, \d+\) \(\d+ steps?\)/);
    expect(start().x).toBe(5.0);
    expect(store.getState().past.length).toBe(depth);
    dlg!.onConfirm();
    expect(store.getState().dialog).toBeNull();
    const s = start();
    expect(s.x).not.toBe(5.0);
    expect(s.x % 1).toBe(0.5);
    expect(store.getState().past.length).toBe(depth + 1);
    expect(store.getState().past.at(-1)?.label).toBe(SPAWN_FIX_LABEL);
    expect(
      logText().some((m) => m.startsWith('Moved the player start: from (5, 8) to') && m.includes('It was not safe: the player would be partly inside a wall.')),
    ).toBe(true);
    expect(spawnMarks.moved.has(s.id)).toBe(true);
    expect(spawnProbs()).toEqual([]);
    expect(canUndoSpawnFix()).toBe(true);
    expect(undoSpawnFix()).toMatch(/^Put the spawn points back/);
    expect(start().x).toBe(5.0);
    expect(canUndoSpawnFix()).toBe(false);
    expect(undoSpawnFix()).toMatch(/no spawn fix to undo/);
    expect(start().x).toBe(5.0);
  });

  test("a problem's Fix it moves just that spawn, one undo step, and Ctrl+Z (plain undo) puts it back", () => {
    sfm.placeThing(14, 8, 'start_coop');
    const coop = level().floors[0].things.find((t) => t.type === 'start_coop')!;
    store.editFloor('Move object', (f) => ({ ...f, things: f.things.map((t) => (t.id === coop.id ? { ...t, x: 18.9 } : t)) }));
    moveStart(5.0, 8.5);
    const ps = spawnProbs();
    expect(ps.map((p) => p.id).sort()).toEqual([`spawn-unsafe:${coop.id}`, `spawn-unsafe:${start().id}`].sort());
    const depth = store.getState().past.length;
    const did = call<{ did: string } | null>('fixProblem', `spawn-unsafe:${coop.id}`);
    expect(did?.did).toMatch(/^Moved 1 spawn point/);
    expect(store.getState().past.length).toBe(depth + 1);
    expect(level().floors[0].things.find((t) => t.id === coop.id)!.x).not.toBe(18.9);
    expect(start().x).toBe(5.0);
    store.undo();
    expect(level().floors[0].things.find((t) => t.id === coop.id)!.x).toBe(18.9);
  });

  test('nowhere safe nearby: nothing is moved and it says so (move it by hand)', () => {
    // A closet one cell across with no door: the player fits but is shut in, and there is nowhere to walk to.
    sfm.createRoom(22, 4, 3, 3);
    sfm.placeThing(23, 5, 'start_coop');
    const coop = level().floors[0].things.find((t) => t.type === 'start_coop')!;
    const v = call<{ spawns: { id: string; ok: boolean; reasons: { code: string }[]; safe: unknown }[] }>('checkSpawns').spawns.find((s) => s.id === coop.id)!;
    expect(v.ok).toBe(false);
    expect(v.reasons.map((r) => r.code)).toEqual(['stuck']);
    expect(v.safe).toBeNull();
    // Named in Problems, by this check or by one that already names that cell.
    expect(call<Prob[]>('problems').some((p) => p.id === `spawn-unsafe:${coop.id}` || /blocked|low/.test(p.id))).toBe(true);
    const depth = store.getState().past.length;
    const said = fixSpawnPoints(true);
    expect(said).toMatch(/^No spawn point could be moved by itself/);
    expect(store.getState().past.length).toBe(depth);
  });
});

describe('SPWN-ED editor: recheck after a change of shape', () => {
  test('lowering the ceiling over a co-op start rings it and says so once, after the edit', () => {
    startSpawnWatch();
    sfm.placeThing(14, 8, 'start_coop');
    flushSpawnWatch();
    const coop = level().floors[0].things.find((t) => t.type === 'start_coop')!;
    expect(spawnMarks.bad.has(coop.id)).toBe(false);
    const cell = level().floors[0].cells[8 * 32 + 14];
    store.editFloor('Lower ceiling', (f) => ({
      ...f,
      cells: f.cells.map((c, i) => (i === 8 * f.width + 14 ? { ...c, ceilingHeight: cell.floorHeight + 1 } : c)),
    }));
    flushSpawnWatch();
    expect(spawnMarks.bad.has(coop.id)).toBe(true);
    const warned = logText().filter((m) => m.startsWith('A co-op start at (14, 8) is not safe.') && m.includes('This changed with your last edit.'));
    expect(warned).toHaveLength(1);
    // Said once: checking again without a change says nothing new.
    flushSpawnWatch();
    expect(logText().filter((m) => m.includes('This changed with your last edit.'))).toHaveLength(1);
    // Put back: the ring goes.
    store.undo();
    flushSpawnWatch();
    expect(spawnMarks.bad.has(coop.id)).toBe(false);
  });

  test('SPWED-2: an edit made before the first recheck (a quick creator, a script) is still said', () => {
    startSpawnWatch();
    // No recheck in between: the co-op start placed and its ceiling lowered straight after the map opened.
    sfm.placeThing(14, 8, 'start_coop');
    const cell = level().floors[0].cells[8 * 32 + 14];
    store.editFloor('Lower ceiling', (f) => ({
      ...f,
      cells: f.cells.map((c, i) => (i === 8 * f.width + 14 ? { ...c, ceilingHeight: cell.floorHeight + 1 } : c)),
    }));
    flushSpawnWatch();
    const warned = logText().filter((m) => m.startsWith('A co-op start at (14, 8) is not safe.') && m.includes('This changed with your last edit.'));
    expect(warned).toHaveLength(1);
  });

  test('SPWED-3: a check (the button or sfm.checkSpawns) keeps the amber rings of a fix; a change of shape clears them', () => {
    startSpawnWatch();
    moveStart(5.0, 8.5);
    flushSpawnWatch();
    expect(fixSpawnPoints()).toBe('asked');
    (store.getState().dialog as { onConfirm: () => void }).onConfirm();
    const s = start();
    expect(spawnMarks.moved.has(s.id)).toBe(true);
    flushSpawnWatch();
    expect(spawnMarks.moved.has(s.id)).toBe(true);
    checkSpawnPoints();
    expect(spawnMarks.moved.has(s.id)).toBe(true);
    expect(sfm.checkSpawns()!.ok).toBe(true);
    expect(spawnMarks.moved.has(s.id)).toBe(true);
    // The map changes shape: the amber goes.
    store.editFloor('Raise floor', (f) => ({ ...f, cells: f.cells.map((c, i) => (i === 11 * f.width + 16 ? { ...c, floorHeight: c.floorHeight + 2 } : c)) }));
    flushSpawnWatch();
    expect(spawnMarks.moved.has(s.id)).toBe(false);
  });
});
