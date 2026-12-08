import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { createProjectFromTemplate } from '../templates';
import { serializeProject } from '../normalize';
import type { AssetMeta, Project } from '../types';
import { DEFAULT_RETENTION, VersionError, VersionStore, type VersionMeta } from './versions';
import { checkChange, riskOf } from './risk';

/** A project's stored files, as ProjectStore would have them. */
let files: Map<string, Map<string, Uint8Array>>;
let factory: IDBFactory;
let v: VersionStore;

const reader = async (id: string, keys: string[]) => {
  const all = files.get(id) ?? new Map();
  return new Map(keys.filter((k) => all.has(k)).map((k) => [k, all.get(k)!]));
};

beforeEach(async () => {
  files = new Map();
  factory = new IDBFactory();
  v = await VersionStore.open('test-versions', reader, factory);
});

function withPicture(p: Project, key: string, bytes: number[]): Project {
  const a = { id: key.split('.')[0], name: `Pic ${key}`, kind: 'texture', file: key, category: 'wall' } as unknown as AssetMeta;
  if (!files.has(p.id)) files.set(p.id, new Map());
  files.get(p.id)!.set(key, new Uint8Array(bytes));
  return { ...p, assets: [...p.assets, a] };
}

const renamed = (p: Project, name: string): Project => ({ ...p, name });

describe('VersionStore: making versions', () => {
  it('keeps a checked version with its metadata, and loads it back the same', async () => {
    const p = createProjectFromTemplate('Alpha', 'two-rooms');
    const { meta, skipped } = await v.create({ project: p, kind: 'manual', reason: 'Manual Snapshot', label: 'My label' });
    expect(skipped).toBe(false);
    expect(meta).toMatchObject({
      projectId: p.id,
      projectName: 'Alpha',
      kind: 'manual',
      reason: 'Manual Snapshot',
      label: 'My label',
      formatVersion: p.version,
      levelCount: p.levels.length,
      validated: true,
      restorable: true,
    });
    expect(meta.id).toMatch(/^ver_/);
    expect(meta.appVersion).toBeTruthy();
    expect(meta.projectBytes).toBeGreaterThan(0);
    expect(meta.createdAt).toBeGreaterThan(0);
    const loaded = await v.load(meta.id);
    expect(serializeProject(loaded.project)).toBe(serializeProject(p));
    expect(loaded.repairs).toEqual([]);
  });

  it('does not make duplicates of an unchanged project (periodic versions)', async () => {
    const p = createProjectFromTemplate('Same', 'starter-room');
    const a = await v.create({ project: p, kind: 'auto', reason: 'Automatic Backup', skipSame: true });
    const b = await v.create({ project: { ...p }, kind: 'auto', reason: 'Automatic Backup', skipSame: true });
    expect(a.skipped).toBe(false);
    expect(b.skipped).toBe(true);
    expect(b.meta.id).toBe(a.meta.id);
    const c = await v.create({ project: renamed(p, 'Changed'), kind: 'auto', reason: 'Automatic Backup', skipSame: true });
    expect(c.skipped).toBe(false);
    expect(await v.list(p.id)).toHaveLength(2);
  });

  it('refuses a project that does not load, and stores nothing', async () => {
    const p = createProjectFromTemplate('Bad', 'starter-room');
    await expect(v.create({ project: p, text: '{"format":"something else"}', kind: 'manual', reason: 'x' })).rejects.toBeInstanceOf(VersionError);
    expect(await v.list(p.id)).toEqual([]);
  });

  it('ids are unique', async () => {
    const p = createProjectFromTemplate('Ids', 'starter-room');
    const ids = new Set<string>();
    for (let i = 0; i < 12; i++) ids.add((await v.create({ project: p, kind: 'manual', reason: 'Manual Snapshot' })).meta.id);
    expect(ids.size).toBe(12);
  });
});

