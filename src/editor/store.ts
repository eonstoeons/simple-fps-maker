/**
 * The editor's state and every action the UI can take.
 *
 * One store holds the open project, tool choices, view, panels, history and
 * dialogs. React components read it with useEditor(selector); everything
 * else (map canvas, keyboard shortcuts, automation API) calls its methods.
 *
 * Undo/redo: projects are immutable, so the history is simply a list of
 * earlier Project objects (unchanged parts are shared, so this is cheap).
 * A paint stroke is one undo step: beginStroke() / strokeLevel() / endStroke().
 * So is a batch of scripted changes (sfm.batch): beginBatch() / endBatch().
 *
 * Saving: save() writes the project (the old copy becomes a backup). While
 * there are unsaved changes, a recovery copy is written a few seconds after
 * each change; it never replaces the saved project on its own.
 */
import {
  GAME_SOUNDS,
  LOOKS,
  MAX_AUDIO_BYTES,
  MAX_AUDIO_SECONDS,
  frameId,
  pickAnimation,
  type LookId,
  type SoundId,
  type SpriteSheet,
  type TextureAdjust,
} from '../project/media';
import { cutFrame } from './adjust';

import { Sounds } from '../runtime/sound';
import { renderLayer, toBuffer } from '../runtime/tunes';
import { findMadeMusic, hasStoredFile, isMadeMusic, musicAsset } from '../project/music';
import type { MusicLayer, MusicRecipe } from '../music';
import { audioDuration, audioMime } from './media';
import { SKIES, type SkyId } from '../project/skies';
import { useSyncExternalStore } from 'react';
import { DEFAULT_TEXTURES } from '../project/defaults';
import {
  addFloor,
  cannotAddFloor,
  duplicateFloor,
  duplicateMap,
  editFloor as editFloorOf,
  getFloor,
  mapContentBounds,
  maxFloorsFor,
  moveFloor,
  removeFloor,
  renameFloor,
  resizeMap,
  setFloorElevation,
} from '../project/maps';
import { levelsFingerprint, normalizeProject, serializeProject } from '../project/normalize';
import { levelProblems } from './problems';
import { ProjectError } from '../project/normalize';
import { buildPackage, packageFileName, type ImportedPackage } from '../project/package';
import { readAnyProject } from '../export/game';
import { ProjectLoadError, ProjectStore, type ProjectSummary } from '../project/storage';
import { buildTemplateLevel, createProjectFromTemplate, type TemplateId } from '../project/templates';
import type { AssetMeta, Floor, GameSettings, Level, Project, Thing } from '../project/types';
import type { MapModes } from '../project/multiplayer';
import { makePlan, type Campaign, type Episode, type PlayTarget } from '../project/campaign';
import type { AndroidSigningKey } from '../project/exporting';
import type { LevelStory, Story } from '../project/story';
import { dropMissingStoryRefs } from '../project/story';
import { makeBundle, type GameBundle } from '../player/bundle';
import { setProjectTextures } from '../assets/builtin';
import { averageColor, cloneCanvas, decodeImage, encodePng } from './art';
import { textureCache } from './map/textureCache';
import { resetProblems } from './problems';
import type { GameImage } from '../runtime/textures';
import type { Problem } from '../project/validate';
import { makeId } from '../project/ids';
import { encodeLayers, sheetCanvas } from '../studio/browser';
import type { StudioDoc } from '../studio/doc';
import { sheetCheck } from '../studio/sheet';
import type {
  Brush,
  DialogState,
  EditorSettings,
  HistoryEntry,
  Layers,
  LogEntry,
  LogLevel,
  Panels,
  Selection,
  SidebarTab,
  Toast,
  ToolId,
  ToolOptions,
  View,
} from './types';

/** The frame a sprite sheet shows when it stands still: the first of its idle animation (or of its first one). */
const firstFrame = (sheet: SpriteSheet) => pickAnimation(sheet, ['idle'])?.frames[0] ?? 0;

/**
 * A playtest: a copy of the project with its pictures and sounds (the bundle),
 * what is played (the maps in order, an episode or a campaign) and where it
 * starts: on the map Play was pressed on, or at the game's title screen.
 */
export interface PlayState {
  level: Level;
  bundle: GameBundle;
  target: PlayTarget;
  fromTitle: boolean;
}

/** What "pick on the map" gave: a cell (and the exact point), an area, or an object. */
export interface PickResult {
  floorId: string;
  x: number;
  y: number;
  /** The exact point clicked (map units). */
  fx: number;
  fy: number;
  w: number;
  h: number;
  thing: Thing | null;
}

export type PickKind = 'cell' | 'thing' | 'area';

/** Which part of the map fitView shows (see fitView). */
export type FitMode = 'start' | 'drawn' | 'whole';

export interface EditorState {
  ready: boolean;
  screen: 'home' | 'editor';
  projects: ProjectSummary[];
  project: Project | null;
  /** The project as last saved; unsaved changes exist when project !== savedProject. */
  savedProject: Project | null;
  levelId: string | null;
  /** The floor of the current map being edited. */
  floorId: string | null;
  tool: ToolId;
  brush: Brush;
  options: ToolOptions;
  selection: Selection;
  views: Record<string, View>;
  layers: Layers;
  panels: Panels;
  past: HistoryEntry[];
  future: HistoryEntry[];
  saving: boolean;
  autosavedAt: number | null;
  log: LogEntry[];
  toasts: Toast[];
  dialog: DialogState | null;
  settings: EditorSettings;
  /** Bumped to ask the properties panel to draw attention (double-click). */
  focusPropsTick: number;
  /** Cells flashed on the map after clicking a problem. */
  highlight: number[] | null;
  /** A playtest is running on this map (a copy taken when Play was pressed). */
  play: PlayState | null;
  /** The sound being listened to in the editor (an asset id, or `game:<sound>` for a built-in one). */
  previewing: string | null;
  /** The tune being listened to is still being made (a moment). */
  previewBusy: boolean;
  /** When a microphone recording started (ms), or null. */
  recording: number | null;
  /** Id of the switch or button whose doors are being picked on the map (clicks link and unlink doors). */
  linking: string | null;
  /** Picking a place, an area or an object on the map for a story editor (its window waits meanwhile). */
  picking: { kind: PickKind; prompt: string } | null;
  /**
   * The object just placed with the mouse, until its properties have used it
   * (a new sign puts the cursor in its words). Scripts never set it.
   */
  justPlaced: string | null;
  /**
   * Small screen (phone, or a small window): side panels slide over the map
   * instead of taking room from it, and start closed.
   */
  compact: boolean;
}

/** Phones, small tablets and small windows get the compact layout. */
export const COMPACT_QUERY = '(max-width: 820px), (max-height: 500px)';
const HISTORY_LIMIT = 200;
const LS_LAYOUT = 'sfm.layout';
const LS_SETTINGS = 'sfm.settings';
const LS_LAST = 'sfm.lastProject';

const DEFAULT_SETTINGS: EditorSettings = {
  autosave: true,
  autosaveDelay: 3,
  confirmDeletes: true,
  reopenLast: true,
  basics: false,
};

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: layout just isn't remembered */
  }
}

let logSeq = 1;

export type Thumbnailer = (project: Project) => string | undefined;

export class EditorStore {
  private state: EditorState;
  private listeners = new Set<() => void>();
  private db: ProjectStore | null = null;
  private strokeBase: { project: Project; label: string; levelId: string; floorId: string | null } | null = null;
  /**
   * A batch in progress (beginBatch): its label, the project as it was when the batch and
   * each batch inside it began, and the map and floor its first change was made on.
   */
  private batch: { label: string; stack: (Project | null)[]; levelId: string; floorId: string | null; started: boolean } | null = null;
  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  private autosaveDue = 0;
  private highlightTimer: ReturnType<typeof setTimeout> | null = null;
  /** Set by the UI: draws a small picture of a project for the project browser. */
  thumbnailer: Thumbnailer | null = null;
  private storageKeptAsked = false;
  /** Set by the UI: the map canvas size, used to fit the view. */
  canvasSize = { w: 900, h: 600 };

  /** Decoded pictures of the project's own art, by stored file key. */
  readonly art = new Map<string, HTMLCanvasElement>();
  /** The project's sound files, by file key. */
  readonly soundFiles = new Map<string, Uint8Array>();
  private previewAudio: { stop: () => void } | null = null;
  private previewCtx: AudioContext | null = null;
  private recorder: MediaRecorder | null = null;
  /** Cut-out frames of sprite sheets, by file key, frame size and number. */
  private readonly frames = new Map<string, HTMLCanvasElement>();

  constructor() {
    // Decide the small-screen layout before the first draw, so the map is
    // fitted to the space it really gets.
    const compact = typeof matchMedia === 'function' && matchMedia(COMPACT_QUERY).matches;
    const layout = readLocal<{ layers: Layers; panels: Panels }>(LS_LAYOUT, {
      layers: { grid: true, heights: false, ceilings: false, problems: true, below: true },
      panels: { left: true, right: true, bottom: true, sidebarTab: 'walls', bottomTab: 'problems' },
    });
    this.state = {
      ready: false,
      screen: 'home',
      projects: [],
      project: null,
      savedProject: null,
      levelId: null,
      floorId: null,
      tool: 'room',
      brush: { ...DEFAULT_TEXTURES, size: 1, thing: 'weapon_pistol' },
      options: {
        roomPreset: '',
        roomFloorHeight: 0,
        roomCeilingHeight: 8,
        corridorWidth: 1,
        corridorBend: 'horizontal-first',
        stairsWidth: 1,
        stairsStep: 1,
        stairsDirection: 'up',
        fillLayer: 'floor',
        doorKey: 'none',
        windowSize: 'small',
      },
      selection: { cells: [], things: [] },
      views: {},
      layers: layout.layers,
      panels: compact ? { ...layout.panels, left: false, right: false, bottom: false } : layout.panels,
      past: [],
      future: [],
      saving: false,
      autosavedAt: null,
      log: [],
      toasts: [],
      dialog: null,
      settings: readLocal(LS_SETTINGS, DEFAULT_SETTINGS),
      focusPropsTick: 0,
      highlight: null,
      linking: null,
      picking: null,
      justPlaced: null,
      play: null,
      previewing: null,
      previewBusy: false,
      recording: null,
      compact,
    };
  }

  // ------------------------------------------------------------ store plumbing

  getState = (): EditorState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(patch: Partial<EditorState>): void {
    const prev = this.state;
    this.state = { ...prev, ...patch };
    if (patch.project !== undefined && patch.project !== prev.project) {
      if (patch.project?.assets !== prev.project?.assets || patch.project?.id !== prev.project?.id) this.syncArt();
      this.onProjectChanged(prev);
    }
    // Panel choices made on a small screen are not kept for the big layout.
    if ((patch.layers || patch.panels) && !this.state.compact) writeLocal(LS_LAYOUT, { layers: this.state.layers, panels: this.state.panels });
    for (const fn of this.listeners) fn();
  }

