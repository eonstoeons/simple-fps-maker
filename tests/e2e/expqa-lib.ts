/**
 * EXPQA (independent export tester): shared helpers for the held-out export tests. Written from the owner's export
 * spec (Phases 8, 10, 12), not from the builder's code: they check the files a person gets, not the code's own claims.
 *
 * - richProject: a project with everything an editable backup must keep (campaign + episodes in order, checkpoints
 *   numbered by path, Persistent World Respawn, story, multiplayer maps, music, a drawn texture, an imported sound).
 * - fingerprint: the source project as the editor holds it and as it is stored, hashed, to prove exporting changed nothing.
 * - openOffline / playOffline: an exported HTML opened from disk with the network off.
 * - reopenSfm: a .sfm imported into a brand-new browser profile, compared with the source project.
 * - zipTree: what a .zip holds, and any temporary or junk files in it.
 */
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readZip } from '../../src/project/zip';

export const EXPQA_DIR = join(process.cwd(), '.agents', 'expqa');
export const OUT = join(EXPQA_DIR, 'out');

/** A mono 16-bit WAV of a tone: a real, decodable sound file of about `seconds` × 16 KB. */
export function wav(seconds: number, freq = 330): Buffer {
  const rate = 8000;
  const n = Math.round(seconds * rate);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVE', 8);
  b.write('fmt ', 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 8000), 44 + i * 2);
  return b;
}

export function collect(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

export interface RichIds {
  projectId: string;
  campaignId: string;
  episodeIds: string[];
  campaignMapIds: string[];
  hordeMapIds: string[];
  deathmatchMapIds: string[];
  artId: string;
  soundId: string;
  docId: string;
}

/**
 * A new project with what an editable backup must keep. Through the sfm API (the generator and settings) plus one
 * sound imported through the Library's real Import sounds button. `opts.campaignMaps` and `opts.size` scale it up
 * for the stress tests; `opts.soundSeconds` makes the imported sound bigger.
 */
export async function richProject(
  page: Page,
  name: string,
  opts: { campaignMaps?: number; size?: 'small' | 'medium' | 'large'; horde?: number; deathmatch?: number; soundSeconds?: number; sounds?: number } = {},
): Promise<RichIds> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 60_000 });
  const ids = await page.evaluate(
    async ({ name, o }) => {
      const sfm = window.sfm;
      await sfm.newProject(name, 'empty');
      const pack = sfm.generatePack({
        title: name,
        seed: 'EXPQA',
        theme: 'horror',
        campaign: { count: o.campaignMaps ?? 3, story: true, layout: 'straightforward', checkpoints: 'normal', coop: true },
        horde: o.horde ?? 1,
        deathmatch: o.deathmatch ?? 1,
        team: 0,
        size: o.size ?? 'small',
        music: true,
        checkpointRespawn: 'persistent',
      } as never) as unknown as {
        campaignId: string;
        episodeIds: string[];
        campaignMapIds: string[];
        hordeMapIds: string[];
        deathmatchMapIds: string[];
      } | null;
      if (!pack) throw new Error(`generatePack failed: ${JSON.stringify(sfm.lastError())}`);
      const row = (c: string) => Array.from({ length: 16 }, (_, i) => (i % 2 ? '#2a1d14' : c));
      const rows = Array.from({ length: 16 }, (_, y) => row(y % 4 ? '#7a2b2b' : '#c8b48a'));
      const artId = (await sfm.addArt('EXPQA Brick', 'texture', rows, 'wall'))!;
      const docId = sfm.story.addDocument('EXPQA Note', { kind: 'diary', text: 'The export must keep this note.' });
      return { projectId: sfm.getProject()!.id, artId, docId, ...pack };
    },
    { name, o: opts },
  );
  await expect(page.getByTestId('editor')).toBeVisible();
  // A real imported sound file, through the Library's button (stored as a file, so a backup must carry its bytes).
  const tab = page.getByTestId('tab-library');
  if ((await tab.count()) && (await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  const soundIds: string[] = [];
  const n = opts.sounds ?? 1;
  for (let i = 0; i < n; i++) {
    const before = await page.evaluate(() => window.sfm.sounds().map((a) => a.id));
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('lib-import-sound').click();
    await (await chooser).setFiles([{ name: `EXPQA Sound ${i + 1}.wav`, mimeType: 'audio/wav', buffer: wav(opts.soundSeconds ?? 1.5, 220 + i * 7) }]);
    await expect.poll(() => page.evaluate(() => window.sfm.sounds().length), { timeout: 30_000 }).toBe(before.length + 1);
    soundIds.push((await page.evaluate((b) => window.sfm.sounds().find((a) => !b.includes(a.id))!.id, before))!);
  }
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  return { ...ids, soundId: soundIds[0] } as RichIds;
}

export interface Fingerprint {
  /** The project the editor holds (sfm.getProject), hashed. */
  open: string;
  /** The stored copy (IndexedDB 'data' record's project), hashed. */
  stored: string;
  /** Every stored file of the project: assetId → sha256. */
  files: Record<string, string>;
  undo: number;
}

/** The source project, hashed, as the editor holds it and as it is stored. */
export async function fingerprint(page: Page): Promise<Fingerprint> {
  return page.evaluate(async () => {
    const hex = async (data: BufferSource) =>
      [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const p = window.sfm.getProject()!;
    const open = await hex(new TextEncoder().encode(JSON.stringify(p)));
    const db = await new Promise<IDBDatabase>((ok, fail) => {
      const r = indexedDB.open('simple-fps-maker');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
    const get = <T>(store: string, fn: (s: IDBObjectStore) => IDBRequest) =>
      new Promise<T>((ok, fail) => {
        const r = fn(db.transaction(store).objectStore(store));
        r.onsuccess = () => ok(r.result as T);
        r.onerror = () => fail(r.error);
      });
    const rec = await get<{ project: unknown } | undefined>('data', (s) => s.get(p.id));
    const stored = await hex(new TextEncoder().encode(JSON.stringify(rec?.project ?? null)));
    const recs = await get<{ assetId: string; data: Uint8Array }[]>('files', (s) => s.index('projectId').getAll(p.id));
    const files: Record<string, string> = {};
    for (const r of recs) files[r.assetId] = await hex(r.data as unknown as BufferSource);
    db.close();
    const undo = window.sfm.history().undo.length;
    return { open, stored, files, undo };
  });
}

export function save(file: string, bytes: Uint8Array | Buffer): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
  return file;
}

export const sha = (b: Uint8Array | Buffer): string => createHash('sha256').update(b).digest('hex');

/** The project package inside an exported HTML game (its <script id="sfm-game">), or null. */
export function embeddedPackage(html: Buffer): Buffer | null {
  const m = /<script[^>]*id="sfm-game"[^>]*>([^<]*)<\/script>/.exec(html.toString('latin1'));
  return m ? Buffer.from(m[1], 'base64') : null;
}

/** Open an exported HTML file from disk with the network off. Requests to anything but file/data/blob are recorded. */
export async function openOffline(browser: Browser, file: string): Promise<{ ctx: BrowserContext; game: Page; errors: string[]; requests: string[] }> {
  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const errors = collect(game);
  const requests: string[] = [];
  game.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url());
  });
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 90_000 });
  return { ctx, game, errors, requests };
}

