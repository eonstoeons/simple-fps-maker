/**
 * RECQA (recovery tester): the one place the held-out recovery tests (recqa-recovery.test.ts, recqa-stress.test.ts) meet
 * the builder's API. The scenarios were written from the owner's spec alone; this file maps the spec's actions (make a
 * manual backup, list versions, restore, compare...) onto the implementation (RECOV: store.versions, a VersionKeeper,
 * src/editor/versionKeeper.ts, over src/project/history/versions.ts).
 *
 * Every call into the implementation goes through `unknown` and is looked up at run time, so this file keeps compiling
 * while the implementation lands in steps (a missing call fails the test that needs it, with its name). Test-only:
 * nothing in the app imports it.
 */
import type { EditorStore } from './store';
import type { ProjectStore } from '../project/storage';

export interface RqVersion {
  id: string;
  projectId: string;
  projectName: string;
  createdAt: number;
  /** The kind: 'auto' | 'manual' | 'ai' | 'generation' | 'destructive' | 'migration' | 'emergency'. */
  type: string;
  /** The words the owner sees for it (label, reason). */
  words: string;
  valid: boolean;
  restorable: boolean;
  size: number;
  appVersion: string;
  formatVersion: unknown;
  raw: unknown;
}

export interface Rq {
  s: EditorStore;
  db: ProjectStore;
  /** One-action manual backup of the open project. Resolves to the new version, or null if none was made. */
  manual(label?: string): Promise<RqVersion | null>;
  /** The versions of a project (default: the open one). */
  list(projectId?: string): Promise<RqVersion[]>;
  /** Restore a version into the open project (the owner confirmed). True if it was restored. */
  restore(id: string): Promise<boolean>;
  rename(id: string, label: string): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  /** The readable comparison of two versions. */
  compare(a: string, b: string): Promise<string>;
  /** A version as a project of its own: its id, or null. */
  duplicate(id: string): Promise<string | null>;
  restoreLatestGood(): Promise<boolean>;
  /** Let the periodic backup check run now (as if its interval had passed). */
  periodic(): Promise<void>;
  usage(): Promise<{ bytes: number; versions: number; auto: number; manual: number; warnings: string[] }>;
  /** Damage the stored data of a version (as a bad disk or a half write would). */
  corrupt(id: string): Promise<void>;
  /** The project a version holds (after its own checks), for exact comparisons. */
  payload(id: string): Promise<unknown>;
}

type Fn = (...a: unknown[]) => unknown;
const NL = String.fromCharCode(10);
type Bag = Record<string, unknown>;

function call(obj: unknown, name: string, ...args: unknown[]): unknown {
  const f = (obj as Bag | null)?.[name];
  if (typeof f !== 'function') throw new Error(`RECQA adapter: the implementation has no "${name}" (not landed yet?)`);
  return (f as Fn).apply(obj, args);
}

