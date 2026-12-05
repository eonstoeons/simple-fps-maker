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
}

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
  private constructor(private readonly db: IDBDatabase) {}

  static open(name = 'simple-fps-maker', factory: IDBFactory = indexedDB): Promise<ProjectStore> {
    return new Promise((resolve, reject) => {
      const r = factory.open(name, DB_VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        for (const s of ['meta', 'data', 'backup', 'autosave'])
          if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
        if (!db.objectStoreNames.contains('files')) {
          const files = db.createObjectStore('files', { keyPath: 'key' });
          files.createIndex('projectId', 'projectId');
        }
      };
      r.onsuccess = () => resolve(new ProjectStore(r.result));
      r.onerror = () => reject(r.error ?? new Error('Could not open browser storage.'));
      r.onblocked = () => reject(new Error('Browser storage is busy in another tab. Close other Simple FPS Maker tabs and try again.'));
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
      throw new ProjectLoadError(
        `This project is damaged and cannot be opened (${(e as Error).message}).`,
        hasBackup,
      );
    }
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
  async save(project: Project, thumbnail?: string): Promise<void> {
    const tx = this.db.transaction(['meta', 'data', 'backup', 'autosave'], 'readwrite');
    const data = tx.objectStore('data');
    const prevMeta = tx.objectStore('meta').get(project.id);
    const prev = data.get(project.id);
    prev.onsuccess = () => {
      const old = prev.result as DataRecord | undefined;
      if (old) tx.objectStore('backup').put(old);
      data.put({ id: project.id, project, savedAt: Date.now() } satisfies DataRecord);
      tx.objectStore('autosave').delete(project.id);
    };
    prevMeta.onsuccess = () => {
      const old = prevMeta.result as ProjectSummary | undefined;
      tx.objectStore('meta').put(summarize(project, thumbnail ?? old?.thumbnail));
    };
    await done(tx);
  }

  /** Write the recovery copy for unsaved changes. Does not touch the saved project. */
  async saveAutosave(project: Project): Promise<number> {
    const savedAt = Date.now();
    const tx = this.db.transaction('autosave', 'readwrite');
    tx.objectStore('autosave').put({ id: project.id, project, savedAt } satisfies DataRecord);
    await done(tx);
    return savedAt;
  }

  async getAutosave(id: string): Promise<Autosave | null> {
    const tx = this.db.transaction('autosave');
    const rec = (await req(tx.objectStore('autosave').get(id))) as DataRecord | undefined;
    if (!rec) return null;
    try {
      const { project } = normalizeProject(rec.project);
      project.id = id;
      return { project, savedAt: rec.savedAt };
    } catch {
      return null;
    }
  }

  async clearAutosave(id: string): Promise<void> {
    const tx = this.db.transaction('autosave', 'readwrite');
    tx.objectStore('autosave').delete(id);
    await done(tx);
  }

  async rename(id: string, name: string): Promise<void> {
    const { project } = await this.load(id);
    const oldName = project.name;
    project.name = name;
    if (project.settings.title === oldName) project.settings.title = name;
    project.updatedAt = Date.now();
    const tx = this.db.transaction(['meta', 'data'], 'readwrite');
    const metaStore = tx.objectStore('meta');
    const m = metaStore.get(id);
    m.onsuccess = () => metaStore.put(summarize(project, (m.result as ProjectSummary | undefined)?.thumbnail));
    tx.objectStore('data').put({ id, project, savedAt: Date.now() } satisfies DataRecord);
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
    for (const [assetId, data] of files)
      store.put({ key: `${projectId}/${assetId}`, projectId, assetId, data } satisfies FileRecord);
    await done(tx);
  }

  async getFiles(projectId: string): Promise<Map<string, Uint8Array>> {
    const tx = this.db.transaction('files');
    const recs = (await req(tx.objectStore('files').index('projectId').getAll(projectId))) as FileRecord[];
    return new Map(recs.map((r) => [r.assetId, r.data]));
  }
}