/**
 * An exported HTML game, opened offline from disk, really plays: New game (Campaign Select and episode card when there),
 * story slides skipped, until the game's own frame counter runs. Returns the map it plays.
 */
export async function playOffline(browser: Browser, file: string): Promise<{ level: string | null; errors: string[]; requests: string[]; title: string }> {
  const { ctx, game, errors, requests } = await openOffline(browser, file);
  const title = (await game.getByTestId('title-name').textContent()) ?? '';
  expect(await game.getByTestId('editor').count()).toBe(0);
  await game.getByTestId('title-new').click();
  const deadline = Date.now() + 90_000;
  for (;;) {
    const frames = await game.evaluate(() => window.sfm.play.state()?.frames ?? 0);
    if (frames > 2) break;
    if (Date.now() > deadline) throw new Error('the exported game never started playing');
    for (const id of ['campaign-select-play', 'episode-card-go', 'story-next', 'story-skip']) {
      const b = game.getByTestId(id);
      if ((await b.count()) && (await b.first().isVisible())) {
        await b.first().click().catch(() => undefined);
        break;
      }
    }
    await game.waitForTimeout(300);
  }
  const level = await game.evaluate(() => window.sfm.shell.position()?.levelId ?? null);
  await ctx.close();
  return { level, errors, requests, title };
}

export interface ReopenResult {
  ok: boolean;
  project: Record<string, unknown> | null;
  error: unknown;
  repairs?: unknown;
  editable: boolean;
}

/**
 * Import a .sfm (or any project file) into a brand-new browser profile, as on another computer, and open it.
 * Checks it can be edited and saved there.
 */
export async function reopenSfm(browser: Browser, file: string): Promise<ReopenResult> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  try {
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible({ timeout: 60_000 });
    const b64 = readFileSync(file).toString('base64');
    const r = await page.evaluate(async (b64) => {
      const sfm = window.sfm;
      const id = await sfm.importBackup(b64);
      if (!id) return { ok: false, project: null, error: sfm.lastError(), editable: false };
      const project = sfm.getProject() as unknown as Record<string, unknown>;
      // Editable: a change goes in, undoes, and the project saves.
      const before = JSON.stringify(sfm.getProject());
      sfm.setGameSettings({ stuckHelp: false } as never);
      const changed = JSON.stringify(sfm.getProject()) !== before;
      sfm.undo();
      const back = JSON.stringify(sfm.getProject()) === before;
      const saved = await sfm.save();
      return { ok: true, project, error: null, editable: changed && back && saved };
    }, b64);
    return r as ReopenResult;
  } finally {
    await ctx.close();
  }
}

