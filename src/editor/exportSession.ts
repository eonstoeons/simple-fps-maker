/**
 * EXPM: the Export window's one coordinated export session (owner export spec, Phases 2-9).
 *
 * 1. A snapshot is taken when the session starts: the open project as it is (the editor never changes a project in
 *    place, so holding it keeps it as it was), its own picture and sound files, and its icon. Every format of every
 *    unit is made from that snapshot, so edits made while exporting never mix in. The only change exporting ever makes
 *    to the project: an Android app's first export keeps a new signing key in it (taken before the snapshot).
 * 2. The scope makes units: the project (or the chosen part of it), each chosen map, each chosen campaign, each game
 *    pack, or each chosen saved project. Every unit gets every ticked format, each its own job (engine.ts).
 * 3. Jobs share work: one game web page per unit, which every playable format wraps; the ZIP package reuses the files
 *    other jobs made. Each job checks its file (session/validate.ts, sfm.ts) before it is marked completed.
 */
import { useSyncExternalStore } from 'react';
import { exportProblems, packageIdProblem, type ExportPlatform } from '../project/exporting';
import { serializeProject } from '../project/normalize';
import { APP_VERSION, projectContents, readProjectObject, type SfmContents } from '../project/package';
import { hasStoredFile } from '../project/music';
import { trimProject, type ExportPreset, type ExportSelection } from '../project/release';
import { writeSfm } from '../project/sfm';
import { ProjectStore } from '../project/storage';
import type { Project } from '../project/types';
import { createZipBlob, type BlobZipEntry } from '../project/zip';
import { buildAndroidProject } from '../export/android';
import { buildApk, type IconMaker } from '../export/apk/apk';
import { createSigningKey } from '../export/apk/apksign';
import { loadShell } from '../export/apk/shell';
import { usedBuiltins } from '../export/builtins';
import { buildLinuxSh, buildMacZip, buildWindowsExe, safeFileName } from '../export/desktop';
import { ExportSession, isFinished, type ExportJob, type JobContext, type JobOutput, type PlannedJob } from '../export/session/engine';
import {
  FORMATS,
  GAME_FORMATS,
  MIME,
  formatInfo,
  outputName,
  safeName,
  uniqueName,
  zipParts,
  type FormatId,
  type ZipSettings,
} from '../export/session/formats';
import { checkApk, checkGameHtml, checkLinux, checkMac, checkPackage, checkStudio, checkWindows, type Checked } from '../export/session/validate';
import {
  itchHtmlProblems,
  itchReadme,
  STEAM_FOLDER,
  steamAppBuild,
  steamReadme,
  steamScriptName,
  storePage,
  type DesktopPlatform,
} from '../export/session/publish';
import { steamProblem } from '../project/publishing';
import { fitPlan, fitWords, ITCH_ART, publishingChecks, STEAM_ART } from '../export/session/storeart';
import { fingerprint, keptChecks, loadHistory, markDownloaded, saveHistory, withEntry, type HistoryEntry } from '../export/session/history';
import { ctx2d, encodePng, makeCanvas } from './art';
import { isPackExport, stuckMaps, stuckMessage } from './exportPlayable';
import { levelProblems } from './problems';
import { exportChecks, exportedProject, gameHtmlFor, iconPng } from './releases';
import { formatBytes, store } from './store';

export type ScopeKind = 'project' | 'maps' | 'campaigns' | 'packs' | 'projects';

export interface ExportRequest {
  formats: FormatId[];
  scope: ScopeKind;
  /** maps: map ids; campaigns: campaign ids; packs: game pack ids; projects: saved project ids. Ignored for 'project'. */
  ids: string[];
  /** 'project' scope: what the game includes (null: everything) and the preset it came from. */
  selection: ExportSelection | null;
  preset?: ExportPreset;
  androidKind: 'apk' | 'studio';
  zip: ZipSettings;
  /** The editable project without the Android signing key (to give the project to someone else). */
  sfmWithoutKey: boolean;
  /** Never save to the downloads by itself (scripts take the files from the result instead). */
  noDownload?: boolean;
}

/** What one set of outputs is made from. */
interface Unit {
  id: string;
  name: string;
  /** The start of its file names. */
  base: string;
  /** The project its games are made from (the snapshot, with a title for this unit). */
  source: Project;
  files: Map<string, Uint8Array>;
  icon: Uint8Array | null;
  apkIcon?: IconMaker;
  selection: ExportSelection | null;
  preset?: ExportPreset;
  /** The editable project its .sfm holds (made when first asked for). */
  editable: () => Project;
  /** Its .sfm is the whole project as it is (its text is the snapshot's). */
  whole: boolean;
  /** Made from the open project (its pictures are loaded: the window's own checks apply). */
  open: boolean;
  /** Batch units of one project get their own game id and app id (else installing one replaces another). */
  part: number | null;
}

export interface ExportSnapshot {
  takenAt: number;
  project: Project;
  /** serializeProject(project) when taken: the .sfm's text, and the proof at the end that the snapshot never changed. */
  text: string;
  files: Map<string, Uint8Array>;
  icon: Uint8Array | null;
  apkIcon?: IconMaker;
}

export interface ActiveExport {
  session: ExportSession;
  request: ExportRequest;
  snapshot: ExportSnapshot;
  /** For the Download all file name. */
  base: string;
  startedAt: number;
  finishedAt: number | null;
  /** Said about the whole session (e.g. the snapshot check). */
  notes: string[];
  /** What the window shows when it ends: `Saved "…"` for one file, else a summary. */
  summary: string | null;
  /** Its entry in this browser's export history (written when it ends; a retry updates the same entry). */
  historyId: string;
}

// ---------------------------------------------------------------- the active session

let active: ActiveExport | null = null;
let activeVersion = 0;
const listeners = new Set<() => void>();
const changed = () => {
  activeVersion++;
  for (const f of listeners) f();
};

export const activeExport = (): ActiveExport | null => active;

/** The active session for React (redraws on every job change). */
export function useActiveExport(): { exp: ActiveExport | null; version: number } {
  const version = useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => activeVersion,
  );
  return { exp: active, version };
}

/** Let go of the last session's files (the window closed, or a new export is about to start). Stops it if running. */
export function clearExport(): void {
  if (!active) return;
  active.session.release();
  active = null;
  changed();
}

let starting = false;

