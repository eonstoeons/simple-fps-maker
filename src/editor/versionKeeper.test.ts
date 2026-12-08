// RECOV: the editor's Version History hooks on the real EditorStore and ProjectStore (fake-indexeddb): versions before
// risky changes and not before small ones, the check a risky change must pass (transactions), restore and its
// roll-back, recovery copies kept instead of discarded, and the time an ordinary edit takes.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { appendFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./map/textureCache', () => ({ textureCache: () => ({ setCustom() {}, retainCustom() {} }) }));

import { EditorStore } from './store';
import { ProjectStore } from '../project/storage';
import { VersionStore } from '../project/history/versions';
import { createRoom } from '../project/ops';
import { createProjectFromTemplate } from '../project/templates';
import type { Project } from '../project/types';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
};

const look = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
let factory: IDBFactory;
let n = 0;
beforeEach(() => {
  factory = new IDBFactory();
  n++;
});

async function setup() {
  const db = await ProjectStore.open(`rk-${n}`, factory);
  const s = new EditorStore();
  (s as unknown as { db: ProjectStore }).db = db;
  const keeper = s.versions as unknown as { versions: Promise<VersionStore | null> };
  keeper.versions = VersionStore.open(`rk-${n}-versions`, (id, keys) => db.getFilesByKey(id, keys), factory);
  const p = createProjectFromTemplate(`RK ${n}`, 'starter-room');
  await db.save(p);
  await s.openProject(p.id);
  if (s.getState().dialog) s.closeDialog();
  // The version made on opening is started in the background once the stored project is read.
  for (let i = 0; i < 100 && !(await s.versions.list(p.id)).length; i++) await new Promise((r) => setTimeout(r, 10));
  return { s, db, p: s.getState().project! };
}

const room = (s: EditorStore, x: number) => s.editFloor('Draw room', (f) => createRoom(f, { x, y: 2, w: 5, h: 5 }, look));
const kinds = async (s: EditorStore, id: string) => (await s.versions.list(id)).map((v) => `${v.kind}:${v.reason}`);

describe('versions before risky changes', () => {
  it('opening keeps one version; small edits make none', async () => {
    const { s, p } = await setup();
    expect(await kinds(s, p.id)).toEqual(['auto:Automatic Backup (when opened)']);
    room(s, 2);
    room(s, 9);
    expect(s.edit('Place checkpoint', (q) => ({ ...q, name: q.name + '!' }))).toBe(true); // a small edit with a checkpoint-ish label
    await s.versions.settled();
    expect(await kinds(s, p.id)).toHaveLength(1);
  });

  it('a risky change keeps the project from just before it, and its undo still works', async () => {
    const { s, p } = await setup();
    room(s, 2);
    const before = s.getState().project!;
    expect(s.edit('Generate campaign', (q) => ({ ...q, name: 'Generated' }))).toBe(true);
    await s.versions.settled();
    const list = await s.versions.list(p.id);
    expect(list[0]).toMatchObject({ kind: 'generation', reason: 'Before Campaign Generation', validated: true, restorable: true, unsaved: true });
    const loaded = await s.versions.load(list[0].id);
    expect(loaded.project.levels[0].floors[0].cells).toEqual(before.levels[0].floors[0].cells);
    s.undo();
    expect(s.getState().project).toBe(before);
  });

  it('a risky change whose result does not pass its check does not go in (transaction)', async () => {
    const { s, p } = await setup();
    const before = s.getState().project!;
    expect(s.edit('Generate map', (q) => ({ ...q, levels: [] }))).toBe(false);
    expect(s.edit('Delete map', (q) => ({ ...q, settings: { ...q.settings, startLevelId: 'gone' } }))).toBe(false);
    expect(s.getState().project).toBe(before);
    expect(s.getState().past).toHaveLength(0);
    await s.versions.settled();
    expect(await kinds(s, p.id)).toHaveLength(1); // nothing kept for a change that did not happen
  });

  it('scripts: one version before a burst of batches, and a new one after the owner edits by hand', async () => {
    const { s, p } = await setup();
    s.versions.beforeBatch('AI: build');
    const h = s.beginBatch('AI: build');
    room(s, 2);
    s.endBatch(true, h);
    s.versions.beforeBatch('AI: more');
    await s.versions.settled();
    expect((await kinds(s, p.id)).filter((k) => k.startsWith('ai:'))).toHaveLength(1);
    room(s, 12); // the owner, by hand
    s.versions.beforeBatch('AI: again');
    await s.versions.settled();
    expect((await kinds(s, p.id)).filter((k) => k.startsWith('ai:'))).toHaveLength(2);
  });
});

