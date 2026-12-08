/**
 * RECOV: the editor's side of Version History (src/project/history/versions.ts keeps the versions).
 *
 * - Before a risky change (generating, a change to every map, checkpoints, an import, deleting a map…: see
 *   history/risk.ts) the change is checked, and the project from just before it goes into Version History.
 * - Before an AI or script batch (sfm.batch), the same.
 * - While a project is being edited, an automatic version every few minutes, only when something changed.
 * - Restore: a fresh version of the current state first, the chosen version checked and prepared apart, then put in
 *   place and saved; if any step fails, the project stays exactly as it was.
 *
 * Versions are written in the background from a copy taken at once (projects are never changed in place), so
 * editing does not wait for them. Nothing here pops up while it works: failures are said once, in the Activity list
 * and a short note.
 */
import { serializeProject } from '../project/normalize';
import type { Project } from '../project/types';
import type { ProjectStore } from '../project/storage';
import { checkChange, riskOf, type Risk } from '../project/history/risk';
import {
  DEFAULT_RETENTION,
  VersionError,
  VersionStore,
  type LoadedVersion,
  type Made,
  type RetentionPolicy,
  type StorageUse,
  type VersionKind,
  type VersionMeta,
} from '../project/history/versions';
import { writeSfm } from '../project/sfm';
import { makeId } from '../project/ids';
import type { EditorStore } from './store';

export interface BackupSettings extends RetentionPolicy {
  /** Minutes between automatic versions while editing (0: none). */
  every: number;
}

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = { every: 10, ...DEFAULT_RETENTION };
const LS_SETTINGS = 'sfm-backup-settings';
/** Scripts' and AI requests' changes share one version made before them within this time. */
export const SCRIPT_BACKUP_GAP_MS = 30_000;

/** What the keeper needs from the editor store that the store does not show to everyone. */
export interface KeeperHost {
  projects: () => ProjectStore | null;
  fromScript: () => boolean;
}

function readSettings(): BackupSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_SETTINGS) ?? '{}') as Partial<BackupSettings>;
    return cleanSettings({ ...DEFAULT_BACKUP_SETTINGS, ...raw });
  } catch {
    return { ...DEFAULT_BACKUP_SETTINGS };
  }
}

export function cleanSettings(s: Partial<BackupSettings>): BackupSettings {
  const int = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
  return {
    every: int(s.every, 0, 240, DEFAULT_BACKUP_SETTINGS.every),
    keepAuto: int(s.keepAuto, 1, 200, DEFAULT_BACKUP_SETTINGS.keepAuto),
    keepBeforeOps: int(s.keepBeforeOps, 1, 200, DEFAULT_BACKUP_SETTINGS.keepBeforeOps),
    keepRecovery: int(s.keepRecovery, 1, 50, DEFAULT_BACKUP_SETTINGS.keepRecovery),
  };
}

const dateText = (t: number) => new Date(t).toLocaleString();

export class VersionKeeper {
  private versions: Promise<VersionStore | null> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Versions being written now (settled() waits for them). */
  private pending = new Set<Promise<unknown>>();
  /** The project object the last automatic version was made from, and when (per project id). */
  private lastAuto = new Map<string, { at: number; ref: Project | null }>();
  /** When the last version before a script's or AI request's change was made (per project id). */
  private lastScript = new Map<string, number>();
  /** Project objects already kept before an operation (a second risky change of the same state keeps none). */
  private kept = new WeakMap<Project, string>();
  /** Projects the owner changed by hand since the last version made before a script's change (RQA-4). */
  private ownerTouched = new Set<string>();
  private seen: Project | null = null;
  /** The last failure said (each different one is said once). */
  private lastFailure = '';
  private settingsNow = readSettings();
  /** Listeners (the Version History window) told when versions change. */
  private listeners = new Set<() => void>();
  /** The newest version made in this tab, and the last failure (for the window and sfm.backups). */
  lastMade: VersionMeta | null = null;
  lastError: string | null = null;