/** Paths where two values differ (first `max`), for a readable failure. */
export function diffPaths(a: unknown, b: unknown, path = '', out: string[] = [], max = 25): string[] {
  if (out.length >= max) return out;
  if (a === b) return out;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
    out.push(`${path || '(root)'}: ${JSON.stringify(a)?.slice(0, 80)} != ${JSON.stringify(b)?.slice(0, 80)}`);
    return out;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    out.push(`${path}: array vs object`);
    return out;
  }
  const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
  for (const k of keys) diffPaths((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`, out, max);
  return out;
}

/** What a project keeps that a backup must not lose: maps, campaign order, checkpoints and their numbers, settings. */
export function essentials(p: Record<string, unknown>) {
  const proj = p as unknown as {
    name: string;
    levels: { id: string; name: string; modes?: unknown; types?: unknown; floors: { things: { type: string; props: Record<string, unknown>; x: number; y: number }[] }[] }[];
    campaigns: { id: string; name: string; episodes: string[] }[];
    episodes: { id: string; name: string; levels: string[] }[];
    settings: { checkpointRespawn?: string; title?: string };
    story: { sequences: { id: string }[]; documents: { id: string; name: string }[] };
    assets: { id: string; name: string; kind: string }[];
    packs?: unknown[];
  };
  return {
    name: proj.name,
    maps: proj.levels.map((l) => ({
      id: l.id,
      name: l.name,
      checkpoints: l.floors.flatMap((f) => f.things.filter((t) => t.type === 'checkpoint').map((t) => ({ x: t.x, y: t.y, n: t.props.order ?? null }))),
      things: l.floors.reduce((s, f) => s + f.things.length, 0),
    })),
    campaigns: proj.campaigns.map((c) => ({ id: c.id, episodes: c.episodes })),
    episodes: proj.episodes.map((e) => ({ id: e.id, levels: e.levels })),
    checkpointRespawn: proj.settings.checkpointRespawn,
    sequences: proj.story.sequences.length,
    documents: proj.story.documents.map((d) => d.name),
    assets: proj.assets.map((a) => `${a.kind}:${a.name}`).sort(),
    packs: (proj.packs ?? []).length,
  };
}

/** Names that should never be inside an export: temporary, partial or OS junk files. */
export const JUNK = /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|__MACOSX\/.*|.*\.(tmp|temp|part|crdownload|partial|bak|swp|lock)|~\$.*|\.~.*|.*~)$/i;

/** A zip's file list and junk, read with the app's own reader and checked for a clean tree. */
export async function zipTree(file: string): Promise<{ names: string[]; junk: string[]; dirsOnly: string[]; entries: Map<string, Uint8Array> }> {
  const entries = await readZip(new Uint8Array(readFileSync(file)));
  const names = [...entries.keys()].sort();
  const junk = names.filter((n) => JUNK.test(n) || /(^|\/)\.\.?(\/|$)/.test(n) || n.startsWith('/') || /^[a-z]:/i.test(n));
  // Folders listed with nothing in them (spec Phase 4: no empty folders made to imitate the example).
  const dirsOnly = names.filter((n) => n.endsWith('/') && !names.some((m) => m !== n && m.startsWith(n)));
  return { names, junk, dirsOnly, entries };
}

/** Memory the page's JavaScript is using (Chrome only), in MB. */
export async function heapMB(page: Page): Promise<number> {
  return page.evaluate(() => Math.round(((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1048576));
}

/** Append one line of results to a JSON-lines log (sizes, times, memory) in .agents/expqa/out. */
export function record(log: string, row: Record<string, unknown>): void {
  const file = join(OUT, `${log}.jsonl`);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...row })}\n`, { flag: 'a' });
}

/** The stored copy of any project in this browser (IndexedDB 'data' record's project), hashed; and its files' hashes. */
export async function storedHash(page: Page, id: string): Promise<{ stored: string; files: Record<string, string> }> {
  return page.evaluate(async (id) => {
    const hex = async (data: BufferSource) =>
      [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const db = await new Promise<IDBDatabase>((ok, fail) => {
      const r = indexedDB.open('simple-fps-maker');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
    const get = <T>(store: string, fn: (s: IDBObjectStore) => IDBRequest) =>
      new Promise<T>((ok, fail) => {
        const r = fn(db.transaction(store).objectStore(store));
        r.onsuccess = () => ok(r.result as T);
        r.onerror = () => fail(r.error);
      });
    const rec = await get<{ project: unknown } | undefined>('data', (s) => s.get(id));
    const stored = await hex(new TextEncoder().encode(JSON.stringify(rec?.project ?? null)));
    const recs = await get<{ assetId: string; data: Uint8Array }[]>('files', (s) => s.index('projectId').getAll(id));
    const files: Record<string, string> = {};
    for (const r of recs) files[r.assetId] = await hex(r.data as unknown as BufferSource);
    db.close();
    return { stored, files };
  }, id);
}
