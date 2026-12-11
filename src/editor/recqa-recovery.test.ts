// RECQA (independent recovery tester): held-out unit tests for Project Recovery, Automatic Backups and Version History,
// written from owner-spec-recovery.md (Phases 2-8, 12, 14, 16) before reading the builder's code. They run the REAL
// EditorStore and ProjectStore on fake-indexeddb; recqa-adapter.ts maps the spec's actions onto the implementation.
// Requirement ids (B1, H3, ...) are those of .agents/recqa/requirements.md.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, test, beforeEach, afterEach, vi } from 'vitest';

vi.mock('./map/textureCache', () => ({ textureCache: () => ({ setCustom() {}, retainCustom() {} }) }));
vi.mock('./art', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./art')>()),
  encodePng: async () => new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
  cloneCanvas: (c: HTMLCanvasElement) => c,
  averageColor: () => '#808080',
}));
vi.mock('./media', async (importOriginal) => ({ ...(await importOriginal<typeof import('./media')>()), audioDuration: async () => 1 }));

import { EditorStore, type EditorState } from './store';
import { ProjectStore } from '../project/storage';
import { createRoom } from '../project/ops';
import { createProjectFromTemplate } from '../project/templates';
import { readPackage, buildPackage } from '../project/package';
import { readZip } from '../project/zip';
import { readFileSync } from 'node:fs';
import { representativeGame, backupBytes } from '../../tests/fixtures/release-project';
import { bindRecovery, type Rq } from './recqa-adapter';
import type { Project } from '../project/types';
import { normalizeProject } from '../project/normalize';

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

const OLD_STORES = new Set(['meta', 'data', 'backup', 'autosave', 'files']);
/** Fault injection: every IndexedDB write fails (as a full disk does) while `on()` says so. */
function failWrites(on: () => boolean, which: (store: string) => boolean = () => true, how: 'throw' | 'abort' = 'abort') {
  const proto = (globalThis as unknown as { IDBObjectStore: { prototype: Record<string, unknown> } }).IDBObjectStore.prototype;
  const saved: Record<string, unknown> = {};
  for (const m of ['put', 'add']) {
    const orig = proto[m] as (...a: unknown[]) => unknown;
    saved[m] = orig;
    proto[m] = function (this: IDBObjectStore, ...a: unknown[]) {
      if (on() && which(this.name)) {
        if (how === 'throw') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        const r = orig.apply(this, a);
        try {
          this.transaction.abort();
        } catch {
          /* already finished */
        }
        return r;
      }
      return orig.apply(this, a);
    };
  }
  return () => {
    for (const m of Object.keys(saved)) proto[m] = saved[m];
  };
}
let undoFault: (() => void) | null = null;
afterEach(() => {
  undoFault?.();
  undoFault = null;
});

async function setup(project?: Project, files?: Map<string, Uint8Array>): Promise<Rq & { p0: Project }> {
  const db = await ProjectStore.open(`recqa-${n}`, factory);
  const s = new EditorStore();
  (s as unknown as { db: ProjectStore }).db = db;
  const p = project ?? createProjectFromTemplate(`RQA ${n}`, 'starter-room');
  if (files?.size) await db.putFiles(p.id, files);
  await db.save(p);
  const rq = await bindRecovery(s, db, { factory, name: `recqa-${n}` });
  await s.openProject(p.id);
  // Close whatever opened with it (repairs note etc.), as the owner would.
  if (s.getState().dialog) s.closeDialog();
  return { ...rq, p0: s.getState().project! };
}

const room = (r: Rq, x: number) => r.s.editFloor('Draw room', (f) => createRoom(f, { x, y: 2, w: 5, h: 5 }, look));
const cells = (p: Project) => p.levels[0].floors[0].cells.filter((c) => c.kind !== 'empty').length;
/** Canonical content of a project (as the app reads it, keys sorted, save time left out): equal = the same project. */
const canon = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canon)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, canon((v as Record<string, unknown>)[k])]),
        )
      : v;