/** True while a session is being set up or its jobs are running: a second one cannot start. */
export const exportBusy = (): boolean => starting || !!active?.session.busy;

// ---------------------------------------------------------------- snapshot

/** A copy of an own picture, so the app icons are made from it as it was when the export started. */
function copyCanvas(c: HTMLCanvasElement | null): HTMLCanvasElement | null {
  if (!c) return null;
  const out = makeCanvas(c.width, c.height);
  ctx2d(out).drawImage(c, 0, 0);
  return out;
}

/** The Android icon maker for a picture (null: the standard icon). */
function apkIconFrom(img: HTMLCanvasElement | ImageBitmap | null): IconMaker | undefined {
  if (!img) return undefined;
  return async (size, kind) => {
    const c = makeCanvas(size, size);
    const g = ctx2d(c);
    // Adaptive icons (Android 8+) show the middle two thirds of the picture.
    const box = kind === 'foreground' ? Math.round((size * 2) / 3) : size;
    g.imageSmoothingEnabled = Math.max(img.width, img.height) > 128;
    const k = box / Math.max(img.width, img.height);
    const w = img.width * k;
    const h = img.height * k;
    g.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    return encodePng(c);
  };
}

/** A 512 × 512 PNG icon from a stored picture's file (a saved project that is not open). */
async function iconFromFile(bytes: Uint8Array | undefined): Promise<{ png: Uint8Array | null; img: ImageBitmap | null }> {
  if (!bytes) return { png: null, img: null };
  try {
    const img = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>]));
    const c = makeCanvas(512, 512);
    const g = ctx2d(c);
    g.imageSmoothingEnabled = Math.max(img.width, img.height) > 128;
    const k = 512 / Math.max(img.width, img.height);
    g.drawImage(img, (512 - img.width * k) / 2, (512 - img.height * k) / 2, img.width * k, img.height * k);
    return { png: await encodePng(c), img };
  } catch {
    return { png: null, img: null };
  }
}

/** Take the snapshot every job is made from. */
async function takeSnapshot(req: ExportRequest): Promise<ExportSnapshot> {
  store.settle(); // checkpoint numbers waiting to be put in go in first, as before every export
  let project = store.getState().project;
  if (!project) throw new Error('No project is open.');
  // An Android app's first export makes the key every later version is signed with, and keeps it in the project
  // (updates only install over an app signed the same way). Made before the snapshot, so the .sfm holds it too.
  if (
    req.formats.includes('android') &&
    req.androidKind === 'apk' &&
    (req.scope !== 'projects' || req.ids.includes(project.id)) &&
    !project.settings.export.signingKey
  ) {
    const ex = project.settings.export;
    await store.keepSigningKey(await createSigningKey(ex.author.trim() || project.settings.title || project.name));
    project = store.getState().project!;
  }
  const ex = project.settings.export;
  const takenAt = Date.now();
  const text = serializeProject(project);
  const iconCanvas = copyCanvas(ex.icon ? store.artImage(ex.icon) : null);
  const [files, icon] = await Promise.all([store.projectFiles(), iconPng(ex.icon)]);
  return { takenAt, project, text, files, icon, apkIcon: apkIconFrom(iconCanvas) };
}

// ---------------------------------------------------------------- units

const pad = (n: number) => String(n).padStart(2, '0');
const titleOf = (p: Project) => p.settings.title || p.name;
const withTitle = (p: Project, title: string): Project => (titleOf(p) === title ? p : { ...p, settings: { ...p.settings, title } });

const once = <T>(f: () => T): (() => T) => {
  let v: { x: T } | null = null;
  return () => (v ??= { x: f() }).x;
};

/** A trimmed copy as its own editable project: loaded the way a file is (so it reads back the same), with a new id. */
function editableCopy(trimmed: Project, name: string): Project {
  const p = readProjectObject(JSON.parse(serializeProject(trimmed))).project;
  p.id = `${trimmed.id}-${Math.random().toString(36).slice(2, 8)}`;
  p.name = name.slice(0, 120);
  return p;
}

async function makeUnits(req: ExportRequest, snap: ExportSnapshot): Promise<Unit[]> {
  const p = snap.project;
  const title = titleOf(p);
  const base = safeName(title);
  const open = { files: snap.files, icon: snap.icon, apkIcon: snap.apkIcon, open: true };
  const sub = (i: number, name: string, unitTitle: string, sel: ExportSelection, preset?: ExportPreset): Unit => {
    const source = withTitle(p, unitTitle);
    return {
      id: `u${i + 1}`,
      name,
      base: safeName(`${title} - ${name}`),
      source,
      ...open,
      selection: sel,
      preset,
      editable: once(() => editableCopy(trimProject(p, sel).project, `${p.name} - ${name}`)),
      whole: false,
      part: i + 1,
    };
  };
  const none = { campaigns: [], episodes: [], maps: [], horde: false, arena: false };
  switch (req.scope) {
    case 'project':
      return [{ id: 'u1', name: title, base, source: p, ...open, selection: req.selection, preset: req.preset, editable: () => p, whole: true, part: null }];
    case 'maps': {
      const order = p.levels.filter((l) => req.ids.includes(l.id));
      return order.map((l, i) => sub(i, `${pad(p.levels.indexOf(l) + 1)} ${l.name}`, `${title}: ${l.name}`, { ...none, maps: [l.id] }));
    }
    case 'campaigns': {
      const list = p.campaigns.filter((c) => req.ids.includes(c.id));
      return list.map((c, i) => sub(i, c.name, list.length === 1 && p.campaigns.length === 1 ? title : `${title}: ${c.name}`, { ...none, campaigns: [c.id] }));
    }
    case 'packs': {
      const list = (p.packs ?? []).filter((pk) => req.ids.includes(pk.id));
      return list.map((pk, i) => {
        const preset = (p.settings.export.presets ?? []).find((x) => x.id === pk.export.presets[0]);
        const sel = preset ?? {
          ...none,
          campaigns: pk.campaign ? [pk.campaign.campaignId] : [],
          maps: [...pk.horde, ...pk.deathmatch, ...pk.team].map((m) => m.levelId),
        };
        const u = sub(i, pk.title, pk.title, sel, preset);
        return { ...u, base: safeName(pk.title) };
      });
    }
    case 'projects': {
      const out: Unit[] = [];
      const others = req.ids.filter((id) => id !== p.id);
      if (req.ids.includes(p.id)) out.push({ id: 'u1', name: title, base, source: p, ...open, selection: null, editable: () => p, whole: true, part: null });
      if (!others.length) return out;
      const db = await ProjectStore.open();
      try {
        for (const id of others) {
          const loaded = (await db.load(id)).project;
          const files = await db.getFiles(id);
          const iconAsset = loaded.settings.export.icon ? loaded.assets.find((a) => a.id === loaded.settings.export.icon) : undefined;
          const ic = await iconFromFile(iconAsset ? files.get(iconAsset.file ?? iconAsset.id) : undefined);
          out.push({
            id: `u${out.length + 1}`,
            name: titleOf(loaded),
            base: safeName(titleOf(loaded)),
            source: loaded,
            files,
            icon: ic.png,
            apkIcon: apkIconFrom(ic.img),
            selection: null,
            editable: () => loaded,
            whole: true,
            open: false,
            part: null,
          });
        }
      } finally {
        db.close();
      }
      // In the order the projects were ticked in the list (the open one where it is in the list).
      return req.ids
        .map((id) => out.find((u) => u.source.id === id))
        .filter((u): u is Unit => !!u)
        .map((u, i) => ({ ...u, id: `u${i + 1}` }));
    }
  }
}

