/**
 * Local project storage in IndexedDB.
 *
 * Stores (database "simple-fps-maker"):
 *   meta      ProjectSummary per project (for the project browser)
 *   data      the saved Project
 *   backup    the previous saved Project (written on every save)
 *   autosave  a recovery copy of unsaved changes; never replaces `data` on its own
 *   files     imported asset files, keyed "<projectId>/<assetId>"
 *
 * Safety rules: saving moves the old copy to `backup` first; autosave only
 * ever writes the recovery copy; nothing here overwrites a different project.
 */
import { makeId } from './ids';
import { ProjectError, normalizeProject, type NormalizeResult } from './normalize';
import type { Project } from './types';

export interface ProjectSummary {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  levelCount: number;
  /** Small PNG data URL of the start map, if the editor made one. */
  thumbnail?: string;
}

interface DataRecord {
  id: string;
  project: Project;
  savedAt: number;
  /** For recovery copies: the browser tab that wrote it (see ProjectStore.tab). */
  tab?: string;
  /** For recovery copies: when the saved project it started from was saved (its updatedAt). */
  base?: number | null;
  /** RECOV: for recovery copies written while an AI or script request was still running: its label (it may hold part of it). */
  during?: string;
}

interface FileRecord {
  key: string;
  projectId: string;
  assetId: string;
  data: Uint8Array;
}

export interface Autosave {
  project: Project;
  savedAt: number;
  /** Where it is stored (to clear just this copy), and the tab that wrote it. */
  key: string;
  tab?: string;
  /** When the saved project it started from was saved: a save of it must not replace a later save. */
  base: number | null;
  /** RECOV: written while this AI or script request was still running: it may hold only part of what it changed. */
  during?: string;
}

/**
 * Recovery copies: one per project and browser tab, so two tabs with the same project open never
 * write over each other's unsaved changes. (Copies from before were stored under the project's id.)
 */
const autosaveKey = (id: string, tab: string) => `${id}~${tab}`;
const autosaveKeys = (id: string) => IDBKeyRange.bound(`${id}~`, `${id}~￿`);

export class ProjectLoadError extends ProjectError {
  constructor(
    message: string,
    readonly hasBackup: boolean,
  ) {
    super(message);
    this.name = 'ProjectLoadError';
  }
}

const DB_VERSION = 1;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Storage transaction was cancelled.'));
  });
}

export function summarize(project: Project, thumbnail?: string): ProjectSummary {
  const s: ProjectSummary = {
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    levelCount: project.levels.length,
  };
  if (thumbnail) s.thumbnail = thumbnail;
  return s;
}

export class ProjectStore {
  /** This browser tab: recovery copies are marked with it, so a save in one tab keeps another tab's copy. */
  readonly tab = makeId('tab');

  private constructor(private readonly db: IDBDatabase) {}