describe('restore', () => {
  it('restores, keeps the state before it, and starts undo again', async () => {
    const { s, p } = await setup();
    const first = (await s.versions.list(p.id))[0];
    room(s, 2);
    const edited = s.getState().project!;
    const r = await s.versions.restore(first.id);
    expect(r.ok).toBe(true);
    expect(s.getState().project!.levels[0].floors[0].cells).toEqual(p.levels[0].floors[0].cells);
    expect(s.getState().past).toHaveLength(0);
    expect(s.dirty).toBe(false);
    const list = await s.versions.list(p.id);
    const kept = list.find((v) => v.reason === 'Before Restoring a Version')!;
    expect((await s.versions.load(kept.id)).project.levels[0].floors[0].cells).toEqual(edited.levels[0].floors[0].cells);
  });

  it('a restore that cannot be saved leaves the project exactly as it was', async () => {
    const { s, db, p } = await setup();
    const first = (await s.versions.list(p.id))[0];
    room(s, 2);
    const state = s.getState();
    const save = db.saveChecked.bind(db);
    db.saveChecked = async () => {
      throw new Error('disk full');
    };
    const r = await s.versions.restore(first.id);
    db.saveChecked = save;
    expect(r.ok).toBe(false);
    expect(s.getState().project).toBe(state.project);
    expect(s.getState().past).toBe(state.past);
    expect(s.getState().savedProject).toBe(state.savedProject);
  });

  it('RQA-1: restoring two versions back and forth adds one version, not one per restore', async () => {
    const { s, p } = await setup();
    room(s, 2);
    const a = await s.versions.createManual();
    room(s, 9);
    const b = await s.versions.createManual();
    room(s, 16);
    const newest = s.getState().project!;
    for (let i = 0; i < 8; i++) expect((await s.versions.restore(i % 2 ? b!.id : a!.id)).ok).toBe(true);
    const list = await s.versions.list(p.id);
    const before = list.filter((v) => v.reason === 'Before Restoring a Version');
    expect(before).toHaveLength(1);
    expect((await s.versions.load(before[0].id)).project.levels[0].floors[0].cells).toEqual(newest.levels[0].floors[0].cells);
  });

  it('RQA-2: a version whose picture was replaced under the same file key gets its own picture back', async () => {
    const { s, db } = await setup();
    const own = new Uint8Array([1, 2, 3, 4]);
    const p2: Project = {
      ...createProjectFromTemplate('With picture', 'starter-room'),
      assets: [{ id: 'tex_own', name: 'Own', kind: 'texture', mime: 'image/png', size: 4, width: 8, height: 8, file: 'tex_own.1', category: 'wall' }],
    };
    await db.putFiles(p2.id, new Map([['tex_own.1', own]]));
    await db.save(p2);
    await s.openProject(p2.id);
    if (s.getState().dialog) s.closeDialog();
    const v = (await s.versions.createManual('mine'))!;
    // An import (Replace) writes other bytes under the same key.
    await db.putFiles(p2.id, new Map([['tex_own.1', new Uint8Array([9, 9, 9, 9, 9])]]));
    s.edit('Rename project', (q) => ({ ...q, name: 'After import' }));
    expect((await s.versions.restore(v.id)).ok).toBe(true);
    const key = s.getState().project!.assets[0].file!;
    expect([...(await db.getFilesByKey(p2.id, [key])).get(key)!]).toEqual([1, 2, 3, 4]);
    // The bytes under the old key are left as they were (other saved states use them).
    expect([...(await db.getFilesByKey(p2.id, ['tex_own.1'])).get('tex_own.1')!]).toEqual([9, 9, 9, 9, 9]);
  });

  it('refuses a version of another project', async () => {
    const { s } = await setup();
    const other = createProjectFromTemplate('Other', 'starter-room');
    const v = await (await s.versions.storage())!.create({ project: other, kind: 'manual', reason: 'x' });
    const r = await s.versions.restore(v.meta.id);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/different project/);
  });
});

