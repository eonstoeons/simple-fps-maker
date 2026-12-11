// TSAVE-4: sfm.openProject called just after browser storage opened, before its list of projects was read (a script, or
// a test, starting right after the page loads). It waited for storage only, then waited again at once, and again, with
// no pause: the list could never be read, so the tab stopped answering while its memory grew.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { expect, test, vi } from 'vitest';

// As in saving-safety.test.ts: the parts that need a real browser are not used here.
vi.mock('./map/textureCache', () => ({ textureCache: () => ({ setCustom() {}, retainCustom() {} }) }));
vi.mock('./art', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./art')>()),
  encodePng: async () => new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
  cloneCanvas: (c: HTMLCanvasElement) => c,
  averageColor: () => '#808080',
}));
vi.mock('./media', async (importOriginal) => ({ ...(await importOriginal<typeof import('./media')>()), audioDuration: async () => 1 }));
import { store, type EditorState } from './store';
import { automation } from '../api/automation';
import { ProjectStore } from '../project/storage';
import { createProjectFromTemplate } from '../project/templates';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
};

test('sfm.openProject between storage opening and its list of projects being read waits for the list, then opens the project', async () => {
  const db = await ProjectStore.open('tsave-open-early', new IDBFactory());
  const p = createProjectFromTemplate('Early open', 'empty');
  await db.save(p);
  const inner = store as unknown as { db: ProjectStore | null; set(patch: Partial<EditorState>): void };
  (store as unknown as { syncArt: () => void }).syncArt = () => {};
  inner.db = db; // storage is open…
  expect(store.getState().ready).toBe(false); // …and its list of projects is not read yet
  // Were openProject to wait for storage again and again with no pause (the fault), nothing else could run: the count
  // stops it, so this test fails instead of hanging.
  const was = store.storageReady.bind(store);
  let calls = 0;
  store.storageReady = (limitMs?: number) => (++calls > 5 ? Promise.reject(new Error('storageReady was called again and again')) : was(limitMs));
  const opening = automation.openProject(p.id);
  await new Promise((r) => setTimeout(r, 150));
  // The list is read, as init() does, and the app is ready.
  inner.set({ projects: await db.list(), ready: true });
  await opening;
  expect(store.getState().project?.id).toBe(p.id);
  expect(calls).toBe(1);
});
