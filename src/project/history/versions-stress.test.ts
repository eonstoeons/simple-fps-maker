// RECOV stress (spec Phase 12, scaled to this PC): many small, medium and large projects through Version History:
// every version stored, read back, loaded and compared equal, files intact, repeated make/restore cycles with
// clean-up. Counts are set by RECOV_STRESS (default 'small': 100 small, 20 medium, 5 large); 'full' runs 100/100/50.
// Resumable: each block is its own test, so a slice can be run with -t.
import 'fake-indexeddb/auto';
import { appendFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { createProjectFromTemplate } from '../templates';
import { serializeProject } from '../normalize';
import type { AssetMeta, Level, Project } from '../types';
import { VersionStore } from './versions';

const full = process.env.RECOV_STRESS === 'full';
const COUNTS = { small: 100, medium: full ? 100 : 20, large: full ? 50 : 5 };

function bigger(base: Project, maps: number, files: number, fileBytes: number, store: Map<string, Uint8Array>): Project {
  const levels: Level[] = [];
  for (let i = 0; i < maps; i++) {
    const l = base.levels[i % base.levels.length];
    levels.push({ ...l, id: `lvl_s${i}`, name: `Map ${i + 1}`, floors: l.floors.map((f) => ({ ...f, id: `flr_s${i}_${f.id}` })) });
  }
  const assets: AssetMeta[] = [];
  for (let i = 0; i < files; i++) {
    const key = `tex_s${i}.1`;
    const data = new Uint8Array(fileBytes);
    for (let j = 0; j < data.length; j += 97) data[j] = (i * 31 + j) & 255;
    store.set(key, data);
    assets.push({ id: `tex_s${i}`, name: `Picture ${i + 1}`, kind: 'texture', mime: 'image/png', size: fileBytes, width: 64, height: 64, file: key, category: 'wall' });
  }
  return { ...base, levels, assets, settings: { ...base.settings, startLevelId: levels[0].id } };
}

async function run(kind: 'small' | 'medium' | 'large', count: number) {
  const files = new Map<string, Map<string, Uint8Array>>();
  const v = await VersionStore.open(
    `stress-${kind}`,
    async (id, keys) => {
      const all = files.get(id) ?? new Map();
      return new Map(keys.filter((k) => all.has(k)).map((k) => [k, all.get(k)!]));
    },
    new IDBFactory(),
  );
  const t0 = performance.now();
  let versions = 0;
  let bytes = 0;
  for (let i = 0; i < count; i++) {
    const own = new Map<string, Uint8Array>();
    let p = createProjectFromTemplate(`${kind} ${i}`, i % 2 ? 'two-rooms' : 'starter-room');
    if (kind === 'medium') p = bigger(p, 6, 4, 20_000, own);
    if (kind === 'large') p = bigger(p, 24, 20, 120_000, own);
    files.set(p.id, own);
    // A few cycles: a version, a change, another version; then "restore" the first (load it, check it is exact).
    const a = await v.create({ project: p, kind: 'manual', reason: 'Manual Snapshot' });
    const changed = { ...p, name: `${p.name} changed`, levels: p.levels.slice(0, Math.max(1, p.levels.length - 1)) };
    const b = await v.create({ project: changed, kind: 'generation', reason: 'Before Campaign Generation' });
    // It comes back exactly as it was kept, and it loads.
    const back = await v.load(a.meta.id);
    expect(back.text).toBe(serializeProject(p));
    expect(back.project.levels.length).toBe(p.levels.length);
    const got = await v.loadFiles(a.meta);
    expect(got.size).toBe(own.size);
    for (const [k, d] of own) expect(got.get(k)?.length).toBe(d.length);
    expect((await v.load(b.meta.id)).project.levels.length).toBe(changed.levels.length);
    versions += 2;
    bytes += a.meta.projectBytes + b.meta.projectBytes;
  }
  const use = await v.usage();
  const ms = performance.now() - t0;
  const line = `${kind}: ${count} projects, ${versions} versions, ${(use.bytes / 1048576).toFixed(1)} MB stored, ${(ms / versions).toFixed(1)} ms per version`;
  console.log(line);
  if (process.env.RECOV_TIMINGS) appendFileSync(process.env.RECOV_TIMINGS, `${new Date().toISOString()} stress ${line}\n`);
  expect(use.versions).toBe(versions);
  expect(use.failed).toBe(0);
  expect(bytes).toBeGreaterThan(0);
  v.close();
}

describe('Version History stress', () => {
  it(`small projects (${COUNTS.small})`, async () => run('small', COUNTS.small), 300_000);
  it(`medium projects (${COUNTS.medium})`, async () => run('medium', COUNTS.medium), 300_000);
  it(`large projects (${COUNTS.large})`, async () => run('large', COUNTS.large), 300_000);
  it('repeated restores and clean-up keep the limit and the earliest unique version', async () => {
    const v = await VersionStore.open('stress-cycles', async () => new Map(), new IDBFactory());
    const p = createProjectFromTemplate('Cycles', 'two-rooms');
    const first = await v.create({ project: p, kind: 'destructive', reason: 'Before Restoring a Version' });
    for (let i = 0; i < 40; i++) {
      const q = { ...p, name: i % 2 ? 'A' : 'B' };
      await v.create({ project: q, kind: 'destructive', reason: 'Before Restoring a Version', reuseAny: true });
      await v.create({ project: { ...p, name: `auto ${i}` }, kind: 'auto', reason: 'Automatic Backup', skipSame: true });
    }
    const list = await v.list(p.id);
    // 20 automatic ones, plus the newest good version, which clean-up never takes.
    expect(list.filter((x) => x.kind === 'auto').length).toBeLessThanOrEqual(21);
    expect(list.some((x) => x.id === first.meta.id)).toBe(true);
    v.close();
  }, 120_000);
});
