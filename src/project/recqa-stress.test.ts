// RECQA stress and performance (spec Phase 12 "Stress tests", Phase 6/7 performance): 100 small, 100 medium and 50 large
// project fixtures (recqa-fixtures.ts) through save, backup, edit, restore cycles and a reopen, with real timings.
// Resumable slices: RECQA_STRESS=1 RECQA_TIER=small|medium|large [RECQA_MODE=full|baseline] [RECQA_BUDGET_MS=480000].
// Each finished fixture appends one JSON line to .agents/recqa/stress/<mode>-<tier>.jsonl; a slice carries on after the
// last one written and stops before its time budget, so every heavy run stays under ~10 minutes.
// baseline mode only saves, edits and reopens (no recovery API): the "before" numbers for normal editing speed.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { test, expect, vi } from 'vitest';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

vi.mock('../editor/map/textureCache', () => ({ textureCache: () => ({ setCustom() {}, retainCustom() {} }) }));
vi.mock('../editor/art', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../editor/art')>()),
  encodePng: async () => new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
  cloneCanvas: (c: HTMLCanvasElement) => c,
  averageColor: () => '#808080',
}));
vi.mock('../editor/media', async (importOriginal) => ({ ...(await importOriginal<typeof import('../editor/media')>()), audioDuration: async () => 1 }));

import { EditorStore } from '../editor/store';
import { ProjectStore } from './storage';
import { createRoom } from './ops';
import { bindRecovery } from '../editor/recqa-adapter';
import { makeFixture, makePool, type Pool, type Tier } from './recqa-fixtures';
import type { Project } from './types';
import { normalizeProject } from './normalize';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
};

const DIR = '.agents/recqa/stress';
const TIER = (process.env.RECQA_TIER ?? 'small') as Tier;
const MODE = process.env.RECQA_MODE === 'baseline' ? 'baseline' : 'full';
const BUDGET = Number(process.env.RECQA_BUDGET_MS ?? 480_000);
const COUNT = Number(process.env.RECQA_COUNT ?? (TIER === 'large' ? 50 : 100));
const look = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

function pool(): Pool {
  const f = `${DIR}/pool.json`;
  if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8')) as Pool;
  const p = makePool();
  writeFileSync(f, JSON.stringify(p));
  return p;
}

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
/** Canonical content (as the app reads it, keys sorted, save time left out). */
const strip = (p: Project) => {
  const { project } = normalizeProject(JSON.parse(JSON.stringify(p)));
  const { updatedAt: _u, ...rest } = project;
  void _u;
  return JSON.stringify(canon(rest));
};
const ms = async <T>(fn: () => Promise<T> | T): Promise<[T, number]> => {
  const t = performance.now();
  const v = await fn();
  return [v, +(performance.now() - t).toFixed(2)];
};
/** Runs fn and measures the longest stretch the event loop was blocked meanwhile (the editor could not answer a click). */
const lag = async <T>(fn: () => Promise<T> | T): Promise<[T, number]> => {
  let last = performance.now();
  let worst = 0;
  const iv = setInterval(() => {
    const t = performance.now();
    worst = Math.max(worst, t - last);
    last = t;
  }, 2);
  try {
    const v = await fn();
    worst = Math.max(worst, performance.now() - last);
    return [v, +worst.toFixed(2)];
  } finally {
    clearInterval(iv);
  }
};
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