  static open(name = 'simple-fps-maker', factory: IDBFactory = indexedDB): Promise<ProjectStore> {
    return new Promise((resolve, reject) => {
      const r = factory.open(name, DB_VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        for (const s of ['meta', 'data', 'backup', 'autosave']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
        if (!db.objectStoreNames.contains('files')) {
          const files = db.createObjectStore('files', { keyPath: 'key' });
          files.createIndex('projectId', 'projectId');
        }
      };
      r.onsuccess = () => {
        const db = r.result;
        // RECOV: a newer page that must upgrade the database is not left waiting for ever on this one (RQA-7).
        db.onversionchange = () => db.close();
        resolve(new ProjectStore(db));
      };
      r.onerror = () => reject(r.error ?? new Error('Could not open browser storage.'));
      r.onblocked = () => reject(new Error('Browser storage is busy in another tab. Close other Simple FPS Maker - Retro tabs and try again.'));
    });
  }

  close(): void {
    this.db.close();
  }

  async list(): Promise<ProjectSummary[]> {
    const tx = this.db.transaction('meta');
    const all = (await req(tx.objectStore('meta').getAll())) as ProjectSummary[];
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async exists(id: string): Promise<boolean> {
    const tx = this.db.transaction('meta');
    return (await req(tx.objectStore('meta').count(id))) > 0;
  }

  async summary(id: string): Promise<ProjectSummary | null> {
    const tx = this.db.transaction('meta');
    return ((await req(tx.objectStore('meta').get(id))) as ProjectSummary | undefined) ?? null;
  }

  /** Load and check a saved project. Throws ProjectLoadError if it is missing or unreadable. */
  async load(id: string): Promise<NormalizeResult> {
    const tx = this.db.transaction(['data', 'backup']);
    const rec = (await req(tx.objectStore('data').get(id))) as DataRecord | undefined;
    const hasBackup = (await req(tx.objectStore('backup').count(id))) > 0;
    if (!rec) throw new ProjectLoadError('This project could not be found in browser storage.', hasBackup);
    try {
      const result = normalizeProject(rec.project);
      result.project.id = id;
      return result;
    } catch (e) {
      throw new ProjectLoadError(`This project is damaged and cannot be opened (${(e as Error).message}).`, hasBackup);
    }
  }

  /**
   * RECOV: the stored project exactly as it is in storage (not repaired or upgraded), for Version History to keep
   * before opening changes it. Null when there is none.
   */
  async loadRaw(id: string): Promise<unknown> {
    const tx = this.db.transaction('data');
    const rec = (await req(tx.objectStore('data').get(id))) as DataRecord | undefined;
    return rec ? rec.project : null;
  }

  /** The copy from before the last save, if there is one. */
  async loadBackup(id: string): Promise<NormalizeResult & { savedAt: number }> {
    const tx = this.db.transaction('backup');
    const rec = (await req(tx.objectStore('backup').get(id))) as DataRecord | undefined;
    if (!rec) throw new ProjectLoadError('There is no backup of this project.', false);
    const result = normalizeProject(rec.project);
    result.project.id = id;
    return { ...result, savedAt: rec.savedAt };
  }

  /**
   * Save a project. The previously saved copy becomes the backup, and any
   * recovery copy is cleared because its changes are now saved.
   */
  async save(project: Project, thumbnail?: string, tab = this.tab): Promise<void> {
    const tx = this.db.transaction(['meta', 'data', 'backup', 'autosave'], 'readwrite');
    this.write(tx, project, thumbnail, tab);
    await done(tx);
  }

  /**
   * Save a project only if the stored copy is still the one this tab knows (`expect`: its
   * updatedAt; null saves over whatever is stored). The check and the write are ONE transaction,
   * so of two tabs saving at the same moment only one can win. The copy saved is later than the one
   * it replaces (so other tabs can tell it from theirs). Returns it, or null when another save came
   * first: then nothing was written.
   */
  async saveChecked(project: Project, expect: number | null, thumbnail?: string, tab = this.tab): Promise<Project | null> {
    const tx = this.db.transaction(['meta', 'data', 'backup', 'autosave'], 'readwrite');
    let out: Project | null = null;
    const stored = tx.objectStore('meta').get(project.id);
    stored.onsuccess = () => {
      const old = stored.result as ProjectSummary | undefined;
      if (old && expect !== null && old.updatedAt !== expect) return;
      out = { ...project, updatedAt: Math.max(Date.now(), (old?.updatedAt ?? 0) + 1) };
      this.write(tx, out, thumbnail, tab);
    };
    await done(tx);
    return out;
  }

  /** A save's writes, in transaction `tx` (meta, data, backup, autosave). */
  private write(tx: IDBTransaction, project: Project, thumbnail: string | undefined, tab: string): void {
    const data = tx.objectStore('data');
    const prevMeta = tx.objectStore('meta').get(project.id);
    const prev = data.get(project.id);
    prev.onsuccess = () => {
      const old = prev.result as DataRecord | undefined;
      if (old) tx.objectStore('backup').put(old);
      data.put({ id: project.id, project, savedAt: Date.now() } satisfies DataRecord);
    };
    // This tab's recovery copy is saved now. One written by another tab with the project open holds
    // that tab's unsaved changes: it stays.
    const autosave = tx.objectStore('autosave');
    autosave.delete(autosaveKey(project.id, tab));
    const auto = autosave.get(project.id);
    auto.onsuccess = () => {
      const rec = auto.result as DataRecord | undefined;
      if (rec && (!rec.tab || rec.tab === tab)) autosave.delete(project.id);
    };
    prevMeta.onsuccess = () => {
      const old = prevMeta.result as ProjectSummary | undefined;
      tx.objectStore('meta').put(summarize(project, thumbnail ?? old?.thumbnail));
    };
  }

  /**
   * Write this tab's recovery copy of unsaved changes. Does not touch the saved project, or another
   * tab's copy. `base`: when the saved project the changes started from was saved.
   */
  async saveAutosave(project: Project, opts: { tab?: string; base?: number | null; during?: string | null } = {}): Promise<number> {
    const savedAt = Date.now();
    const tab = opts.tab ?? this.tab;
    const tx = this.db.transaction('autosave', 'readwrite');
    const rec: DataRecord = { id: autosaveKey(project.id, tab), project, savedAt, tab, base: opts.base ?? null };
    if (opts.during) rec.during = opts.during;
    tx.objectStore('autosave').put(rec);
    await done(tx);
    return savedAt;
  }

  /** Every recovery copy of a project (one per tab that left unsaved changes), newest first. */
  async getAutosaves(id: string): Promise<Autosave[]> {
    const tx = this.db.transaction('autosave');
    const store = tx.objectStore('autosave');
    const [old, recs] = await Promise.all([req(store.get(id)), req(store.getAll(autosaveKeys(id)))]);
    const out: Autosave[] = [];
    for (const rec of [old, ...recs] as (DataRecord | undefined)[]) {
      if (!rec) continue;
      try {
        const { project } = normalizeProject(rec.project);
        project.id = id;
        out.push({ project, savedAt: rec.savedAt, key: rec.id, tab: rec.tab, base: rec.base ?? null, ...(rec.during ? { during: rec.during } : {}) });
      } catch {
        /* unreadable: not offered */
      }
    }
    return out.sort((a, b) => b.savedAt - a.savedAt);
  }

  /** The newest recovery copy of a project, or null. */
  async getAutosave(id: string): Promise<Autosave | null> {
    return (await this.getAutosaves(id))[0] ?? null;
  }

  /** Clear one recovery copy (`key`, from getAutosaves), or else this tab's (`tab`) copy of the project. */
  async clearAutosave(id: string, which: { key?: string; tab?: string } = {}): Promise<void> {
    const tab = which.tab ?? this.tab;
    const tx = this.db.transaction('autosave', 'readwrite');
    const store = tx.objectStore('autosave');
    if (which.key) store.delete(which.key);
    else {
      store.delete(autosaveKey(id, tab));
      const old = store.get(id);
      old.onsuccess = () => {
        const rec = old.result as DataRecord | undefined;
        if (rec && (!rec.tab || rec.tab === tab)) store.delete(id);
      };
    }
    await done(tx);
  }

  /**
   * Rename a saved project. Only its name (and a game title that was the same) changes: the
   * stored project is not repaired or rewritten, and the copy from before becomes the backup.
   * Throws ProjectLoadError for a project that cannot be read (damaged, or from a newer version).
   */
  async rename(id: string, name: string): Promise<void> {
    const { project: checked } = await this.load(id);
    const now = Date.now();
    const tx = this.db.transaction(['meta', 'data', 'backup'], 'readwrite');
    const data = tx.objectStore('data');
    const metaStore = tx.objectStore('meta');
    const r = data.get(id);
    r.onsuccess = () => {
      const old = r.result as DataRecord | undefined;
      if (!old) return;
      tx.objectStore('backup').put(old);
      const raw = old.project as unknown as Record<string, unknown>;
      const settings = raw.settings as Record<string, unknown> | undefined;
      const title = settings && typeof settings === 'object' && settings.title === raw.name ? { settings: { ...settings, title: name } } : {};
      data.put({ id, project: { ...raw, name, updatedAt: now, ...title } as unknown as Project, savedAt: now } satisfies DataRecord);
      const m = metaStore.get(id);
      m.onsuccess = () => metaStore.put(summarize({ ...checked, name, updatedAt: now }, (m.result as ProjectSummary | undefined)?.thumbnail));
    };
    await done(tx);
  }

  /** Copy a saved project (and its files) under a new id and name. */
  async duplicate(id: string, name: string): Promise<ProjectSummary> {
    const { project } = await this.load(id);
    const meta = await this.summary(id);
    const files = await this.getFiles(id);
    const now = Date.now();
    const copy: Project = { ...project, id: makeId('prj'), name, createdAt: now, updatedAt: now };
    copy.settings = { ...copy.settings, title: project.settings.title === project.name ? name : project.settings.title };
    await this.putFiles(copy.id, files);
    await this.save(copy, meta?.thumbnail);
    return summarize(copy, meta?.thumbnail);
  }

  async delete(id: string): Promise<void> {
    const tx = this.db.transaction(['meta', 'data', 'backup', 'autosave', 'files'], 'readwrite');
    for (const s of ['meta', 'data', 'backup', 'autosave']) tx.objectStore(s).delete(id);
    tx.objectStore('autosave').delete(autosaveKeys(id));
    const files = tx.objectStore('files');
    const keys = files.index('projectId').getAllKeys(id);
    keys.onsuccess = () => {
      for (const k of keys.result) files.delete(k);
    };
    await done(tx);
  }

  async putFiles(projectId: string, files: Map<string, Uint8Array>): Promise<void> {
    if (!files.size) return;
    const tx = this.db.transaction('files', 'readwrite');
    const store = tx.objectStore('files');
    for (const [assetId, data] of files) store.put({ key: `${projectId}/${assetId}`, projectId, assetId, data } satisfies FileRecord);
    await done(tx);
  }

  /** Take stored files out again (an import that did not go in leaves none of its files behind). */
  async deleteFiles(projectId: string, keys: Iterable<string>): Promise<void> {
    const list = [...keys];
    if (!list.length) return;
    const tx = this.db.transaction('files', 'readwrite');
    const store = tx.objectStore('files');
    for (const k of list) store.delete(`${projectId}/${k}`);
    await done(tx);
  }

  /** RECOV: some of a project's stored files, by file key (keys not stored are left out). */
  async getFilesByKey(projectId: string, keys: readonly string[]): Promise<Map<string, Uint8Array>> {
    const out = new Map<string, Uint8Array>();
    if (!keys.length) return out;
    const tx = this.db.transaction('files');
    const store = tx.objectStore('files');
    const recs = await Promise.all(keys.map((k) => req(store.get(`${projectId}/${k}`)) as Promise<FileRecord | undefined>));
    recs.forEach((r, i) => {
      if (r) out.set(keys[i], r.data);
    });
    return out;
  }

  async getFiles(projectId: string): Promise<Map<string, Uint8Array>> {
    const tx = this.db.transaction('files');
    const recs = (await req(tx.objectStore('files').index('projectId').getAll(projectId))) as FileRecord[];
    return new Map(recs.map((r) => [r.assetId, r.data]));
  }
}
