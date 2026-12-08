/**
 * Version History (RECOV): earlier versions of projects, kept in this browser apart from the saved projects.
 *
 * Its own IndexedDB database ("<projects database>-versions"), so the projects' database is never upgraded,
 * rewritten or slowed by it:
 *   versions  one VersionMeta per version (small: the list reads only these)
 *   blobs     content stored ONCE by its SHA-256 and shared by every version that uses it:
 *             "p:<hash>" a project (serializeProject JSON, gzip'd when the browser can), "a:<hash>" a picture or sound
 *   filerefs  (made by the first version of this file; no longer used: a file key's bytes can be replaced, e.g. by
 *             an import that replaces the project, so every version reads and hashes its files: RQA-3)
 *
 * Every version carries everything it needs (the project and its own pictures and sounds), so it can be restored
 * even after the project, or a picture in it, is deleted.
 *
 * Safety rules:
 *  - a version, and every blob it needs, is written in ONE transaction: there is never half a version;
 *  - it is marked good (validated) only after it is read back from storage and checked: same bytes, and it loads;
 *  - nothing is ever overwritten: new versions are added, and clean-up (retention) runs only after a good one;
 *  - clean-up never deletes manual versions or the newest good version of a project, and a blob goes only when
 *    no version refers to it any more (reference counted, in the same transaction).
 */
import { makeId } from '../ids';
import { hasStoredFile } from '../music';
import { serializeProject } from '../normalize';
import { APP_VERSION } from '../package';
import { checkProjectText } from '../sfm';
import type { SfmContents } from '../package';
import type { Project } from '../types';

export type VersionKind = 'auto' | 'generation' | 'ai' | 'destructive' | 'manual' | 'migration' | 'emergency';

/** Plain names of the kinds, as the Version History list shows them. */
export const KIND_NAMES: Record<VersionKind, string> = {
  auto: 'Automatic backup',
  generation: 'Before generating',
  ai: 'Before an AI or script change',
  destructive: 'Before a big change',
  manual: 'Manual backup',
  migration: 'Before an upgrade or repair',
  emergency: 'Recovery copy',
};

/** Kinds made just before an operation (they share one retention limit). */
export const BEFORE_OPS: readonly VersionKind[] = ['generation', 'ai', 'destructive', 'migration'];

export interface VersionAsset {
  /** The file key the project uses for it (AssetMeta.file, or the asset id). */
  key: string;
  hash: string;
  size: number;
  name: string;
}

export interface VersionMeta {
  id: string;
  projectId: string;
  projectName: string;
  createdAt: number;
  kind: VersionKind;
  /** Why it was made, in plain words: "Before Campaign Generation". */
  reason: string;
  /** The owner's own name for it. */
  label?: string;
  appVersion: string;
  /** The project format version it was saved in. */
  formatVersion: number;
  /** Bytes its project takes in storage (compressed). */
  projectBytes: number;
  /** Bytes of its own pictures and sounds (shared with other versions that have the same files). */
  assetBytes: number;
  /** SHA-256 of its project text. */
  hash: string;
  /**
   * SHA-256 of what it holds, leaving out when it was saved (a project restored and saved again is the same
   * version), with its files' contents: two versions with the same one are duplicates.
   */
  same?: string;
  /** Blobs it uses ("p:…" its project, "a:…" its files), and their sizes (same order). */
  refs: string[];
  refSizes: number[];
  assets: VersionAsset[];
  /** Pictures and sounds the project lists that were not in storage when the version was made. */
  missing: string[];
  contents?: SfmContents;
  levelCount: number;
  /** Read back from storage and checked. */
  validated: boolean;
  /** Can be restored (checked, and it loads). */
  restorable: boolean;
  /** Why it is not restorable. */
  problem?: string;
  /** Made while an operation was still running: it may hold only part of that operation. */
  partial?: string;
  /** It held changes that had not been saved yet. */
  unsaved?: boolean;
}