/** The jobs: for each unit, each ticked format, in the window's order (games first, the package last). */
function planJobs(req: ExportRequest, units: Unit[]): PlannedJob[] {
  const taken = new Set<string>();
  const out: PlannedJob[] = [];
  const parts = zipParts(req.zip);
  for (const u of units)
    for (const f of FORMATS.map((x) => x.id).filter((id) => req.formats.includes(id))) {
      let skip: string | undefined;
      if (f === 'android' && req.androidKind === 'apk' && !u.open && !u.source.settings.export.signingKey)
        skip = 'Open this project and export it for Android once first: its first Android export makes the signing key it keeps for updates.';
      if (f === 'zip' && !parts.size) skip = 'Nothing is chosen to go in the package.';
      out.push({ unitId: u.id, unitName: u.name, format: f, file: uniqueName(outputName(u.base, f, req.androidKind), taken), skip });
    }
  return out;
}

// ---------------------------------------------------------------- the jobs' work

/** Words for what a project holds. */
function contentsLine(c: SfmContents): string {
  const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  return [
    n(c.maps, 'map'),
    n(c.campaigns, 'campaign'),
    n(c.episodes, 'episode'),
    n(c.checkpoints, 'checkpoint'),
    `${c.checkpointRespawn === 'persistent' ? 'Persistent World Respawn' : 'Normal Checkpoints'}`,
    n(c.sequences + c.documents + c.dialogues, 'story item'),
    n(c.assets, 'own picture or sound', 'own pictures and sounds'),
  ].join(', ');
}

interface GameMade {
  html: Uint8Array;
  game: Project;
  title: string;
  checked: Checked;
  stuck: string[];
}

interface Built {
  blob: Blob;
  mime: string;
  checks: string[];
  notes: string[];
}

class Runner {
  constructor(
    private readonly req: ExportRequest,
    private readonly units: Map<string, Unit>,
  ) {}

  /** What stops this unit's game being made (the window's checks, for the open project). */
  private problems(u: Unit, platform: ExportPlatform): { errors: string[]; stuck: string[] } {
    const { project: part, target } = exportedProject(u.source, u.selection);
    if (u.open) {
      const errors = exportChecks(u.source, part, target, platform, u.preset)
        .filter((x) => x.severity === 'error')
        .map((x) => x.message);
      const stuck = isPackExport(u.source, u.preset) ? [] : stuckMaps(u.source, part, false).map(stuckMessage);
      return { errors, stuck };
    }
    const errors = exportProblems(
      part,
      target,
      platform,
      (id) => {
        const l = u.source.levels.find((x) => x.id === id);
        return l
          ? levelProblems(l)
              .filter((x) => x.severity === 'error' && !x.id.startsWith('play-'))
              .map((x) => x.message)
          : [];
      },
      (key) => u.files.has(key),
    )
      .filter((x) => x.severity === 'error')
      .map((x) => x.message);
    return { errors, stuck: [] };
  }

  /** The unit's game web page, made once and shared by every playable format. */
  private game(u: Unit, ctx: JobContext): Promise<GameMade> {
    return ctx.shared(`${u.id}|game`, async () => {
      await ctx.step('preparing', 'Checking the game.');
      const { errors, stuck } = this.problems(u, 'html');
      if (errors.length) throw new Error(`The game cannot be made yet: ${errors.join(' ')} Fix that in the editor, then retry.`);
      await ctx.step('exporting', 'Making the game web page (pictures of each map, the game data).');
      const { html, title, game } = await gameHtmlFor(u.source, u.selection, { files: u.files, icon: u.icon });
      await ctx.step('validating', 'Checking the web page.');
      const keys = new Set(game.assets.filter((a) => hasStoredFile(a) && u.files.has(a.file ?? a.id)).map((a) => a.file ?? a.id));
      const checked = await checkGameHtml(html, { maps: game.levels.length, files: keys.size });
      return { html, game, title, checked, stuck };
    });
  }

  private desktop(u: Unit, made: GameMade) {
    const ex = u.source.settings.export;
    const gameId = `${safeFileName(made.title)}-${u.source.id.slice(-6)}${u.part ? `-${u.part}` : ''}`;
    return { title: made.title, gameId, version: ex.version, fullscreen: ex.fullscreen, iconPng: u.icon ?? undefined };
  }

