/**
 * RECOV: sfm.backups.*: Version History for scripts, AI helpers and tests (the same as the Version History window).
 * Help text: src/api/backupsHelp.ts.
 */
import { store } from '../editor/store';
import { compareProjects, type Comparison } from '../project/history/compare';
import type { StorageUse, VersionMeta } from '../project/history/versions';
import type { BackupSettings } from '../editor/versionKeeper';
import { bad, fail, failNull, isObject, shown } from './errors';

export interface VersionInfo {
  id: string;
  projectId: string;
  projectName: string;
  createdAt: number;
  kind: VersionMeta['kind'];
  reason: string;
  label: string | null;
  validated: boolean;
  restorable: boolean;
  unsaved: boolean;
  partial: string | null;
  maps: number;
  bytes: number;
  missingFiles: string[];
  problem: string | null;
}

const info = (v: VersionMeta): VersionInfo => ({
  id: v.id,
  projectId: v.projectId,
  projectName: v.projectName,
  createdAt: v.createdAt,
  kind: v.kind,
  reason: v.reason,
  label: v.label ?? null,
  validated: v.validated,
  restorable: v.restorable,
  unsaved: !!v.unsaved,
  partial: v.partial ?? null,
  maps: v.levelCount,
  bytes: v.projectBytes + v.assetBytes,
  missingFiles: v.missing,
  problem: v.problem ?? null,
});

const openId = (): string | null => store.getState().project?.id ?? null;

export const backupsApi = {
  /** Versions of the open project (or of `projectId`), newest first. Waits for versions still being written. */
  async list(projectId?: string): Promise<VersionInfo[] | null> {
    const id = projectId ?? openId();
    if (!id) return failNull('no_project', 'No project is open.', 'Open one first, or give a project id.');
    return (await store.versions.list(id)).map(info);
  },
  /** Make a manual backup of the open project now (its unsaved changes too). */
  async create(label?: string): Promise<VersionInfo | null> {
    if (!openId()) return failNull('no_project', 'No project is open.', 'Open or create one first.');
    try {
      return info(await store.versions.createManual(label));
    } catch (e) {
      return failNull('backup_failed', (e as Error).message, 'Free some browser storage (delete old versions), then try again.');
    }
  },
  /** The periodic automatic backup, now (only when the project changed since the newest version). */
  async auto(): Promise<VersionInfo | null> {
    if (!openId()) return failNull('no_project', 'No project is open.', 'Open or create one first.');
    const made = await store.versions.autoNow();
    if (!made) return failNull('backup_failed', store.versions.lastError ?? 'No backup was made.');
    return made.skipped ? failNull('unchanged', 'Nothing changed since the newest version, so no new one was made.') : info(made.meta);
  },
  /** Restore a version into the open project (the current state is kept first). */
  async restore(versionId: string): Promise<boolean> {
    const r = await store.versions.restore(versionId);
    return r.ok ? true : fail('restore_failed', r.message, 'sfm.backups.list() shows the versions; one marked restorable: false cannot be restored.');
  },
  /** Compare two versions (or a version with 'now', the open project): a readable summary. */
  async compare(a: string, b: string): Promise<Comparison | null> {
    try {
      const pa = await store.versions.projectOf(a);
      const now = store.getState().project;
      if (b === 'now' && !now) return failNull('no_project', 'No project is open to compare with.');
      const pb = b === 'now' ? now! : await store.versions.projectOf(b);
      return compareProjects(pa, pb);
    } catch (e) {
      return failNull('compare_failed', (e as Error).message);
    }
  },
  /** Make a version into a project of its own. Returns its id. */
  async duplicate(versionId: string, name?: string): Promise<string | null> {
    try {
      return await store.versions.duplicate(versionId, name);
    } catch (e) {
      return failNull('duplicate_failed', (e as Error).message);
    }
  },
  /** Give a version a name of its own ('' takes it away). */
  async rename(versionId: string, label: string): Promise<boolean> {
    try {
      await store.versions.rename(versionId, label);
      return true;
    } catch (e) {
      return fail('rename_failed', (e as Error).message);
    }
  },
  /** Delete one version (the newest good version of a project is always kept). */
  async remove(versionId: string): Promise<boolean> {
    try {
      await store.versions.remove(versionId);
      return true;
    } catch (e) {
      return fail('delete_failed', (e as Error).message);
    }
  },
  /** How much storage Version History uses. */
  async usage(): Promise<Omit<StorageUse, 'projects'> & { projects: { id: string; name: string; versions: number; bytes: number }[] }> {
    const u = await store.versions.usage();
    return { ...u, projects: [...u.projects].map(([id, p]) => ({ id, ...p })) };
  },
  /** The backup settings; give some to change them. */
  settings(patch?: Partial<BackupSettings>): BackupSettings {
    if (patch !== undefined && !isObject(patch)) bad(`sfm.backups.settings: give an object like { every: 10 }, not ${shown(patch)}.`);
    return patch ? store.versions.updateSettings(patch) : store.versions.settings;
  },
  /** The last version made in this tab and the last problem (null: none). */
  status(): { last: VersionInfo | null; problem: string | null } {
    const m = store.versions.lastMade;
    return { last: m ? info(m) : null, problem: store.versions.lastError };
  },
};