function toRq(m: unknown): RqVersion {
  const v = m as Bag;
  const label = typeof v.label === 'string' ? v.label : '';
  const reason = typeof v.reason === 'string' ? v.reason : '';
  return {
    id: String(v.id),
    projectId: String(v.projectId),
    projectName: String(v.projectName ?? ''),
    createdAt: Number(v.createdAt),
    type: String(v.kind ?? v.type ?? ''),
    words: [label, reason].filter(Boolean).join(' - '),
    valid: v.validated === true,
    restorable: v.restorable === true,
    size: Number(v.projectBytes ?? 0) + Number(v.assetBytes ?? 0),
    appVersion: String(v.appVersion ?? ''),
    formatVersion: v.formatVersion,
    raw: m,
  };
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

/**
 * Bind the adapter to a store and its database. `factory`/`name`: put Version History's storage in this IndexedDB
 * (a test's own), as "<name>-versions" next to the projects' database, instead of the global one.
 */
export async function bindRecovery(s: EditorStore, db: ProjectStore, opts: { factory?: IDBFactory; name?: string } = {}): Promise<Rq> {
  const keeper = (s as unknown as Bag).versions as Bag | undefined;
  if (!keeper) throw new Error('RECQA adapter: store.versions (Version History) is not there');
  const vname = `${opts.name ?? 'simple-fps-maker'}-versions`;
  if (opts.factory) {
    // Version History's store class, from an instance (no import: it may move while it is being built).
    const probe = (await call(keeper, 'storage')) as Bag | null;
    const timer = keeper.timer as ReturnType<typeof setInterval> | null;
    if (timer) clearInterval(timer);
    keeper.timer = null;
    const ctor = probe?.constructor as unknown as { open: Fn } | undefined;
    if (!ctor?.open) throw new Error('RECQA adapter: Version History storage has no open()');
    const readFiles = (keeper.readFiles as Fn).bind(keeper);
    keeper.versions = ctor.open(vname, readFiles, opts.factory);
  }
  const project = () => (s.getState().project ?? null) as { id: string } | null;
  const settled = () => call(keeper, 'settled') as Promise<void>;
  const rawDb = async (): Promise<IDBDatabase> => {
    const f = opts.factory ?? indexedDB;
    return new Promise((res, rej) => {
      const r = f.open(vname);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  };
  const rq: Rq = {
    s,
    db,
    async manual(label?: string) {
      try {
        const m = await (call(keeper, 'createManual', label) as Promise<unknown>);
        await settled();
        return toRq(m);
      } catch (e) {
        if (/RECQA adapter/.test(String(e))) throw e;
        return null;
      }
    },
    async list(projectId?: string) {
      const id = projectId ?? project()?.id;
      const all = (await (call(keeper, 'list', id) as Promise<unknown[]>)).map(toRq);
      return id ? all.filter((v) => v.projectId === id) : all;
    },
    async restore(id: string) {
      const r = (await (call(keeper, 'restore', id) as Promise<{ ok: boolean }>)) ?? { ok: false };
      await settled();
      return r.ok === true;
    },
    async rename(id: string, label: string) {
      try {
        await (call(keeper, 'rename', id, label) as Promise<unknown>);
        return true;
      } catch (e) {
        if (/RECQA adapter/.test(String(e))) throw e;
        return false;
      }
    },
    async remove(id: string) {
      try {
        await (call(keeper, 'remove', id) as Promise<unknown>);
        return true;
      } catch (e) {
        if (/RECQA adapter/.test(String(e))) throw e;
        return false;
      }
    },
    async compare(a: string, b: string) {
      const k = keeper as Bag;
      const name = ['compare', 'compareVersions', 'compareText', 'describeDifferences'].find((n) => typeof k[n] === 'function');
      let out: unknown;
      if (name) out = await (call(keeper, name, a, b) as Promise<unknown>);
      else {
        // The Version History window compares two versions' projects with history/compare.ts (looked up, not imported).
        const mods = import.meta.glob('../project/history/compare.ts');
        const load = Object.values(mods)[0];
        if (!load) throw new Error('RECQA adapter: the implementation has no compare (not landed yet?)');
        const cmp = ((await load()) as Bag).compareProjects as Fn | undefined;
        if (typeof cmp !== 'function') throw new Error('RECQA adapter: compare.ts has no compareProjects');
        const pa = await (call(keeper, 'projectOf', a) as Promise<unknown>);
        const pb = await (call(keeper, 'projectOf', b) as Promise<unknown>);
        out = cmp(pa, pb);
      }
      if (typeof out === 'string') return out;
      const o = (out ?? {}) as Bag;
      if (o.same === true) return 'No differences: every part of the two versions is the same.';
      if (Array.isArray(o.sections))
        return (o.sections as Bag[])
          .map((sec) => [String(sec.title ?? ''), ...((sec.lines as unknown[]) ?? []).map((l) => `- ${String(l)}`)].join(NL))
          .join(NL);
      for (const f of ['text', 'summary', 'lines', 'items'])
        if (f in o) return Array.isArray(o[f]) ? (o[f] as unknown[]).map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(NL) : String(o[f]);
      return JSON.stringify(out);
    },
    async duplicate(id: string) {
      try {
        return (await (call(keeper, 'duplicate', id) as Promise<string>)) ?? null;
      } catch (e) {
        if (/RECQA adapter/.test(String(e))) throw e;
        return null;
      }
    },
    async restoreLatestGood() {
      const k = keeper as Bag;
      const name = ['restoreLatestGood', 'restoreLatest', 'restoreLastGood'].find((n) => typeof k[n] === 'function');
      if (name) {
        const r = (await (call(keeper, name) as Promise<{ ok?: boolean } | boolean>)) as { ok?: boolean } | boolean;
        await settled();
        return typeof r === 'boolean' ? r : r?.ok === true;
      }
      // No call of its own: what the Version History window offers as "latest good" is the storage's latestGood().
      const store = (await call(keeper, 'storage')) as Bag;
      const good = (await (call(store, 'latestGood', project()?.id) as Promise<Bag | null>)) ?? null;
      if (!good) return false;
      return rq.restore(String(good.id));
    },
    async periodic() {
      await (call(keeper, 'autoNow') as Promise<unknown>);
      await settled();
    },
    async usage() {
      const u = (await (call(keeper, 'usage') as Promise<Bag>)) ?? {};
      const warnings: string[] = [];
      if (typeof keeper.lastError === 'string' && keeper.lastError) warnings.push(keeper.lastError);
      return { bytes: Number(u.bytes ?? 0), versions: Number(u.versions ?? 0), auto: Number(u.auto ?? 0), manual: Number(u.manual ?? 0), warnings };
    },
    async corrupt(id: string) {
      await settled();
      const d = await rawDb();
      const tx = d.transaction(['versions', 'blobs'], 'readwrite');
      const meta = (await req(tx.objectStore('versions').get(id))) as Bag | undefined;
      if (!meta) throw new Error(`RECQA adapter: no version ${id} to damage`);
      const key = `p:${String(meta.hash)}`;
      const blob = (await req(tx.objectStore('blobs').get(key))) as Bag | undefined;
      if (!blob) throw new Error(`RECQA adapter: version ${id} has no stored project ${key}`);
      const data = new Uint8Array(blob.data as Uint8Array);
      // Flip bytes in the middle (a bad sector, a half write): same length, different content.
      for (let i = Math.floor(data.length / 3); i < Math.min(data.length, Math.floor(data.length / 3) + 64); i++) data[i] ^= 0x5a;
      tx.objectStore('blobs').put({ ...blob, data });
      await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
      d.close();
    },
    async payload(id: string) {
      const v = (await (call(keeper, 'load', id) as Promise<Bag>)) ?? {};
      return v.project;
    },
  };
  return rq;
}
