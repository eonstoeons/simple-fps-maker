/**
 * One coordinated export session: every selected format (for every selected map, campaign or project) is its own job
 * in one queue, made from one snapshot taken when the session starts.
 *
 * - Statuses are honest: waiting, preparing, exporting, packaging, validating, then completed, failed, skipped or
 *   cancelled, with what it is doing now in words. No invented percentages: the session counts finished files.
 * - Controlled concurrency: at most two jobs at once, and only one heavy job (a full copy of the game) at a time.
 * - A failed job never touches the others; only failed (or cancelled) jobs are retried, finished files are kept.
 * - Work shared by several jobs (the game's web page, a build the ZIP package also holds) is made once per session
 *   (`shared`), and let go when the session ends; finished files are kept as Blobs (the browser may keep them on disk).
 * - Cancel stops waiting jobs at once and running ones at their next step; finished files stay downloadable.
 *
 * Pure: the jobs' work comes from a runner (src/editor/exportSession.ts in the app, a stub in tests).
 */
import type { FormatId } from './formats';

export type JobStatus = 'waiting' | 'preparing' | 'exporting' | 'packaging' | 'validating' | 'completed' | 'failed' | 'skipped' | 'cancelled';
export type WorkingStatus = 'preparing' | 'exporting' | 'packaging' | 'validating';

export const STATUS_NAMES: Record<JobStatus, string> = {
  waiting: 'Waiting',
  preparing: 'Preparing',
  exporting: 'Exporting',
  packaging: 'Packaging',
  validating: 'Checking',
  completed: 'Completed',
  failed: 'Failed',
  skipped: 'Skipped',
  cancelled: 'Cancelled',
};

export const isFinished = (s: JobStatus): boolean => s === 'completed' || s === 'failed' || s === 'skipped' || s === 'cancelled';

/** A job as planned: one format for one unit (the project, a map, a campaign, a pack or another project). */
export interface PlannedJob {
  unitId: string;
  /** What it is for, in words ("Night Run", "Map 2: Harbour Road"). */
  unitName: string;
  format: FormatId;
  /** The file it will make (already unique in the session). */
  file: string;
  /** Not made, and why (e.g. a format that cannot be made for this unit). */
  skip?: string;
}

export interface ExportJob extends PlannedJob {
  id: string;
  status: JobStatus;
  /** What it is doing now, or what happened, in words. */
  step: string;
  bytes: number | null;
  blob: Blob | null;
  mime: string;
  /** Why it failed, in plain words. */
  error: string | null;
  /** What was checked before it was marked completed. */
  checks: string[];
  /** What could not be checked here, and other things worth knowing. */
  notes: string[];
  attempts: number;
  /** How long its last attempt took. */
  ms: number | null;
}

export interface JobOutput {
  data: Uint8Array | Blob;
  mime: string;
  checks?: string[];
  notes?: string[];
}

export interface JobContext {
  signal: AbortSignal;
  /** Say what the job is doing now (also where a cancel takes effect). */
  step(status: WorkingStatus, what: string): Promise<void>;
  /**
   * Made once and shared by every job that asks for `key` (a failure is not kept: a retry makes it again). Keys start
   * with the unit's id and "|": they are let go when every job of that unit is finished.
   */
  shared<T>(key: string, make: () => Promise<T>): Promise<T>;
}

export type JobRunner = (job: Readonly<ExportJob>, ctx: JobContext) => Promise<JobOutput>;

export interface SessionOptions {
  /** Jobs that build a full copy of the game: one at a time. */
  heavy?: (job: Readonly<ExportJob>) => boolean;
  /** Most jobs running at once (default 2). */
  parallel?: number;
}

export class ExportCancelled extends Error {
  constructor() {
    super('Cancelled.');
    this.name = 'ExportCancelled';
  }
}