describe('VersionStore: pictures and sounds travel with versions', () => {
  it('a version restores its files even after they are gone from the project', async () => {
    const p = withPicture(createProjectFromTemplate('Pics', 'starter-room'), 'tex_a.1', [1, 2, 3, 4]);
    const { meta } = await v.create({ project: p, kind: 'manual', reason: 'Manual Snapshot' });
    expect(meta.assets).toHaveLength(1);
    expect(meta.missing).toEqual([]);
    files.get(p.id)!.clear(); // the project's own files are deleted
    const got = await v.loadFiles(meta);
    expect([...got.get('tex_a.1')!]).toEqual([1, 2, 3, 4]);
  });

  it('a file shared by versions is stored once and kept while any version uses it', async () => {
    let p = withPicture(createProjectFromTemplate('Shared', 'starter-room'), 'tex_a.1', [9, 9, 9]);
    const a = await v.create({ project: p, kind: 'manual', reason: 'one' });
    p = renamed(p, 'Shared 2');
    const b = await v.create({ project: p, kind: 'manual', reason: 'two' });
    expect(a.meta.refs.filter((r) => r.startsWith('a:'))).toEqual(b.meta.refs.filter((r) => r.startsWith('a:')));
    const use = await v.usage();
    expect(use.bytes).toBe(a.meta.projectBytes + b.meta.projectBytes + 3); // the file counted once
    // Delete the older one: the newer still has the file.
    await v.remove(a.meta.id);
    expect([...(await v.loadFiles(b.meta)).get('tex_a.1')!]).toEqual([9, 9, 9]);
  });

  it('names pictures whose file was already missing', async () => {
    const p = withPicture(createProjectFromTemplate('Missing', 'starter-room'), 'tex_m.1', [5]);
    files.get(p.id)!.clear();
    const { meta } = await v.create({ project: p, kind: 'manual', reason: 'x' });
    expect(meta.missing).toEqual(['Pic tex_m.1']);
    expect(meta.validated).toBe(true);
  });

  it('deleting every version of a project frees its blobs', async () => {
    const p = withPicture(createProjectFromTemplate('Gone', 'starter-room'), 'tex_g.1', [7, 7]);
    await v.create({ project: p, kind: 'manual', reason: 'x' });
    await v.create({ project: renamed(p, 'Gone 2'), kind: 'auto', reason: 'y' });
    expect(await v.removeProject(p.id)).toBe(2);
    const use = await v.usage();
    expect(use.versions).toBe(0);
    expect(use.bytes).toBe(0);
  });
});