  /** One playable format for a unit, made once per session (the package reuses it). */
  build(u: Unit, f: FormatId, ctx: JobContext): Promise<Built> {
    return ctx.shared(`${u.id}|out:${f}`, async () => {
      const made = await this.game(u, ctx);
      const ex = u.source.settings.export;
      const name = formatInfo(f).name;
      let bytes: Uint8Array;
      let checked: Checked;
      const stuckNote = made.stuck.length ? [`Maps players would get stuck on (the game still exports): ${made.stuck.join(' ')}`] : [];
      if (f === 'html')
        return { blob: new Blob([made.html as Uint8Array<ArrayBuffer>], { type: MIME.html }), mime: MIME.html, ...merge(made.checked, stuckNote) };
      await ctx.step('packaging', `Making the ${name} file.`);
      switch (f) {
        case 'windows':
          bytes = await buildWindowsExe(made.html, this.desktop(u, made));
          await ctx.step('validating', 'Checking the program file.');
          checked = checkWindows(bytes, made.html);
          break;
        case 'mac':
          bytes = await buildMacZip(made.html, this.desktop(u, made));
          await ctx.step('validating', 'Checking the Mac app.');
          checked = await checkMac(bytes, made.html);
          break;
        case 'linux':
          bytes = await buildLinuxSh(made.html, this.desktop(u, made));
          await ctx.step('validating', 'Checking the script.');
          checked = checkLinux(bytes, made.html);
          break;
        case 'android': {
          const packageId = u.part ? `${ex.packageId}.part${u.part}` : ex.packageId;
          const problem = packageIdProblem(packageId);
          if (problem) throw new Error(`${problem} Change it under Android in the Export window, then retry.`);
          if (this.req.androidKind === 'apk') {
            const key = u.source.settings.export.signingKey;
            if (!key) throw new Error('This project has no Android signing key yet. Export it for Android on its own once, then retry.');
            bytes = await buildApk(await loadShell(), made.html, {
              title: made.title,
              packageId,
              versionName: ex.version,
              versionCode: ex.versionCode,
              orientation: ex.orientation,
              key,
              icon: u.apkIcon,
            });
            await ctx.step('validating', 'Checking the app and its signature.');
            checked = await checkApk(bytes, made.html);
          } else {
            bytes = await buildAndroidProject(made.html, {
              title: made.title,
              packageId,
              version: ex.version,
              versionCode: ex.versionCode,
              orientation: ex.orientation,
              iconPng: u.icon,
            });
            await ctx.step('validating', 'Checking the Android Studio project.');
            checked = await checkStudio(bytes, made.html);
          }
          break;
        }
        default:
          throw new Error(`${name} is not a game format.`);
      }
      const mime = this.req.androidKind === 'studio' && f === 'android' ? 'application/zip' : MIME[f];
      return {
        blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }),
        mime,
        checks: [...checked.checks, 'The game web page inside passed its own check.'],
        notes: [...checked.notes, ...stuckNote],
      };
    });
  }

  /** The unit's editable project file, made once (the package reuses it). */
  sfm(u: Unit, ctx: JobContext, snap: ExportSnapshot): Promise<Built & { bytes: Uint8Array; contents: SfmContents }> {
    return ctx.shared(`${u.id}|sfm`, async () => {
      await ctx.step('exporting', 'Writing the project file.');
      let project = u.editable();
      let text = u.whole && project === snap.project ? snap.text : undefined;
      if (this.req.sfmWithoutKey && project.settings.export.signingKey) {
        project = { ...project, settings: { ...project.settings, export: { ...project.settings.export, signingKey: null } } };
        text = undefined;
      }
      await ctx.step('validating', 'Reading the project file back to check it.');
      const w = await writeSfm(project, u.files, { text });
      const c = w.check.contents ?? projectContents(project);
      return {
        bytes: w.bytes,
        contents: c,
        blob: new Blob([w.bytes as Uint8Array<ArrayBuffer>], { type: MIME.sfm }),
        mime: MIME.sfm,
        checks: [
          `Read back and opened as a project: ${contentsLine(c)}.`,
          'Every own picture and sound file in it is the same, byte for byte, as in the project.',
        ],
        notes: [
          ...w.check.warnings,
          ...(u.whole ? [] : [`It holds only "${u.name}" and what it uses, as its own project.`]),
          ...(this.req.sfmWithoutKey ? ['Made without the Android signing key, as chosen.'] : []),
        ],
      };
    });
  }

  /** The ZIP package: one folder with the chosen parts, every file made by (or shared with) the other jobs. */
  async zip(u: Unit, job: Readonly<ExportJob>, ctx: JobContext, snap: ExportSnapshot): Promise<JobOutput> {
    const parts = zipParts(this.req.zip);
    const root = u.base;
    const entries: (BlobZipEntry & { what: string })[] = [];
    const sections: string[] = [];
    const checksOf: string[] = [];
    const add = (name: string, data: Blob | Uint8Array, what: string, compress = false, mode?: number) =>
      entries.push({ name: `${root}/${name}`, data, what, compress, ...(mode ? { mode } : {}) });
    const enc = new TextEncoder();
    let sfmContents: SfmContents | null = null;
    if (parts.has('project')) {
      const s = await this.sfm(u, ctx, snap);
      sfmContents = s.contents;
      add(`Project/${u.base}.sfm`, s.blob, 'the editable project: open it in Simple FPS Maker - Retro (Open → Import)');
      checksOf.push(`${u.base}.sfm: ${s.checks[0]}`);
    }
    if (parts.has('assets')) {
      await ctx.step('packaging', 'Adding your own pictures and sounds.');
      const used = new Set<string>();
      let n = 0;
      for (const a of u.editable().assets) {
        if (!hasStoredFile(a)) continue;
        const data = u.files.get(a.file ?? a.id);
        if (!data) continue;
        const ext = extFor(a.mime, a.name);
        const file = uniqueName(`${safeName(a.name.replace(/\.[a-z0-9]{2,4}$/i, ''), 'file')}${ext}`, used);
        add(`Project/Assets/${file}`, data, '');
        n++;
      }
      if (n) sections.push(`Project/Assets/: ${n} of your own picture and sound files, as separate files (the .sfm holds them too).`);
    }
    const games: FormatId[] = [];
    if (parts.has('html') || this.req.zip.kind === 'playable') games.push('html');
    if (parts.has('builds')) games.push(...GAME_FORMATS.filter((f) => f !== 'html' && this.req.formats.includes(f)));
    const folder: Record<string, string> = { html: '', windows: 'Windows/', mac: 'macOS/', linux: 'Linux/', android: 'Android/' };
    for (const f of games) {
      const b = await this.build(u, f, ctx);
      await ctx.step('packaging', `Adding the ${formatInfo(f).name} file.`);
      const name = outputName(u.base, f, this.req.androidKind);
      const plain = f === 'html' || f === 'windows' || f === 'linux';
      add(`Builds/${folder[f]}${name}`, b.blob, '', plain, f === 'linux' ? 0o755 : undefined);
      checksOf.push(`${name}: ${b.checks.join(' ')}`);
    }
    if (parts.has('builtins')) {
      const b = usedBuiltins(u.editable());
      const list = (label: string, s: Set<string>) =>
        s.size
          ? `${label} (${s.size}):\n${[...s]
              .sort()
              .map((x) => `  ${x}`)
              .join('\n')}\n`
          : '';
      const text = `Built-in pictures and sounds this project uses\n${'='.repeat(46)}\n\nThey come with Simple FPS Maker - Retro, so the project names them instead of carrying them,\nand every game file made from it already has them inside.\n\n${list('Textures', b.textures)}${list('Sprites', b.sprites)}${list('Creatures', b.creatures)}${list('Props', b.props)}${list('Weapons', b.weapons)}`;
      add('Documentation/Built-in pictures and sounds.txt', enc.encode(text), 'the built-in pictures and sounds the project uses', true);
    }
    const now = new Date();
    if (parts.has('metadata')) {
      const c = sfmContents ?? projectContents(u.editable());
      const info = exportInformation(u, c, entries, checksOf, now, snap);
      add('Documentation/Export-Information.txt', enc.encode(info), 'when and how this was made, what it holds, and the checks', true);
    }
    if (parts.has('docs')) add('Documentation/README.txt', enc.encode(readMe(u, entries, sections)), 'this file', true);
    if (!entries.length) throw new Error('Nothing is chosen to go in the package.');
    await ctx.step('packaging', `Putting ${entries.length} files into the zip.`);
    const blob = await createZipBlob(entries, ctx.signal);
    await ctx.step('validating', 'Checking the zip.');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const want = entries.map((e) => ({ name: e.name, bytes: e.data instanceof Blob ? e.data.size : e.data.length }));
    const checked = await checkPackage(bytes, want);
    return {
      data: blob,
      mime: MIME.zip,
      checks: [...checked.checks, ...checksOf.map((c) => `Inside: ${c}`)],
      notes: [`${job.file} holds the folder "${root}".`],
    };
  }

  /** The desktop files ticked in the window, for the itch.io and Steam packages (Steam: Windows alone when none is). */
  private desktops(steam: boolean): DesktopPlatform[] {
    const ticked = (['windows', 'mac', 'linux'] as const).filter((p) => this.req.formats.includes(p));
    return ticked.length || !steam ? ticked : ['windows'];
  }

  /**
   * The store pictures, made only from the pictures the person chose under Publishing: the cover (itch.io cover, Steam
   * capsules), the logo (Steam library logo) and, for Steam, their screenshots as they are. Plus what to look at.
   */
  private async storeArt(u: Unit, which: 'itch' | 'steam', title: string): Promise<{ files: { name: string; data: Uint8Array }[]; words: string[]; checks: string[] }> {
    const ex = u.source.settings.export;
    const info = ex.publishing;
    const files: { name: string; data: Uint8Array }[] = [];
    const words: string[] = [];
    const pics = new Map<string, { name: string; bmp: ImageBitmap }>();
    const ids = [info?.art.cover, info?.art.logo, ...(which === 'steam' ? (info?.art.screenshots ?? []) : [])].filter((x): x is string => !!x);
    for (const id of new Set(ids)) {
      const a = u.source.assets.find((x) => x.id === id);
      const bytes = a ? u.files.get(a.file ?? a.id) : undefined;
      if (!a || !bytes) continue;
      try {
        pics.set(id, { name: a.name, bmp: await createImageBitmap(new Blob([bytes as BlobPart], { type: a.mime || 'image/png' })) });
      } catch {
        words.push(`"${a.name}" could not be read as a picture, so nothing was made from it.`);
      }
    }
    const draw = async (bmp: ImageBitmap, p: { w: number; h: number; x: number; y: number; dw: number; dh: number; sharp: boolean }, clear: boolean) => {
      const c = makeCanvas(p.w, p.h);
      const g = ctx2d(c);
      if (!clear) {
        g.fillStyle = '#000';
        g.fillRect(0, 0, p.w, p.h);
      }
      g.imageSmoothingEnabled = !p.sharp;
      g.drawImage(bmp, p.x, p.y, p.dw, p.dh);
      return encodePng(c);
    };
    for (const t of which === 'itch' ? ITCH_ART : STEAM_ART) {
      const id = t.from === 'cover' ? info?.art.cover : info?.art.logo;
      const src = id ? pics.get(id) : undefined;
      if (!src) continue;
      const p = fitPlan(src.bmp.width, src.bmp.height, t);
      files.push({ name: `store-art/${t.file}`, data: await draw(src.bmp, p, !!t.clear) });
      words.push(fitWords(t, { name: src.name, w: src.bmp.width, h: src.bmp.height }, p));
    }
    if (which === 'steam')
      for (const [i, id] of (info?.art.screenshots ?? []).entries()) {
        const src = pics.get(id);
        if (!src) continue;
        const n = `store-art/screenshots/${String(i + 1).padStart(2, '0')}.png`;
        files.push({ name: n, data: await draw(src.bmp, { w: src.bmp.width, h: src.bmp.height, x: 0, y: 0, dw: src.bmp.width, dh: src.bmp.height, sharp: true }, true) });
        words.push(`${n.slice(10)}: "${src.name}" (${src.bmp.width} × ${src.bmp.height}), as it is.`);
      }
    // Sizes first: a closed bitmap reports 0 × 0.
    const sizes = Object.fromEntries([...pics].map(([id, v]) => [id, { w: v.bmp.width, h: v.bmp.height }]));
    for (const { bmp } of pics.values()) bmp.close();
    const checks = publishingChecks(info, { title, description: ex.description, store: which, art: sizes });
    return { files, words, checks };
  }

  /** The store page's words, or a draft from what the game holds. */
  private storeText(u: Unit, title: string): string {
    const p = u.editable();
    const c = projectContents(p);
    const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
    const facts = [
      n(c.maps, 'map'),
      ...(c.campaigns ? [n(c.campaigns, 'campaign')] : []),
      ...(c.episodes ? [n(c.episodes, 'episode')] : []),
      ...(c.modes.length ? [`Modes: ${c.modes.join(', ')}`] : []),
    ];
    const ex = p.settings.export;
    return storePage(title, ex.author, ex.publishing?.store, facts, ex.description, ex.publishing?.license ?? '');
  }

  /** A package for itch.io: the web game as an HTML upload and as a folder, the desktop downloads, the butler commands. */
  async itch(u: Unit, job: Readonly<ExportJob>, ctx: JobContext): Promise<JobOutput> {
    const root = u.base;
    const ex = u.source.settings.export;
    const info = ex.publishing;
    const entries: BlobZipEntry[] = [];
    const checksOf: string[] = [];
    const add = (name: string, data: Blob | Uint8Array, compress = false, mode?: number) =>
      entries.push({ name: `${root}/${name}`, data, compress, ...(mode ? { mode } : {}) });
    const web = await this.build(u, 'html', ctx);
    const made = await this.game(u, ctx);
    await ctx.step('packaging', 'Making the HTML upload (index.html at its top).');
    const html5 = await createZipBlob([{ name: 'index.html', data: web.blob, compress: true }], ctx.signal);
    const limits = itchHtmlProblems([{ name: 'index.html', bytes: web.blob.size }]);
    add('html5.zip', html5);
    add('html5/index.html', web.blob, true);
    checksOf.push(`index.html: ${web.checks.join(' ')}`);
    const platforms = this.desktops(false);
    const files = {} as Record<DesktopPlatform, string>;
    for (const p of platforms) {
      const b = await this.build(u, p, ctx);
      files[p] = outputName(u.base, p);
      add(`${p}/${files[p]}`, b.blob, p !== 'mac', p === 'linux' ? 0o755 : undefined);
      checksOf.push(`${files[p]}: ${b.checks.join(' ')}`);
    }
    const enc = new TextEncoder();
    const now = new Date();
    await ctx.step('packaging', 'Making the store pictures from the ones chosen.');
    const art = await this.storeArt(u, 'itch', made.title);
    for (const f of art.files) add(f.name, f.data);
    add('README.txt', enc.encode(itchReadme({ title: made.title, version: ex.version, info, platforms, files, htmlBytes: web.blob.size, made: now, art: art.words, checks: art.checks })), true);
    add('store-page.txt', enc.encode(this.storeText(u, made.title)), true);
    await ctx.step('packaging', `Putting ${entries.length} files into the zip.`);
    const blob = await createZipBlob(entries, ctx.signal);
    await ctx.step('validating', 'Checking the zip and the HTML upload inside it.');
    const checked = await checkPackage(
      new Uint8Array(await blob.arrayBuffer()),
      entries.map((e) => ({ name: e.name, bytes: e.data instanceof Blob ? e.data.size : e.data.length })),
    );
    const inner = await checkPackage(new Uint8Array(await html5.arrayBuffer()), [{ name: 'index.html', bytes: web.blob.size }]);
    const named = !!(info?.itch.user && info.itch.game);
    return {
      data: blob,
      mime: MIME.itch,
      checks: [...checked.checks, `html5.zip: ${inner.checks.join(' ')}`, ...checksOf.map((c) => `Inside: ${c}`)],
      notes: [
        `${job.file} holds the folder "${root}" with a READ ME. Nothing was uploaded.`,
        ...limits,
        ...(named ? [] : ['The butler commands have placeholders for your itch.io name and game page: enter them under Publishing, or edit the READ ME.']),
        ...(platforms.length ? [] : ['No desktop downloads: tick Windows, macOS or Linux above to add them.']),
        ...(art.files.length ? [`${art.files.length} store picture${art.files.length === 1 ? '' : 's'} made from the ones chosen (see the READ ME).`] : []),
        ...art.checks,
        ...web.notes,
      ],
    };
  }

  /** SteamPipe's folders: content for each desktop depot and the app build script. */
  async steam(u: Unit, job: Readonly<ExportJob>, ctx: JobContext): Promise<JobOutput> {
    const root = u.base;
    const ex = u.source.settings.export;
    const info = ex.publishing;
    const entries: BlobZipEntry[] = [];
    const checksOf: string[] = [];
    const add = (name: string, data: Blob | Uint8Array, compress = false, mode?: number) =>
      entries.push({ name: `${root}/${name}`, data, compress, ...(mode ? { mode } : {}) });
    const made = await this.game(u, ctx);
    const platforms = this.desktops(true);
    const files = {} as Record<DesktopPlatform, string>;
    for (const p of platforms) {
      const b = await this.build(u, p, ctx);
      files[p] = outputName(u.base, p);
      add(`content/${STEAM_FOLDER[p]}/${files[p]}`, b.blob, p !== 'mac', p === 'linux' ? 0o755 : undefined);
      checksOf.push(`${files[p]}: ${b.checks.join(' ')}`);
    }
    const problem = steamProblem({ steam: info?.steam ?? { appId: '', depots: { windows: '', mac: '', linux: '' } } }, platforms);
    const enc = new TextEncoder();
    const now = new Date();
    add(`scripts/${steamScriptName(info)}`, enc.encode(steamAppBuild(info, platforms, `${made.title} ${ex.version}`)), true);
    await ctx.step('packaging', 'Making the store pictures from the ones chosen.');
    const art = await this.storeArt(u, 'steam', made.title);
    for (const f of art.files) add(f.name, f.data);
    add('README.txt', enc.encode(steamReadme({ title: made.title, info, platforms, files, problem, made: now, art: art.words, checks: art.checks })), true);
    add('store-page.txt', enc.encode(this.storeText(u, made.title)), true);
    await ctx.step('packaging', `Putting ${entries.length} files into the zip.`);
    const blob = await createZipBlob(entries, ctx.signal);
    await ctx.step('validating', 'Checking the zip.');
    const checked = await checkPackage(
      new Uint8Array(await blob.arrayBuffer()),
      entries.map((e) => ({ name: e.name, bytes: e.data instanceof Blob ? e.data.size : e.data.length })),
    );
    return {
      data: blob,
      mime: MIME.steam,
      checks: [...checked.checks, ...checksOf.map((c) => `Inside: ${c}`)],
      notes: [
        `${job.file} holds the folder "${root}" with a READ ME. Nothing was uploaded.`,
        ...(problem ? [problem] : []),
        ...(art.files.length ? [`${art.files.length} store picture${art.files.length === 1 ? '' : 's'} made from the ones chosen (see the READ ME).`] : []),
        ...art.checks,
        ...(this.req.formats.some((f) => f === 'windows' || f === 'mac' || f === 'linux')
          ? []
          : ['No desktop file was ticked, so it has the Windows program.']),
      ],
    };
  }

  async run(job: Readonly<ExportJob>, ctx: JobContext, snap: ExportSnapshot): Promise<JobOutput> {
    const u = this.units.get(job.unitId)!;
    if (job.format === 'itch') return this.itch(u, job, ctx);
    if (job.format === 'steam') return this.steam(u, job, ctx);
    if (job.format === 'sfm') {
      const s = await this.sfm(u, ctx, snap);
      return { data: s.blob, mime: s.mime, checks: s.checks, notes: s.notes };
    }
    if (job.format === 'zip') return this.zip(u, job, ctx, snap);
    const b = await this.build(u, job.format, ctx);
    return { data: b.blob, mime: b.mime, checks: b.checks, notes: b.notes };
  }
}