  get dirty(): boolean {
    return !!this.state.project && this.state.project !== this.state.savedProject;
  }

  /** The current map. */
  get level(): Level | null {
    const { project, levelId } = this.state;
    return project?.levels.find((l) => l.id === levelId) ?? null;
  }

  /** The floor of the current map being edited. */
  get floor(): Floor | null {
    const level = this.level;
    if (!level) return null;
    return level.floors.find((f) => f.id === this.state.floorId) ?? level.floors[0];
  }

  // ------------------------------------------------------------ messages

  log(level: LogLevel, message: string, toast = false, area?: LogEntry['area']): void {
    this.addLog(level, message, toast, area);
  }

  /**
   * Tell the owner what a script did: in the Activity list (with a Show button for `area`)
   * and on screen. Unlike log(), scripts' quiet mode does not hide it.
   */
  announce(level: LogLevel, message: string, area?: LogEntry['area']): void {
    this.addLog(level, message, true, area);
  }

  private addLog(level: LogLevel, message: string, toast: boolean, area?: LogEntry['area']): void {
    const entry: LogEntry = { id: logSeq++, time: Date.now(), level, message, ...(area ? { area } : {}) };
    const log = [...this.state.log, entry].slice(-200);
    if (!toast) {
      this.set({ log });
      return;
    }
    const t: Toast = { id: entry.id, level, message };
    // The same message again replaces the one showing, rather than stacking up.
    this.set({ log, toasts: [...this.state.toasts.filter((x) => x.message !== message), t].slice(-3) });
    setTimeout(() => this.set({ toasts: this.state.toasts.filter((x) => x.id !== t.id) }), level === 'error' ? 7000 : 3200);
  }

  openDialog(dialog: DialogState): void {
    this.set({ dialog });
  }

  closeDialog(): void {
    this.set({ dialog: null });
  }

  /** Run `then` once unsaved changes are saved or knowingly discarded. */
  guardUnsaved(then: () => void, action = 'continue'): void {
    if (!this.dirty) {
      then();
      return;
    }
    const name = this.state.project!.name;
    this.openDialog({
      kind: 'confirm',
      title: 'Save changes?',
      message: `"${name}" has unsaved changes. Save them before you ${action}?`,
      confirmLabel: 'Save',
      onConfirm: async () => {
        this.closeDialog();
        if (await this.save()) then();
      },
      altLabel: "Don't Save",
      onAlt: async () => {
        this.closeDialog();
        if (this.state.project) await this.db?.clearAutosave(this.state.project.id).catch(() => {});
        this.set({ savedProject: this.state.project });
        then();
      },
    });
  }

  // ------------------------------------------------------------ startup and projects

  async init(dbName?: string): Promise<void> {
    try {
      this.db = await ProjectStore.open(dbName);
      await this.refreshProjects();
    } catch (e) {
      this.log('error', `Browser storage is not available, so projects cannot be saved: ${(e as Error).message}`, true);
    }
    this.set({ ready: true });
    const last = localStorage.getItem(LS_LAST);
    if (this.db && last && this.state.settings.reopenLast && this.state.projects.some((p) => p.id === last)) {
      await this.openProject(last);
    }
  }

  async refreshProjects(): Promise<void> {
    if (!this.db) return;
    this.set({ projects: await this.db.list() });
  }

  private requireDb(): ProjectStore {
    if (!this.db) throw new Error('Browser storage is not available.');
    return this.db;
  }

  /** Make a project from a template, save it right away and open it. */
  async createProject(name: string, template: TemplateId): Promise<void> {
    const project = createProjectFromTemplate(name.trim() || 'Untitled Project', template);
    await this.requireDb().save(project, this.thumbnailer?.(project));
    this.log('success', `Created project "${project.name}".`, true);
    await this.refreshProjects();
    this.loadIntoEditor(project);
  }

  private loadIntoEditor(project: Project): void {
    const levelId = project.levels.some((l) => l.id === project.settings.startLevelId) ? project.settings.startLevelId : project.levels[0].id;
    this.cancelAutosave();
    this.set({
      screen: 'editor',
      project,
      savedProject: project,
      levelId,
      floorId: defaultFloorId(project.levels.find((l) => l.id === levelId)!),
      past: [],
      future: [],
      selection: { cells: [], things: [] },
      views: {},
      autosavedAt: null,
      dialog: null,
    });
    localStorage.setItem(LS_LAST, project.id);
    void this.loadArt(project);
    // The map view is fitted by MapCanvas once it knows its real size.
  }

  // ------------------------------------------------------------ the project's own pictures

  /** Read and decode the project's pixel art (and fetch its sounds) from browser storage. */
  private async loadArt(project: Project): Promise<void> {
    const isPicture = (a: AssetMeta) => a.kind === 'texture' || a.kind === 'sprite';
    // (Tunes made in the app have no file: their recipe is all there is.)
    const wanted = project.assets.filter((a) => (isPicture(a) ? !this.art.has(a.file ?? a.id) : hasStoredFile(a) && !this.soundFiles.has(a.file ?? a.id)));
    if (!wanted.length || !this.db) return;
    let files: Map<string, Uint8Array>;
    try {
      files = await this.db.getFiles(project.id);
    } catch {
      return;
    }
    for (const a of wanted) {
      const key = a.file ?? a.id;
      const bytes = files.get(key);
      if (!bytes) continue;
      if (!isPicture(a)) {
        this.soundFiles.set(key, bytes);
        continue;
      }
      const img = await decodeImage(bytes, a.mime);
      if (img) this.art.set(key, img);
    }
    if (this.state.project?.id === project.id) this.syncArt();
  }

  /** Point the map's texture cache and the map checks at the current versions of the project's pictures. */
  private syncArt(): void {
    const p = this.state.project;
    const cache = textureCache();
    const ids = new Set<string>();
    const missing: AssetMeta[] = [];
    for (const a of p?.assets ?? []) {
      if (a.kind !== 'texture' && a.kind !== 'sprite') continue;
      ids.add(a.id);
      const full = this.art.get(a.file ?? a.id) ?? null;
      if (!full) missing.push(a);
      // A sprite sheet shows its first frame on the map and in lists.
      const img = full && a.sheet ? this.sheetFrame(a, full, firstFrame(a.sheet)) : full;
      cache.setCustom(a.id, img, img ? averageColor(img) : '#808080');
    }
    cache.retainCustom(ids);
    if (setProjectTextures((p?.assets ?? []).filter((a) => a.kind === 'texture').map((a) => a.id))) resetProblems();
    const soundsMissing = (p?.assets ?? []).some((a) => (a.kind === 'sound' || a.kind === 'music') && hasStoredFile(a) && !this.soundFiles.has(a.file ?? a.id));
    if (p && (missing.length || soundsMissing)) void this.loadArt(p);
  }

  /** One frame of a sprite sheet (cut once, then kept). */
  private sheetFrame(a: AssetMeta, img: HTMLCanvasElement, n: number): HTMLCanvasElement {
    const key = `${a.file ?? a.id}|${a.sheet!.frameW}x${a.sheet!.frameH}|${n}`;
    let c = this.frames.get(key);
    if (!c) {
      c = cutFrame(img, a.sheet!, n);
      this.frames.set(key, c);
    }
    return c;
  }

  /** One frame of one of the project's sprite sheets, for the editor's previews. */
  frameImage(id: string, n: number): HTMLCanvasElement | null {
    const a = this.state.project?.assets.find((x) => x.id === id);
    const img = a ? this.art.get(a.file ?? a.id) : null;
    return a?.sheet && img ? this.sheetFrame(a, img, n) : null;
  }

  /**
   * Save a sprite sheet: the picture (stored as a PNG) with its frame size and
   * animations. Editing an existing sheet without a new picture only changes
   * its frames and animations. One undoable step. Returns the asset id.
   */
  async saveSheet(o: { id?: string; name: string; canvas?: HTMLCanvasElement; sheet: SpriteSheet }): Promise<string | null> {
    const p = this.state.project;
    if (!p) return null;
    const old = o.id ? p.assets.find((a) => a.id === o.id) : undefined;
    if (!o.canvas && old) {
      const meta: AssetMeta = { ...old, name: o.name.trim() || old.name, sheet: o.sheet };
      this.edit(`Edit "${meta.name}"`, (proj) => ({ ...proj, assets: proj.assets.map((a) => (a.id === old.id ? meta : a)) }));
      this.log('success', `Saved sprite sheet "${meta.name}".`, true);
      return old.id;
    }
    if (!o.canvas) return null;
    return this.saveArt({ id: o.id, name: o.name || 'My sprite sheet', kind: 'sprite', canvas: o.canvas, extra: { sheet: o.sheet, pixelArt: false } });
  }

  /**
   * Save a picture from the Animation studio as one of the project's sprites: its sprite sheet
   * (every frame, flattened) with its animations, and its layers so it opens again with them.
   * `id`: a new version of that sprite. Returns the asset id.
   */
  async saveStudio(o: { id?: string | null; doc: StudioDoc }): Promise<string | null> {
    const problems = sheetCheck(o.doc);
    if (problems.length) {
      this.log('error', problems.join(' '), true);
      return null;
    }
    const { canvas, sheet } = sheetCanvas(o.doc);
    const id = await this.saveArt({
      id: o.id ?? undefined,
      name: o.doc.name || 'My animation',
      kind: 'sprite',
      canvas,
      extra: { sheet, studio: encodeLayers(o.doc), pixelArt: true },
    });
    return id;
  }

  /** Save an adjusted texture (a new one, or a change to one made before). */
  async saveAdjusted(o: {
    id?: string;
    name: string;
    canvas: HTMLCanvasElement;
    adjust: TextureAdjust;
    scale: number;
    category: 'wall' | 'floor' | 'ceiling';
  }): Promise<string | null> {
    return this.saveArt({
      id: o.id,
      name: o.name,
      kind: 'texture',
      category: o.category,
      canvas: o.canvas,
      extra: { adjust: o.adjust, scale: o.scale === 1 ? undefined : o.scale, pixelArt: false },
    });
  }

  /** How many cells one repeat of one of the project's textures covers. */
  setTextureScale(id: string, scale: number): void {
    const a = this.state.project?.assets.find((x) => x.id === id && x.kind === 'texture');
    if (!a || (a.scale ?? 1) === scale) return;
    this.edit(`Scale "${a.name}"`, (p) => ({
      ...p,
      assets: p.assets.map((x) => {
        if (x.id !== id) return x;
        const { scale: _old, ...rest } = x;
        void _old;
        return scale === 1 ? rest : { ...rest, scale };
      }),
    }));
  }