export interface RetentionPolicy {
  /** Automatic (periodic) versions kept per project. */
  keepAuto: number;
  /** Versions made before operations kept per project. */
  keepBeforeOps: number;
  /** Recovery copies kept per project. */
  keepRecovery: number;
}

export const DEFAULT_RETENTION: RetentionPolicy = { keepAuto: 20, keepBeforeOps: 10, keepRecovery: 5 };

export class VersionError extends Error {
  constructor(
    message: string,
    /** Browser storage is full. */
    readonly quota = false,
  ) {
    super(message);
    this.name = 'VersionError';
  }
}

export interface NewVersion {
  project: Project;
  /** serializeProject(project), made when the version was taken (else made now). */
  text?: string;
  kind: VersionKind;
  reason: string;
  label?: string;
  partial?: string;
  unsaved?: boolean;
  /** Skip it when the project's newest version holds exactly the same project (periodic versions). */
  skipSame?: boolean;
  /** Skip it when the newest version is a manual one with exactly the same project (Create Backup twice: RQA-6). */
  skipSameManual?: boolean;
  /** Skip it when ANY good version of the project holds exactly the same project (before a restore: RQA-1). */
  reuseAny?: boolean;
}

export interface Made {
  meta: VersionMeta;
  /** Nothing new was stored: the newest version already holds this project. */
  skipped: boolean;
}

export interface LoadedVersion {
  meta: VersionMeta;
  project: Project;
  text: string;
  repairs: string[];
}

/** Reads a project's stored files by file key (missing ones are left out). */
export type FileReader = (projectId: string, keys: string[]) => Promise<Map<string, Uint8Array>>;

interface BlobRecord {
  key: string;
  data: Uint8Array;
  encoding: 'gzip' | 'none';
  size: number;
}

const QUOTA_MESSAGE =
  'There is not enough browser storage for another version. Delete old versions in Version History, or download a backup file (.sfm) to keep one safe outside the browser.';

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

const isQuota = (e: unknown) => {
  const name = (e as { name?: string } | null)?.name ?? '';
  return name === 'QuotaExceededError' || /quota/i.test(String((e as Error | null)?.message ?? ''));
};

const toHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** A dependency-free stand-in when crypto.subtle is missing (an insecure page): four FNV-style 32-bit lanes. */
function fallbackHash(bytes: Uint8Array): string {
  const h = [0x811c9dc5, 0x01000193 ^ 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    for (let k = 0; k < 4; k++) h[k] = Math.imul(h[k] ^ (b + k * 31), 0x01000193 + k * 2) >>> 0;
  }
  return 'x' + h.map((v) => v.toString(16).padStart(8, '0')).join('') + bytes.length.toString(16);
}

export async function hashBytes(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    try {
      return toHex(await subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
    } catch {
      /* fall through */
    }
  }
  return fallbackHash(bytes);
}

export const hashText = (text: string) => hashBytes(new TextEncoder().encode(text));

async function streamBytes(data: Uint8Array, stream: GenericTransformStream): Promise<Uint8Array> {
  const out = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream as unknown as TransformStream<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** Text as stored bytes: gzip'd with the browser's own CompressionStream when there is one. */
export async function packText(text: string): Promise<{ data: Uint8Array; encoding: 'gzip' | 'none' }> {
  const raw = new TextEncoder().encode(text);
  if (typeof CompressionStream !== 'function') return { data: raw, encoding: 'none' };
  try {
    return { data: await streamBytes(raw, new CompressionStream('gzip')), encoding: 'gzip' };
  } catch {
    return { data: raw, encoding: 'none' };
  }
}

export async function unpackText(data: Uint8Array, encoding: 'gzip' | 'none'): Promise<string> {
  if (encoding === 'none') return new TextDecoder().decode(data);
  if (typeof DecompressionStream !== 'function') throw new VersionError('This browser cannot read compressed versions.');
  return new TextDecoder().decode(await streamBytes(data, new DecompressionStream('gzip')));
}

/** The file keys of a project's own pictures and sounds (tunes made in the app have none). */
export function projectFileKeys(project: Project): { key: string; name: string }[] {
  const out: { key: string; name: string }[] = [];
  const seen = new Set<string>();
  for (const a of project.assets) {
    if (!hasStoredFile(a)) continue;
    const key = a.file ?? a.id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, name: a.name });
  }
  return out;
}