const merge = (c: Checked, notes: string[]) => ({ checks: c.checks, notes: [...c.notes, ...notes] });

function extFor(mime: string, name: string): string {
  const known: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'image/bmp': '.bmp',
    'audio/wav': '.wav',
    'audio/x-wav': '.wav',
    'audio/wave': '.wav',
    'audio/mpeg': '.mp3',
    'audio/mp3': '.mp3',
    'audio/ogg': '.ogg',
    'audio/webm': '.webm',
    'audio/flac': '.flac',
    'audio/aac': '.aac',
    'audio/mp4': '.m4a',
  };
  return known[mime.toLowerCase()] ?? (/\.[a-z0-9]{2,4}$/i.exec(name)?.[0].toLowerCase() || '.bin');
}

function campaignOrder(p: Project): string {
  if (!p.campaigns.length && !p.episodes.length) return p.levels.map((l, i) => `  ${i + 1}. ${l.name}`).join('\n');
  const lines: string[] = [];
  const mapName = (id: string) => p.levels.find((l) => l.id === id)?.name ?? '(missing map)';
  for (const c of p.campaigns) {
    lines.push(`  Campaign: ${c.name}`);
    c.episodes.forEach((eid, ei) => {
      const e = p.episodes.find((x) => x.id === eid);
      lines.push(`    Episode ${ei + 1}: ${e?.name ?? '(missing episode)'}`);
      e?.levels.forEach((lid, li) => lines.push(`      ${li + 1}. ${mapName(lid)}`));
    });
  }
  const inCampaign = new Set(p.campaigns.flatMap((c) => c.episodes));
  for (const e of p.episodes.filter((x) => !inCampaign.has(x.id))) {
    lines.push(`  Episode: ${e.name}`);
    e.levels.forEach((lid, li) => lines.push(`    ${li + 1}. ${mapName(lid)}`));
  }
  return lines.join('\n');
}