describe('RQA-7: nothing waits for ever, and a backup changes nothing', () => {
  it('Create Backup keeps the project as it is: it does not run pending work into it or make it unsaved', async () => {
    const { s, p } = await setup();
    // Work waiting to be put in (as checkpoint numbering does) would change the project if a backup ran it.
    s.settlers.add(() => s.amendDerived((q) => ({ ...q, name: 'changed by pending work' })));
    const before = s.getState().project;
    const made = await s.versions.createManual('mine');
    expect(s.getState().project).toBe(before);
    expect(s.dirty).toBe(false);
    expect((await s.versions.load(made.id)).project.name).toBe(p.name);
  });

  it('a restore keeps the state before it as it is', async () => {
    const { s, p } = await setup();
    const first = (await s.versions.list(p.id))[0];
    room(s, 2);
    const edited = s.getState().project!;
    s.settlers.add(() => s.amendDerived((q) => (q.name === 'pending' ? q : { ...q, name: 'pending' })));
    const r = await s.versions.restore(first.id);
    expect(r.ok).toBe(true);
    const kept = (await s.versions.list(p.id)).find((v) => v.reason === 'Before Restoring a Version')!;
    expect((await s.versions.load(kept.id)).project.name).toBe(edited.name);
  });

  it('a newer page upgrading the projects database is not blocked by an open one', async () => {
    const db = await ProjectStore.open(`rk-up-${n}`, factory);
    const upgraded = await new Promise<string>((resolve) => {
      const r = factory.open(`rk-up-${n}`, 2);
      r.onsuccess = () => {
        r.result.close();
        resolve('opened');
      };
      r.onblocked = () => resolve('blocked');
      r.onerror = () => resolve('error');
    });
    expect(upgraded).toBe('opened');
    await expect(db.list()).rejects.toThrow(); // this page's connection was let go: a plain error, not a hang
  });
});

describe('recovery copies', () => {
  it('"Open the last saved version" keeps the unsaved changes in Version History', async () => {
    const { s, db, p } = await setup();
    const changed: Project = { ...p, name: 'Changed in a crashed tab' };
    await db.saveAutosave(changed, { tab: 'tab_dead', base: p.updatedAt });
    await s.openProject(p.id);
    expect(s.getState().dialog?.kind).toBe('recover');
    await s.discardRecovery();
    await s.versions.settled();
    const list = await s.versions.list(p.id);
    const copy = list.find((v) => v.kind === 'emergency')!;
    expect(copy.reason).toBe('Unsaved Changes From an Interrupted Session');
    expect((await s.versions.load(copy.id)).project.name).toBe('Changed in a crashed tab');
  });
});

/** Timings: printed, and added to the file RECOV_TIMINGS names (for the report). */
const note = (line: string) => {
  console.log(line);
  if (process.env.RECOV_TIMINGS) appendFileSync(process.env.RECOV_TIMINGS, `${new Date().toISOString()} ${line}\n`);
};

describe('speed', () => {
  it('an ordinary edit stays fast (no full-project copy); a risky one pays for its check; saving is not touched', async () => {
    const { s } = await setup();
    const rename = (i: number) => s.edit('Rename map', (q) => ({ ...q, levels: [{ ...q.levels[0], name: `Map ${i}` }, ...q.levels.slice(1)] }));
    const time = (n: number, fn: (i: number) => unknown) => {
      const t0 = performance.now();
      for (let i = 0; i < n; i++) fn(i);
      return (performance.now() - t0) / n;
    };
    time(50, rename); // warm up
    const withHistory = time(400, rename);
    // The same edits without Version History's hook (what an edit cost before it).
    const keeper = s.versions as unknown as { admit: (...a: unknown[]) => boolean };
    const admit = keeper.admit;
    keeper.admit = () => true;
    const without = time(400, (i) => rename(i + 1000));
    keeper.admit = admit;
    // A risky change: checked first (serialized and loaded once), and its version written in the background.
    const risky = time(20, (i) => s.edit('Generate campaign', (q) => ({ ...q, name: `Generated ${i}` })));
    await s.versions.settled();
    const t0 = performance.now();
    expect(await s.save()).toBe(true);
    const save = performance.now() - t0;
    note(
      `edit timing (starter project): ordinary ${withHistory.toFixed(3)} ms with Version History, ${without.toFixed(3)} ms without; risky (checked) ${risky.toFixed(2)} ms; save ${save.toFixed(1)} ms`,
    );
    expect(withHistory).toBeLessThan(5);
    expect(withHistory - without).toBeLessThan(1);
  });
});