/**
 * What a version holds, as one hash: its project without the times it was made and saved, and its files' contents.
 * A project restored and saved again gives the same one as the version it came from.
 */
export async function sameKey(project: Project, assets: readonly VersionAsset[], missing: readonly string[]): Promise<string> {
  const text = serializeProject({ ...project, createdAt: 0, updatedAt: 0 });
  const files = assets.map((a) => `${a.key}=${a.hash}`).join('\n');
  return hashText(`${await hashText(text)}\n${files}\n${missing.join('\n')}`);
}

/** Collision-resistant version ids. */
export function newVersionId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ? `ver_${uuid.replace(/-/g, '')}` : `${makeId('ver')}${Date.now().toString(36)}`;
}

/** `p`, or a VersionError once `ms` have passed without an answer (so nothing waits for ever on browser storage). */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(
      () => reject(new VersionError('Version History storage did not answer in time, so this was given up. Your project was not changed.')),
      ms,
    );
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

export class VersionStore {
  /** The longest one change to Version History's storage may take; after it, it is given up and the next one runs. */
  static opTimeoutMs = 60_000;
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(
    private readonly db: IDBDatabase,
    private readonly readFiles: FileReader,
  ) {}

  static open(name: string, readFiles: FileReader, factory: IDBFactory = indexedDB): Promise<VersionStore> {
    return new Promise((resolve, reject) => {
      const r = factory.open(name, 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('versions')) {
          const v = db.createObjectStore('versions', { keyPath: 'id' });
          v.createIndex('projectId', 'projectId');
          v.createIndex('refs', 'refs', { multiEntry: true });
        }
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('filerefs')) db.createObjectStore('filerefs', { keyPath: 'key' });
      };
      r.onsuccess = () => {
        const db = r.result;
        // A newer page wants to upgrade it: let it (this page's next use reports storage as unavailable).
        db.onversionchange = () => db.close();
        resolve(new VersionStore(db, readFiles));
      };
      r.onerror = () => reject(r.error ?? new Error('Could not open browser storage for Version History.'));
      r.onblocked = () => reject(new Error('Version History storage is busy in another tab.'));
    });
  }

  close(): void {
    this.db.close();
  }

  /** One change to storage at a time (in this tab), each starting from what the one before left. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    // A change that never finishes (browser storage not answering) must not hold up every change after it (RQA-7).
    const guarded = () => withTimeout(fn(), VersionStore.opTimeoutMs);
    const run = this.queue.then(guarded, guarded);
    this.queue = run.catch(() => {});
    return run;
  }

  /** Every version of a project, newest first. */
  async list(projectId: string): Promise<VersionMeta[]> {
    const tx = this.db.transaction('versions');
    const all = (await req(tx.objectStore('versions').index('projectId').getAll(projectId))) as VersionMeta[];
    return all.sort((a, b) => b.createdAt - a.createdAt);
  }

  /** Every version of every project (deleted projects' too), newest first. */
  async listAll(): Promise<VersionMeta[]> {
    const tx = this.db.transaction('versions');
    const all = (await req(tx.objectStore('versions').getAll())) as VersionMeta[];
    return all.sort((a, b) => b.createdAt - a.createdAt);
  }

  async get(id: string): Promise<VersionMeta | null> {
    const tx = this.db.transaction('versions');
    return ((await req(tx.objectStore('versions').get(id))) as VersionMeta | undefined) ?? null;
  }

  /**
   * The newest good version of a project (the one clean-up never deletes), or null. It is read back and checked now:
   * one damaged since it was made is marked so and the next one is taken (RQA-5).
   */
  async latestGood(projectId: string): Promise<VersionMeta | null> {
    for (const v of await this.list(projectId)) {
      if (!v.validated || !v.restorable) continue;
      const problem = await this.verify(v).catch((e: Error) => e?.message || 'It cannot be read.');
      if (!problem) return v;
      await this.markDamaged(v, problem);
    }
    return null;
  }

  /**
   * Read each restorable version of a project back and check its stored project against its hash (a project shared
   * by several versions once). One damaged since it was made is marked so (RQA-5). Its files are checked when it is
   * restored. Returns how many were found damaged.
   */
  recheck(projectId: string): Promise<number> {
    return this.serial(async () => {
      const seen = new Map<string, string | null>();
      let damaged = 0;
      for (const v of await this.list(projectId)) {
        if (!v.restorable) continue;
        let problem = seen.get(v.hash);
        if (problem === undefined) {
          problem = await this.readText(v).then(
            () => null,
            (e: Error) => e?.message || 'it cannot be read.',
          );
          seen.set(v.hash, problem);
        }
        if (problem) {
          await this.markDamaged(v, problem);
          damaged++;
        }
      }
      return damaged;
    });
  }

  /** A version found damaged after its check: not restorable any more (and said why). */
  private async markDamaged(v: VersionMeta, problem: string): Promise<void> {
    const tx = this.db.transaction('versions', 'readwrite');
    tx.objectStore('versions').put({ ...v, validated: false, restorable: false, problem: `Damaged since it was made: ${problem}` } satisfies VersionMeta);
    await done(tx).catch(() => {});
  }

  /**
   * Keep a version. Resolves once it is stored, read back and checked; throws VersionError when it could not be kept
   * (nothing half-made is left behind, and no other version is touched).
   */
  create(input: NewVersion, policy: RetentionPolicy = DEFAULT_RETENTION): Promise<Made> {
    return this.serial(async () => {
      const made = await this.make(input);
      if (!made.skipped && made.meta.validated) await this.pruneNow(made.meta.projectId, policy).catch(() => {});
      return made;
    });
  }

  private async make(input: NewVersion): Promise<Made> {
    const { project } = input;
    const text = input.text ?? serializeProject(project);
    const hash = await hashText(text);
    // Every file is read and hashed each time (a file key's bytes can be replaced: RQA-3); each is stored once by its hash.
    const wanted = projectFileKeys(project);
    const bytes = wanted.length
      ? await this.readFiles(
          project.id,
          wanted.map((w) => w.key),
        )
      : new Map<string, Uint8Array>();
    const assets: VersionAsset[] = [];
    const fresh = new Map<string, Uint8Array>(); // blob key -> bytes
    const missing: string[] = [];
    for (const w of wanted) {
      const data = bytes.get(w.key);
      if (!data) {
        missing.push(w.name);
        continue;
      }
      const h = await hashBytes(data);
      assets.push({ key: w.key, hash: h, size: data.length, name: w.name });
      fresh.set(`a:${h}`, data);
    }
    const same = await sameKey(project, assets, missing);
    if (input.skipSame || input.skipSameManual || input.reuseAny) {
      const all = await this.list(project.id);
      const holds = (v: VersionMeta) => (v.same ? v.same === same : v.hash === hash);
      const newest = all[0];
      if (newest && holds(newest) && newest.validated && (input.skipSame || input.reuseAny || newest.kind === 'manual')) return { meta: newest, skipped: true };
      const found = input.reuseAny ? all.find((v) => holds(v) && v.validated && v.restorable) : undefined;
      if (found) return { meta: found, skipped: true };
    }
    // It must load before it is kept at all.
    const check = checkProjectText(text);
    if (!check.ok) throw new VersionError(`This version could not be kept: ${check.problem ?? 'it does not load.'}`);
    const packed = await packText(text);
    if ((await unpackText(packed.data, packed.encoding)) !== text) throw new VersionError('This version could not be kept: compressing it changed it.');

    {
      const projectKey = `p:${hash}`;
      const refs = [projectKey, ...fresh.keys()];
      const meta: VersionMeta = {
        id: newVersionId(),
        projectId: project.id,
        projectName: project.name,
        createdAt: Date.now(),
        kind: input.kind,
        reason: input.reason,
        ...(input.label ? { label: input.label } : {}),
        appVersion: APP_VERSION,
        formatVersion: project.version,
        projectBytes: packed.data.length,
        assetBytes: assets.reduce((n, a) => n + a.size, 0),
        hash,
        same,
        refs,
        refSizes: refs.map((r) => (r === projectKey ? packed.data.length : fresh.get(r)!.length)),
        assets,
        missing,
        ...(check.contents ? { contents: check.contents } : {}),
        levelCount: project.levels.length,
        validated: false,
        restorable: false,
        ...(input.partial ? { partial: input.partial } : {}),
        ...(input.unsaved ? { unsaved: true } : {}),
      };
      try {
        const tx = this.db.transaction(['versions', 'blobs'], 'readwrite');
        const blobs = tx.objectStore('blobs');
        // Content-addressed: a blob already there (same hash) is the same content, and is shared.
        const put = (key: string, data: Uint8Array, encoding: 'gzip' | 'none') => {
          const c = blobs.count(key);
          c.onsuccess = () => {
            if (!c.result) blobs.put({ key, data, encoding, size: data.length } satisfies BlobRecord);
          };
        };
        put(projectKey, packed.data, packed.encoding);
        for (const [key, data] of fresh) put(key, data, 'none');
        tx.objectStore('versions').put(meta);
        await done(tx);
      } catch (e) {
        if (isQuota(e)) throw new VersionError(QUOTA_MESSAGE, true);
        throw new VersionError(`This version could not be stored: ${(e as Error)?.message ?? 'browser storage refused it.'}`);
      }
      // Read it back from storage and check it before it counts.
      const problem = await this.verify(meta).catch((e: Error) => e?.message || 'It cannot be read back.');
      const checked: VersionMeta = problem ? { ...meta, validated: false, restorable: false, problem } : { ...meta, validated: true, restorable: true };
      const tx = this.db.transaction('versions', 'readwrite');
      tx.objectStore('versions').put(checked);
      await done(tx);
      if (problem) throw new VersionError(`This version was stored but did not pass its check, so it is not used: ${problem}`);
      return { meta: checked, skipped: false };
    }
  }

  /** Read a version back from storage and check it. Returns why it is not good, or null. */
  private async verify(meta: VersionMeta): Promise<string | null> {
    const text = await this.readText(meta);
    const check = checkProjectText(text);
    if (!check.ok) return check.problem ?? 'It does not load.';
    const tx = this.db.transaction('blobs');
    const blobs = tx.objectStore('blobs');
    for (const a of meta.assets) {
      const rec = (await req(blobs.get(`a:${a.hash}`))) as BlobRecord | undefined;
      if (!rec || rec.data.length !== a.size) return `Its file "${a.name}" is missing from storage.`;
    }
    return null;
  }

  /** The project text of a version, checked against its hash. */
  private async readText(meta: VersionMeta): Promise<string> {
    const tx = this.db.transaction('blobs');
    const rec = (await req(tx.objectStore('blobs').get(`p:${meta.hash}`))) as BlobRecord | undefined;
    if (!rec) throw new VersionError('Its project data is missing from storage.');
    // A damaged compressed blob can fail with an empty message: it is said in words here.
    const text = await unpackText(rec.data, rec.encoding).catch(() => {
      throw new VersionError('Its project data is damaged (it cannot be read).');
    });
    if ((await hashText(text)) !== meta.hash) throw new VersionError('Its project data is damaged (it is not what was stored).');
    return text;
  }

  /** Load a version and check it fully (its data, that it loads, and its files). Throws VersionError with the reason. */
  async load(id: string): Promise<LoadedVersion> {
    const meta = await this.get(id);
    if (!meta) throw new VersionError('This version is no longer in Version History.');
    try {
      const text = await this.readText(meta);
      const check = checkProjectText(text);
      if (!check.ok || !check.project) throw new VersionError(`This version does not load: ${check.problem ?? 'unknown reason'}`);
      return { meta, project: check.project, text, repairs: check.repairs };
    } catch (e) {
      if (meta.restorable) await this.markDamaged(meta, (e as Error).message);
      throw e;
    }
  }

  /** A version's own pictures and sounds, by the file key its project uses. Throws if one is damaged. */
  async loadFiles(meta: VersionMeta): Promise<Map<string, Uint8Array>> {
    const out = new Map<string, Uint8Array>();
    const tx = this.db.transaction('blobs');
    const blobs = tx.objectStore('blobs');
    const recs = await Promise.all(meta.assets.map((a) => req(blobs.get(`a:${a.hash}`)) as Promise<BlobRecord | undefined>));
    for (let i = 0; i < meta.assets.length; i++) {
      const a = meta.assets[i];
      const rec = recs[i];
      if (!rec || rec.data.length !== a.size) throw new VersionError(`The file "${a.name}" of this version is missing from storage.`);
      if ((await hashBytes(rec.data)) !== a.hash) {
        await this.markDamaged(meta, `its file "${a.name}" is damaged`);
        throw new VersionError(`The file "${a.name}" of this version is damaged.`);
      }
      out.set(a.key, rec.data);
    }
    return out;
  }

  /** Give a version the owner's own name ('' takes it away). */
  rename(id: string, label: string): Promise<VersionMeta> {
    return this.serial(async () => {
      const meta = await this.get(id);
      if (!meta) throw new VersionError('This version is no longer in Version History.');
      const clean = label.trim().slice(0, 120);
      const next: VersionMeta = { ...meta };
      if (clean) next.label = clean;
      else delete next.label;
      const tx = this.db.transaction('versions', 'readwrite');
      tx.objectStore('versions').put(next);
      await done(tx);
      return next;
    });
  }

  /** Why a version may not be deleted now (null: it may). */
  async keepReason(id: string): Promise<string | null> {
    // (latestGood checks it, so a damaged one is not kept for being "good".)
    const meta = await this.get(id);
    if (!meta) return null;
    const good = await this.latestGood(meta.projectId);
    if (good?.id === id) return 'This is the newest good version of the project, so it is kept: there is always one to go back to.';
    return null;
  }

  /** Delete one version (the owner asked). Refuses the newest good one of its project. */
  remove(id: string): Promise<void> {
    return this.serial(async () => {
      const why = await this.keepReason(id);
      if (why) throw new VersionError(why);
      await this.deleteMany([id]);
    });
  }

  /** Delete every version of a project (the owner asked, e.g. for a project that was deleted). */
  removeProject(projectId: string): Promise<number> {
    return this.serial(async () => {
      const ids = (await this.list(projectId)).map((v) => v.id);
      await this.deleteMany(ids, projectId);
      return ids.length;
    });
  }

  /** Apply the retention policy to a project now. Returns how many versions went. */
  prune(projectId: string, policy: RetentionPolicy = DEFAULT_RETENTION): Promise<number> {
    return this.serial(() => this.pruneNow(projectId, policy));
  }

  /**
   * Which versions of a project clean-up would delete. Pure: see pruneNow. Manual versions and `protect` (the newest
   * good one; by default the newest marked good) are never deleted. In a group over its limit, versions holding the
   * same project as another one that stays go first, and only then the oldest (RQA-1: a run of restores must not push
   * the only copy of earlier work out).
   */
  static toPrune(list: readonly VersionMeta[], policy: RetentionPolicy, protect?: string | null): string[] {
    const sorted = [...list].sort((a, b) => b.createdAt - a.createdAt);
    const keep = protect === undefined ? sorted.find((v) => v.validated && v.restorable)?.id : protect;
    const groupOf = (v: VersionMeta) => (v.kind === 'auto' ? 'auto' : v.kind === 'emergency' ? 'recovery' : 'ops');
    const limitOf = (g: string) => Math.max(1, g === 'auto' ? policy.keepAuto : g === 'recovery' ? policy.keepRecovery : policy.keepBeforeOps);
    const out = new Set<string>();
    for (const g of ['auto', 'ops', 'recovery']) {
      const members = sorted.filter((v) => v.kind !== 'manual' && v.id !== keep && groupOf(v) === g);
      let over = members.length - limitOf(g);
      if (over <= 0) continue;
      // Duplicates first (oldest first): a version whose project another version still holds.
      const key = (v: VersionMeta) => v.same ?? v.hash;
      const holders = (k: string) => sorted.filter((v) => key(v) === k && !out.has(v.id)).length;
      for (const v of [...members].reverse()) {
        if (over <= 0) break;
        if (key(v) && holders(key(v)) > 1) {
          out.add(v.id);
          over--;
        }
      }
      for (const v of [...members].reverse()) {
        if (over <= 0) break;
        if (!out.has(v.id)) {
          out.add(v.id);
          over--;
        }
      }
    }
    return [...out];
  }

  private async pruneNow(projectId: string, policy: RetentionPolicy): Promise<number> {
    const good = await this.latestGood(projectId);
    const ids = VersionStore.toPrune(await this.list(projectId), policy, good?.id ?? null);
    if (ids.length) await this.deleteMany(ids);
    return ids.length;
  }

  /** Delete versions, then every blob no version refers to any more, in one transaction. */
  private async deleteMany(ids: string[], dropRefsOf?: string): Promise<void> {
    if (!ids.length && !dropRefsOf) return;
    const tx = this.db.transaction(['versions', 'blobs', 'filerefs'], 'readwrite');
    const versions = tx.objectStore('versions');
    const blobs = tx.objectStore('blobs');
    const metas = await Promise.all(ids.map((id) => req(versions.get(id)) as Promise<VersionMeta | undefined>));
    const refs = new Set<string>();
    for (const m of metas) for (const r of m?.refs ?? []) refs.add(r);
    for (const id of ids) versions.delete(id);
    const byRef = versions.index('refs');
    for (const r of refs) {
      const c = byRef.count(r);
      c.onsuccess = () => {
        if (!c.result) blobs.delete(r);
      };
    }
    if (dropRefsOf) tx.objectStore('filerefs').delete(IDBKeyRange.bound(`${dropRefsOf}/`, `${dropRefsOf}/￿`));
    await done(tx);
  }

  /** How much Version History holds. */
  async usage(): Promise<StorageUse> {
    const all = await this.listAll();
    const seen = new Map<string, number>();
    const use: StorageUse = { bytes: 0, versions: all.length, auto: 0, manual: 0, beforeOps: 0, recovery: 0, failed: 0, projects: new Map() };
    for (const v of all) {
      if (!v.validated) use.failed++;
      if (v.kind === 'auto') use.auto++;
      else if (v.kind === 'manual') use.manual++;
      else if (v.kind === 'emergency') use.recovery++;
      else use.beforeOps++;
      let p = use.projects.get(v.projectId);
      if (!p) use.projects.set(v.projectId, (p = { name: v.projectName, versions: 0, bytes: 0 }));
      p.versions++;
      v.refs.forEach((r, i) => {
        if (seen.has(r)) return;
        seen.set(r, v.refSizes[i] ?? 0);
        use.bytes += v.refSizes[i] ?? 0;
        p.bytes += v.refSizes[i] ?? 0;
      });
    }
    return use;
  }
}

export interface StorageUse {
  /** Bytes Version History takes (each shared blob counted once). */
  bytes: number;
  versions: number;
  auto: number;
  manual: number;
  beforeOps: number;
  recovery: number;
  /** Versions that did not pass their check. */
  failed: number;
  /** Per project id (deleted projects too): its latest name, how many versions, and bytes first used by it. */
  projects: Map<string, { name: string; versions: number; bytes: number }>;
}
