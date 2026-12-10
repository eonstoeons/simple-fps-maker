/**
 * EXPM: the export session engine: honest statuses, one heavy job at a time, shared work made once, failures isolated
 * and retried alone, safe cancel; plus the format list, names without collisions, and big ZIPs made from Blobs.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { ExportSession, plainError, type JobRunner, type PlannedJob } from './engine';
import { cleanFormats, cleanZipSettings, outputName, safeName, uniqueName, zipParts, FORMATS, UNAVAILABLE_FORMATS } from './formats';
import { createZipBlob, listZip, readZip, verifyZip, ZipError } from '../../project/zip';
import { checkPackage } from './validate';

const plan = (formats: PlannedJob['format'][], unit = 'u1'): PlannedJob[] =>
  formats.map((format) => ({ unitId: unit, unitName: 'Game', format, file: `Game.${format}` }));
const g = globalThis as { __sfmExportTestFail?: unknown; __sfmExportTestDelay?: unknown };

afterEach(() => {
  delete g.__sfmExportTestFail;
  delete g.__sfmExportTestDelay;
});

describe('export session', () => {
  it('runs every job, shares work made once, and never runs two heavy jobs at once', async () => {
    let made = 0;
    let heavyNow = 0;
    let heavyMax = 0;
    const statuses = new Map<string, string[]>();
    const runner: JobRunner = async (job, ctx) => {
      const heavy = job.format !== 'sfm';
      if (heavy) heavyMax = Math.max(heavyMax, ++heavyNow);
      const game = await ctx.shared(`${job.unitId}|game`, async () => {
        made++;
        await new Promise((r) => setTimeout(r, 5));
        return new Uint8Array([1, 2, 3]);
      });
      await ctx.step('exporting', 'Making it.');
      await ctx.step('validating', 'Checking it.');
      if (heavy) heavyNow--;
      return { data: game, mime: 'x/y', checks: ['ok'] };
    };
    const s = new ExportSession(plan(['html', 'windows', 'linux', 'sfm']), runner, { heavy: (j) => j.format !== 'sfm' });
    s.subscribe(() => {
      for (const j of s.jobs) {
        const l = statuses.get(j.id) ?? [];
        if (l[l.length - 1] !== j.status) l.push(j.status);
        statuses.set(j.id, l);
      }
    });
    await s.run();
    expect(s.jobs.map((j) => j.status)).toEqual(['completed', 'completed', 'completed', 'completed']);
    expect(made).toBe(1);
    expect(heavyMax).toBe(1);
    expect(statuses.get('job1')).toEqual(['preparing', 'exporting', 'validating', 'completed']);
    expect(s.jobs[0].bytes).toBe(3);
    expect(s.jobs[0].checks).toEqual(['ok']);
    expect(s.outputs()).toHaveLength(4);
    expect(s.busy).toBe(false);
  });

  it('a failed format keeps the others, and Retry runs only the failed one', async () => {
    const runs: string[] = [];
    let breakIt = true;
    const runner: JobRunner = async (job) => {
      runs.push(job.format);
      if (job.format === 'windows' && breakIt) throw new Error('No launcher.');
      return { data: new Uint8Array([7]), mime: 'x/y' };
    };
    const s = new ExportSession(plan(['html', 'windows', 'sfm']), runner);
    await s.run();
    expect(s.jobs.map((j) => j.status)).toEqual(['completed', 'failed', 'completed']);
    expect(s.jobs[1].error).toBe('No launcher.');
    expect(s.jobs[1].blob).toBeNull();
    const kept = s.jobs[0].blob;
    breakIt = false;
    runs.length = 0;
    await s.retry();
    expect(runs).toEqual(['windows']);
    expect(s.jobs.map((j) => j.status)).toEqual(['completed', 'completed', 'completed']);
    expect(s.jobs[0].blob).toBe(kept);
    expect(s.jobs[1].attempts).toBe(2);
  });

  it('the test-only hook fails one format on purpose; skipped jobs never run', async () => {
    g.__sfmExportTestFail = ['sfm'];
    const runner: JobRunner = async () => ({ data: new Uint8Array([1]), mime: 'x/y' });
    const s = new ExportSession(
      [...plan(['html', 'sfm']), { unitId: 'u1', unitName: 'Game', format: 'zip', file: 'Game.zip', skip: 'Nothing is chosen.' }],
      runner,
    );
    await s.run();
    expect(s.jobs.map((j) => j.status)).toEqual(['completed', 'failed', 'skipped']);
    expect(s.jobs[1].error).toBe('Forced failure for testing.');
    expect(s.jobs[2].step).toBe('Nothing is chosen.');
  });

  it('cancel stops waiting jobs at once and running ones at their next step, keeping finished files', async () => {
    g.__sfmExportTestDelay = 30;
    const runner: JobRunner = async (_job, ctx) => {
      await ctx.step('exporting', 'Making it.');
      await ctx.step('validating', 'Checking it.');
      return { data: new Uint8Array([1]), mime: 'x/y' };
    };
    const s = new ExportSession(plan(['html', 'windows', 'mac', 'linux']), runner, { parallel: 1 });
    const done = s.run();
    while (s.jobs[0].status !== 'completed') await new Promise((r) => setTimeout(r, 5));
    s.cancel();
    await done;
    expect(s.jobs[0].status).toBe('completed');
    expect(s.jobs.slice(1).every((j) => j.status === 'cancelled')).toBe(true);
    expect(s.outputs()).toHaveLength(1);
    // A cancelled session can be retried.
    delete g.__sfmExportTestDelay;
    await s.retry();
    expect(s.jobs.every((j) => j.status === 'completed')).toBe(true);
  });

  it('run() twice is one run; an empty file is a failure; memory errors are said plainly', async () => {
    let calls = 0;
    const s = new ExportSession(plan(['html']), async () => {
      calls++;
      return { data: new Uint8Array(0), mime: 'x/y' };
    });
    const a = s.run();
    const b = s.run();
    expect(a).toBe(b);
    await a;
    expect(calls).toBe(1);
    expect(s.jobs[0].status).toBe('failed');
    expect(s.jobs[0].error).toMatch(/empty/);
    expect(plainError(new RangeError('Array buffer allocation failed'))).toMatch(/ran out of memory/);
  });

  it('a unit lets go of its shared work when its jobs are done', async () => {
    let made = 0;
    const runner: JobRunner = async (job, ctx) => {
      await ctx.shared(`${job.unitId}|game`, async () => ++made);
      return { data: new Uint8Array([1]), mime: 'x/y' };
    };
    const s = new ExportSession([...plan(['html', 'windows'], 'u1'), ...plan(['html'], 'u2')], runner);
    await s.run();
    expect(made).toBe(2);
    g.__sfmExportTestFail = [];
    s.jobs[0].status = 'failed';
    await s.retry([s.jobs[0].id]);
    expect(made).toBe(3); // made again: the unit's shared work had been let go
  });
});

describe('formats and names', () => {
  it('lists only real formats; .dmg is unavailable with a reason and never selected', () => {
    // itch.io and Steam packages added 2026-12-10 (Export & Publishing Center).
    expect(FORMATS.map((f) => f.id)).toEqual(['html', 'windows', 'mac', 'linux', 'android', 'sfm', 'zip', 'itch', 'steam']);
    expect(UNAVAILABLE_FORMATS[0].id).toBe('dmg');
    expect(UNAVAILABLE_FORMATS[0].reason).toMatch(/Mac/);
    expect(cleanFormats(['dmg', 'sfm', 'html', 'html', 'nope', 3])).toEqual(['html', 'sfm']);
    expect(cleanFormats('html')).toEqual([]);
  });

  it('names files plainly and never lets two collide', () => {
    expect(outputName('Night Run', 'windows')).toBe('Night Run.exe');
    expect(outputName('Night Run', 'mac')).toBe('Night Run (Mac).zip');
    expect(outputName('Night Run', 'android', 'studio')).toBe('Night Run (Android Studio project).zip');
    expect(outputName('Night Run', 'zip')).toBe('Night Run (package).zip');
    const taken = new Set<string>();
    expect(uniqueName('A.html', taken)).toBe('A.html');
    expect(uniqueName('a.HTML', taken)).toBe('a (2).HTML');
    expect(uniqueName('A.html', taken)).toBe('A (3).html');
    expect(safeName('Con: "bad"/name?. ')).toBe('Con bad name');
    expect(safeName('   ')).toBe('game');
  });

  it('ZIP kinds hold the right parts', () => {
    expect([...zipParts({ kind: 'editable', parts: [] })]).toEqual(['project', 'assets', 'builtins', 'docs', 'metadata']);
    expect(zipParts({ kind: 'playable', parts: [] }).has('project')).toBe(false);
    expect([...zipParts({ kind: 'custom', parts: ['html'] })]).toEqual(['html']);
    expect(cleanZipSettings({ kind: 'weird', parts: ['html', 'x'] })).toEqual({ kind: 'complete', parts: ['html'] });
  });
});

describe('big ZIPs from Blobs', () => {
  it('stores and deflates entries, keeps Unix modes, and reads back intact', async () => {
    const big = new TextEncoder().encode('<!doctype html>'.repeat(20000));
    const blob = await createZipBlob([
      { name: 'Game/Builds/Game.html', data: new Blob([big]), compress: true },
      { name: 'Game/Builds/Linux/Game.sh', data: new Uint8Array([35, 33, 10]), mode: 0o755 },
      { name: 'Game/Documentation/README.txt', data: new TextEncoder().encode('hello') },
    ]);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(bytes.length).toBeLessThan(big.length / 5);
    const files = await readZip(bytes);
    expect(files.get('Game/Builds/Game.html')).toEqual(big);
    expect(listZip(bytes).find((e) => e.name.endsWith('.sh'))?.mode).toBe(0o755);
    expect((await verifyZip(bytes)).length).toBe(3);
    const ok = await checkPackage(bytes, [
      { name: 'Game/Builds/Game.html', bytes: big.length },
      { name: 'Game/Builds/Linux/Game.sh', bytes: 3 },
      { name: 'Game/Documentation/README.txt', bytes: 5 },
    ]);
    expect(ok.checks[0]).toMatch(/3 files in one folder/);
    await expect(checkPackage(bytes, [{ name: 'Game/Builds/Game.html', bytes: big.length }])).rejects.toThrow(/not planned/);
    await expect(checkPackage(bytes, [{ name: 'Game/Other.txt', bytes: 1 }])).rejects.toThrow(/missing/);
    const broken = bytes.slice();
    broken[60] ^= 0xff;
    await expect(verifyZip(broken)).rejects.toThrow(ZipError);
  });
});