/** Test-only hooks (never in the window or the docs): window.__sfmExportTestFail = ['windows'], window.__sfmExportTestDelay = ms. */
interface TestHooks {
  __sfmExportTestFail?: unknown;
  __sfmExportTestDelay?: unknown;
}
const hooks = (): TestHooks => globalThis as TestHooks;

/** An error as the player-facing words for it. */
export function plainError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (e instanceof RangeError || /allocation failed|out of memory|Array buffer/i.test(msg))
    return 'The browser ran out of memory making this file. Close other tabs or export fewer formats at once, then retry it.';
  if (e instanceof DOMException && e.name === 'QuotaExceededError') return 'The browser ran out of storage space. Free some space, then retry it.';
  return msg || 'Something went wrong making this file.';
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true },
    );
  });

export class ExportSession {
  readonly jobs: ExportJob[];
  private readonly runner: JobRunner;
  private readonly heavy: (job: Readonly<ExportJob>) => boolean;
  private readonly parallel: number;
  private memo = new Map<string, Promise<unknown>>();
  private listeners = new Set<() => void>();
  private abort = new AbortController();
  private running = 0;
  private heavyRunning = false;
  private pass: Promise<void> | null = null;
  private wake: (() => void) | null = null;
  /** A change counter, so React can tell the session changed. */
  version = 0;
  cancelled = false;