  constructor(
    private readonly store: EditorStore,
    private readonly host: KeeperHost,
  ) {}

  // ------------------------------------------------------------ setup

  /** Open Version History's storage (next to the projects' database `dbName`) and start the automatic versions. */
  open(dbName = 'simple-fps-maker'): void {
    if (this.versions) return;
    this.versions = VersionStore.open(`${dbName}-versions`, (id, keys) => this.readFiles(id, keys)).catch((e: Error) => {
      this.store.log('warning', `Version History is not available in this browser: ${e.message}`);
      return null;
    });
    if (typeof setInterval === 'function' && !this.timer) this.timer = setInterval(() => this.tick(), 20_000);
    this.watch();
  }

  private watching = false;

  /** Changes the owner makes (not a script, not an AI request still running) are noted: see before(). */
  private watch(): void {
    if (this.watching) return;
    this.watching = true;
    this.store.subscribe(() => {
      const p = this.store.getState().project;
      if (p === this.seen) return;
      const prev = this.seen;
      this.seen = p;
      if (p && prev && prev.id === p.id && !this.host.fromScript() && !this.store.asyncBatch && !this.store.inBatch) this.ownerTouched.add(p.id);
    });
  }

  /** Version History's storage, or null when there is none. */
  async storage(): Promise<VersionStore | null> {
    if (!this.versions) this.open();
    return this.versions;
  }

  private async need(): Promise<VersionStore> {
    const v = await this.storage();
    if (!v) throw new VersionError('Version History is not available in this browser (browser storage could not be opened).');
    return v;
  }

  private async readFiles(projectId: string, keys: string[]): Promise<Map<string, Uint8Array>> {
    const db = this.host.projects();
    if (!db) return new Map();
    return db.getFilesByKey(projectId, keys);
  }

  get settings(): BackupSettings {
    return this.settingsNow;
  }

