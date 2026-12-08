// RECQA: writes tests/fixtures/recqa/pre-recovery-idb.json.gz, a raw dump of the browser storage that the app as it was
// BEFORE Project Recovery / Version History (commit 833de2f, storage DB_VERSION 1) leaves behind: saved projects, the
// previous-save backup copy, recovery copies (old bare-id key and per-tab key) and imported files.
// Only runs with RECQA_GEN=1 (it is a fixture maker, not a test). The compatibility tests load the dump raw, without
// this code, so a later storage.ts must open what an owner already has.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { test } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
// The storage code as it was at 833de2f (frozen copy), so the dump is what the old app wrote even if storage.ts changes.
import { ProjectStore } from '../../.agents/recqa/frozen/storage-833de2f';
import { readPackage } from './package';
import { createProjectFromTemplate } from './templates';
import { generateRun, addRun } from './generator/project';
import { generateMap } from './generator';
import { addGenerated } from './generator/project';
import { representativeGame, backupBytes } from '../../tests/fixtures/release-project';
import type { Project } from './types';

const OUT = 'tests/fixtures/recqa/pre-recovery-idb.json.gz';

function enc(v: unknown): unknown {
  if (v instanceof Uint8Array) return { __u8: Buffer.from(v).toString('base64') };
  if (Array.isArray(v)) return v.map(enc);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)]));
  return v;
}

function all(db: IDBDatabase, store: string): Promise<unknown[]> {
  return new Promise((res, rej) => {
    const r = db.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

test.runIf(process.env.RECQA_GEN === '1')(
  'make the pre-recovery browser storage fixture',
  async () => {
    const factory = new IDBFactory();
    const ps = await ProjectStore.open('simple-fps-maker', factory);
    const ids: Record<string, string> = {};

    // 1. The representative project (campaign, episodes, horde, arenas, pictures, a sound, story, dialogue), saved twice.
    const g = representativeGame();
    const rep = await readPackage(await backupBytes(g));
    const repP: Project = { ...rep.project, id: 'prj_recqa_rep', name: 'Old Release Test' };
    await ps.putFiles(repP.id, rep.files);
    await ps.save(repP);
    await new Promise((r) => setTimeout(r, 5));
    const repP2: Project = { ...repP, levels: repP.levels.map((l, i) => (i === 0 ? { ...l, name: 'Gate (second save)' } : l)), updatedAt: Date.now() };
    await ps.save(repP2);
    ids.rep = repP.id;

    // 2. A generated campaign run with checkpoints, Persistent World Respawn on, plus a horde and a deathmatch map.
    let gen = createProjectFromTemplate('Old Generated Campaign', 'starter-room');
    gen = { ...gen, id: 'prj_recqa_gen' };
    const run = generateRun({ code: 'RQAA-0001', size: 'small', checkpoints: 'normal' }, { count: 3, varyThemes: true, sameMusic: false });
    gen = addRun(gen, run, 'Old Run').project;
    gen = addGenerated(gen, generateMap({ code: 'RQAH-0001', mode: 'horde', size: 'small' }), { name: 'Old Horde' }).project;
    gen = addGenerated(gen, generateMap({ code: 'RQAD-0001', mode: 'deathmatch', size: 'small' }), { name: 'Old Arena' }).project;
    gen = { ...gen, settings: { ...gen.settings, checkpointRespawn: 'persistent' } };
    await ps.save(gen);
    ids.gen = gen.id;
    // Unsaved changes left behind by a tab that closed (per-tab recovery copy).
    const genEdited: Project = {
      ...gen,
      name: 'Old Generated Campaign',
      levels: gen.levels.map((l, i) => (i === 1 ? { ...l, name: 'Edited but not saved' } : l)),
    };
    await ps.saveAutosave(genEdited, { tab: 'tab_recqa_gone', base: gen.updatedAt });

    // 3. A legacy file opened long ago (old format), saved, with an old-style recovery copy keyed by the bare id.
    const legacy = await readPackage(new Uint8Array(readFileSync('tests/fixtures/legacy/rich.sfm')));
    const legP: Project = { ...legacy.project, id: 'prj_recqa_legacy', name: 'Old Legacy Rich' };
    await ps.putFiles(legP.id, legacy.files);
    await ps.save(legP);
    ids.legacy = legP.id;

    // 4. A small hand-made one: starter room, nothing else.
    const small = { ...createProjectFromTemplate('Old Small', 'two-rooms'), id: 'prj_recqa_small' };
    await ps.save(small);
    ids.small = small.id;

    const raw = (ps as unknown as { db: IDBDatabase }).db;
    const stores: Record<string, unknown[]> = {};
    for (const s of ['meta', 'data', 'backup', 'autosave', 'files']) stores[s] = await all(raw, s);
    // The old-style (bare id) recovery copy, written raw as the older app did.
    stores.autosave.push({ id: legP.id, project: { ...legP, name: 'Old Legacy Rich (unsaved rename)' }, savedAt: Date.now() });
    const dump = {
      madeBy: 'RECQA',
      fromCommit: '833de2f82d2c42213c9053b5ae3b6cc9ddc083f1',
      dbName: 'simple-fps-maker',
      dbVersion: 1,
      schema: {
        meta: { keyPath: 'id' },
        data: { keyPath: 'id' },
        backup: { keyPath: 'id' },
        autosave: { keyPath: 'id' },
        files: { keyPath: 'key', index: 'projectId' },
      },
      ids,
      stores: enc(stores),
    };
    mkdirSync('tests/fixtures/recqa', { recursive: true });
    const json = JSON.stringify(dump);
    writeFileSync(OUT, gzipSync(json));
    console.log(
      `wrote ${OUT}: ${json.length} bytes of JSON; ${Object.entries(stores)
        .map(([k, v]) => `${k}=${v.length}`)
        .join(' ')}`,
    );
  },
  300_000,
);