test.runIf(process.env.RECQA_STRESS === '1')(
  `stress ${MODE} ${TIER}`,
  async () => {
    mkdirSync(DIR, { recursive: true });
    const out = `${DIR}/${MODE}${process.env.RECQA_TAG ? `-${process.env.RECQA_TAG}` : ''}-${TIER}.jsonl`;
    const done = existsSync(out) ? readFileSync(out, 'utf8').split('\n').filter(Boolean).length : 0;
    const t0 = Date.now();
    const pl = pool();
    let ran = 0;
    const failures: string[] = [];
    for (let i = done; i < COUNT; i++) {
      if (Date.now() - t0 > BUDGET) break;
      const factory = new IDBFactory();
      const dbName = `stress-${TIER}-${i}`;
      const db = await ProjectStore.open(dbName, factory);
      // Version History goes in this fixture's own database too (bound before a project opens: opening keeps a version).
      const bind = (st: EditorStore) => (MODE === 'full' ? bindRecovery(st, db, { factory, name: dbName }) : Promise.resolve(null));
      const { project, files } = makeFixture(TIER, i, pl);
      const row: Record<string, unknown> = {
        i,
        id: project.id,
        maps: project.levels.length,
        files: files.size,
        fileBytes: [...files.values()].reduce((n, b) => n + b.length, 0),
        json: JSON.stringify(project).length,
      };
      const errs: string[] = [];
      try {
        await db.putFiles(project.id, files);
        await db.save(project);
        const s = new EditorStore();
        (s as unknown as { db: ProjectStore }).db = db;
        const bound = await bind(s);
        const [, tOpen] = await ms(() => s.openProject(project.id));
        if (s.getState().dialog) s.closeDialog();
        row.openMs = tOpen;
        const edits: number[] = [];
        for (let k = 0; k < 7; k++) {
          const [, t] = await ms(() => s.editFloor('Draw room', (f) => createRoom(f, { x: 1 + (k % 4) * 6, y: 1 + Math.floor(k / 4) * 6, w: 5, h: 5 }, look)));
          edits.push(t);
        }
        row.editMedianMs = median(edits);
        row.editMaxMs = Math.max(...edits);
        const [saved, tSave] = await ms(() => s.save());
        if (!saved) errs.push('save failed');
        row.saveMs = tSave;
        const s2 = new EditorStore();
        (s2 as unknown as { db: ProjectStore }).db = db;
        await bind(s2);
        await s2.openProject(project.id);
        if (strip(s2.getState().project!) !== strip(s.getState().project!)) errs.push('reopen differs from save');
        if (MODE === 'full') {
          const r = bound!;
          const [v1, tB] = await ms(() => r.manual());
          row.backupMs = tB;
          if (!v1) throw new Error('manual backup made nothing');
          row.backupSize = v1.size;
          const want1 = strip(s.getState().project!);
          s.edit('Rename', (p) => ({ ...p, name: `${p.name} changed`, levels: p.levels.slice(0, Math.max(1, p.levels.length - 1)) }));
          await r.periodic();
          const changed = strip(s.getState().project!);
          const restores: number[] = [];
          const cycles = TIER === 'large' ? 2 : 3;
          for (let c = 0; c < cycles; c++) {
            const [ok, tR] = await ms(() => r.restore(v1.id));
            restores.push(tR);
            if (!ok) errs.push(`restore ${c} refused`);
            if (strip(s.getState().project!) !== want1) errs.push(`restore ${c} content differs`);
            // The state just before (the changed one) must be kept as a version (a new one, or one that holds it already).
            let pre: { id: string } | undefined;
            for (const x of (await r.list()).filter((v) => v.restorable).sort((p, q) => q.createdAt - p.createdAt))
              if (strip((await r.payload(x.id)) as Project) === changed) {
                pre = x;
                break;
              }
            if (!pre) errs.push(`restore ${c}: the state before it is in no version`);
            else {
              const [ok2, tR2] = await ms(() => r.restore(pre!.id));
              restores.push(tR2);
              if (!ok2 || strip(s.getState().project!) !== changed) errs.push(`restore back ${c} differs`);
            }
          }
          row.restoreMedianMs = median(restores);
          row.restoreMaxMs = Math.max(...restores);
          const editsAfter: number[] = [];
          for (let k = 0; k < 5; k++) {
            const [, t] = await ms(() => s.editFloor('Draw room', (f) => createRoom(f, { x: 30 + k, y: 30, w: 3, h: 3 }, look)));
            editsAfter.push(t);
          }
          row.editWithHistoryMedianMs = median(editsAfter);
          // A risky edit (checked, and a version kept before it): how long the editor waits for it.
          const [, tRisky] = await ms(() =>
            s.editFloor('Place checkpoint', (f) => ({
              ...f,
              things: [...f.things, { id: `thg_rqa_cp_${i}`, type: 'checkpoint', x: 2.5, y: 2.5, angle: 0, props: {} }],
            })),
          );
          row.riskyEditMs = tRisky;
          // The part of an automatic version that runs on the editor's thread (the rest is in the background).
          s.editFloor('Draw room', (f) => createRoom(f, { x: 40, y: 40, w: 3, h: 3 }, look));
          const keeper = (s as unknown as { versions: { autoNow(): Promise<unknown>; settled(): Promise<void> } }).versions;
          const tA = performance.now();
          const [, autoLag] = await lag(async () => {
            const pending = keeper.autoNow();
            row.autoSyncMs = +(performance.now() - tA).toFixed(2);
            await pending;
            await keeper.settled();
          });
          row.autoTotalMs = +(performance.now() - tA).toFixed(2);
          row.autoLagMaxMs = autoLag;
          // The same for a restore (the window is open then, the owner waits for it) and a manual backup.
          const [, restoreLag] = await lag(() => r.restore(v1.id));
          row.restoreLagMaxMs = restoreLag;
          s.editFloor('Draw room', (f) => createRoom(f, { x: 44, y: 44, w: 3, h: 3 }, look));
          const [, manualLag] = await lag(() => r.manual('lag'));
          row.manualLagMaxMs = manualLag;
          const u = await r.usage();
          row.versions = u.versions;
          row.historyBytes = u.bytes;
          // Reopen: the history is still there.
          const s3 = new EditorStore();
          (s3 as unknown as { db: ProjectStore }).db = db;
          const r3 = (await bind(s3))!;
          await s3.openProject(project.id);
          const before = new Set((await r.list()).map((v) => v.id));
          const again = new Set((await r3.list()).map((v) => v.id));
          const lost = [...before].filter((id) => !again.has(id));
          if (lost.length) errs.push(`reopen lost ${lost.length} of ${before.size} versions`);
          const files2 = await db.getFiles(project.id);
          if (files2.size !== files.size) errs.push(`files ${files2.size}/${files.size} after restores`);
        }
      } catch (e) {
        errs.push(`threw: ${(e as Error).message}`);
      }
      row.errors = errs;
      if (errs.length) failures.push(`${project.id}: ${errs.join('; ')}`);
      appendFileSync(out, JSON.stringify(row) + '\n');
      db.close();
      ran++;
    }
    console.log(`[recqa-stress] ${MODE} ${TIER}: ran ${ran} this slice, ${done + ran}/${COUNT} done, ${failures.length} with errors`);
    expect(failures).toEqual([]);
  },
  900_000,
);