const strip = (p: Project) => {
  const { project } = normalizeProject(JSON.parse(JSON.stringify(p)));
  const { updatedAt: _u, ...rest } = project;
  void _u;
  return JSON.stringify(canon(rest));
};
const st = (r: Rq) => r.s.getState() as EditorState;
const said = (r: Rq) =>
  JSON.stringify([...st(r).log.slice(-6), ...st(r).toasts.slice(-4), st(r).dialog ?? null])
    .replace(/\\"/g, '"')
    .toLowerCase();

async function rep(): Promise<{ project: Project; files: Map<string, Uint8Array> }> {
  const g = representativeGame();
  const r = await readPackage(await backupBytes(g));
  return { project: { ...r.project, id: `prj_rqa_rep_${n}` }, files: r.files };
}

// ---------------------------------------------------------------- Agent 2: backups
describe('RECQA backups', () => {
  test('B1 manual backup in one action makes a version of the open project', async () => {
    const r = await setup();
    room(r, 2);
    const v = await r.manual();
    expect(v).not.toBeNull();
    const list = await r.list();
    expect(list.some((x) => x.id === v!.id && /manual/i.test(x.type + ' ' + x.words))).toBe(true);
    expect(cells((await r.payload(v!.id)) as Project)).toBe(cells(st(r).project!));
  });

  test('B2 periodic backups: one after real changes, none while nothing changes', async () => {
    const r = await setup();
    const n0 = (await r.list()).length;
    await r.periodic();
    await r.periodic();
    expect((await r.list()).length, 'no edits: no periodic backup').toBe(n0);
    room(r, 2);
    await r.periodic();
    const n1 = (await r.list()).length;
    expect(n1).toBe(n0 + 1);
    await r.periodic();
    expect((await r.list()).length, 'no edits since: no second one').toBe(n1);
  });

  test('B9 an unchanged project does not pile up identical backups (manual twice, save without change)', async () => {
    const r = await setup();
    room(r, 2);
    await r.s.save();
    const a = (await r.list()).length;
    await r.s.save();
    await r.s.save();
    expect((await r.list()).length, 'saving does not make versions').toBe(a);
    await r.manual();
    await r.manual();
    await r.manual();
    const manual = (await r.list()).filter((x) => /manual/i.test(x.type));
    // A manual backup is the owner's own choice; but three identical ones in a row are useless (spec 2A, 7).
    expect(manual.length).toBeLessThanOrEqual(1);
  });

  test('B10 version metadata: name, project id, unique id, time, type, app and format version, size, reason, validated, restorable', async () => {
    const r = await setup();
    room(r, 2);
    const t0 = Date.now();
    const v = (await r.manual())!;
    expect(v.projectId).toBe(r.p0.id);
    expect(v.projectName).toBe(r.p0.name);
    expect(typeof v.id).toBe('string');
    expect(v.id.length).toBeGreaterThan(4);
    expect(v.createdAt).toBeGreaterThanOrEqual(t0 - 1000);
    expect(v.createdAt).toBeLessThanOrEqual(Date.now() + 1000);
    expect(v.type).toMatch(/manual/i);
    expect(v.appVersion).toBeTruthy();
    expect(v.formatVersion).toBeTruthy();
    expect(v.size).toBeGreaterThan(100);
    expect(v.words.length).toBeGreaterThan(3);
    expect(v.valid).toBe(true);
    expect(v.restorable).toBe(true);
  });

  test('B11 a backup is complete: maps, episodes, campaigns, settings, checkpoints, modes, story, asset refs AND asset files', async () => {
    const { project, files } = await rep();
    const r = await setup({ ...project, settings: { ...project.settings, checkpointRespawn: 'persistent' } }, files);
    const v = (await r.manual())!;
    // Wipe the project in the editor and storage-side files, then restore the version.
    r.s.edit('Wipe', (p) => ({ ...p, levels: [p.levels[0]], episodes: [], campaigns: [], assets: [], story: { ...p.story, documents: [], dialogues: [] } }));
    await r.s.save();
    await r.db.deleteFiles(project.id, [...files.keys()]);
    expect(await r.restore(v.id)).toBe(true);
    const back = st(r).project!;
    expect(strip(back)).toBe(strip(r.p0));
    const stored = await r.db.getFiles(project.id);
    for (const [k, bytes] of files) expect(Buffer.compare(Buffer.from(stored.get(k) ?? new Uint8Array()), Buffer.from(bytes)), `file ${k}`).toBe(0);
  });

  test('B12 a failed backup (storage full) leaves the project untouched, says so, and is not listed as a good version', async () => {
    const r = await setup();
    room(r, 2);
    await r.s.save();
    const open = st(r).project!;
    const stored = strip((await r.db.load(open.id)).project);
    const before = (await r.list()).length;
    let failing = true;
    undoFault = failWrites(
      () => failing,
      (s) => !OLD_STORES.has(s) || s === 'backup',
    );
    const v = await r.manual().catch(() => null);
    failing = false;
    expect(v).toBeNull();
    expect(st(r).project).toBe(open);
    expect(strip((await r.db.load(open.id)).project)).toBe(stored);
    const listed = (await r.list()).filter((x) => x.valid && x.restorable);
    expect(listed.length).toBeLessThanOrEqual(before);
    expect(said(r)).toMatch(/could not|couldn't|failed|not enough|full|space/);
    expect(said(r)).not.toMatch(/backup (made|created|saved)(?! failed)/);
  });

  test('B13 a backup that fails part-way never replaces the last good one', async () => {
    const r = await setup();
    room(r, 2);
    const good = (await r.manual())!;
    room(r, 9);
    let failing = true;
    undoFault = failWrites(
      () => failing,
      (s) => !OLD_STORES.has(s),
    );
    await r.manual().catch(() => null);
    failing = false;
    const again = (await r.list()).find((x) => x.id === good.id);
    expect(again?.restorable).toBe(true);
    expect(cells((await r.payload(good.id)) as Project)).toBe(cells(r.p0) + 25);
  });

  test('B8 opening a project stored in an older format (or needing repairs) keeps the stored original as a version first', async () => {
    const db = await ProjectStore.open(`recqa-${n}`, factory);
    const s = new EditorStore();
    (s as unknown as { db: ProjectStore }).db = db;
    const r = await bindRecovery(s, db, { factory, name: `recqa-${n}` });
    const p = createProjectFromTemplate('RQA old format', 'starter-room');
    await db.save(p);
    // As an older app stored it: format version 1, and a thing the app no longer knows (a repair on opening).
    const raw = await new Promise<IDBDatabase>((res, rej) => {
      const q = factory.open(`recqa-${n}`);
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
    await new Promise<void>((res, rej) => {
      const tx = raw.transaction('data', 'readwrite');
      const g = tx.objectStore('data').get(p.id);
      g.onsuccess = () => {
        const rec = g.result as { project: Project & { version: number } };
        rec.project.version = 1;
        const f = rec.project.levels[0].floors[0];
        f.things = [...f.things, { id: 'thg_rqa_unknown', type: 'rqa_unknown_thing', x: 3.5, y: 3.5, angle: 0, props: {} } as never];
        tx.objectStore('data').put(rec);
      };
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    raw.close();
    await s.openProject(p.id);
    await (s as unknown as { versions: { settled(): Promise<void> } }).versions.settled();
    const list = await r.list(p.id);
    const mig = list.filter((v) => v.type === 'migration' || /upgrad|repair|migrat/i.test(v.words));
    expect(mig.length, 'a "before upgrade/repair" version').toBeGreaterThanOrEqual(1);
    expect(mig[0].restorable).toBe(true);
  });

  test('T4 making a backup never changes the open or the stored project', async () => {
    const { project, files } = await rep();
    const r = await setup(project, files);
    room(r, 2);
    const open = st(r).project!;
    const openJson = JSON.stringify(open);
    const stored = JSON.stringify((await r.db.load(open.id)).project);
    await r.manual();
    await r.periodic();
    expect(st(r).project).toBe(open);
    expect(JSON.stringify(st(r).project)).toBe(openJson);
    expect(JSON.stringify((await r.db.load(open.id)).project)).toBe(stored);
    expect(r.s.dirty).toBe(true); // still unsaved: a backup is not a save
  });
});

// ---------------------------------------------------------------- Agent 3: version history
describe('RECQA version history', () => {
  test('H1 the list is chronological and every entry has words, a time and a type', async () => {
    const r = await setup();
    for (let i = 0; i < 4; i++) {
      room(r, 2 + i * 6);
      await r.manual();
      await new Promise((res) => setTimeout(res, 3));
    }
    const list = await r.list();
    expect(list.length).toBeGreaterThanOrEqual(4);
    const times = list.map((v) => v.createdAt);
    const asc = [...times].sort((a, b) => a - b);
    const desc = [...asc].reverse();
    expect([JSON.stringify(asc), JSON.stringify(desc)]).toContain(JSON.stringify(times));
    for (const v of list) {
      expect(v.words).toBeTruthy();
      expect(v.type).toBeTruthy();
    }
  });

  test('H3 H4 restore an earlier version; the state just before is kept as a version and restores back', async () => {
    const r = await setup();
    room(r, 2);
    const v1 = (await r.manual())!;
    room(r, 9);
    room(r, 16);
    const current = st(r).project!;
    expect(await r.restore(v1.id)).toBe(true);
    expect(cells(st(r).project!)).toBe(cells(r.p0) + 25);
    const list = await r.list();
    const pre = list.filter((x) => x.id !== v1.id && /restor/i.test(x.type + ' ' + x.words));
    expect(pre.length, 'a "before restore" version').toBeGreaterThanOrEqual(1);
    const newest = pre.sort((a, b) => b.createdAt - a.createdAt)[0];
    expect(strip((await r.payload(newest.id)) as Project)).toBe(strip(current));
    expect(await r.restore(newest.id)).toBe(true);
    expect(strip(st(r).project!)).toBe(strip(current));
  });

  test('H6 a manual version can be renamed, and the name survives a restart', async () => {
    const r = await setup();
    const v = (await r.manual('first try'))!;
    expect(await r.rename(v.id, 'Before the boss room')).toBe(true);
    r.db.close();
    const db2 = await ProjectStore.open(`recqa-${n}`, factory);
    const s2 = new EditorStore();
    (s2 as unknown as { db: ProjectStore }).db = db2;
    const r2 = await bindRecovery(s2, db2, { factory, name: `recqa-${n}` });
    await s2.openProject(r.p0.id);
    expect((await r2.list()).find((x) => x.id === v.id)?.words).toContain('Before the boss room');
  });

  test('H7 comparing two versions names what changed in plain words, and never says "identical" when they differ', async () => {
    const { project, files } = await rep();
    const r = await setup(project, files);
    const a = (await r.manual())!;
    r.s.edit('Change', (p) => ({
      ...p,
      levels: p.levels.slice(0, -1),
      settings: { ...p.settings, checkpointRespawn: 'persistent' },
      story: { ...p.story, documents: p.story.documents.map((d) => ({ ...d, title: d.title + ' (edited)' })) },
    }));
    const b = (await r.manual())!;
    const text = await r.compare(a.id, b.id);
    expect(text).not.toMatch(/identical|no differences|same/i);
    expect(text).toMatch(/map/i);
    expect(text).toMatch(/Arena Two|removed|1 map/i);
    expect(text).toMatch(/checkpoint|respawn|setting/i);
    expect(text).not.toMatch(/[{}[\]"]{3,}/); // not raw JSON
    const same = await r.compare(b.id, b.id);
    expect(same).toMatch(/identical|no differences|same|no changes/i);
  });

  test('H8 a version duplicated into a separate project: the original is untouched, the copy has the files', async () => {
    const { project, files } = await rep();
    const r = await setup(project, files);
    const v = (await r.manual())!;
    room(r, 2);
    await r.s.save();
    const stored = strip((await r.db.load(project.id)).project);
    const id = await r.duplicate(v.id);
    expect(id).toBeTruthy();
    expect(id).not.toBe(project.id);
    const copy = await r.db.load(id!);
    expect(copy.project.levels.length).toBe(r.p0.levels.length);
    expect(strip((await r.db.load(project.id)).project)).toBe(stored);
    expect((await r.db.getFiles(id!)).size).toBe(files.size);
  });

  test('H9 A7 a backup can be deleted when safe; the last known-good (only) one cannot', async () => {
    const r = await setup();
    room(r, 2);
    const a = (await r.manual())!;
    room(r, 9);
    const b = (await r.manual())!;
    expect(await r.remove(a.id)).toBe(true);
    expect((await r.list()).some((x) => x.id === a.id)).toBe(false);
    // b is now the only (so the last known-good) version.
    const removed = await r.remove(b.id).catch(() => false);
    const still = (await r.list()).some((x) => x.id === b.id);
    expect(removed === false || still, 'the last good version stays (or the owner is asked)').toBe(true);
  });

  test('H10 restore the latest known-good version skips a damaged newer one (A5)', async () => {
    const r = await setup();
    room(r, 2);
    const good = (await r.manual())!;
    room(r, 9);
    const bad = (await r.manual())!;
    await r.corrupt(bad.id);
    const list = await r.list();
    expect.soft(list.find((x) => x.id === bad.id)?.restorable ?? false, 'a damaged version is not offered as restorable').toBe(false);
    expect(await r.restore(bad.id).catch(() => false), 'restoring the damaged one is refused').toBe(false);
    room(r, 16);
    expect(await r.restoreLatestGood()).toBe(true);
    expect(strip(st(r).project!)).toBe(strip((await r.payload(good.id)) as Project));
  });

  test('H12 A8 undo after a restore never mixes the two states, and redo comes back to the restored one', async () => {
    const r = await setup();
    room(r, 2);
    const v = (await r.manual())!;
    room(r, 9);
    const pre = st(r).project!;
    await r.restore(v.id);
    const restored = st(r).project!;
    r.s.undo();
    const u = st(r).project!;
    expect([strip(pre), strip(restored)]).toContain(strip(u));
    r.s.redo();
    expect(strip(st(r).project!)).toBe(strip(restored));
    // Undo all the way: never a project that is neither (half of each).
    for (let i = 0; i < 10; i++) r.s.undo();
    const bottom = cells(st(r).project!);
    expect([cells(r.p0), cells(r.p0) + 25, cells(r.p0) + 50]).toContain(bottom);
  });

  test('H13 a restored project is editable and saves and reopens as restored', async () => {
    const r = await setup();
    room(r, 2);
    const v = (await r.manual())!;
    room(r, 9);
    await r.restore(v.id);
    room(r, 20);
    expect(await r.s.save()).toBe(true);
    const back = await r.db.load(r.p0.id);
    expect(cells(back.project)).toBe(cells(r.p0) + 50);
  });

  test("H14 one project's versions never show in, or restore into, another project", async () => {
    const r = await setup();
    room(r, 2);
    const v = (await r.manual())!;
    const other = createProjectFromTemplate('RQA other', 'two-rooms');
    await r.db.save(other);
    await r.s.openProject(other.id);
    if (st(r).dialog) r.s.closeDialog();
    expect((await r.list(other.id)).some((x) => x.id === v.id)).toBe(false);
    const ok = await r.restore(v.id).catch(() => false);
    // Either refused, or (if allowed) it must not overwrite the other project with the first one's data.
    const otherNow = await r.db.load(other.id);
    expect(otherNow.project.name).toBe('RQA other');
    if (ok) expect(st(r).project!.id).toBe(other.id);
  });
});

// ---------------------------------------------------------------- Agents 4-5: crash recovery and transactions
describe('RECQA crash recovery and transactions', () => {
  test('C8 the recovery copy never overwrites the last good save, and a reopen offers it without applying it', async () => {
    const r = await setup();
    room(r, 2);
    await r.s.save();
    const saved = strip((await r.db.load(r.p0.id)).project);
    room(r, 9);
    await r.s.flushAutosave(true);
    expect(strip((await r.db.load(r.p0.id)).project)).toBe(saved);
    const s2 = new EditorStore();
    (s2 as unknown as { db: ProjectStore }).db = r.db;
    await s2.openProject(r.p0.id);
    expect(strip(s2.getState().project!)).toBe(saved);
    expect(s2.getState().dialog, 'recovery is offered').not.toBeNull();
  });

  test('T3 a restore that fails while writing leaves the open and the stored project as they were, and says so', async () => {
    const r = await setup();
    room(r, 2);
    const v = (await r.manual())!;
    room(r, 9);
    await r.s.save();
    const open = st(r).project!;
    const stored = strip((await r.db.load(open.id)).project);
    let failing = true;
    undoFault = failWrites(() => failing);
    const ok = await r.restore(v.id).catch(() => false);
    failing = false;
    if (!ok) {
      expect(strip(st(r).project!)).toBe(strip(open));
      expect(said(r)).toMatch(/could not|couldn't|failed|not restored/);
    }
    expect(strip((await r.db.load(open.id)).project)).toBe(stored);
  });

  test('A1 restore loops (A, B, A, B ... 12 times): every state still restorable, the newest work never lost, growth bounded', async () => {
    const r = await setup();
    room(r, 2);
    const a = (await r.manual())!;
    room(r, 9);
    const b = (await r.manual())!;
    room(r, 16);
    const newest = strip(st(r).project!);
    for (let i = 0; i < 12; i++) expect(await r.restore(i % 2 ? b.id : a.id)).toBe(true);
    const list = await r.list();
    expect(list.length).toBeLessThan(60);
    const payloads = await Promise.all(list.filter((x) => x.restorable).map(async (x) => strip((await r.payload(x.id)) as Project)));
    const kinds = list.map((x) => `${x.type}:${x.words}`).join(' | ');
    expect(payloads.includes(newest), `the work from before the loop is still in the history; versions now: ${kinds}`).toBe(true);
    expect(payloads).toContain(strip((await r.payload(a.id)) as Project));
  });

  test('A2 a restore while an AI batch waits: never a mix of the batch and the restored version', async () => {
    const r = await setup();
    room(r, 2);
    const v = (await r.manual())!;
    // As sfm.batch runs an async request: its first part, then it waits (its calls are a script's).
    const h = r.s.beginBatch('AI: slow job');
    r.s.runBatch(h, () => r.s.asScript(() => room(r, 9)));
    r.s.markBatchAsync(h);
    const trace: string[] = [`p0=${cells(r.p0)}`, `before=${cells(st(r).project!)}`, `asyncBatch=${r.s.asyncBatch}`];
    const keeper = (r.s as unknown as { versions: { restore(id: string): Promise<{ ok: boolean; message: string }> } }).versions;
    const res = await keeper.restore(v.id);
    const ok = res.ok;
    trace.push(`restore=${JSON.stringify(res)}`, `afterRestore=${cells(st(r).project!)}`);
    r.s.runBatch(h, () => r.s.asScript(() => room(r, 16)));
    trace.push(`afterRoom16=${cells(st(r).project!)}`);
    r.s.endBatch(true, h);
    const c = cells(st(r).project!);
    trace.push(`end=${c}`);
    console.log(`[A2 trace] ${trace.join(' ')}`);
    if (ok) expect(c, `restored: the batch's later work does not land in it (${trace.join(' ')})`).toBe(cells(r.p0) + 25);
    else expect(c, `refused: the batch's two rooms and the owner's one, nothing else (${trace.join(' ')})`).toBe(cells(r.p0) + 75);
  });

  test('A9 A10 hostile names and quick backups: ids unique, names with quotes/HTML/path parts are safe, nothing else overwritten', async () => {
    const r = await setup();
    const other = createProjectFromTemplate('Untouched', 'two-rooms');
    await r.db.save(other);
    const otherBefore = strip((await r.db.load(other.id)).project);
    const ids = new Set<string>();
    for (let i = 0; i < 25; i++) {
      room(r, 2 + (i % 8) * 6);
      const v = await r.manual(i % 2 ? `../${other.id}` : `"><img src=x onerror=alert(1)> ${i}`);
      if (v) ids.add(v.id);
    }
    const list = await r.list();
    expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
    for (const v of list.slice(-3)) await r.rename(v.id, `${other.id}/../../x`);
    expect(strip((await r.db.load(other.id)).project)).toBe(otherBefore);
    expect((await r.list(other.id)).length).toBe(0);
  });

  test('A11 deleting a project (as the owner does, from the project list): its versions never show in another project, and if they are kept they bring it back whole', async () => {
    const r = await setup();
    room(r, 2);
    await r.s.save();
    const want = strip(st(r).project!);
    const id = r.p0.id;
    r.s.closeProject();
    await r.s.refreshProjects();
    r.s.updateSettings({ confirmDeletes: false });
    r.s.deleteStoredProject(id);
    for (let i = 0; i < 200 && (await r.db.exists(id)); i++) await new Promise((res) => setTimeout(res, 10));
    expect(await r.db.exists(id)).toBe(false);
    await r.s.createProject('RQA after delete', 'starter-room');
    expect((await r.list()).some((v) => v.projectId === id)).toBe(false);
    const kept = await r.list(id);
    if (kept.length) {
      const keeper = (r.s as unknown as { versions: { restoreClosed(v: string): Promise<{ ok: boolean }> } }).versions;
      const newest = kept.sort((x, y) => y.createdAt - x.createdAt)[0];
      expect((await keeper.restoreClosed(newest.id)).ok).toBe(true);
      expect(strip((await r.db.load(id)).project)).toBe(want);
    }
  });
});

// ---------------------------------------------------------------- Agent 8: adversarial (written after reading the design)
describe('RECQA adversarial data loss', () => {
  test('T3b a restore whose final save fails (the projects store refuses the write): the open project and its undo steps are put back', async () => {
    const r = await setup();
    room(r, 2);
    const v = (await r.manual())!;
    room(r, 9);
    const open = st(r).project!;
    const past = st(r).past.length;
    let failing = false;
    undoFault = failWrites(
      () => failing,
      (name) => name === 'data' || name === 'meta',
    );
    const keeper = (r.s as unknown as { versions: { restore(id: string): Promise<{ ok: boolean; message: string }> } }).versions;
    // Fail only once the version from before has been kept: the save of the restored project is what fails.
    const run = keeper.restore(v.id);
    failing = true;
    const res = await run;
    failing = false;
    expect(res.ok).toBe(false);
    expect(st(r).project).toBe(open);
    expect(st(r).past.length).toBe(past);
    // The owner is told why (the Version History window shows the message restore() answers, or the Activity list has it).
    expect(`${(res as { message?: string }).message ?? ''} ${said(r)}`.toLowerCase()).toMatch(/could not (be )?sav|not saved|storage/);
  });

  test('A12 a version restored after its project was replaced by an imported file gets ITS OWN pictures back, not the imported ones', async () => {
    const { project, files } = await rep();
    const r = await setup(project, files);
    const key = [...files.keys()][0];
    const original = files.get(key)!;
    const v = (await r.manual())!;
    // The same project (same id), exported elsewhere with a different picture under the same file key, imported with Replace.
    const changed = new Map(files);
    changed.set(key, new Uint8Array(original.length + 7).fill(7));
    const sfmBytes = await buildPackage({ ...project, name: 'Imported over it' }, changed);
    r.s.closeProject();
    await r.s.importPackage(new Blob([sfmBytes as Uint8Array<ArrayBuffer>]), 'x.sfm');
    const ask = st(r).dialog as unknown as { kind: string; onReplace?: () => void } | null;
    expect(ask?.kind).toBe('import-conflict');
    ask!.onReplace!();
    for (let i = 0; i < 300 && (await r.db.load(project.id)).project.name !== 'Imported over it'; i++) await new Promise((res) => setTimeout(res, 10));
    expect((await r.db.load(project.id)).project.name).toBe('Imported over it');
    expect((await r.db.getFiles(project.id)).get(key)!.length).toBe(original.length + 7);
    await r.s.openProject(project.id);
    if (st(r).dialog) r.s.closeDialog();
    expect(await r.restore(v.id)).toBe(true);
    expect(st(r).project!.name).toBe(project.name);
    // What the restored project shows: the file its asset points at now (the same asset, whatever key it is stored under).
    const assetId = project.assets.find((a) => (a.file ?? a.id) === key)!.id;
    const restoredAsset = st(r).project!.assets.find((a) => a.id === assetId)!;
    const now = (await r.db.getFiles(project.id)).get(restoredAsset.file ?? restoredAsset.id)!;
    expect(Buffer.compare(Buffer.from(now), Buffer.from(original)), 'the restored version shows its own picture').toBe(0);
    // And it stays so after a save and a reopen (the key it points at is really stored).
    expect(await r.s.save()).toBe(true);
    const reopened = (await r.db.load(project.id)).project.assets.find((a) => a.id === assetId)!;
    const again = (await r.db.getFiles(project.id)).get(reopened.file ?? reopened.id)!;
    expect(Buffer.compare(Buffer.from(again), Buffer.from(original))).toBe(0);
  });

  test('A12b a version made AFTER such an import, duplicated into its own project, carries the pictures it really had', async () => {
    const { project, files } = await rep();
    const r = await setup(project, files);
    const key = [...files.keys()][0];
    await r.manual(); // the file is now known to Version History under this key
    const changed = new Map(files);
    const fresh = new Uint8Array(files.get(key)!.length + 11).fill(9);
    changed.set(key, fresh);
    const sfmBytes = await buildPackage({ ...project, name: 'Imported over it' }, changed);
    r.s.closeProject();
    await r.s.importPackage(new Blob([sfmBytes as Uint8Array<ArrayBuffer>]), 'x.sfm');
    (st(r).dialog as unknown as { onReplace: () => void }).onReplace();
    for (let i = 0; i < 300 && (await r.db.load(project.id)).project.name !== 'Imported over it'; i++) await new Promise((res) => setTimeout(res, 10));
    await r.s.openProject(project.id);
    if (st(r).dialog) r.s.closeDialog();
    room(r, 2);
    const v2 = (await r.manual())!;
    const copy = await r.duplicate(v2.id);
    expect(copy).toBeTruthy();
    const got = (await r.db.getFiles(copy!)).get(key)!;
    expect(Buffer.compare(Buffer.from(got), Buffer.from(fresh)), 'the copy has the picture the project had when the version was made').toBe(0);
  });

  test('A13 the owner works by hand between two AI batches (well within 30 s): there is a version from just before the second batch holding that work', async () => {
    const r = await setup();
    const keeper = (r.s as unknown as { versions: { beforeBatch(l: string): void } }).versions;
    const aiBatch = (label: string, fn: () => void) => {
      keeper.beforeBatch(label);
      const h = r.s.beginBatch(label);
      r.s.runBatch(h, () => r.s.asScript(fn));
      r.s.endBatch(true, h);
    };
    aiBatch('AI: first room', () => room(r, 2));
    // The owner draws by hand.
    room(r, 9);
    room(r, 16);
    const owners = strip(st(r).project!);
    // A second AI request that throws everything away.
    aiBatch('AI: start over', () =>
      r.s.edit('AI wipe', (p) => ({
        ...p,
        levels: p.levels.map((l) => ({ ...l, floors: l.floors.map((f) => ({ ...f, cells: f.cells.map(() => ({ kind: 'empty' }) as never) })) })),
      })),
    );
    await (r.s as unknown as { versions: { settled(): Promise<void> } }).versions.settled();
    expect(cells(st(r).project!), 'the second request really wiped the map').toBe(0);
    const list = await r.list();
    const held = await Promise.all(list.map(async (x) => strip((await r.payload(x.id)) as Project)));
    expect(held, "the owner's hand-drawn rooms are in some version").toContain(owners);
  });

  test('A14 placing checkpoints one by one never pushes the "Before ... Generation" version out of Version History', async () => {
    const r = await setup();
    // A generated map (as GenerateDialog does: one undo step labelled Generate map).
    r.s.edit('Generate map', (p) => ({ ...p, name: p.name }) as Project);
    room(r, 2); // the generator's result (any change)
    r.s.edit('Generate map', (p) => ({ ...p, levels: [...p.levels] }));
    await (r.s as unknown as { versions: { settled(): Promise<void> } }).versions.settled();
    const gen = (await r.list()).filter((x) => /generat/i.test(x.words));
    expect(gen.length, 'a Before Map Generation version').toBeGreaterThanOrEqual(1);
    for (let i = 0; i < 14; i++)
      r.s.editFloor('Place checkpoint', (f) => ({
        ...f,
        things: [...f.things, { id: `thg_rqa_cp_${i}`, type: 'checkpoint', x: 3.5 + (i % 4), y: 3.5 + Math.floor(i / 4), angle: 0, props: {} }],
      }));
    await (r.s as unknown as { versions: { settled(): Promise<void> } }).versions.settled();
    // The checkpoints really went in (else there was nothing to push anything out).
    expect(st(r).project!.levels[0].floors[0].things.filter((t) => t.id.startsWith('thg_rqa_cp_')).length).toBe(14);
    const after = await r.list();
    expect(
      after.some((x) => x.id === gen[0].id),
      'the version from before generating is still there',
    ).toBe(true);
    expect(after.length, 'no flood of versions for small edits').toBeLessThan(12);
  });
});

// ---------------------------------------------------------------- Agent 6: storage
describe('RECQA storage and retention', () => {
  test('S1 S6 retention: automatic and pre-operation versions are capped; manual ones and the last good one are kept', async () => {
    const r = await setup();
    room(r, 2);
    const m1 = (await r.manual('keep me 1'))!;
    for (let i = 0; i < 30; i++) {
      r.s.edit(`Edit ${i}`, (p) => ({ ...p, name: `RQA ${n} v${i}` }));
      await r.periodic();
    }
    room(r, 9);
    const m2 = (await r.manual('keep me 2'))!;
    const list = await r.list();
    const auto = list.filter((x) => /auto|periodic/i.test(x.type));
    expect(auto.length, 'automatic versions capped (spec default 20)').toBeLessThanOrEqual(20);
    expect(auto.length, 'but kept up to the cap').toBeGreaterThanOrEqual(10);
    expect(list.some((x) => x.id === m1.id)).toBe(true);
    expect(list.some((x) => x.id === m2.id)).toBe(true);
    const newestAuto = auto.sort((a, b) => b.createdAt - a.createdAt)[0];
    expect((newestAuto?.words ?? '') + JSON.stringify((await r.payload(newestAuto.id)) as Project).slice(0, 200)).toContain('v29');
  });

  test('S2 the storage summary counts what is stored', async () => {
    const r = await setup();
    room(r, 2);
    await r.manual();
    room(r, 9);
    await r.periodic();
    const u = await r.usage();
    const list = await r.list();
    expect(u.versions).toBe(list.length);
    expect(u.manual).toBe(list.filter((x) => /manual/i.test(x.type)).length);
    expect(u.bytes).toBeGreaterThan(0);
  });

  test('S3 A4 storage full during periodic backups: no crash, the owner is told once, editing and saving go on', async () => {
    const r = await setup();
    let failing = true;
    undoFault = failWrites(
      () => failing,
      (s) => !OLD_STORES.has(s),
      'throw',
    );
    for (let i = 0; i < 5; i++) {
      room(r, 2 + i * 6);
      await r.periodic().catch((e) => {
        throw new Error(`periodic backup threw into the editor: ${e}`);
      });
    }
    failing = false;
    expect(await r.s.save()).toBe(true);
    expect(cells((await r.db.load(r.p0.id)).project)).toBe(cells(r.p0) + 125);
    const warnings = st(r).toasts.filter((t) => /backup|space|storage|full/i.test(JSON.stringify(t)));
    expect(warnings.length, 'told, but not five pop-ups').toBeLessThanOrEqual(2);
  });

  test('S5 saving does not make a version every time', async () => {
    const r = await setup();
    const n0 = (await r.list()).length;
    for (let i = 0; i < 6; i++) {
      room(r, 2 + i * 6);
      await r.s.save();
    }
    expect((await r.list()).length - n0).toBeLessThanOrEqual(2);
  });
});

// ---------------------------------------------------------------- Agent 7: compatibility (legacy files, backup file)
describe('RECQA compatibility with files', () => {
  test.each(['old.sfm', 'rich.sfm', 'two.sfm', 'campaign-3-episodes.sfm', 'no-multiplayer-field.sfm'])(
    'K2 legacy file %s: imports, backs up, and a restore brings it back unchanged (pictures too)',
    async (file) => {
      const r = await setup();
      const bytes = readFileSync(`tests/fixtures/legacy/${file}`);
      const res = await r.s.importPackage(new Blob([bytes]), file, { open: true });
      expect(res, `imported: ${said(r)}`).not.toBeNull();
      if (st(r).dialog) r.s.closeDialog();
      const id = res!.id;
      // Import opens the file only when no project is open (as on Home); here one is, so it is opened as the owner would.
      if (st(r).project?.id !== id) await r.s.openProject(id);
      if (st(r).dialog) r.s.closeDialog();
      expect(st(r).project!.id).toBe(id);
      const opened = strip(st(r).project!);
      const filesOpened = await r.db.getFiles(id);
      const v = (await r.manual(`K2 ${file}`))!;
      expect(v, 'a manual backup of the imported project').not.toBeNull();
      expect(r.s.edit('K2 change', (p) => ({ ...p, name: `${p.name} changed`, levels: p.levels.slice(0, 1) }))).toBe(true);
      expect(await r.restore(v.id)).toBe(true);
      expect(strip(st(r).project!), 'the restored project is the imported one').toBe(opened);
      // Its pictures and sounds as imported: the bytes each asset points at now.
      const now = await r.db.getFiles(id);
      for (const a of st(r).project!.assets) {
        const want = filesOpened.get(a.file ?? a.id);
        if (!want) continue;
        const got = now.get(a.file ?? a.id);
        expect(got && Buffer.compare(Buffer.from(got), Buffer.from(want)), `asset ${a.name}`).toBe(0);
      }
      expect(await r.s.save()).toBe(true);
      expect(strip((await r.db.load(id)).project), 'saved and reopened as restored').toBe(opened);
    },
  );

  test('K6 the backup file (.sfm) still works with Version History on: it holds the project as open and no version history', async () => {
    const { project, files } = await rep();
    const r = await setup(project, files);
    await r.manual('K6 manual');
    room(r, 2);
    await r.periodic();
    const { bytes } = await r.s.packageBytes();
    const pkg = await readPackage(bytes);
    expect(strip(pkg.project)).toBe(strip(st(r).project!));
    expect(pkg.files.size).toBe(files.size);
    const all = await readZip(bytes);
    const text = [...all.values()].map((b) => Buffer.from(b).toString('latin1')).join('\n');
    expect(text, 'no version history inside the backup file').not.toMatch(/K6 manual|Manual Snapshot|Automatic Backup|Before Restoring/);
    // And it opens again as a separate copy with the same content.
    const back = await r.s.importPackage(new Blob([bytes as Uint8Array<ArrayBuffer>]), 'k6.sfm', { open: false, asCopy: true });
    expect(back).not.toBeNull();
    const copy = (await r.db.load(back!.id)).project;
    expect(copy.levels.length).toBe(st(r).project!.levels.length);
  });
});

// ---------------------------------------------------------------- owner P0 (2026-12-11): "Recover shows the same window again"
describe('RECOV-LOOP, R1, R9: recovered work stays recovered; a copy is never lost', () => {
  const at = (p: Project, x: number) => {
    const f = p.levels[0].floors[0];
    return f.cells[4 * f.width + x].kind;
  };
  /** The app started again on the same storage (a new tab), with the same Version History. */
  async function restart(r: Rq, id: string): Promise<Rq> {
    const s = new EditorStore();
    (s as unknown as { db: ProjectStore }).db = r.db;
    const rq = await bindRecovery(s, r.db, { factory, name: `recqa-${n}` });
    await s.openProject(id);
    return rq;
  }
  const offered = (r: Rq) => {
    const d = r.s.getState().dialog;
    if (d?.kind !== 'recover') throw new Error(`no recovery offered (${d?.kind ?? 'no window'})`);
    return d;
  };
  /** The versions of a project, each as the project it holds. */
  async function versionsOf(r: Rq, id: string): Promise<{ words: string; project: Project }[]> {
    const out: { words: string; project: Project }[] = [];
    for (const v of await r.list(id)) {
      const copy = await r.duplicate(v.id);
      if (copy) out.push({ words: v.words, project: (await r.db.load(copy)).project });
    }
    return out;
  }

  test('recover, start again: nothing is offered and the work is there; edit, save, start again; interrupted again: recovered again', async () => {
    const r = await setup(createProjectFromTemplate('Loop', 'empty'));
    const id = r.p0.id;
    room(r, 2);
    await r.s.flushAutosave(true); // the page closed before Save
    const a = await restart(r, id);
    a.s.acceptRecovery(offered(a).recovered);
    expect(at(a.s.getState().project!, 2)).toBe('wall');
    // Saved at once (before: left unsaved, so the same window came back at every start).
    await vi.waitFor(() => expect(a.s.dirty).toBe(false));
    expect(at((await r.db.load(id)).project, 2)).toBe('wall');
    await vi.waitFor(async () => expect(await r.db.getAutosaves(id)).toEqual([]));
    // The saved version it replaced can still be brought back from Version History.
    expect((await versionsOf(a, id)).some((v) => at(v.project, 2) === 'empty')).toBe(true);
    const b = await restart(r, id);
    expect(b.s.getState().dialog).toBeNull();
    expect(at(b.s.getState().project!, 2)).toBe('wall');
    room(b, 12);
    expect(await b.s.save()).toBe(true);
    const c = await restart(r, id);
    expect(c.s.getState().dialog).toBeNull();
    expect([at(c.s.getState().project!, 2), at(c.s.getState().project!, 12)]).toEqual(['wall', 'wall']);
    room(c, 22);
    await c.s.flushAutosave(true); // interrupted again
    const e = await restart(r, id);
    e.s.acceptRecovery(offered(e).recovered);
    await vi.waitFor(() => expect(e.s.dirty).toBe(false));
    const saved = (await r.db.load(id)).project;
    expect([at(saved, 2), at(saved, 12), at(saved, 22)]).toEqual(['wall', 'wall', 'wall']);
    expect((await restart(r, id)).s.getState().dialog).toBeNull();
  });

  test('Version History cannot keep the saved version first: recovering opens the work unsaved, as before, and a copy of it stays', async () => {
    const r = await setup(createProjectFromTemplate('No history', 'empty'));
    const id = r.p0.id;
    room(r, 2);
    await r.s.flushAutosave(true);
    const a = await restart(r, id);
    const d = offered(a);
    let on = true;
    const undo = failWrites(() => on, (store) => !OLD_STORES.has(store));
    try {
      a.s.acceptRecovery(d.recovered);
      await vi.waitFor(async () => {
        const copies = await r.db.getAutosaves(id);
        expect(copies.map((x) => [x.key === d.key, at(x.project, 2)])).toEqual([[false, 'wall']]);
      });
    } finally {
      on = false;
      undo();
    }
    expect(a.s.dirty).toBe(true);
    expect(at((await r.db.load(id)).project, 2)).toBe('empty');
  });

  test('R1: "Open the last saved version" when Version History cannot keep the copy: the copy stays and is offered again', async () => {
    const r = await setup(createProjectFromTemplate('R1', 'empty'));
    const id = r.p0.id;
    room(r, 2);
    await r.s.flushAutosave(true);
    const a = await restart(r, id);
    offered(a);
    let on = true;
    const undo = failWrites(() => on, (store) => !OLD_STORES.has(store));
    try {
      await a.s.discardRecovery();
    } finally {
      on = false;
      undo();
    }
    expect(a.s.getState().dialog).toBeNull();
    expect((await r.db.getAutosaves(id)).map((x) => at(x.project, 2))).toEqual(['wall']);
    expect(at(offered(await restart(r, id)).recovered, 2)).toBe('wall');
  });

  test('R9: deleting a project keeps its unsaved recovery copy in Version History, whole', async () => {
    const r = await setup(createProjectFromTemplate('R9', 'empty'));
    const id = r.p0.id;
    room(r, 2);
    await r.s.flushAutosave(true); // unsaved work, left by a closed page
    const h = new EditorStore();
    (h as unknown as { db: ProjectStore }).db = r.db;
    const hq = await bindRecovery(h, r.db, { factory, name: `recqa-${n}` });
    await h.refreshProjects();
    h.updateSettings({ confirmDeletes: false });
    h.deleteStoredProject(id);
    for (let i = 0; i < 200 && (await r.db.exists(id)); i++) await new Promise((res) => setTimeout(res, 10));
    expect(await r.db.exists(id)).toBe(false);
    const kept = await versionsOf(hq, id);
    expect(kept.some((v) => /Unsaved Changes Before Deleting/.test(v.words) && at(v.project, 2) === 'wall')).toBe(true);
  });
});