describe('VersionStore: damage and storage failures', () => {
  it('RQA-7: a change whose storage never answers is given up with a plain error, and the next change still runs', async () => {
    const was = VersionStore.opTimeoutMs;
    VersionStore.opTimeoutMs = 80;
    try {
      const stuck = await VersionStore.open('test-stuck', () => new Promise(() => {}), factory); // its files never come
      const p: Project = {
        ...createProjectFromTemplate('Stuck', 'starter-room'),
        assets: [{ id: 'tex_x', name: 'X', kind: 'texture', mime: 'image/png', size: 3, width: 8, height: 8, file: 'tex_x.1', category: 'wall' }],
      };
      await expect(stuck.create({ project: p, kind: 'manual', reason: 'x' })).rejects.toThrow(/did not answer in time/);
      const q = createProjectFromTemplate('Next', 'starter-room'); // no files to read: it goes through
      const made = await stuck.create({ project: q, kind: 'manual', reason: 'y' });
      expect(made.meta.restorable).toBe(true);
      expect((await stuck.list(p.id)).length).toBe(0); // nothing half-made is listed for the stuck one
      stuck.close();
    } finally {
      VersionStore.opTimeoutMs = was;
    }
  });

  it('a damaged stored version is refused on load', async () => {
    const p = createProjectFromTemplate('Damaged', 'starter-room');
    const { meta } = await v.create({ project: p, kind: 'manual', reason: 'x' });
    // Damage its stored project data directly.
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const r = factory.open('test-versions', 1);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    await new Promise<void>((res, rej) => {
      const tx = db.transaction('blobs', 'readwrite');
      tx.objectStore('blobs').put({ key: `p:${meta.hash}`, data: new TextEncoder().encode('{"oops":1}'), encoding: 'none', size: 10 });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    db.close();
    await expect(v.load(meta.id)).rejects.toThrow(/damaged/);
  });

  it('a full disk fails clearly and leaves earlier versions as they were', async () => {
    const p = createProjectFromTemplate('Full', 'starter-room');
    const first = await v.create({ project: p, kind: 'manual', reason: 'first' });
    const proto = (globalThis as unknown as { IDBObjectStore: { prototype: { put: (...a: unknown[]) => unknown } } }).IDBObjectStore.prototype;
    const put = proto.put;
    proto.put = function () {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
    try {
      const err = await v.create({ project: renamed(p, 'Full 2'), kind: 'manual', reason: 'second' }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(VersionError);
      expect((err as VersionError).quota).toBe(true);
      expect((err as Error).message).toMatch(/not enough browser storage/);
    } finally {
      proto.put = put;
    }
    const list = await v.list(p.id);
    expect(list.map((m) => m.id)).toEqual([first.meta.id]);
    expect((await v.load(first.meta.id)).project.name).toBe('Full');
  });
});

describe('VersionStore: retention', () => {
  const meta = (i: number, kind: VersionMeta['kind'], validated = true): VersionMeta =>
    ({ id: `v${i}`, projectId: 'p', createdAt: 1000 + i, kind, validated, restorable: validated, refs: [], refSizes: [] }) as unknown as VersionMeta;

  it('keeps the newest 20 automatic and 10 before-operation versions, and every manual one', () => {
    const list = [
      ...Array.from({ length: 25 }, (_, i) => meta(i, 'auto')),
      ...Array.from({ length: 15 }, (_, i) => meta(100 + i, i % 2 ? 'generation' : 'ai')),
      ...Array.from({ length: 30 }, (_, i) => meta(200 + i, 'manual')),
    ];
    const gone = new Set(VersionStore.toPrune(list, DEFAULT_RETENTION));
    expect(gone.size).toBe(5 + 5);
    expect(['v0', 'v1', 'v2', 'v3', 'v4'].every((id) => gone.has(id))).toBe(true);
    expect([...gone].some((id) => list.find((m) => m.id === id)!.kind === 'manual')).toBe(false);
  });

  it('never deletes the newest good version, even when older than its kind allows', () => {
    // The only good version is an old automatic one; 3 newer failed ones and a limit of 1.
    const list = [meta(1, 'auto'), meta(2, 'auto', false), meta(3, 'auto', false), meta(4, 'auto', false)];
    const gone = VersionStore.toPrune(list, { keepAuto: 1, keepBeforeOps: 1, keepRecovery: 1 });
    expect(gone).not.toContain('v1');
  });

  it('clean-up after new versions keeps the limit in storage, and removing the newest good one is refused', async () => {
    let p = createProjectFromTemplate('Keep', 'starter-room');
    const policy = { keepAuto: 3, keepBeforeOps: 2, keepRecovery: 1 };
    for (let i = 0; i < 6; i++) {
      p = renamed(p, `Keep ${i}`);
      await v.create({ project: p, kind: 'auto', reason: 'Automatic Backup' }, policy);
    }
    await v.create({ project: renamed(p, 'Manual'), kind: 'manual', reason: 'Manual Snapshot' }, policy);
    const list = await v.list(p.id);
    expect(list.filter((m) => m.kind === 'auto')).toHaveLength(3);
    expect(list[0].kind).toBe('manual');
    await expect(v.remove(list[0].id)).rejects.toThrow(/newest good version/);
    await v.remove(list[1].id); // an older one may go
    expect(await v.list(p.id)).toHaveLength(3);
  });
});

describe('risky changes', () => {
  it('names risky changes by their label', () => {
    expect(riskOf('Generate campaign')?.reason).toBe('Before Campaign Generation');
    expect(riskOf('Generate map')?.kind).toBe('generation');
    expect(riskOf('Regenerate map')?.reason).toBe('Before Map Regeneration');
    expect(riskOf('Renumber checkpoints by player progression')?.reason).toBe('Before Checkpoint Changes');
    expect(riskOf('Checkpoint behavior: Persistent World Respawn')?.reason).toBe('Before Changing Checkpoint Behavior');
    expect(riskOf('Delete map')?.kind).toBe('destructive');
    expect(riskOf('Import 3 parts from "Other"')?.reason).toBe('Before Importing');
    expect(riskOf('Place checkpoints for me')?.reason).toBe('Before Checkpoint Changes');
    expect(riskOf('Place checkpoints')?.reason).toBe('Before Checkpoint Changes');
    expect(riskOf('Fix checkpoint problems')?.reason).toBe('Before Checkpoint Changes');
    expect(riskOf('Paint')).toBeNull();
    expect(riskOf('Rename map')).toBeNull();
    // Ordinary small edits never make a version (DEVQA review): one checkpoint placed by hand, one object deleted…
    for (const small of [
      'Place checkpoint',
      'Delete checkpoint',
      'Move checkpoint',
      'Delete object',
      'Delete',
      'Delete line',
      'Copy dialogue',
      'Build map',
      'Build stairs',
      'Delete player start',
    ])
      expect(riskOf(small), small).toBeNull();
  });

  it('checks the result of a risky change', () => {
    const p = createProjectFromTemplate('Check', 'two-rooms');
    expect(checkChange(p, { ...p, name: 'x' })).toBeNull();
    expect(checkChange(p, { ...p, levels: [] })).toMatch(/no maps/);
    expect(checkChange(p, { ...p, levels: [p.levels[0], p.levels[0]] })).toMatch(/same id/);
    expect(checkChange(p, { ...p, settings: { ...p.settings, startLevelId: 'nope' } })).toMatch(/start map/);
    expect(checkChange(p, { ...p, id: 'prj_other' })).toMatch(/which project/);
  });
});

describe('RECQA fixes', () => {
  const m = (i: number, kind: VersionMeta['kind'], hash: string): VersionMeta =>
    ({ id: `v${i}`, projectId: 'p', createdAt: 1000 + i, kind, hash, validated: true, restorable: true, refs: [], refSizes: [] }) as unknown as VersionMeta;

  it('RQA-1: clean-up drops duplicates before the only copy of earlier work', () => {
    // v0: the unique work from before; then 12 versions alternating two states (a run of restores).
    const list = [m(0, 'destructive', 'unique'), ...Array.from({ length: 12 }, (_, i) => m(1 + i, 'destructive', i % 2 ? 'A' : 'B'))];
    const gone = VersionStore.toPrune(list, DEFAULT_RETENTION);
    expect(gone).not.toContain('v0');
    expect(gone).toHaveLength(2); // 12 besides the protected newest, 10 allowed
  });

  it('RQA-1: a version before a restore reuses one that holds the same project', async () => {
    const p = createProjectFromTemplate('Reuse', 'starter-room');
    const a = await v.create({ project: p, kind: 'manual', reason: 'Manual Snapshot' });
    await v.create({ project: renamed(p, 'Other'), kind: 'auto', reason: 'Automatic Backup' });
    const again = await v.create({ project: p, kind: 'destructive', reason: 'Before Restoring a Version', reuseAny: true });
    expect(again.skipped).toBe(true);
    expect(again.meta.id).toBe(a.meta.id);
    expect(await v.list(p.id)).toHaveLength(2);
  });

  it('RQA-6: Create Backup twice on an unchanged project keeps one', async () => {
    const p = createProjectFromTemplate('Twice', 'starter-room');
    const a = await v.create({ project: p, kind: 'manual', reason: 'Manual Snapshot', skipSameManual: true });
    const b = await v.create({ project: p, kind: 'manual', reason: 'Manual Snapshot', skipSameManual: true });
    expect(b.skipped).toBe(true);
    expect(b.meta.id).toBe(a.meta.id);
  });

  it('RQA-3: a file whose bytes changed under the same key is read again', async () => {
    const p = withPicture(createProjectFromTemplate('Bytes', 'starter-room'), 'tex_b.1', [1, 1, 1]);
    const a = await v.create({ project: p, kind: 'manual', reason: 'one' });
    files.get(p.id)!.set('tex_b.1', new Uint8Array([2, 2, 2])); // an import replaced the bytes, same key
    const b = await v.create({ project: renamed(p, 'Bytes 2'), kind: 'manual', reason: 'two' });
    expect([...(await v.loadFiles(a.meta)).get('tex_b.1')!]).toEqual([1, 1, 1]);
    expect([...(await v.loadFiles(b.meta)).get('tex_b.1')!]).toEqual([2, 2, 2]);
  });

  it('RQA-5: a version damaged after its check is not the latest good one any more', async () => {
    const p = createProjectFromTemplate('Rot', 'starter-room');
    const old = await v.create({ project: p, kind: 'manual', reason: 'old' });
    const newer = await v.create({ project: renamed(p, 'Rot 2'), kind: 'manual', reason: 'new' });
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const r = factory.open('test-versions', 1);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    await new Promise<void>((res, rej) => {
      const tx = db.transaction('blobs', 'readwrite');
      tx.objectStore('blobs').put({ key: `p:${newer.meta.hash}`, data: new TextEncoder().encode('{"x":1}'), encoding: 'none', size: 7 });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    db.close();
    expect((await v.latestGood(p.id))?.id).toBe(old.meta.id);
    const marked = await v.get(newer.meta.id);
    expect(marked?.restorable).toBe(false);
    expect(marked?.problem).toMatch(/Damaged/);
  });

  it('RQA-5: a version damaged after its check is listed as not restorable once its project is checked again', async () => {
    const p = createProjectFromTemplate('Rot list', 'starter-room');
    const good = await v.create({ project: p, kind: 'manual', reason: 'good' });
    const bad = await v.create({ project: renamed(p, 'Rot list 2'), kind: 'manual', reason: 'bad' });
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const r = factory.open('test-versions', 1);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    await new Promise<void>((res, rej) => {
      const tx = db.transaction('blobs', 'readwrite');
      const get = tx.objectStore('blobs').get(`p:${bad.meta.hash}`);
      get.onsuccess = () => {
        const data = new Uint8Array(get.result.data as Uint8Array);
        for (let i = 10; i < 40 && i < data.length; i++) data[i] ^= 0x5a; // same length, different bytes
        tx.objectStore('blobs').put({ ...get.result, data });
      };
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    db.close();
    expect(await v.recheck(p.id)).toBe(1);
    const list = await v.list(p.id);
    expect(list.find((x) => x.id === bad.meta.id)?.restorable).toBe(false);
    expect(list.find((x) => x.id === good.meta.id)?.restorable).toBe(true);
  });

  it('RQA-1: the same project saved again later (only its save time differs) is the same version', async () => {
    const p = createProjectFromTemplate('Times', 'starter-room');
    const a = await v.create({ project: p, kind: 'manual', reason: 'a' });
    const later = { ...p, updatedAt: p.updatedAt + 60_000 };
    const again = await v.create({ project: later, kind: 'destructive', reason: 'Before Restoring a Version', reuseAny: true });
    expect(again.skipped).toBe(true);
    expect(again.meta.id).toBe(a.meta.id);
    const changed = await v.create({ project: { ...later, name: 'Times changed' }, kind: 'destructive', reason: 'Before Restoring a Version', reuseAny: true });
    expect(changed.skipped).toBe(false);
  });
});