  updateSettings(patch: Partial<BackupSettings>): BackupSettings {
    this.settingsNow = cleanSettings({ ...this.settingsNow, ...patch });
    try {
      localStorage.setItem(LS_SETTINGS, JSON.stringify(this.settingsNow));
    } catch {
      /* not remembered */
    }
    this.changed();
    return this.settingsNow;
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed(): void {
    for (const f of this.listeners) f();
  }

  /** Wait until every version being written now is stored (or failed). */
  async settled(): Promise<void> {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }

  // ------------------------------------------------------------ making versions

  /**
   * Keep a version of `project` in the background (the copy is taken now). Never throws: a failure is said once and
   * kept in lastError. Resolves with the version, or null.
   */
  keep(
    project: Project,
    kind: VersionKind,
    reason: string,
    extra: { label?: string; partial?: string; unsaved?: boolean; skipSame?: boolean; skipSameManual?: boolean; reuseAny?: boolean; text?: string } = {},
  ): Promise<Made | null> {
    let text: string;
    try {
      text = extra.text ?? serializeProject(project);
    } catch (e) {
      this.fail(`A version (${reason}) could not be made: ${(e as Error).message}`);
      return Promise.resolve(null);
    }
    const run = (async () => {
      try {
        const v = await this.need();
        const made = await v.create({ project, text, kind, reason, ...extra }, this.settingsNow);
        if (!made.skipped) {
          this.lastMade = made.meta;
          this.lastError = null;
          this.lastFailure = '';
          this.store.log('info', `Version History: kept "${made.meta.label ?? made.meta.reason}".`);
        }
        this.changed();
        return made;
      } catch (e) {
        this.fail(e instanceof VersionError ? e.message : `A version (${reason}) could not be kept: ${(e as Error).message}`);
        return null;
      }
    })();
    this.pending.add(run);
    void run.finally(() => this.pending.delete(run));
    return run;
  }

  private fail(message: string): void {
    this.lastError = message;
    this.changed();
    // Said once (a full disk would otherwise say it at every change), with a note on screen.
    const toast = message !== this.lastFailure;
    this.lastFailure = message;
    this.store.log('warning', message, toast);
  }

  /**
   * Before a change made by store.edit: a risky one (see riskOf) must pass its check, and the project before it is
   * kept. Returns false (and says why) when the change must not go in.
   */
  admit(label: string, before: Project, after: Project): boolean {
    const risk = riskOf(label);
    if (!risk) return true;
    const problem = checkChange(before, after);
    if (problem) {
      const why = `"${label}" was not done: the result did not pass its check (${problem}). Your project was not changed.`;
      if (this.host.fromScript()) throw new Error(why);
      this.store.log('error', why, true);
      return false;
    }
    this.before(before, risk);
    return true;
  }

  /** Keep the project as it is before an operation (`risk`), unless it was kept already. */
  before(project: Project, risk: Risk): void {
    if (this.kept.get(project) === risk.reason) return;
    if (this.host.fromScript() || risk.kind === 'ai') {
      // A script's burst of changes shares one version made before it, unless the owner changed something by hand since.
      const last = this.lastScript.get(project.id) ?? 0;
      if (Date.now() - last < SCRIPT_BACKUP_GAP_MS && !this.ownerTouched.has(project.id)) return;
      this.lastScript.set(project.id, Date.now());
    }
    this.ownerTouched.delete(project.id);
    this.kept.set(project, risk.reason);
    void this.keep(project, risk.kind, risk.reason, { unsaved: project !== this.store.getState().savedProject });
  }

  /** Before an AI or script batch (sfm.batch) starts. */
  beforeBatch(label: string): void {
    const p = this.store.getState().project;
    if (p) this.before(p, { kind: 'ai', reason: `Before AI or Script Change: ${label.slice(0, 80)}`, check: false });
  }

  /** A project was opened: keep it as it was opened (only when it differs from its newest version). */
  opened(project: Project): void {
    this.watch();
    this.warnIfFull();
    this.lastAuto.set(project.id, { at: Date.now(), ref: project });
    void this.keep(project, 'auto', 'Automatic Backup (when opened)', { skipSame: true });
  }

  private warnedFull = false;

  /** Once a session: say so when the browser's storage is nearly full (versions and saves could start failing). */
  private warnIfFull(): void {
    if (this.warnedFull || typeof navigator === 'undefined') return;
    void navigator.storage
      ?.estimate?.()
      .then((e) => {
        if (this.warnedFull || !e.quota || (e.usage ?? 0) / e.quota < 0.9) return;
        this.warnedFull = true;
        this.store.log(
          'warning',
          'Browser storage is nearly full. Delete versions or projects you no longer need (History → Backup and Storage Settings), or download backup files.',
          true,
        );
      })
      .catch(() => {});
  }

  /** Opening needed repairs or an upgrade: keep the stored project exactly as it was found (raw), before any of them. */
  beforeMigration(raw: unknown, project: Project, why: string): void {
    let text: string;
    try {
      text = JSON.stringify(raw);
    } catch {
      return;
    }
    void this.keep(project, 'migration', why, { text });
  }

  /** Every 20 seconds: an automatic version when it is due and the project changed since the last one. */
  private tick(): void {
    const every = this.settingsNow.every;
    const { project, savedProject } = this.store.getState();
    if (!every || !project) return;
    const last = this.lastAuto.get(project.id);
    if (last?.ref === project) return;
    if (last && Date.now() - last.at < every * 60_000) return;
    if (!last) {
      this.lastAuto.set(project.id, { at: Date.now(), ref: project });
      return;
    }
    this.lastAuto.set(project.id, { at: Date.now(), ref: project });
    const run = () => void this.keep(project, 'auto', 'Automatic Backup', { skipSame: true, unsaved: project !== savedProject });
    const idle = (globalThis as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
    if (idle) idle(run, { timeout: 5000 });
    else run();
  }

  /** Make an automatic version now if one is due (tests and sfm use this instead of waiting). */
  autoNow(): Promise<Made | null> {
    const { project, savedProject } = this.store.getState();
    if (!project) return Promise.resolve(null);
    this.lastAuto.set(project.id, { at: Date.now(), ref: project });
    return this.keep(project, 'auto', 'Automatic Backup', { skipSame: true, unsaved: project !== savedProject });
  }

  /** The owner's own backup, in one action. Resolves with it; throws VersionError when it could not be kept. */
  async createManual(label?: string): Promise<VersionMeta> {
    const { project, savedProject } = this.store.getState();
    if (!project) throw new VersionError('Open a project first.');
    this.store.settle();
    const p = this.store.getState().project ?? project;
    const made = await this.keep(p, 'manual', 'Manual Snapshot', { label: label?.trim() || undefined, unsaved: p !== savedProject, skipSameManual: true });
    if (!made) throw new VersionError(this.lastError ?? 'The backup could not be made.');
    if (made.skipped) {
      // Nothing changed since the last manual backup: that one holds it already (RQA-6). A new name is given to it.
      const named = label?.trim() ? await this.rename(made.meta.id, label) : made.meta;
      this.store.log('info', `Nothing changed since your backup from ${dateText(made.meta.createdAt)}, so that one is kept.`, true);
      return named;
    }
    this.store.log('success', `Backup made: "${made.meta.label ?? 'Manual Snapshot'}" (${dateText(made.meta.createdAt)}).`, true);
    return made.meta;
  }

  /** Keep a stored (saved) project as a version, e.g. before it is replaced. Throws VersionError when it cannot. */
  async keepStored(projectId: string, kind: VersionKind, reason: string, reuseAny = false): Promise<VersionMeta | null> {
    const db = this.host.projects();
    if (!db) throw new VersionError('Browser storage is not available.');
    let project: Project;
    try {
      project = (await db.load(projectId)).project;
    } catch {
      return null; // not there, or damaged: the projects' own "backup" copy keeps it (see ProjectStore.save)
    }
    const made = await this.keep(project, kind, reason, { reuseAny });
    if (!made) throw new VersionError(this.lastError ?? 'A version could not be kept.');
    return made.meta;
  }

  // ------------------------------------------------------------ looking at versions

  /** Read a project's versions back from storage: one damaged since it was made is no longer offered as restorable. */
  async check(projectId: string): Promise<void> {
    const v = await this.storage();
    if (!v) return;
    await this.settled();
    await v.recheck(projectId).catch(() => 0);
  }

  async list(projectId?: string): Promise<VersionMeta[]> {
    const v = await this.storage();
    if (!v) return [];
    await this.settled();
    if (!projectId) return v.listAll();
    await this.check(projectId);
    return v.list(projectId);
  }

  async load(versionId: string): Promise<LoadedVersion> {
    return (await this.need()).load(versionId);
  }

  async usage(): Promise<StorageUse & { quota?: { usage: number; quota: number } }> {
    const v = await this.need();
    await this.settled();
    const use = await v.usage();
    const est = await navigator.storage?.estimate?.().catch(() => null);
    return est && est.quota ? { ...use, quota: { usage: est.usage ?? 0, quota: est.quota } } : use;
  }

  async rename(versionId: string, label: string): Promise<VersionMeta> {
    const meta = await (await this.need()).rename(versionId, label);
    this.changed();
    return meta;
  }

  async remove(versionId: string): Promise<void> {
    await (await this.need()).remove(versionId);
    this.changed();
  }

  async removeProject(projectId: string): Promise<number> {
    const n = await (await this.need()).removeProject(projectId);
    this.changed();
    return n;
  }

  // ------------------------------------------------------------ restoring

  /**
   * Get a version ready to go in: checked, its id the open project's (`projectId`), and its own pictures and sounds
   * back in the project's storage (adding files never changes the project's other files). Throws VersionError.
   */
  private async prepare(versionId: string, projectId: string): Promise<{ loaded: LoadedVersion; missing: string[] }> {
    const v = await this.need();
    const loaded = await v.load(versionId);
    if (loaded.meta.projectId !== projectId) throw new VersionError('This version belongs to a different project, so it cannot be restored into this one.');
    const files = await v.loadFiles(loaded.meta);
    const db = this.host.projects();
    if (!db) throw new VersionError('Browser storage is not available.');
    const have = await db.getFilesByKey(projectId, [...files.keys()]);
    // A file key whose bytes are different now (an import replaced them: RQA-2) gets a new key in the restored
    // project, so the version's own picture comes back and the open project's files are never changed.
    const put = new Map<string, Uint8Array>();
    const renamed = new Map<string, string>();
    const stamp = Date.now().toString(36);
    for (const [k, data] of files) {
      const now = have.get(k);
      if (!now) put.set(k, data);
      else if (now.length !== data.length || now.some((b, i) => b !== data[i])) {
        const fresh = `${k}.r${stamp}`;
        renamed.set(k, fresh);
        put.set(fresh, data);
      }
    }
    await db.putFiles(projectId, put);
    if (renamed.size)
      loaded.project.assets = loaded.project.assets.map((a) => (renamed.has(a.file ?? a.id) ? { ...a, file: renamed.get(a.file ?? a.id)! } : a));
    loaded.project.id = projectId;
    return { loaded, missing: loaded.meta.missing };
  }

  /**
   * Restore a version into the open project (spec Phase 3): a fresh version of the current state first, the chosen
   * one checked and prepared apart, then put in place and saved. Any failure leaves the project as it was.
   * Resolves with what happened, in plain words.
   */
  async restore(versionId: string): Promise<{ ok: boolean; message: string }> {
    const state = this.store.getState();
    const current = state.project;
    if (!current) return { ok: false, message: 'Open the project first.' };
    if (this.store.asyncBatch) return { ok: false, message: `"${this.store.asyncBatch}" is still running. Wait for it to finish (or stop it) first.` };
    let meta: VersionMeta | null;
    try {
      meta = await (await this.need()).get(versionId);
      if (!meta) return { ok: false, message: 'This version is no longer in Version History.' };
      if (meta.projectId !== current.id) return { ok: false, message: 'This version belongs to a different project.' };
      // 1. The current state is kept first (with unsaved changes). No version of it: no restore.
      this.store.settle();
      const now = this.store.getState().project ?? current;
      // (Not again when a version holds exactly this already: a run of restores must not push older work out: RQA-1.)
      const backup = await this.keep(now, 'destructive', 'Before Restoring a Version', { unsaved: now !== this.store.getState().savedProject, reuseAny: true });
      if (!backup) return { ok: false, message: `Nothing was restored: the current version could not be kept first (${this.lastError ?? 'unknown reason'}).` };
      // 2-4. The chosen version is checked and made ready apart from the open project.
      const { loaded, missing } = await this.prepare(versionId, current.id);
      if (this.store.getState().project !== now) return { ok: false, message: 'Nothing was restored: the project changed meanwhile. Try again.' };
      // 5. Put in place and saved; put back as it was if that fails.
      const ok = await this.store.putVersion(loaded.project);
      if (!ok) return { ok: false, message: 'Nothing was restored: it could not be saved. Your project is as it was.' };
      const when = dateText(loaded.meta.createdAt);
      const note = missing.length ? ` These pictures or sounds were already missing in it: ${missing.join(', ')}.` : '';
      // The state from before it: a new version, or one that already held exactly it (named so the owner finds it).
      const kept = backup.meta;
      const where = backup.skipped ? `"${kept.label ?? kept.reason}" from ${dateText(kept.createdAt)}` : '"Before Restoring a Version"';
      const message = `Restored the version from ${when}. The project as it was before it is in Version History (${where}).${note}`;
      this.store.log('success', message, true);
      this.changed();
      return { ok: true, message };
    } catch (e) {
      const message = `Nothing was restored: ${(e as Error).message} Your project is as it was.`;
      this.store.log('error', message, true);
      return { ok: false, message };
    }
  }

  /** The newest good version of a project, read back and checked now (a damaged one is marked so and skipped). */
  async latestGood(projectId: string): Promise<VersionMeta | null> {
    return (await this.need()).latestGood(projectId);
  }

  /** Restore the newest good version of the open project (Recover Project). */
  async restoreLatestGood(): Promise<{ ok: boolean; message: string }> {
    const p = this.store.getState().project;
    if (!p) return { ok: false, message: 'Open the project first.' };
    await this.settled();
    const good = await this.latestGood(p.id);
    if (!good) return { ok: false, message: 'There is no good version of this project to restore.' };
    return this.restore(good.id);
  }

  /** Restore a version of a project that is not open (one that cannot be opened, say): saved, then opened. */
  async restoreClosed(versionId: string): Promise<{ ok: boolean; message: string }> {
    try {
      const v = await this.need();
      const meta = await v.get(versionId);
      if (!meta) return { ok: false, message: 'This version is no longer in Version History.' };
      if (this.store.getState().project?.id === meta.projectId) return this.restore(versionId);
      const db = this.host.projects();
      if (!db) return { ok: false, message: 'Browser storage is not available.' };
      // The project as stored now is kept first, when it can be read (a damaged one stays as the projects' "backup" copy).
      if (await db.exists(meta.projectId)) await this.keepStored(meta.projectId, 'destructive', 'Before Restoring a Version', true);
      const { loaded } = await this.prepare(versionId, meta.projectId);
      const stored = await db.summary(meta.projectId);
      const project = { ...loaded.project, updatedAt: Math.max(Date.now(), (stored?.updatedAt ?? 0) + 1) };
      await db.save(project);
      await this.store.refreshProjects();
      const message = `Restored "${project.name}" to the version from ${dateText(meta.createdAt)}.`;
      this.store.log('success', message, true);
      this.changed();
      return { ok: true, message };
    } catch (e) {
      const message = `Nothing was restored: ${(e as Error).message}`;
      this.store.log('error', message, true);
      return { ok: false, message };
    }
  }

  /** Make a version into a project of its own (the original project is not touched). Resolves with its id. */
  async duplicate(versionId: string, name?: string): Promise<string> {
    const v = await this.need();
    const loaded = await v.load(versionId);
    const files = await v.loadFiles(loaded.meta);
    const db = this.host.projects();
    if (!db) throw new VersionError('Browser storage is not available.');
    const now = Date.now();
    const p = loaded.project;
    const copyName = (name?.trim() || `${p.name} (version from ${new Date(loaded.meta.createdAt).toLocaleDateString()})`).slice(0, 120);
    const copy: Project = {
      ...p,
      id: makeId('prj'),
      name: copyName,
      createdAt: now,
      updatedAt: now,
      settings: { ...p.settings, title: p.settings.title === p.name ? copyName : p.settings.title },
    };
    await db.putFiles(copy.id, files);
    await db.save(copy);
    await this.store.refreshProjects();
    this.store.log('success', `Made the version from ${dateText(loaded.meta.createdAt)} into a new project, "${copyName}".`, true);
    return copy.id;
  }

  /** A version as a backup file (.sfm) to keep outside the browser: checked before it is handed out. */
  async backupFile(versionId: string): Promise<{ bytes: Uint8Array; name: string }> {
    const v = await this.need();
    const loaded = await v.load(versionId);
    const files = await v.loadFiles(loaded.meta);
    const stamp = new Date(loaded.meta.createdAt).toISOString().slice(0, 16).replace(/[T:]/g, '-');
    const out = await writeSfm(loaded.project, files, { text: loaded.text, name: `${loaded.project.name} ${stamp}` });
    return { bytes: out.bytes, name: out.name };
  }

  /** How a version's project compares with another (or with the open project): loaded for compare.ts. */
  async projectOf(versionId: string): Promise<Project> {
    return (await this.load(versionId)).project;
  }
}
