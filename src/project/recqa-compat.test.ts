// RECQA K1/K3 (spec Phase 12 "Compatibility tests", Phase 15.2): browser storage written by the app BEFORE Project
// Recovery (commit 833de2f, storage version 1) must open unchanged with the current code. The dump
// (tests/fixtures/recqa/pre-recovery-idb.json.gz, made by recqa-make-fixture.test.ts with the frozen old storage code)
// is loaded RAW into a version-1 database here, exactly as an owner's browser holds it, then opened with today's code.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

vi.mock('../editor/map/textureCache', () => ({ textureCache: () => ({ setCustom() {}, retainCustom() {} }) }));
vi.mock('../editor/art', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../editor/art')>()),
  encodePng: async () => new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
  cloneCanvas: (c: HTMLCanvasElement) => c,
  averageColor: () => '#808080',
}));
vi.mock('../editor/media', async (importOriginal) => ({ ...(await importOriginal<typeof import('../editor/media')>()), audioDuration: async () => 1 }));

import { ProjectStore } from './storage';
import { normalizeProject } from './normalize';
import { EditorStore, type EditorState } from '../editor/store';
import type { Project } from './types';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
};

interface Dump {
  dbName: string;
  dbVersion: number;
  ids: Record<'rep' | 'gen' | 'legacy' | 'small', string>;
  stores: Record<string, Record<string, unknown>[]>;
}

function dec(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(dec);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.__u8 === 'string' && Object.keys(o).length === 1) return new Uint8Array(Buffer.from(o.__u8, 'base64'));
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, dec(x)]));
  }
  return v;
}

export function loadDump(): Dump {
  const d = JSON.parse(gunzipSync(readFileSync('tests/fixtures/recqa/pre-recovery-idb.json.gz')).toString('utf8')) as Dump;
  d.stores = dec(d.stores) as Dump['stores'];
  return d;
}

/** Write the dump into `factory` as the OLD app did: version 1, its five stores, raw records. */
export async function plantOldStorage(factory: IDBFactory, d: Dump, name = d.dbName): Promise<void> {
  const db = await new Promise<IDBDatabase>((res, rej) => {
    const r = factory.open(name, d.dbVersion);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const s of ['meta', 'data', 'backup', 'autosave']) db.createObjectStore(s, { keyPath: 'id' });
      db.createObjectStore('files', { keyPath: 'key' }).createIndex('projectId', 'projectId');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const tx = db.transaction(Object.keys(d.stores), 'readwrite');
  for (const [s, recs] of Object.entries(d.stores)) for (const rec of recs) tx.objectStore(s).put(rec);
  await new Promise<void>((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
  db.close();
}

const strip = (p: Project) => {
  const { updatedAt: _u, ...rest } = p;
  void _u;
  return JSON.stringify(rest);
};

describe('RECQA K1: storage from before Project Recovery opens unchanged', () => {
  test('K1 every old project loads with the same content, files and old backup copy', async () => {
    const d = loadDump();
    const factory = new IDBFactory();
    await plantOldStorage(factory, d);
    const ps = await ProjectStore.open(d.dbName, factory);
    const list = await ps.list();
    expect(list.map((s) => s.id).sort()).toEqual(Object.values(d.ids).sort());
    for (const rec of d.stores.data) {
      const id = rec.id as string;
      const { project } = await ps.load(id);
      const expected = normalizeProject(rec.project).project;
      expected.id = id;
      expect(strip(project), `project ${id} content`).toBe(strip(expected));
      const files = await ps.getFiles(id);
      const want = d.stores.files.filter((f) => f.projectId === id);
      expect(files.size, `files of ${id}`).toBe(want.length);
      for (const f of want) expect(Buffer.compare(Buffer.from(files.get(f.assetId as string)!), Buffer.from(f.data as Uint8Array)), `file ${f.key}`).toBe(0);
    }
    // The old "copy from before the last save" is still there.
    const b = await ps.loadBackup(d.ids.rep);
    expect(b.project.levels[0].name).toBe('Gate');
    ps.close();
  });

  test('K1 opening the old storage twice (upgrade, close, reopen) changes nothing in the saved projects', async () => {
    const d = loadDump();
    const factory = new IDBFactory();
    await plantOldStorage(factory, d);
    const a = await ProjectStore.open(d.dbName, factory);
    const first = await Promise.all(Object.values(d.ids).map(async (id) => strip((await a.load(id)).project)));
    a.close();
    const b = await ProjectStore.open(d.dbName, factory);
    const second = await Promise.all(Object.values(d.ids).map(async (id) => strip((await b.load(id)).project)));
    expect(second).toEqual(first);
    b.close();
  });

  test('K1 unsaved changes left by an old tab (per-tab copy) are still offered back when the project opens', async () => {
    const d = loadDump();
    const factory = new IDBFactory();
    await plantOldStorage(factory, d);
    const s = new EditorStore();
    (s as unknown as { db: ProjectStore }).db = await ProjectStore.open(d.dbName, factory);
    await s.openProject(d.ids.gen);
    const st = s.getState() as EditorState;
    expect(st.project?.id).toBe(d.ids.gen);
    // Something must offer the left-behind changes (the old Recover dialog, or the new interrupted-session notice).
    const dialog = st.dialog as unknown as Record<string, unknown> | null;
    expect(dialog, 'a recovery offer is shown').not.toBeNull();
    const offered = JSON.stringify(dialog);
    expect(offered).toContain('Edited but not saved');
    // Nothing was overwritten: the saved project is still the saved one.
    expect(st.project!.levels.map((l) => l.name)).not.toContain('Edited but not saved');
    const stored = await (s as unknown as { db: ProjectStore }).db.load(d.ids.gen);
    expect(stored.project.levels.map((l) => l.name)).not.toContain('Edited but not saved');
  });

  test('K1 the old bare-id recovery copy (oldest app versions) is still offered', async () => {
    const d = loadDump();
    const factory = new IDBFactory();
    await plantOldStorage(factory, d);
    const s = new EditorStore();
    (s as unknown as { db: ProjectStore }).db = await ProjectStore.open(d.dbName, factory);
    await s.openProject(d.ids.legacy);
    const offered = JSON.stringify((s.getState() as EditorState).dialog ?? null);
    expect(offered).toContain('Old Legacy Rich (unsaved rename)');
    expect(s.getState().project!.name).toBe('Old Legacy Rich');
  });

  test('K3 an old project opened, edited, saved and reopened keeps everything else unchanged', async () => {
    const d = loadDump();
    const factory = new IDBFactory();
    await plantOldStorage(factory, d);
    const s = new EditorStore();
    const ps = await ProjectStore.open(d.dbName, factory);
    (s as unknown as { db: ProjectStore }).db = ps;
    await s.openProject(d.ids.rep);
    s.closeDialog();
    const before = s.getState().project!;
    s.renameLevel(before.levels[1].id, 'Yard renamed by RECQA');
    expect(await s.save()).toBe(true);
    const again = await ps.load(d.ids.rep);
    expect(again.project.levels[1].name).toBe('Yard renamed by RECQA');
    const strip2 = (p: Project) => strip({ ...p, levels: p.levels.map((l, i) => (i === 1 ? { ...l, name: '' } : l)) });
    expect(strip2(again.project)).toBe(strip2(before));
    expect((await ps.getFiles(d.ids.rep)).size).toBe(7);
  });
});