  constructor(planned: PlannedJob[], runner: JobRunner, opts: SessionOptions = {}) {
    this.jobs = planned.map((p, i) => ({
      ...p,
      id: `job${i + 1}`,
      status: p.skip ? 'skipped' : 'waiting',
      step: p.skip ?? 'Waiting for its turn.',
      bytes: null,
      blob: null,
      mime: 'application/octet-stream',
      error: null,
      checks: [],
      notes: [],
      attempts: 0,
      ms: null,
    }));
    this.runner = runner;
    this.heavy = opts.heavy ?? (() => true);
    this.parallel = Math.max(1, opts.parallel ?? 2);
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed(): void {
    this.version++;
    for (const f of this.listeners) f();
  }

  /** True while any job is waiting or working. */
  get busy(): boolean {
    return this.pass !== null;
  }

  counts(): Record<JobStatus, number> & { total: number; finished: number } {
    const c = { waiting: 0, preparing: 0, exporting: 0, packaging: 0, validating: 0, completed: 0, failed: 0, skipped: 0, cancelled: 0, total: 0, finished: 0 };
    for (const j of this.jobs) {
      c[j.status]++;
      c.total++;
      if (isFinished(j.status)) c.finished++;
    }
    return c;
  }

  /** Run every waiting job; resolves when none is waiting or working. Calling it again while running returns the same run. */
  run(): Promise<void> {
    if (this.pass) return this.pass;
    if (this.cancelled) return Promise.resolve();
    this.pass = this.loop().finally(() => {
      this.pass = null;
      if (!this.jobs.some((j) => j.status === 'waiting')) this.memo.clear(); // shared work is let go; finished files stay
      this.changed();
    });
    this.changed();
    return this.pass;
  }

  private async loop(): Promise<void> {
    for (;;) {
      if (this.cancelled) break;
      const next = this.jobs.find((j) => j.status === 'waiting' && (!this.heavy(j) || !this.heavyRunning));
      if (next && this.running < this.parallel) {
        void this.start(next);
        continue;
      }
      if (!this.running && !this.jobs.some((j) => j.status === 'waiting')) break;
      await new Promise<void>((r) => (this.wake = r));
    }
    while (this.running) await new Promise<void>((r) => (this.wake = r));
  }

  private async start(job: ExportJob): Promise<void> {
    const heavy = this.heavy(job);
    this.running++;
    if (heavy) this.heavyRunning = true;
    const t0 = Date.now();
    job.attempts++;
    job.error = null;
    job.checks = [];
    job.notes = [];
    const signal = this.abort.signal;
    const ctx: JobContext = {
      signal,
      step: async (status, what) => {
        if (signal.aborted) throw new ExportCancelled();
        job.status = status;
        job.step = what;
        this.changed();
        const delay = Number(hooks().__sfmExportTestDelay);
        if (delay > 0) await sleep(delay, signal);
        // Let the page draw between steps.
        await new Promise((r) => setTimeout(r, 0));
        if (signal.aborted) throw new ExportCancelled();
      },
      shared: <T>(key: string, make: () => Promise<T>): Promise<T> => {
        let p = this.memo.get(key) as Promise<T> | undefined;
        if (!p) {
          p = make();
          this.memo.set(key, p);
          p.catch(() => {
            if (this.memo.get(key) === p) this.memo.delete(key);
          });
        }
        return p;
      },
    };
    try {
      await ctx.step('preparing', 'Getting ready.');
      const fail = hooks().__sfmExportTestFail;
      if (Array.isArray(fail) && fail.includes(job.format)) throw new Error('Forced failure for testing.');
      const out = await this.runner(job, ctx);
      if (signal.aborted) throw new ExportCancelled();
      const blob = out.data instanceof Blob ? out.data : new Blob([out.data as Uint8Array<ArrayBuffer>], { type: out.mime });
      if (!blob.size) throw new Error('The file came out empty.');
      job.blob = blob;
      job.bytes = blob.size;
      job.mime = out.mime;
      job.checks = out.checks ?? [];
      job.notes = out.notes ?? [];
      job.status = 'completed';
      job.step = 'Made and checked.';
    } catch (e) {
      job.blob = null; // nothing half-made is kept
      job.bytes = null;
      if (e instanceof ExportCancelled || signal.aborted) {
        job.status = 'cancelled';
        job.step = 'Cancelled before it was finished.';
      } else {
        job.status = 'failed';
        job.error = plainError(e);
        job.step = 'Failed.';
      }
    } finally {
      job.ms = Date.now() - t0;
      this.running--;
      if (heavy) this.heavyRunning = false;
      // A unit whose jobs are all finished lets go of its shared work (keys "<unitId>|…"): a batch of many maps never
      // holds every map's game at once. Finished files stay.
      if (this.jobs.every((j) => j.unitId !== job.unitId || isFinished(j.status)))
        for (const k of [...this.memo.keys()]) if (k.startsWith(`${job.unitId}|`)) this.memo.delete(k);
      this.changed();
      const w = this.wake;
      this.wake = null;
      w?.();
    }
  }

  /** Run the failed and cancelled jobs again (or only `ids`); finished files are kept as they are. */
  retry(ids?: string[]): Promise<void> {
    if (this.pass) return this.pass;
    if (this.cancelled) {
      this.cancelled = false;
      this.abort = new AbortController();
    }
    for (const j of this.jobs)
      if ((j.status === 'failed' || j.status === 'cancelled') && (!ids || ids.includes(j.id))) {
        j.status = 'waiting';
        j.step = 'Waiting for its turn.';
        j.error = null;
      }
    return this.run();
  }

  /** Stop: waiting jobs are cancelled now, running ones at their next step. Finished files are kept. */
  cancel(): void {
    if (this.cancelled) return;
    this.cancelled = true;
    this.abort.abort();
    for (const j of this.jobs)
      if (j.status === 'waiting') {
        j.status = 'cancelled';
        j.step = 'Cancelled before it started.';
      }
    this.changed();
    const w = this.wake;
    this.wake = null;
    w?.();
  }

  /** Let go of every file and shared piece of work (the window closed). */
  release(): void {
    this.cancel();
    this.memo.clear();
    for (const j of this.jobs) j.blob = null;
    this.listeners.clear();
  }

  /** The finished files. */
  outputs(): { job: ExportJob; blob: Blob }[] {
    return this.jobs.filter((j) => j.status === 'completed' && j.blob).map((j) => ({ job: j, blob: j.blob! }));
  }
}