  /** Other saved projects that have pictures or sounds to copy. */
  async otherProjectAssets(): Promise<{ id: string; name: string; assets: AssetMeta[] }[]> {
    const db = this.requireDb();
    const here = this.state.project?.id;
    const out: { id: string; name: string; assets: AssetMeta[] }[] = [];
    for (const s of await db.list()) {
      if (s.id === here) continue;
      try {
        const { project } = await db.load(s.id);
        if (project.assets.length) out.push({ id: s.id, name: project.name, assets: project.assets });
      } catch {
        /* a damaged project is skipped here */
      }
    }
    return out;
  }

  /** Copy pictures and sounds from another saved project into this one (one undoable step). Returns how many were copied. */
  async copyAssetsFrom(projectId: string, ids: string[]): Promise<number> {
    const p = this.state.project;
    if (!p || !ids.length) return 0;
    const db = this.requireDb();
    const { project: other } = await db.load(projectId);
    const files = await db.getFiles(projectId);
    const taken = new Set(p.assets.map((a) => a.id));
    const copies: AssetMeta[] = [];
    const bytes = new Map<string, Uint8Array>();
    for (const a of other.assets) {
      if (!ids.includes(a.id)) continue;
      if (isMadeMusic(a)) {
        // A tune made in the app: its recipe is all there is.
        const id = taken.has(a.id) ? makeId('mus') : a.id;
        taken.add(id);
        copies.push({ ...a, id });
        continue;
      }
      const data = files.get(a.file ?? a.id);
      if (!data) continue;
      const id = taken.has(a.id) ? makeId(a.id.split('_')[0] || 'asset') : a.id;
      taken.add(id);
      const file = `${id}.${Date.now().toString(36)}`;
      bytes.set(file, data);
      copies.push({ ...a, id, file });
    }
    if (!copies.length) return 0;
    await db.putFiles(p.id, bytes);
    for (const c of copies) {
      if (isMadeMusic(c)) continue;
      const data = bytes.get(c.file!)!;
      if (c.kind === 'sound' || c.kind === 'music') this.soundFiles.set(c.file!, data);
      else {
        const img = await decodeImage(data, c.mime);
        if (img) this.art.set(c.file!, img);
      }
    }
    this.edit(`Copy ${copies.length} from "${other.name}"`, (proj) => ({ ...proj, assets: [...proj.assets, ...copies] }));
    this.log(
      'success',
      `Copied ${copies.length} picture${copies.length === 1 ? '' : 's'} and sound${copies.length === 1 ? '' : 's'} from "${other.name}".`,
      true,
    );
    return copies.length;
  }

  // ------------------------------------------------------------ bringing in parts of another project

  /** Read another project (a backup or an exported game) and offer its maps, episodes and story to copy in. */
  async importPartsFile(file: Blob, fileName: string): Promise<void> {
    try {
      const source = await readAnyProject(new Uint8Array(await file.arrayBuffer()));
      this.openDialog({ kind: 'import-parts', source, fileName });
    } catch (e) {
      const msg = e instanceof ProjectError ? e.message : `Could not read "${fileName}".`;
      this.openDialog({ kind: 'notice', title: 'Could not read that file', message: msg });
    }
  }

  /**
   * Copy maps, episodes, story sequences and documents from another project
   * into this one (one undoable step). What they use comes too: an episode
   * brings its maps, a map the sequences, documents, pictures and sounds it
   * refers to. Anything whose id is already used here gets a new one.
   */
  async importParts(source: ImportedPackage, pick: { levels: string[]; episodes: string[]; sequences: string[]; documents: string[] }): Promise<number> {
    const p = this.state.project;
    if (!p) return 0;
    const src = source.project;
    const episodes = src.episodes.filter((e) => pick.episodes.includes(e.id));
    const levelIds = new Set([...pick.levels, ...episodes.flatMap((e) => e.levels)]);
    const levels = src.levels.filter((l) => levelIds.has(l.id));
    const uses = (text: string, id: string) => text.includes(`"${id}"`);
    const used = JSON.stringify([levels, episodes]);
    const sequences = src.story.sequences.filter((q) => pick.sequences.includes(q.id) || uses(used, q.id));
    const documents = src.story.documents.filter((d) => pick.documents.includes(d.id) || uses(used, d.id));
    const all = JSON.stringify([levels, episodes, sequences, documents]);
    const assets = src.assets.filter((a) => uses(all, a.id));
    if (!levels.length && !episodes.length && !sequences.length && !documents.length) return 0;
    // New ids for anything that would clash.
    const taken = new Set<string>([
      ...p.levels.map((l) => l.id),
      ...p.episodes.map((e) => e.id),
      ...p.story.sequences.map((q) => q.id),
      ...p.story.documents.map((d) => d.id),
      ...p.assets.map((a) => a.id),
    ]);
    const remap = new Map<string, string>();
    for (const x of [...levels, ...episodes, ...sequences, ...documents, ...assets]) if (taken.has(x.id)) remap.set(x.id, makeId(x.id.split('_')[0] || 'id'));
    const fix = <T>(v: T): T => {
      if (!remap.size) return structuredClone(v);
      const text = JSON.stringify(v).replace(/"([A-Za-z0-9_-]+)"/g, (m, id: string) => (remap.has(id) ? `"${remap.get(id)}"` : m));
      return JSON.parse(text) as T;
    };
    const names = new Set(p.levels.map((l) => l.name));
    const unique = (n: string, set: Set<string>) => {
      let out = n;
      for (let i = 2; set.has(out); i++) out = `${n} (${i})`;
      set.add(out);
      return out;
    };
    const newLevels = levels.map((l) => ({ ...fix(l), name: unique(l.name, names) }));
    const epNames = new Set(p.episodes.map((e) => e.name));
    const newEpisodes = episodes.map((e) => ({ ...fix(e), name: unique(e.name, epNames) }));
    const newSeqs = sequences.map(fix);
    const newDocs = documents.map(fix);
    // Files for the pictures and sounds.
    const db = this.requireDb();
    const bytes = new Map<string, Uint8Array>();
    const newAssets = assets.flatMap((a): AssetMeta[] => {
      if (isMadeMusic(a)) return [{ ...a, id: remap.get(a.id) ?? a.id }];
      const data = source.files.get(a.file ?? a.id);
      if (!data) return [];
      const id = remap.get(a.id) ?? a.id;
      const file = `${id}.${Date.now().toString(36)}`;
      bytes.set(file, data);
      return [{ ...a, id, file }];
    });
    if (bytes.size) await db.putFiles(p.id, bytes);
    for (const a of newAssets) {
      if (!a.file) continue; // a tune made in the app
      const data = bytes.get(a.file)!;
      if (a.kind === 'sound' || a.kind === 'music') this.soundFiles.set(a.file, data);
      else {
        const img = await decodeImage(data, a.mime);
        if (img) this.art.set(a.file, img);
      }
    }
    const count = newLevels.length + newEpisodes.length + newSeqs.length + newDocs.length;
    this.edit(`Bring in ${count} part${count === 1 ? '' : 's'} from "${src.name}"`, (proj) => {
      const merged = {
        ...proj,
        levels: [...proj.levels, ...newLevels],
        episodes: [...proj.episodes, ...newEpisodes],
        story: { ...proj.story, sequences: [...proj.story.sequences, ...newSeqs], documents: [...proj.story.documents, ...newDocs] },
        assets: [...proj.assets, ...newAssets],
      };
      // Run it through the same checks as any loaded project, so nothing broken gets in.
      return normalizeProject(JSON.parse(serializeProject(merged))).project;
    });
    this.log('success', `Brought in ${count} part${count === 1 ? '' : 's'} from "${src.name}".`, true);
    return count;
  }

  // ------------------------------------------------------------ the project's own sounds

  /** The bytes of one of the project's sounds (null until loaded). */
  soundData(id: string): Uint8Array | null {
    const a = this.state.project?.assets.find((x) => x.id === id);
    return a ? (this.soundFiles.get(a.file ?? a.id) ?? null) : null;
  }