function exportInformation(u: Unit, c: SfmContents, entries: BlobZipEntry[], checks: string[], now: Date, snap: ExportSnapshot): string {
  const ex = u.source.settings.export;
  const size = (d: Blob | Uint8Array) => formatBytes(d instanceof Blob ? d.size : d.length);
  return `Export information
==================

Project:        ${u.editable().name}
Game title:     ${titleOf(u.source)}
Version:        ${ex.version}
Made by:        ${ex.author || '(not set)'}
Made with:      Simple FPS Maker - Retro ${APP_VERSION}
Exported:       ${now.toISOString()}
Project as of:  ${new Date(snap.takenAt).toISOString()} (one snapshot for every file of this export)
Part:           ${u.name}

WHAT THE PROJECT HOLDS

  ${contentsLine(c)}.
  Floors: ${c.floors}. Objects: ${c.objects}. Game modes used: ${c.modes.join(', ') || 'none'}.
  Game packs: ${c.packs}. Generator records: ${c.campaignPlans + c.generationHistory}.

MAP ORDER

${campaignOrder(u.editable()) || '  (no maps)'}

FILES IN THIS PACKAGE

${entries.map((e) => `  ${e.name}  (${size(e.data)})`).join('\n')}

CHECKS PASSED BEFORE PACKING

${checks.map((x) => `  - ${x}`).join('\n') || '  (no game or project files in this package)'}

NOT CHECKED HERE

  Windows, macOS, Linux and Android files are checked by reading them back (the game inside, byte for byte, and an
  Android app's signature), but a browser cannot start them. Try each on its system before sharing it.
`;
}