  /**
   * Import a sound file (WAV, MP3, OGG…) or a microphone recording. It is
   * checked first; a file that cannot be used is refused with the reason.
   * Returns the new asset id.
   */
  async importSound(file: Blob, fileName: string, name?: string): Promise<string | null> {
    const p = this.state.project;
    if (!p) return null;
    const refuse = (message: string) => {
      this.openDialog({ kind: 'notice', title: 'This sound cannot be used', message });
      this.log('error', message);
      return null;
    };
    const mime = audioMime(file, fileName);
    if (!mime) return refuse(`"${fileName}" is not a sound file. Use WAV, MP3 or OGG.`);
    if (file.size > MAX_AUDIO_BYTES)
      return refuse(`"${fileName}" is ${(file.size / 1048576).toFixed(1)} MB. Sounds can be up to ${MAX_AUDIO_BYTES / 1048576} MB.`);
    if (file.size === 0) return refuse(`"${fileName}" is empty.`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const duration = await audioDuration(bytes);
    if (duration === null) return refuse(`"${fileName}" could not be read as sound. It may be damaged, or in a format this browser cannot play.`);
    if (duration > MAX_AUDIO_SECONDS)
      return refuse(`"${fileName}" is ${Math.round(duration / 60)} minutes long. Sounds can be up to ${MAX_AUDIO_SECONDS / 60} minutes.`);
    const db = this.requireDb();
    const id = makeId('snd');
    const key = `${id}.${Date.now().toString(36)}`;
    await db.putFiles(p.id, new Map([[key, bytes]]));
    this.soundFiles.set(key, bytes);
    const meta: AssetMeta = {
      id,
      name: (name ?? fileName.replace(/\.[^.]+$/, '')).trim().slice(0, 40) || 'My sound',
      kind: 'sound',
      mime,
      size: bytes.length,
      duration: Math.round(duration * 100) / 100,
      file: key,
    };
    this.edit(`Add sound "${meta.name}"`, (proj) => ({ ...proj, assets: [...proj.assets, meta] }));
    this.log('success', `Added sound "${meta.name}".`, true);
    return id;
  }

  /** Listen to one of the project's sounds in the editor; the same id again (or null) stops it. */
  previewSound(id: string | null): void {
    const again = id !== null && this.state.previewing === id;
    this.previewAudio?.stop();
    this.previewAudio = null;
    if (!id || again) {
      this.set({ previewing: null, previewBusy: false });
      return;
    }
    const a = this.state.project?.assets.find((x) => x.id === id);
    if (isMadeMusic(a)) {
      this.previewTune(id, a.recipe);
      return;
    }
    const bytes = this.soundData(id);
    if (!a || !bytes) return;
    const url = URL.createObjectURL(new Blob([bytes.slice()], { type: a.mime }));
    const el = new Audio(url);
    const done = () => {
      URL.revokeObjectURL(url);
      if (this.state.previewing === id) this.set({ previewing: null });
    };
    el.onended = done;
    el.onerror = done;
    this.previewAudio = {
      stop: () => {
        el.pause();
        done();
      },
    };
    this.set({ previewing: id });
    void el.play().catch(done);
  }

  /**
   * Listen to a tune made in the app (`key` names it for the Listen buttons: an asset id or
   * any other name). It is made first, which takes a moment (previewBusy). Again: stop.
   * `layer`: the calm, tension or fight layer, or 'full' (as its intensity says).
   */
  previewTune(key: string, recipe: MusicRecipe, layer: MusicLayer = 'full'): void {
    const again = this.state.previewing === key;
    this.previewAudio?.stop();
    this.previewAudio = null;
    if (again) {
      this.set({ previewing: null, previewBusy: false });
      return;
    }
    let src: AudioBufferSourceNode | null = null;
    let stopped = false;
    // Only this preview's own ending clears it (a stopped one ends a moment later, maybe after a new one started).
    const done = () => {
      if (this.previewAudio !== handle) return;
      this.previewAudio = null;
      if (this.state.previewing === key) this.set({ previewing: null, previewBusy: false });
    };
    const handle = {
      stop: () => {
        stopped = true;
        try {
          src?.stop();
        } catch {
          /* not started */
        }
        done();
      },
    };
    this.previewAudio = handle;
    this.set({ previewing: key, previewBusy: true });
    void renderLayer(recipe, layer)
      .then((t) => {
        if (stopped || this.state.previewing !== key) return;
        this.previewCtx ??= new AudioContext();
        const ctx = this.previewCtx;
        if (ctx.state === 'suspended') void ctx.resume();
        src = ctx.createBufferSource();
        src.buffer = toBuffer(ctx, t);
        const gain = ctx.createGain();
        gain.gain.value = 0.8;
        src.connect(gain).connect(ctx.destination);
        src.onended = done;
        src.start();
        this.set({ previewBusy: false });
      })
      .catch(() => {
        this.log('error', 'That tune could not be made.', true);
        done();
      });
  }

  /** Add a tune made in the app to the project's music (one undo step); the same tune twice gives the one there. Returns its id. */
  addMadeMusic(recipe: MusicRecipe, name?: string): string | null {
    const project = this.state.project;
    if (!project) return null;
    const had = findMadeMusic(project, recipe);
    if (had) return had.id;
    const asset = musicAsset(recipe, name);
    return this.edit(`Add music: ${asset.name}`, (p) => ({ ...p, assets: [...p.assets, asset] })) ? asset.id : null;
  }

  /** The title screen's music (a sound or music id, or none), when no campaign sets its own. */
  setTitleMusic(id: string | null): boolean {
    const name = id ? this.state.project?.assets.find((a) => a.id === id && (a.kind === 'music' || a.kind === 'sound'))?.name : null;
    if (id && !name) return false;
    this.updateGameSettings(name ? `Title music: ${name}` : 'No title music', (s) => {
      if ((s.titleMusic ?? null) === id) return s;
      const next = { ...s };
      if (id) next.titleMusic = id;
      else delete next.titleMusic;
      return next;
    });
    return true;
  }

  /** Listen to one of the game's own (made in code) sounds. */
  previewGameSound(id: SoundId): void {
    this.previewAudio?.stop();
    this.previewAudio = null;
    try {
      this.previewCtx ??= new AudioContext();
      if (this.previewCtx.state === 'suspended') void this.previewCtx.resume();
      new Sounds(this.previewCtx).play(id);
      this.set({ previewing: `game:${id}` });
      setTimeout(() => this.state.previewing === `game:${id}` && this.set({ previewing: null }), 900);
    } catch {
      /* no sound in this browser */
    }
  }

  /** Record from the microphone (a voice line, say). stopRecording() adds it to the project's sounds. */
  async startRecording(): Promise<boolean> {
    if (this.recorder || !this.state.project) return false;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      this.openDialog({
        kind: 'notice',
        title: 'No microphone',
        message: 'The browser did not let Simple FPS Maker use a microphone. Check that one is connected, and allow it when the browser asks.',
      });
      return false;
    }
    const rec = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      this.recorder = null;
      this.set({ recording: null });
      const type = rec.mimeType || 'audio/webm';
      const n = (this.state.project?.assets.filter((a) => a.name.startsWith('Recording')).length ?? 0) + 1;
      void this.importSound(new Blob(chunks, { type }), `recording.${type.includes('ogg') ? 'ogg' : 'webm'}`, `Recording ${n}`);
    };
    this.recorder = rec;
    rec.start();
    this.set({ recording: Date.now() });
    return true;
  }

  stopRecording(): void {
    if (this.recorder?.state === 'recording') this.recorder.stop();
  }

  /** The current map's music (a sound asset id), or none. */
  setMusic(id: string | null): boolean {
    const name = id ? this.state.project?.assets.find((a) => a.id === id)?.name : null;
    if (id && !name) return false;
    return this.editLevel(name ? `Music: ${name}` : 'No music', (l) =>
      l.environment.music === id ? l : { ...l, environment: { ...l.environment, music: id } },
    );
  }

  /** Use one of the project's sounds in place of a game sound (null: back to the game's own). */
  setGameSound(sound: SoundId, id: string | null): void {
    const info = GAME_SOUNDS.find((s) => s.id === sound);
    this.updateGameSettings(id ? `Own sound for "${info?.name ?? sound}"` : `Game sound for "${info?.name ?? sound}"`, (s) => {
      if ((s.sounds[sound] ?? null) === id) return s;
      const sounds = { ...s.sounds };
      if (id) sounds[sound] = id;
      else delete sounds[sound];
      return { ...s, sounds };
    });
  }

  /** Use one of the project's sprites (or sprite sheets) for an enemy, a weapon or an object (null: the built-in look). */
  setLook(look: LookId, id: string | null): void {
    const info = LOOKS.find((l) => l.id === look);
    this.updateGameSettings(id ? `Own look for "${info?.name ?? look}"` : `Built-in look for "${info?.name ?? look}"`, (s) => {
      if ((s.looks[look] ?? null) === id) return s;
      const looks = { ...s.looks };
      if (id) looks[look] = id;
      else delete looks[look];
      return { ...s, looks };
    });
  }

  /** The current picture of one of the project's own assets. */
  artImage(id: string): HTMLCanvasElement | null {
    const a = this.state.project?.assets.find((x) => x.id === id);
    return a ? (this.art.get(a.file ?? a.id) ?? null) : null;
  }

  /**
   * Save a picture from the pixel art maker: a new texture or sprite, or a new
   * version of one (`id`). The file is stored at once; the project change is
   * one undoable step. Returns the asset id.
   */
  async saveArt(o: {
    id?: string;
    name: string;
    kind: 'texture' | 'sprite';
    category?: 'wall' | 'floor' | 'ceiling';
    canvas: HTMLCanvasElement;
    /** Sprite sheet, adjustments, scale; absent fields are dropped, except a texture keeps its scale. */
    extra?: Pick<AssetMeta, 'sheet' | 'adjust' | 'scale' | 'pixelArt' | 'studio'>;
  }): Promise<string | null> {
    const p = this.state.project;
    if (!p) return null;
    const db = this.requireDb();
    const id = o.id ?? makeId(o.kind === 'texture' ? 'tex' : 'spr');
    const bytes = await encodePng(o.canvas);
    const file = `${id}.${Date.now().toString(36)}`;
    await db.putFiles(p.id, new Map([[file, bytes]]));
    this.art.set(file, cloneCanvas(o.canvas));
    const meta: AssetMeta = {
      id,
      name: o.name.trim() || (o.kind === 'texture' ? 'My texture' : 'My sprite'),
      kind: o.kind,
      mime: 'image/png',
      size: bytes.length,
      width: o.canvas.width,
      height: o.canvas.height,
      file,
      pixelArt: true,
    };
    const old = p.assets.find((a) => a.id === id);
    if (o.kind === 'texture') meta.category = o.category ?? 'wall';
    if (o.kind === 'texture' && old?.scale) meta.scale = old.scale;
    if (o.extra) {
      for (const [k, v] of Object.entries(o.extra) as [keyof AssetMeta, never][]) {
        if (v === undefined || v === false) delete meta[k];
        else meta[k] = v;
      }
    }
    const exists = !!old;
    this.edit(exists ? `Edit "${meta.name}"` : `Add "${meta.name}"`, (proj) => ({
      ...proj,
      assets: exists ? proj.assets.map((a) => (a.id === id ? meta : a)) : [...proj.assets, meta],
    }));
    this.log('success', `${exists ? 'Saved' : 'Added'} ${o.kind} "${meta.name}".`, true);
    return id;
  }

  /**
   * How many places use one of the project's assets: cells painted with a texture,
   * decorations, map music, sounds and looks chosen in Game settings.
   */
  artUsage(id: string): number {
    const p = this.state.project;
    if (!p) return 0;
    let n = 0;
    for (const l of p.levels) {
      if (l.environment.music === id) n++;
      for (const f of l.floors) {
        for (const c of f.cells) if (c.wall === id || c.floor === id || c.ceiling === id || c.door?.texture === id) n++;
        for (const t of f.things) if (t.props.art === id) n++;
      }
    }
    for (const v of Object.values(p.settings.sounds)) if (v === id) n++;
    for (const v of Object.values(p.settings.looks)) if (v === id) n++;
    if (p.settings.titleMusic === id) n++;
    return n;
  }

  /** Remove one of the project's pictures (undoable). Places that used it show the "missing" pattern until repainted. */
  deleteArt(id: string): void {
    const a = this.state.project?.assets.find((x) => x.id === id);
    if (!a) return;
    const run = () => this.edit(`Delete "${a.name}"`, (p) => ({ ...p, assets: p.assets.filter((x) => x.id !== id) }));
    const used = this.artUsage(id);
    if (!used && !this.state.settings.confirmDeletes) return void run();
    this.openDialog({
      kind: 'confirm',
      title: `Delete "${a.name}"?`,
      message: used
        ? `It is used in ${used} place${used === 1 ? '' : 's'} on your maps. Those will show a magenta "missing" pattern until you paint or pick something else. Undo (Ctrl+Z) brings it back.`
        : 'Undo (Ctrl+Z) brings it back.',
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: run,
    });
  }

  /** Rename one of the project's pictures. */
  renameArt(id: string, name: string): void {
    const clean = name.trim();
    if (!clean) return;
    this.edit('Rename picture', (p) => ({ ...p, assets: p.assets.map((a) => (a.id === id ? { ...a, name: clean } : a)) }));
  }

  /** Open a saved project, offering to recover unsaved changes if any were left behind. */
  async openProject(id: string): Promise<void> {
    const db = this.requireDb();
    let loaded;
    try {
      loaded = await db.load(id);
    } catch (e) {
      const err = e as ProjectLoadError;
      this.openDialog({
        kind: 'load-error',
        projectId: id,
        message: err.message,
        hasBackup: err instanceof ProjectLoadError && err.hasBackup,
      });
      return;
    }
    this.loadIntoEditor(loaded.project);
    this.log('info', `Opened "${loaded.project.name}".`);
    if (loaded.repairs.length) {
      this.log('warning', `"${loaded.project.name}" needed repairs when it was opened.`);
      this.openDialog({
        kind: 'notice',
        title: 'Project repaired',
        message: 'Some parts of this project were damaged. They were fixed like this:',
        items: loaded.repairs,
      });
      return;
    }
    const auto = await db.getAutosave(id);
    if (auto && levelsFingerprint(auto.project.levels) !== levelsFingerprint(loaded.project.levels)) {
      this.openDialog({ kind: 'recover', projectName: loaded.project.name, savedAt: auto.savedAt, recovered: auto.project });
    } else if (auto) {
      await db.clearAutosave(id);
    }
  }

  /** Accept the recovery copy: it becomes the open project, with unsaved changes. */
  acceptRecovery(recovered: Project): void {
    const current = this.state.project;
    if (!current) return;
    const level = recovered.levels.find((l) => l.id === this.state.levelId) ?? recovered.levels[0];
    const floorId = getFloor(level, this.state.floorId ?? '') ? this.state.floorId : defaultFloorId(level);
    this.set({
      project: recovered,
      past: [{ project: current, levelId: this.state.levelId!, floorId: this.state.floorId, label: 'Recover unsaved changes' }],
      future: [],
      dialog: null,
      levelId: level.id,
      floorId,
      selection: { cells: [], things: [] },
    });
    this.log('success', 'Recovered your unsaved changes. Save to keep them.', true);
  }

  async discardRecovery(): Promise<void> {
    if (this.state.project) await this.db?.clearAutosave(this.state.project.id);
    this.closeDialog();
    this.log('info', 'Discarded the recovery copy.');
  }

  async openBackup(id: string): Promise<void> {
    try {
      const { project, savedAt } = await this.requireDb().loadBackup(id);
      this.loadIntoEditor(project);
      this.set({ savedProject: null }); // marks it unsaved so the user decides to keep it
      this.log('warning', `Opened the backup from ${new Date(savedAt).toLocaleString()}. Save to make it the current copy.`, true);
    } catch (e) {
      this.log('error', (e as Error).message, true);
    }
  }

  closeProject(): void {
    this.guardUnsaved(() => {
      this.cancelAutosave();
      localStorage.removeItem(LS_LAST);
      this.set({ screen: 'home', project: null, savedProject: null, levelId: null, floorId: null, past: [], future: [] });
      void this.refreshProjects();
    }, 'close it');
  }

  async save(): Promise<boolean> {
    const { project } = this.state;
    if (!project || this.state.saving) return false;
    this.set({ saving: true });
    const saved: Project = { ...project, updatedAt: Date.now() };
    try {
      await this.requireDb().save(saved, this.thumbnailer?.(saved));
      this.cancelAutosave();
      // Swap in the saved object everywhere so undo history stays consistent.
      this.set({ project: saved, savedProject: saved, saving: false, autosavedAt: null });
      this.log('success', `Saved "${saved.name}".`, true);
      void this.refreshProjects();
      this.askToKeepStorage();
      return true;
    } catch (e) {
      this.set({ saving: false });
      this.log('error', `Could not save: ${(e as Error).message}. Your changes are still open; try again or export a backup.`, true);
      return false;
    }
  }

  /**
   * Ask the browser not to clear saved projects when the disk is low. Chrome
   * and Edge decide without asking the user. Asked once, after the first save.
   */
  private askToKeepStorage(): void {
    if (this.storageKeptAsked) return;
    this.storageKeptAsked = true;
    void navigator.storage
      ?.persist?.()
      .then((kept) =>
        this.log(
          'info',
          kept
            ? 'The browser will keep saved projects even when the disk is low.'
            : 'The browser may clear saved projects if the disk gets very low. Backup files (.sfm) keep them safe.',
        ),
      )
      .catch(() => {});
  }

  async renameStoredProject(id: string, name: string): Promise<void> {
    const clean = name.trim();
    if (!clean) return;
    if (this.state.project?.id === id) {
      this.renameProject(clean);
      await this.save();
      return;
    }
    await this.requireDb().rename(id, clean);
    await this.refreshProjects();
    this.log('success', `Renamed project to "${clean}".`);
  }

  async duplicateStoredProject(id: string): Promise<void> {
    const src = this.state.projects.find((p) => p.id === id);
    const copy = await this.requireDb().duplicate(id, `${src?.name ?? 'Project'} (copy)`);
    await this.refreshProjects();
    this.log('success', `Duplicated as "${copy.name}".`, true);
  }

  deleteStoredProject(id: string): void {
    const src = this.state.projects.find((p) => p.id === id);
    const run = async () => {
      this.closeDialog();
      await this.requireDb().delete(id);
      if (localStorage.getItem(LS_LAST) === id) localStorage.removeItem(LS_LAST);
      await this.refreshProjects();
      this.log('info', `Deleted "${src?.name ?? 'project'}".`, true);
    };
    if (!this.state.settings.confirmDeletes) {
      void run();
      return;
    }
    this.openDialog({
      kind: 'confirm',
      title: 'Delete project?',
      message: `"${src?.name}" will be removed from this browser. This cannot be undone. Export a backup first if you might want it later.`,
      confirmLabel: 'Delete Project',
      danger: true,
      onConfirm: () => void run(),
    });
  }

  /** The open project as package bytes (.sfm), with its own pictures and sounds, unsaved changes included. */
  async packageBytes(): Promise<{ name: string; bytes: Uint8Array }> {
    const project = this.state.project;
    if (!project) throw new Error('No project is open.');
    const files = await this.requireDb().getFiles(project.id);
    return { name: packageFileName(project.name), bytes: await buildPackage(project, files) };
  }

  /** Download a project package (.sfm). Uses the open project when it matches, including unsaved changes. */
  async exportPackage(id?: string): Promise<void> {
    try {
      const db = this.requireDb();
      const open = this.state.project;
      const project = open && (!id || id === open.id) ? open : (await db.load(id!)).project;
      const files = await db.getFiles(project.id);
      const bytes = await buildPackage(project, files);
      downloadBytes(bytes, packageFileName(project.name), 'application/zip');
      this.log('success', `Exported backup "${packageFileName(project.name)}" (${formatBytes(bytes.length)}).`, true);
    } catch (e) {
      this.log('error', `Could not export the project: ${(e as Error).message}`, true);
    }
  }

  /**
   * Import a package file. Never overwrites an existing project without asking. With `open`
   * (an import from the home screen), the imported project opens straight away.
   */
  async importPackage(file: Blob, fileName = 'file', opts: { open?: boolean } = {}): Promise<void> {
    const db = this.requireDb();
    let pkg;
    try {
      pkg = await readAnyProject(new Uint8Array(await file.arrayBuffer()));
    } catch (e) {
      const msg = e instanceof ProjectError ? e.message : `Could not read "${fileName}".`;
      this.log('error', `Import failed: ${msg}`, true);
      this.openDialog({ kind: 'notice', title: 'Import failed', message: msg });
      return;
    }
    const finish = async (project: Project) => {
      this.closeDialog();
      await db.putFiles(project.id, pkg.files);
      await db.save(project, this.thumbnailer?.(project));
      await this.refreshProjects();
      this.log('success', `Imported "${project.name}".`, true);
      if (opts.open && !this.state.project) await this.openProject(project.id);
      if (pkg.repairs.length)
        this.openDialog({
          kind: 'notice',
          title: 'Imported with repairs',
          message: `"${project.name}" was imported. Some parts needed fixing:`,
          items: pkg.repairs,
        });
    };
    const existing = await db.summary(pkg.project.id);
    if (!existing) {
      await finish(pkg.project);
      return;
    }
    this.openDialog({
      kind: 'import-conflict',
      existingName: existing.name,
      onCopy: () => {
        const now = Date.now();
        void finish({ ...pkg.project, id: makeId('prj'), name: `${pkg.project.name} (imported)`, createdAt: now, updatedAt: now });
      },
      onReplace: () => {
        if (this.state.project?.id === pkg.project.id) {
          this.log('warning', 'Close the project before replacing it with an import.', true);
          this.closeDialog();
          return;
        }
        void finish(pkg.project);
      },
    });
  }

  // ------------------------------------------------------------ autosave

  private onProjectChanged(prev: EditorState): void {
    if (!this.state.settings.autosave || !this.db) return;
    if (this.dirty) this.scheduleAutosave();
    else {
      this.cancelAutosave();
      // Only an edit that returns to the saved state (undo back to it) makes
      // the recovery copy pointless. Opening a project must NOT clear it:
      // openProject still needs to offer it back.
      const { project } = this.state;
      const sameProject = !!project && prev.project?.id === project.id;
      const wasDirty = !!prev.project && prev.project !== prev.savedProject;
      if (project && sameProject && wasDirty) void this.db.clearAutosave(project.id).catch(() => {});
    }
  }

  private scheduleAutosave(): void {
    const delay = Math.max(1, this.state.settings.autosaveDelay) * 1000;
    if (!this.autosaveTimer) this.autosaveDue = Date.now() + delay * 3; // never wait longer than this
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    const wait = Math.min(delay, Math.max(0, this.autosaveDue - Date.now()));
    this.autosaveTimer = setTimeout(() => void this.flushAutosave(), wait);
  }

  private cancelAutosave(): void {
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    this.autosaveTimer = null;
  }

  /** Write the recovery copy now (also called when the page is being closed). */
  async flushAutosave(): Promise<void> {
    this.cancelAutosave();
    const { project } = this.state;
    if (!this.db || !project || !this.dirty || !this.state.settings.autosave) return;
    try {
      const at = await this.db.saveAutosave(project);
      this.set({ autosavedAt: at });
    } catch (e) {
      this.log('warning', `Could not write the recovery copy: ${(e as Error).message}`);
    }
  }

  // ------------------------------------------------------------ editing and history

  /** Apply one undoable change to the project. */
  edit(label: string, fn: (p: Project) => Project, levelId = this.state.levelId ?? ''): boolean {
    const { project } = this.state;
    if (!project || this.strokeBase) return false;
    const next = fn(project);
    if (next === project) return false;
    const b = this.batch;
    if (b) {
      // Inside a batch every change joins one undo step, made when the batch ends. A project
      // opened during the batch starts it again: undo can only go back within one project.
      if (b.stack[0]?.id !== project.id) b.stack = b.stack.map(() => project);
      if (!b.started || b.stack[0] === project) Object.assign(b, { started: true, levelId, floorId: this.state.floorId });
      this.set({ project: next });
      return true;
    }
    const past = [...this.state.past, { project, levelId, floorId: this.state.floorId, label }].slice(-HISTORY_LIMIT);
    this.set({ project: next, past, future: [] });
    return true;
  }

  /**
   * Start a batch: every change until endBatch() becomes ONE undo step called `label`
   * (an AI request, a scripted build). A batch started inside a batch joins the outer one.
   */
  beginBatch(label: string): void {
    const project = this.state.project;
    if (this.batch) {
      this.batch.stack.push(project);
      return;
    }
    this.batch = { label, stack: [project], levelId: this.state.levelId ?? '', floorId: this.state.floorId, started: false };
  }

  /**
   * End the innermost batch. `keep` false puts the project back as it was when that batch
   * began (no undo step). When the outermost batch ends having changed the project, its
   * one undo step is added and the project from before it is returned; otherwise null.
   */
  endBatch(keep: boolean): Project | null {
    const b = this.batch;
    if (!b) return null;
    const base = b.stack.pop() ?? null;
    const now = this.state.project;
    if (!keep && base && now && base.id === now.id && base !== now) {
      this.set({
        project: base,
        ...this.levelAfterHistory(base, { project: base, levelId: b.levelId, floorId: b.floorId, label: b.label }, this.state.levelId),
      });
    }
    if (b.stack.length) return null;
    this.batch = null;
    const after = this.state.project;
    if (!base || !after || base.id !== after.id || base === after) return null;
    const past = [...this.state.past, { project: base, levelId: b.levelId, floorId: b.floorId, label: b.label }].slice(-HISTORY_LIMIT);
    this.set({ past, future: [] });
    return base;
  }

  get inBatch(): boolean {
    return !!this.batch;
  }

  /** Apply one undoable change to the current map. */
  editLevel(label: string, fn: (l: Level) => Level): boolean {
    const id = this.state.levelId;
    if (!id) return false;
    return this.edit(label, (p) => replaceLevel(p, id, fn));
  }

  /** Apply one undoable change to the floor being edited. */
  editFloor(label: string, fn: (f: Floor) => Floor): boolean {
    const floor = this.floor;
    if (!floor) return false;
    return this.editLevel(label, (l) => editFloorOf(l, floor.id, fn));
  }

  beginStroke(label: string): void {
    const { project, levelId } = this.state;
    if (!project || !levelId) return;
    this.strokeBase = { project, label, levelId, floorId: this.floor?.id ?? null };
  }

  /** Change the floor being edited during a stroke. */
  strokeFloor(fn: (f: Floor) => Floor): void {
    const id = this.strokeBase?.floorId;
    if (id) this.strokeLevel((l) => editFloorOf(l, id, fn));
  }

  /** Change the map during a stroke; the whole stroke becomes one undo step. */
  strokeLevel(fn: (l: Level) => Level): void {
    const { project } = this.state;
    if (!project || !this.strokeBase) return;
    const next = replaceLevel(project, this.strokeBase.levelId, fn);
    if (next !== project) this.set({ project: next });
  }

  endStroke(): void {
    const base = this.strokeBase;
    this.strokeBase = null;
    // During a batch the stroke is part of the batch's one undo step.
    if (!base || base.project === this.state.project || this.batch) return;
    const past = [...this.state.past, { project: base.project, levelId: base.levelId, floorId: base.floorId, label: base.label }].slice(-HISTORY_LIMIT);
    this.set({ past, future: [] });
  }

  /** Throw away a stroke in progress (a second finger turned a paint stroke into a pinch). */
  cancelStroke(): void {
    const base = this.strokeBase;
    this.strokeBase = null;
    if (base && base.project !== this.state.project) this.set({ project: base.project });
  }

  get inStroke(): boolean {
    return !!this.strokeBase;
  }

  undo(): void {
    const { past, project, levelId } = this.state;
    if (this.strokeBase || this.batch || !past.length || !project) return;
    const entry = past[past.length - 1];
    this.set({
      project: entry.project,
      past: past.slice(0, -1),
      future: [{ project, levelId: entry.levelId, floorId: entry.floorId, label: entry.label }, ...this.state.future],
      ...this.levelAfterHistory(entry.project, entry, levelId),
    });
  }

  redo(): void {
    const { future, project, levelId } = this.state;
    if (this.strokeBase || this.batch || !future.length || !project) return;
    const entry = future[0];
    this.set({
      project: entry.project,
      future: future.slice(1),
      past: [...this.state.past, { project, levelId: entry.levelId, floorId: entry.floorId, label: entry.label }],
      ...this.levelAfterHistory(entry.project, entry, levelId),
    });
  }

  /** After undo/redo, show the map and floor the change was made on and drop a stale selection. */
  private levelAfterHistory(p: Project, entry: HistoryEntry, current: string | null): Partial<EditorState> {
    const changedLevel = entry.levelId;
    const target = p.levels.some((l) => l.id === changedLevel) ? changedLevel : p.levels.some((l) => l.id === current) ? current : p.levels[0].id;
    const lvl = p.levels.find((l) => l.id === target)!;
    const curFloor = this.state.floorId;
    const floorId =
      (target === changedLevel && entry.floorId && getFloor(lvl, entry.floorId) && entry.floorId) ||
      (curFloor && getFloor(lvl, curFloor) && curFloor) ||
      defaultFloorId(lvl);
    const patch: Partial<EditorState> = { levelId: target, floorId };
    const floor = getFloor(lvl, floorId)!;
    const sel = this.state.selection;
    patch.selection =
      target === current && floorId === curFloor
        ? {
            cells: sel.cells.filter((i) => i < floor.cells.length),
            things: sel.things.filter((t) => floor.things.some((x) => x.id === t)),
          }
        : { cells: [], things: [] };
    return patch;
  }

  // ------------------------------------------------------------ tools, brushes, selection

  setTool(tool: ToolId): void {
    // Painting ceilings is easier while looking at ceilings, so the ceiling
    // tool switches the map to the ceiling view and back again.
    const wasCeiling = this.state.tool === 'ceiling';
    const isCeiling = tool === 'ceiling';
    let layers = this.state.layers;
    if (isCeiling && !layers.ceilings) layers = { ...layers, ceilings: true };
    else if (wasCeiling && !isCeiling && layers.ceilings) layers = { ...layers, ceilings: false };
    this.set({ tool, layers });
  }

  setBrush(patch: Partial<Brush>): void {
    this.set({ brush: { ...this.state.brush, ...patch } });
  }

  setOptions(patch: Partial<ToolOptions>): void {
    this.set({ options: { ...this.state.options, ...patch } });
  }

  setSelection(selection: Partial<Selection>): void {
    this.set({ selection: { cells: [], things: [], ...selection } });
  }

  clearSelection(): void {
    if (this.state.selection.cells.length || this.state.selection.things.length) this.set({ selection: { cells: [], things: [] } });
  }

  /** Jump to a problem on the map and flash the cells involved. */
  showProblem(p: Problem): void {
    if (p.levelId !== this.state.levelId) this.switchLevel(p.levelId);
    if (p.floorId) this.switchFloor(p.floorId);
    const lvl = this.level;
    if (!lvl) return;
    if (p.at) this.centerOn(p.at.x, p.at.y);
    const cells = p.cells ?? (p.at ? [p.at.y * lvl.width + p.at.x] : null);
    if (this.highlightTimer) clearTimeout(this.highlightTimer);
    this.set({ highlight: cells });
    this.highlightTimer = setTimeout(() => this.set({ highlight: null }), 2600);
  }

  /** Show an area of a map (what a script changed): go to its map and floor, centre on it and light it up. */
  showArea(a: NonNullable<LogEntry['area']>): void {
    const level = this.state.project?.levels.find((l) => l.id === a.levelId);
    if (!level || !level.floors.some((f) => f.id === a.floorId)) {
      this.log('warning', 'That part of the map is not there any more.', true);
      return;
    }
    if (a.levelId !== this.state.levelId) this.switchLevel(a.levelId);
    this.switchFloor(a.floorId);
    const { x, y, w, h } = a.rect;
    this.centerOn(x + w / 2, y + h / 2);
    const cells: number[] = [];
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) cells.push(yy * level.width + xx);
    if (this.highlightTimer) clearTimeout(this.highlightTimer);
    this.set({ highlight: cells });
    this.highlightTimer = setTimeout(() => this.set({ highlight: null }), 2600);
  }

  focusProperties(): void {
    const p = this.state.panels;
    const panels = p.right && !(this.state.compact && p.left) ? p : { ...p, right: true, ...(this.state.compact ? { left: false } : {}) };
    this.set({ panels, focusPropsTick: this.state.focusPropsTick + 1 });
  }

  /** Remember the object just placed with the mouse (see justPlaced), or forget it (null). */
  notePlaced(id: string | null): void {
    if (this.state.justPlaced !== id) this.set({ justPlaced: id });
  }

  // ------------------------------------------------------------ view

  get view(): View {
    const id = this.state.levelId;
    return (id && this.state.views[id]) || { zoom: 20, x: 40, y: 40 };
  }

  setView(view: View): void {
    const id = this.state.levelId;
    if (!id) return;
    const zoom = Math.max(3, Math.min(96, view.zoom));
    this.set({ views: { ...this.state.views, [id]: { ...view, zoom } } });
  }

  zoomAt(factor: number, sx = this.canvasSize.w / 2, sy = this.canvasSize.h / 2): void {
    const v = this.view;
    const zoom = Math.max(3, Math.min(96, v.zoom * factor));
    const k = zoom / v.zoom;
    this.setView({ zoom, x: sx - (sx - v.x) * k, y: sy - (sy - v.y) * k });
  }

  /**
   * Fit part of the map into the canvas:
   *  - 'start' (how a map opens): what is drawn with plenty of free space
   *    round it to draw more, or the whole map when that is most of it;
   *  - 'drawn': just what is drawn (the whole map when nothing is);
   *  - 'whole': the whole map.
   * `true` and `false` are the old way of asking for 'whole' and 'drawn'.
   */
  fitView(mode: FitMode | boolean = 'start'): void {
    const v = this.fittedView(mode === true ? 'whole' : mode === false ? 'drawn' : mode);
    if (v) this.setView(v);
  }

  /** What the Fit button (key 0) does next: fit what is drawn, or, when that is already in view, show the whole map. */
  nextFit(): 'drawn' | 'whole' {
    const level = this.level;
    const drawn = this.fittedView('drawn');
    if (!level || !drawn || !this.drawnBounds(level)) return 'whole';
    const v = this.view;
    const same = Math.abs(v.zoom - drawn.zoom) < drawn.zoom * 0.01 && Math.abs(v.x - drawn.x) < 2 && Math.abs(v.y - drawn.y) < 2;
    return same ? 'whole' : 'drawn';
  }

  /** The Fit button and key 0: fit what is drawn, and press again for the whole map. */
  toggleFit(): void {
    this.fitView(this.nextFit());
  }

  /** What is drawn on a map, kept per map version (the Fit button asks on every change, even while panning). */
  private boundsCache = new WeakMap<Level, ReturnType<typeof mapContentBounds>>();
  private drawnBounds(level: Level): ReturnType<typeof mapContentBounds> {
    if (!this.boundsCache.has(level)) this.boundsCache.set(level, mapContentBounds(level));
    return this.boundsCache.get(level)!;
  }

  private fittedView(mode: FitMode): View | null {
    const level = this.level;
    if (!level) return null;
    const whole = { x: 0, y: 0, w: level.width, h: level.height };
    const drawn = this.drawnBounds(level);
    let r = mode === 'whole' || !drawn ? whole : drawn;
    if (mode === 'start' && drawn) {
      // Free space on every side: 10 cells, or half the drawn size if that is more.
      const mx = Math.max(10, Math.ceil(drawn.w / 2));
      const my = Math.max(10, Math.ceil(drawn.h / 2));
      const x0 = Math.max(0, drawn.x - mx);
      const y0 = Math.max(0, drawn.y - my);
      const x1 = Math.min(level.width, drawn.x + drawn.w + mx);
      const y1 = Math.min(level.height, drawn.y + drawn.h + my);
      r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      if (r.w * r.h >= 0.6 * whole.w * whole.h) r = whole;
    }
    const pad = 2;
    const { w, h } = this.canvasSize;
    const zoom = Math.max(3, Math.min(40, Math.min(w / (r.w + pad * 2), h / (r.h + pad * 2))));
    return { zoom, x: w / 2 - (r.x + r.w / 2) * zoom, y: h / 2 - (r.y + r.h / 2) * zoom };
  }

  centerOn(x: number, y: number): void {
    const v = this.view;
    const zoom = Math.max(v.zoom, 18);
    this.setView({ zoom, x: this.canvasSize.w / 2 - (x + 0.5) * zoom, y: this.canvasSize.h / 2 - (y + 0.5) * zoom });
  }

  toggleLayer(key: keyof Layers): void {
    this.set({ layers: { ...this.state.layers, [key]: !this.state.layers[key] } });
  }

  setPanels(patch: Partial<Panels>): void {
    this.set({ panels: { ...this.state.panels, ...patch } });
  }

  /** Switch between the full layout and the small-screen layout. */
  setCompact(compact: boolean): void {
    if (compact === this.state.compact) return;
    if (compact) {
      this.set({ compact, panels: { ...this.state.panels, left: false, right: false, bottom: false } });
    } else {
      const saved = readLocal<{ panels?: Panels }>(LS_LAYOUT, {}).panels;
      this.set({ compact, panels: saved ?? { ...this.state.panels, left: true, right: true, bottom: true } });
    }
  }

  /** On a small screen, close the panel covering the map so the user can work on it. */
  closeOverlays(): void {
    if (this.state.compact && (this.state.panels.left || this.state.panels.right)) this.set({ panels: { ...this.state.panels, left: false, right: false } });
  }

  setSidebarTab(tab: SidebarTab): void {
    this.setPanels({ sidebarTab: tab, left: true, ...(this.state.compact ? { right: false } : {}) });
  }

  updateSettings(patch: Partial<EditorSettings>): void {
    const settings = { ...this.state.settings, ...patch };
    writeLocal(LS_SETTINGS, settings);
    this.set({ settings });
    if (patch.autosave === false) this.cancelAutosave();
  }

  // ------------------------------------------------------------ maps (levels)

  /** Show a map again from its start floor (after its floors were replaced, e.g. by sfm.buildLevel). */
  reopenLevel(id: string): void {
    const level = this.state.project?.levels.find((l) => l.id === id);
    if (!level) return;
    this.set({ levelId: id, floorId: defaultFloorId(level), selection: { cells: [], things: [] } });
    this.fitView();
  }

  switchLevel(id: string): void {
    if (id === this.state.levelId || !this.state.project?.levels.some((l) => l.id === id)) return;
    const hadView = !!this.state.views[id];
    const level = this.state.project.levels.find((l) => l.id === id)!;
    this.set({ levelId: id, floorId: defaultFloorId(level), selection: { cells: [], things: [] } });
    if (!hadView) this.fitView();
  }

  // ------------------------------------------------------------ floors

  switchFloor(id: string): void {
    const level = this.level;
    if (!level || id === this.state.floorId || !getFloor(level, id)) return;
    this.set({ floorId: id, selection: { cells: [], things: [] } });
  }

  /** Step to the floor above (+1) or below (-1). */
  stepFloor(dir: 1 | -1): void {
    const level = this.level;
    const floor = this.floor;
    if (!level || !floor) return;
    const next = level.floors[level.floors.indexOf(floor) + dir];
    if (next) this.switchFloor(next.id);
  }

  addFloor(where: 'top' | 'bottom'): void {
    const level = this.level;
    if (!level) return;
    const why = cannotAddFloor(level);
    if (why) {
      this.log('warning', why, true);
      return;
    }
    const res = addFloor(level, where);
    if (!res.floor) return;
    const floor = res.floor;
    this.editLevel(where === 'top' ? 'Add floor above' : 'Add floor below', () => res.level);
    this.set({ floorId: floor.id, selection: { cells: [], things: [] } });
    this.log('info', `Added "${floor.name}".`);
  }

  duplicateFloor(id: string): void {
    const level = this.level;
    if (!level) return;
    const why = cannotAddFloor(level);
    if (why) {
      this.log('warning', why, true);
      return;
    }
    const res = duplicateFloor(level, id);
    if (!res.floor) return;
    const floor = res.floor;
    this.editLevel('Duplicate floor', () => res.level);
    this.set({ floorId: floor.id, selection: { cells: [], things: [] } });
    this.log('info', `Copied the floor to the top of the building as "${floor.name}".`);
  }

  renameFloor(id: string, name: string): void {
    this.editLevel('Rename floor', (l) => renameFloor(l, id, name));
  }

  moveFloor(id: string, dir: 1 | -1): void {
    this.editLevel(dir > 0 ? 'Move floor up' : 'Move floor down', (l) => moveFloor(l, id, dir));
  }

  setFloorElevation(id: string, elevation: number): void {
    this.editLevel('Change floor height', (l) => setFloorElevation(l, id, elevation));
  }

  deleteFloor(id: string): void {
    const level = this.level;
    const floor = level && getFloor(level, id);
    if (!level || !floor) return;
    if (level.floors.length === 1) {
      this.log('warning', 'A map needs at least one floor, so the last floor cannot be deleted.', true);
      return;
    }
    const run = () => {
      this.closeDialog();
      const i = level.floors.indexOf(floor);
      if (this.editLevel('Delete floor', (l) => removeFloor(l, id))) {
        const after = this.level!;
        if (this.state.floorId === id) this.switchFloor(after.floors[Math.max(0, i - 1)].id);
        this.log('info', `Deleted "${floor.name}". Undo brings it back.`, true);
      }
    };
    const empty = floor.cells.every((c) => c.kind === 'empty') && !floor.things.length;
    if (empty || !this.state.settings.confirmDeletes) return run();
    this.openDialog({
      kind: 'confirm',
      title: 'Delete floor?',
      message: `"${floor.name}" and everything built on it will be removed. You can undo this.`,
      confirmLabel: 'Delete Floor',
      danger: true,
      onConfirm: run,
    });
  }

  addLevel(template: TemplateId = 'starter-room', name?: string): void {
    const p = this.state.project;
    if (!p) return;
    const level = buildTemplateLevel(template, name?.trim() || nextMapName(p));
    this.edit('Add map', (proj) => ({ ...proj, levels: [...proj.levels, level] }), level.id);
    this.switchLevel(level.id);
    this.log('info', `Added map "${level.name}".`);
  }

  duplicateLevel(id: string): void {
    const p = this.state.project;
    const src = p?.levels.find((l) => l.id === id);
    if (!p || !src) return;
    const copy = duplicateMap(src, `${src.name} (copy)`);
    this.edit(
      'Duplicate map',
      (proj) => {
        const i = proj.levels.findIndex((l) => l.id === id);
        const levels = [...proj.levels];
        levels.splice(i + 1, 0, copy);
        return { ...proj, levels };
      },
      copy.id,
    );
    this.switchLevel(copy.id);
    this.log('info', `Duplicated map as "${copy.name}".`);
  }

  renameLevel(id: string, name: string): void {
    const clean = name.trim();
    if (!clean) return;
    this.edit('Rename map', (p) => replaceLevel(p, id, (l) => (l.name === clean ? l : { ...l, name: clean })), id);
  }

  deleteLevel(id: string): void {
    const p = this.state.project;
    const lvl = p?.levels.find((l) => l.id === id);
    if (!p || !lvl) return;
    if (p.levels.length === 1) {
      this.log('warning', 'A project needs at least one map, so the last map cannot be deleted.', true);
      return;
    }
    const run = () => {
      this.closeDialog();
      this.edit(
        'Delete map',
        (proj) => {
          const levels = proj.levels.filter((l) => l.id !== id);
          const startLevelId = proj.settings.startLevelId === id ? levels[0].id : proj.settings.startLevelId;
          const episodes = proj.episodes.map((e) => (e.levels.includes(id) ? { ...e, levels: e.levels.filter((x) => x !== id) } : e));
          return { ...proj, levels, episodes, settings: { ...proj.settings, startLevelId } };
        },
        id,
      );
      if (this.state.levelId === id) this.switchLevel(this.state.project!.levels[0].id);
      this.log('info', `Deleted map "${lvl.name}". Undo brings it back.`, true);
    };
    if (!this.state.settings.confirmDeletes) return run();
    this.openDialog({
      kind: 'confirm',
      title: 'Delete map?',
      message: `"${lvl.name}" will be removed from the project. You can undo this.`,
      confirmLabel: 'Delete Map',
      danger: true,
      onConfirm: run,
    });
  }

  moveLevel(id: string, delta: number): void {
    this.edit(
      'Reorder maps',
      (p) => {
        const i = p.levels.findIndex((l) => l.id === id);
        const j = i + delta;
        if (i < 0 || j < 0 || j >= p.levels.length) return p;
        const levels = [...p.levels];
        [levels[i], levels[j]] = [levels[j], levels[i]];
        return { ...p, levels };
      },
      id,
    );
  }

  setStartLevel(id: string): void {
    this.edit('Set start map', (p) => (p.settings.startLevelId === id ? p : { ...p, settings: { ...p.settings, startLevelId: id } }));
  }

  resizeCurrentLevel(width: number, height: number, anchor: { x: number; y: number }): void {
    const lvl = this.level;
    if (!lvl) return;
    const max = maxFloorsFor(width, height);
    if (lvl.floors.length > max) {
      this.log('warning', `A ${width} × ${height} map can have at most ${max} floors, and this one has ${lvl.floors.length}. Delete some floors first.`, true);
      return;
    }
    const offX = Math.round((width - lvl.width) * anchor.x);
    const offY = Math.round((height - lvl.height) * anchor.y);
    if (this.editLevel('Resize map', (l) => resizeMap(l, width, height, offX, offY))) {
      this.clearSelection();
      const v = this.view;
      this.setView({ ...v, x: v.x - offX * v.zoom, y: v.y - offY * v.zoom });
      this.log('info', `Map is now ${width} × ${height}.`);
    }
  }

  // ------------------------------------------------------------ playtest

  /**
   * Play the current map in the real game (the maps after it follow in order).
   * With a target (an episode or campaign), the game starts at its title
   * screen, as players will see it. Errors (like no player start) are shown instead.
   */
  startPlay(target: PlayTarget = { kind: 'maps' }, fromTitle = false): boolean {
    const level = this.level;
    const project = this.state.project;
    if (!level || !project || this.state.play) return false;
    const plan = makePlan(project, target);
    const ids = fromTitle ? [...new Set(plan.episodes.flatMap((e) => e.levels))] : [level.id];
    const errors: string[] = [];
    for (const id of ids) {
      const l = project.levels.find((x) => x.id === id);
      if (!l) continue;
      for (const p of levelProblems(l).filter((q) => q.severity === 'error'))
        errors.push(`${fromTitle ? `"${l.name}": ` : ''}${p.hint ? `${p.message} ${p.hint}` : p.message}`);
    }
    if (fromTitle && !ids.length) errors.push('There are no maps in it yet. Add some first.');
    if (errors.length) {
      this.openDialog({ kind: 'notice', title: 'Not ready to play yet', message: 'Fix this first, then press Play again:', items: errors });
      return false;
    }
    void this.flushAutosave();
    this.previewSound(null);
    this.set({ play: { level, bundle: this.bundle(project), target, fromTitle } });
    this.log('info', fromTitle ? `Playing "${plan.title}" from its title screen.` : `Playtest of "${level.name}" started.`);
    return true;
  }

  /** Every stored file of the open project (pictures and sounds), by file key. */
  async projectFiles(): Promise<Map<string, Uint8Array>> {
    const p = this.state.project;
    if (!p || !this.db) return new Map();
    return this.db.getFiles(p.id);
  }

  /** The project with its pictures and sounds, ready for the game (playtests and exports). */
  bundle(project = this.state.project!): GameBundle {
    return makeBundle(
      project,
      (a) => this.art.get(a.file ?? a.id) ?? null,
      (a) => this.soundFiles.get(a.file ?? a.id) ?? null,
      (a, img, n) => this.sheetFrame(a, img, n),
    );
  }

  // ------------------------------------------------------------ picking on the map

  private pickDone: ((v: PickResult) => void) | null = null;
  private pickStash: DialogState | null = null;

  /** Hide the open window and let the creator click the map; `done` gets what they picked. */
  startPick(kind: PickKind, prompt: string, done: (v: PickResult) => void): void {
    this.pickStash = this.state.dialog;
    this.pickDone = done;
    this.set({ picking: { kind, prompt }, dialog: null, linking: null });
  }

  /** The creator picked something (or cancelled with null): the window comes back. */
  finishPick(v: PickResult | null): void {
    const done = this.pickDone;
    const dialog = this.pickStash;
    this.pickDone = null;
    this.pickStash = null;
    this.set({ picking: null, dialog });
    if (v && done) done(v);
  }

  // ------------------------------------------------------------ story, episodes and campaigns

  /** Change the project's story library (sequences and documents). Removed ones are taken out of every map. */
  editStory(label: string, fn: (s: Story) => Story): boolean {
    return this.edit(label, (p) => {
      const story = fn(p.story);
      const levels = p.levels.map((l) => {
        const ls = structuredClone(l.story);
        dropMissingStoryRefs(ls, story);
        return JSON.stringify(ls) === JSON.stringify(l.story) ? l : { ...l, story: ls };
      });
      const seqs = new Set(story.sequences.map((q) => q.id));
      const fix = <T extends { intro: string | null; ending: string | null }>(x: T): T =>
        (x.intro && !seqs.has(x.intro)) || (x.ending && !seqs.has(x.ending))
          ? { ...x, intro: x.intro && seqs.has(x.intro) ? x.intro : null, ending: x.ending && seqs.has(x.ending) ? x.ending : null }
          : x;
      return { ...p, story, levels, episodes: p.episodes.map(fix), campaigns: p.campaigns.map(fix) };
    });
  }

  /** Change the current map's story (intro, outro, events, cutscenes). */
  editLevelStory(label: string, fn: (s: LevelStory) => LevelStory): boolean {
    return this.editLevel(label, (l) => ({ ...l, story: fn(l.story) }));
  }

  editEpisodes(label: string, fn: (e: Episode[]) => Episode[]): boolean {
    return this.edit(label, (p) => {
      const episodes = fn(p.episodes);
      const ids = new Set(episodes.map((e) => e.id));
      const campaigns = p.campaigns.map((c) => (c.episodes.every((id) => ids.has(id)) ? c : { ...c, episodes: c.episodes.filter((id) => ids.has(id)) }));
      return { ...p, episodes, campaigns };
    });
  }

  editCampaigns(label: string, fn: (c: Campaign[]) => Campaign[]): boolean {
    return this.edit(label, (p) => ({ ...p, campaigns: fn(p.campaigns) }));
  }

  /** Start (an id) or stop (null) picking the doors a switch or button works. */
  setLinking(id: string | null): void {
    if (id) this.setTool('select');
    this.set({ linking: id });
  }

  /** The project's own pictures (pixel art), ready for the game. */
  artImages(): GameImage[] {
    const p = this.state.project;
    if (!p) return [];
    const out: GameImage[] = [];
    for (const a of p.assets) {
      if (a.kind !== 'texture' && a.kind !== 'sprite') continue;
      const img = this.art.get(a.file ?? a.id);
      if (!img) continue;
      if (!a.sheet) {
        out.push({ id: a.id, source: img });
        continue;
      }
      // A sprite sheet: its first frame under its own id, and every frame its animations use.
      out.push({ id: a.id, source: this.sheetFrame(a, img, firstFrame(a.sheet)) });
      for (const n of new Set(a.sheet.animations.flatMap((x) => x.frames))) out.push({ id: frameId(a.id, n), source: this.sheetFrame(a, img, n) });
    }
    return out;
  }

  stopPlay(): void {
    if (!this.state.play) return;
    this.set({ play: null });
  }

  /** Choose the map's sky. The fog colour follows it, so far-away open areas fade into the sky. */
  setSky(sky: SkyId): boolean {
    return this.setEnvironment({ sky, fogColor: SKIES[sky].fog });
  }

  /** Change the current map's atmosphere (sky, fog, light, rain). */
  /** Which multiplayer modes the map can be played in. */
  setMapModes(modes: MapModes): boolean {
    return this.editLevel('Change the modes this map is in', (l) => {
      const next = { ...l };
      if (Object.values(modes).every(Boolean)) delete next.modes;
      else next.modes = { ...modes };
      return next;
    });
  }

  setEnvironment(patch: Partial<Level['environment']>): boolean {
    const label =
      patch.rain !== undefined
        ? patch.rain
          ? 'Turn rain on'
          : 'Turn rain off'
        : patch.sky !== undefined
          ? `Sky: ${SKIES[patch.sky].name}`
          : 'Change atmosphere';
    return this.editLevel(label, (l) => {
      const env = { ...l.environment, ...patch };
      const same = (Object.keys(patch) as (keyof typeof env)[]).every((k) => l.environment[k] === env[k]);
      return same ? l : { ...l, environment: env };
    });
  }

  renameProject(name: string): void {
    const clean = name.trim();
    if (!clean) return;
    this.edit('Rename project', (p) => {
      if (p.name === clean) return p;
      const title = p.settings.title === p.name ? clean : p.settings.title;
      return { ...p, name: clean, settings: { ...p.settings, title } };
    });
  }

  setGameTitle(title: string): void {
    this.edit('Change game title', (p) => (p.settings.title === title ? p : { ...p, settings: { ...p.settings, title } }));
  }

  /** The creator's "Players can jump" setting (for the whole game). */
  /** Change the game settings (difficulty, weapons, enemies, starting ammo) as one undoable step. */
  updateGameSettings(label: string, fn: (s: GameSettings) => GameSettings): void {
    this.edit(label, (p) => {
      const settings = fn(p.settings);
      return settings === p.settings ? p : { ...p, settings };
    });
  }

  /**
   * Keep a new Android signing key in the project. Not an undo step, and put
   * into every undo snapshot and the saved copy at once: losing it would mean
   * the next APK no longer installs over the last one.
   */
  async keepSigningKey(key: AndroidSigningKey): Promise<void> {
    const { project, savedProject, past, future } = this.state;
    if (!project) return;
    // The same snapshot becomes the same new object, so "unsaved changes" still compares right.
    const done = new Map<Project, Project>();
    const add = (p: Project): Project => {
      let n = done.get(p);
      if (!n) done.set(p, (n = { ...p, settings: { ...p.settings, export: { ...p.settings.export, signingKey: key } } }));
      return n;
    };
    const next = add(project);
    const saved = savedProject ? add(savedProject) : null;
    this.set({
      project: next,
      savedProject: saved,
      past: past.map((e) => ({ ...e, project: add(e.project) })),
      future: future.map((e) => ({ ...e, project: add(e.project) })),
    });
    if (saved && this.db) {
      await this.db.save(saved, this.thumbnailer?.(saved));
      // Saving clears the recovery copy; unsaved changes need a new one.
      await this.flushAutosave();
    }
  }

  setAllowJump(allowJump: boolean): void {
    this.edit(allowJump ? 'Allow jumping' : 'Turn jumping off', (p) =>
      p.settings.allowJump === allowJump ? p : { ...p, settings: { ...p.settings, allowJump } },
    );
  }
}

export function replaceLevel(p: Project, id: string, fn: (l: Level) => Level): Project {
  let changed = false;
  const levels = p.levels.map((l) => {
    if (l.id !== id) return l;
    const n = fn(l);
    if (n !== l) changed = true;
    return n;
  });
  return changed ? { ...p, levels } : p;
}

/** The floor to show when a map is opened: the one with the player start, else ground level. */
export function defaultFloorId(level: Level): string {
  const withStart = level.floors.find((f) => f.things.some((t) => t.type === 'player_start'));
  if (withStart) return withStart.id;
  return (level.floors.find((f) => f.elevation === 0) ?? level.floors[0]).id;
}

function nextMapName(p: Project): string {
  for (let n = p.levels.length + 1; ; n++) {
    const name = `Map ${n}`;
    if (!p.levels.some((l) => l.name === name)) return name;
  }
}

export function downloadBytes(bytes: Uint8Array, fileName: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} bytes`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const store = new EditorStore();

/** Read part of the editor state in a React component. */
export function useEditor<T>(selector: (s: EditorState) => T): T {
  return useSyncExternalStore(store.subscribe, () => selector(store.getState()));
}