function readMe(u: Unit, entries: (BlobZipEntry & { what: string })[], sections: string[]): string {
  const title = titleOf(u.source);
  const lines = entries.filter((e) => e.what).map((e) => `  ${e.name.split('/').slice(1).join('/')}\n      ${e.what}`);
  const has = (re: RegExp) => entries.some((e) => re.test(e.name));
  return `${title}
${'='.repeat(Math.min(72, Array.from(title).length))}

Made with Simple FPS Maker - Retro.

WHAT IS IN HERE

${lines.join('\n')}
${sections.map((s) => `  ${s}`).join('\n')}
${
  has(/\/Builds\//)
    ? `
PLAYING THE GAME

  Web page (.html): open it in any modern browser (Chrome, Edge, Firefox, Safari). It works offline.${has(/\/Builds\/Windows\//) ? '\n  Windows (.exe): run it. Windows may warn about an unknown publisher: choose More info, then Run anyway.' : ''}${has(/\/Builds\/macOS\//) ? '\n  macOS: unzip it and read "READ ME FIRST.txt" inside: the app is not signed by Apple, so the first launch needs one extra step.' : ''}${has(/\/Builds\/Linux\//) ? '\n  Linux (.sh): mark it as runnable (chmod +x) and run it.' : ''}${has(/\/Builds\/Android\//) ? '\n  Android: copy the .apk to the phone and tap it (allow installing apps from that place when asked).' : ''}
`
    : ''
}${
    has(/\/Project\/.*\.sfm$/)
      ? `
EDITING THE PROJECT

  Open Simple FPS Maker - Retro, choose Open, then Import, and pick the .sfm file. It holds the whole
  project: maps, campaigns and their order, checkpoints, game modes, story, settings and your own
  pictures and sounds.
`
      : ''
  }`;
}

// ---------------------------------------------------------------- starting, finishing, downloading

/** Start an export session. Throws when one is already running or there is nothing to make. */
export async function startExport(req: ExportRequest): Promise<ActiveExport> {
  if (exportBusy()) throw new Error('An export is already running. Wait for it to finish, or cancel it.');
  if (!req.formats.length) throw new Error('Tick at least one format to export.');
  starting = true;
  try {
    clearExport();
    const snapshot = await takeSnapshot(req);
    const units = await makeUnits(req, snapshot);
    if (!units.length) throw new Error('Choose at least one thing to export.');
    const planned = planJobs(req, units);
    const unitMap = new Map(units.map((u) => [u.id, u]));
    const runner = new Runner(req, unitMap);
    const session = new ExportSession(planned, (job, ctx) => runner.run(job, ctx, snapshot), {
      heavy: (j) => formatInfo(j.format).heavy,
      parallel: 2,
    });
    const exp: ActiveExport = {
      session,
      request: req,
      snapshot,
      base: units.length === 1 ? units[0].base : safeName(titleOf(snapshot.project)),
      startedAt: Date.now(),
      finishedAt: null,
      notes: [],
      summary: null,
      historyId: `x${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    };
    active = exp;
    session.subscribe(changed);
    changed();
    void runSession(exp);
    return exp;
  } finally {
    starting = false;
  }
}

async function runSession(exp: ActiveExport, retry?: string[]): Promise<void> {
  await (retry ? exp.session.retry(retry) : exp.session.run());
  exp.finishedAt = Date.now();
  // The snapshot is exactly as it was taken: nothing in the export changed the project (or mixed in later edits).
  if (serializeProject(exp.snapshot.project) !== exp.snapshot.text)
    exp.notes.push('The project changed while it was being exported, so these files may mix old and new. Export again.');
  const jobs = exp.session.jobs;
  const done = jobs.filter((j) => j.status === 'completed');
  if (jobs.length === 1 && done.length === 1 && !exp.request.noDownload) {
    const j = done[0];
    downloadBlob(j.blob!, j.file);
    exp.summary = `Saved "${j.file}" (${formatBytes(j.bytes ?? 0)}) to your downloads.`;
    store.log('success', exp.summary, true);
  } else {
    const c = exp.session.counts();
    const bits = [`${c.completed} of ${c.total} file${c.total === 1 ? '' : 's'} made`];
    if (c.failed) bits.push(`${c.failed} failed`);
    if (c.skipped) bits.push(`${c.skipped} skipped`);
    if (c.cancelled) bits.push(`${c.cancelled} cancelled`);
    exp.summary =
      jobs.length === 1 && c.failed
        ? `The export did not work: ${jobs[0].error}`
        : `${c.failed || c.cancelled ? 'Export finished' : 'Export complete'}: ${bits.join(', ')}.${c.completed ? ' Download them below.' : ''}`;
    store.log(c.failed ? 'warning' : c.completed ? 'success' : 'info', exp.summary, true);
  }
  remember(exp);
  changed();
}

/** Write (or update, after a retry) the session's entry in this browser's export history. Never fails the export. */
function remember(exp: ActiveExport): void {
  try {
    const p = exp.snapshot.project;
    const req = exp.request;
    const single = exp.session.jobs.length === 1 && !req.noDownload;
    const entry: HistoryEntry = {
      id: exp.historyId,
      at: new Date(exp.finishedAt ?? Date.now()).toISOString(),
      name: exp.base,
      project: {
        id: p.id,
        title: titleOf(p),
        // Saved projects exported from the list are not the open one: no fingerprint, so no "changed since" for them.
        fingerprint: req.scope === 'projects' ? '' : fingerprint(exp.snapshot.text),
        savedAt: p.updatedAt,
      },
      version: p.settings.export.version,
      config: {
        formats: [...req.formats],
        scope: req.scope,
        ids: [...req.ids],
        choice: req.preset ? req.preset.id : req.selection ? 'custom' : 'all',
        preset: req.preset?.name ?? null,
        selection: req.preset ? null : req.selection,
        androidKind: req.androidKind,
        zip: req.zip,
        sfmWithoutKey: req.sfmWithoutKey,
      },
      files: exp.session.jobs.map((j) => ({
        format: j.format,
        file: j.file,
        status: j.status === 'completed' || j.status === 'failed' || j.status === 'skipped' ? j.status : 'cancelled',
        bytes: j.bytes ?? null,
        checks: keptChecks(j.checks),
        error: j.error ?? null,
        downloaded: single && j.status === 'completed',
      })),
      notes: [...exp.notes],
    };
    saveHistory(withEntry(loadHistory(), entry));
  } catch {
    // The history is a convenience: an export never fails because of it.
  }
}

/** Retry the failed and cancelled jobs (or only `ids`), keeping every finished file. */
export function retryExport(ids?: string[]): void {
  if (!active || active.session.busy) return;
  active.summary = null;
  active.notes = [];
  void runSession(active, ids ?? active.session.jobs.filter((j) => j.status === 'failed' || j.status === 'cancelled').map((j) => j.id));
}

export function cancelExport(): void {
  active?.session.cancel();
}

/** Save a finished file to the downloads. */
export function downloadBlob(blob: Blob, file: string): void {
  if (active && (file === `${active.base} - all exports.zip` || active.session.jobs.some((j) => j.file === file)))
    saveHistory(markDownloaded(loadHistory(), active.historyId, file));
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120_000);
}

/** Every finished file in one zip (stored as they are: they are checked files, and most are packed already). */
export async function allFilesZip(exp: ActiveExport): Promise<{ blob: Blob; name: string }> {
  const outs = exp.session.outputs();
  if (!outs.length) throw new Error('No files were made.');
  const blob = await createZipBlob(outs.map((o) => ({ name: o.job.file, data: o.blob })));
  return { blob, name: `${exp.base} - all exports.zip` };
}

export async function downloadAll(): Promise<string | null> {
  if (!active) return null;
  const { blob, name } = await allFilesZip(active);
  downloadBlob(blob, name);
  return name;
}

/** What the jobs say, for the API: plain data. */
export function jobReport(j: ExportJob) {
  return {
    id: j.id,
    unit: j.unitName,
    format: j.format,
    status: j.status,
    step: j.step,
    file: j.file,
    bytes: j.bytes,
    error: j.error,
    checks: [...j.checks],
    notes: [...j.notes],
    attempts: j.attempts,
    ms: j.ms,
  };
}

/** Wait until the active session has no job waiting or working. */
export async function exportSettled(): Promise<void> {
  while (active && (active.session.busy || active.finishedAt === null || active.session.jobs.some((j) => !isFinished(j.status))))
    await new Promise((r) => setTimeout(r, 50));
}
