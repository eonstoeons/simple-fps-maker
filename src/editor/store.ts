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

import { Sounds, WEAPON_SOUNDS } from '../runtime/sound';
import { roomPreview } from '../runtime/envaudio';
import type { RoomType } from '../runtime/acoustics';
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
  setMapPlayerStart,
} from '../project/maps';
import { numberCheckpoints } from '../project/checkpoints';
import { removeThings } from '../project/ops';
import { normalizeProject, projectFingerprint, projectTooBig, serializeProject } from '../project/normalize';
import { lockReason } from '../project/boomer/lock';
import { alike, layOver } from './merge';
import { levelProblems } from './problems';
import { ProjectError } from '../project/normalize';
import { normalizeCredit } from '../project/originality/credits';
import { buildPackage, packageFileName } from '../project/package';
import { readAnyProject } from '../export/game';
import { applyImport, importSummary, planImport, type ImportPick, type ImportPlan, type ImportSource } from '../project/importing';
import { readImportSource } from './importSource';
import { ProjectLoadError, ProjectStore, type Autosave, type ProjectSummary } from '../project/storage';
import { VersionKeeper } from './versionKeeper';
import { buildTemplateLevel, createProjectFromTemplate, type TemplateId } from '../project/templates';
import type { AssetMeta, Difficulty, Floor, GameSettings, Level, MapAcoustics, Project, SoundTweak, Thing } from '../project/types';
import { normalizeMapAcoustics } from '../project/audioSettings';
import { MAX_MAP_SIZE, MIN_MAP_SIZE } from '../project/types';
import { MATCH_MODES, type MapModes, type MatchMode } from '../project/multiplayer';
import { setMapTypes, titleModes, type MapTypes, type NewMapKind } from '../project/mapTypes';
import { prepareNewMap } from '../project/starters';
import { makePlan, parseTarget, playTargetFor, type Campaign, type Episode, type PlayTarget } from '../project/campaign';
import type { AndroidSigningKey } from '../project/exporting';
import type { LevelStory, Story } from '../project/story';
import { dropMissingStoryRefs } from '../project/story';
import { makeBundle, releaseSounds, type GameBundle } from '../player/bundle';
import { registerProjectWeapons } from '../weaponstudio/engine';
import type { WeaponDesign } from '../weaponstudio/def';
import { weaponArtSource } from '../weaponstudio/browser';
import { testRange } from '../weaponstudio/range';
import type { WeaponId } from '../project/things';
import { setProjectTextures } from '../assets/builtin';
import { averageColor, cloneCanvas, decodeImage, encodePng, MAX_PICTURE_SIDE, pictureTooBig } from './art';
import { textureCache } from './map/textureCache';
import { resetProblems } from './problems';
import type { GameImage } from '../runtime/textures';
import type { Seat } from '../player/padSeats';
import type { Problem } from '../project/validate';
import { makeId } from '../project/ids';
import { encodeLayers, sheetCanvas } from '../studio/browser';
import { isViewMode, nextViewMode, type ViewMode } from './view3d/camera';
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
  /** On the first map of an episode: its title card and intro (and the campaign's intro) first, as players see them. */
  intros: boolean;
  /** Test Multiplayer: the multiplayer setup opens first, with this map, mode and bots chosen (editor/playModes.ts). */
  mp?: { mode: MatchMode; levelId: string; bots: number };
  /** Split-screen (editor/playModes.ts testSplitScreen): the split-screen setup (or game, `go`) on this map. */
  split?: { levelId: string; mode: MatchMode; seats: Seat[] | null; go: boolean };
  /** TIDY: Play from Title Screen: the game as exported (Campaign Select when it has several campaigns). */
  asGame?: boolean;
  /** GF: start at this difficulty (Keep and play: the Generate screen's). Absent: the game's own, as before. */
  difficulty?: Difficulty;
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
  /**
   * A drawing window (pixel art maker, Animation studio) waiting under a question that opened over
   * it (Ctrl+S, a save conflict, an error). It comes back, drawing and all, when the question closes.
   */
  dialogBehind: DialogState | null;
  /**
   * An AI or script batch (an async sfm.batch) running and waiting: its label. Meanwhile the owner's
   * editing waits (the owner chose this, 2026-12-07): they can look around, pan and zoom, and press
   * Stop (store.stopBatch), but changes are refused with a note.
   */
  working: string | null;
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
  /** Map, Map + 3D or 3D: an editor preference (kept in this browser, never in the project). */
  viewMode: ViewMode;
}

/**
 * Phones, small tablets and small windows get the compact layout. Below 1100 px wide the
 * library, tools and Properties side by side would leave the map less than about 360 px.
 */
export const COMPACT_QUERY = '(max-width: 1099px), (max-height: 500px)';
/** Windows holding a drawing that is not in the project until it is saved there. */
const isDrawingWindow = (d: DialogState): boolean => d.kind === 'pixel-art' || d.kind === 'studio';
const HISTORY_LIMIT = 200;
const LS_LAYOUT = 'sfm.layout';
const LS_SETTINGS = 'sfm.settings';
const LS_LAST = 'sfm.lastProject';
const LS_VIEW = 'sfm.viewMode';

function readViewMode(): ViewMode {
  try {
    const v = localStorage.getItem(LS_VIEW);
    return isViewMode(v) ? v : 'map';
  } catch {
    return 'map';
  }
}

/** TSAVE: minutes between timed saves (Settings → Save the project by itself). */
export const TIMED_SAVE_MINUTES = 15;

const DEFAULT_SETTINGS: EditorSettings = {
  autosave: true,
  timedSave: true,
  autosaveDelay: 3,
  confirmDeletes: true,
  reopenLast: true,
  basics: false,
  rightErase: false,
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

/** Said when a project's picture is too big to show (a file from elsewhere: the app never makes one). */
const tooBigNote = (name: string, size: { w: number; h: number }) =>
  `The picture "${name}" is ${size.w} × ${size.h} pixels, more than the ${MAX_PICTURE_SIDE} pixels across a picture can have, so it is not shown: what uses it shows a plain colour. Make it smaller and add it again.`;

/** One batch (beginBatch) not ended yet: an sfm.batch, or a batch inside one. */
export interface BatchHandle {
  readonly label: string;
  readonly root: BatchRoot;
  /** The batch it was begun in (null for the outermost). */
  readonly parent: BatchHandle | null;
  /** The project when it began. */
  base: Project | null;
  /** Its function returned a promise: it runs on, and other changes may come before it ends. */
  async: boolean;
  /** How many changes and owner's steps its outermost batch had noted when it began. */
  partsAt: number;
  handAt: number;
  /** Its root's tick when it began: what has a later one was done after it began (see rebase). */
  seqAt: number;
}

/**
 * Something that holds editing back (see EditorStore.holdEditing): every change it covers is refused,
 * with a short note saying why.
 */
export interface EditHold {
  /** Why editing waits, said after "… was not done: " (e.g. '"AI: build" is still working. Wait for it to finish, or press Stop.'). */
  readonly reason: string;
  /** The map it holds (a map whose content is locked); null: the whole project. */
  readonly levelId: string | null;
  /** Scripts' changes (window.sfm) are held too; false: only the owner's (an AI batch's own calls go on). */
  readonly scripts: boolean;
}

/** See EditorStore.addEditHoldRule: the reason a change waits, or null. */
export type EditHoldRule = (before: Project, after: Project | null, levelId?: string) => string | null;

/** A change an async batch made: the project before and after it, the batch that made it, and when (see BatchRoot.tick). */
export interface BatchPart {
  before: Project;
  after: Project;
  by: BatchHandle;
  sealed?: boolean;
  seq: number;
}

/** The outermost batch and what happened while it ran. */
export interface BatchRoot {
  label: string;
  /** The map and floor its first change was made on (where undo shows it). */
  levelId: string;
  floorId: string | null;
  started: boolean;
  outer: BatchHandle;
  /** Batches begun and not ended yet, outermost first. */
  open: BatchHandle[];
  /** While it is async: each change the batch made, and the batch that made it. */
  parts: BatchPart[];
  /** Undo steps of other code's batches run apart while it waited (see runApart): they stay if it fails. */
  hand: HistoryEntry[];
  /** For each of those (in the same order): the project the step made, and when (see tick). */
  made: { after: Project; seq: number }[];
  /** Counts its changes and the owner's steps, in the order they were made (their seq). */
  tick: number;
  /** The project open when it began was replaced (see dropBatch): nothing more it does goes in. */
  gone?: boolean;
  /** The owner pressed Stop (see stopBatch): everything it changed was taken back, and nothing more it does goes in. */
  stopped?: boolean;
  /** Lets go of the hold on the owner's editing while it waits (see holdEditing). */
  release?: () => void;
  /** Something in it still runs after its function returned (an AI request waiting). */
  async: boolean;
  /** The outer batch ended fine while batches inside it still ran. */
  outerOk: boolean;
  finished: boolean;
  /** Ended early: its project was replaced (dropBatch) or the owner pressed Stop (stopBatch). */
  closed: boolean;
  ok: boolean | null;
  /** For sfm.batch: its record in sfm.changes() was made, and the first error. */
  recorded: boolean;
  error: string | null;
}

/** What tabs of the app tell each other (BroadcastChannel). */
interface TabNote {
  tab: string;
  kind: 'hello' | 'here' | 'open' | 'saved';
  id: string | null;
}

export type Thumbnailer = (project: Project) => string | undefined;

/** RECOV-LOOP: the copies offered after a newer one was recovered: kept as projects of their own, never recovered over it. */
const afterRecovered = (x: DialogState): DialogState =>
  x.kind === 'recover' ? { ...x, after: true, ...(x.next ? { next: afterRecovered(x.next) } : {}) } : x;

export class EditorStore {
  private state: EditorState;
  private listeners = new Set<() => void>();
  private db: ProjectStore | null = null;
  private strokeBase: { project: Project; label: string; levelId: string; floorId: string | null; fns?: ((l: Level) => Level)[] } | null = null;
  /** The batch in progress (beginBatch), or null. */
  private batch: BatchRoot | null = null;
  /** Batch functions running right now (not waiting for something): the changes made are theirs. */
  private readonly batchRunning: BatchHandle[] = [];
  /**
   * sfm calls running now (an async one counts until it settles; sfm.batch only while its
   * function runs). A change made while none runs is the owner's own (see edit).
   */
  private scriptCalls = 0;
  /** When the open project was last saved, as browser storage had it when this tab opened or saved it. */
  private storedAt: number | null = null;
  /** Other tabs of the app in this browser (BroadcastChannel) and the project each has open. */
  private readonly tabId = makeId('tab');
  /** RECOV: Version History (src/editor/versionKeeper.ts): versions kept before risky changes, every few minutes, and on request. */
  readonly versions = new VersionKeeper(this, { projects: () => this.db, fromScript: () => this.scriptCalls > 0 });
  private channel: BroadcastChannel | null = null;
  private readonly otherTabs = new Map<string, string | null>();
  /** Lets go of this tab's "project open here" lock (holdOpenLock). */
  private openLock: (() => void) | null = null;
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
        stairsDirection: 'auto',
        stairsMode: 'drag',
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
      dialogBehind: null,
      working: null,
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
      viewMode: readViewMode(),
    };
    // PBS: Pure Boomer Shooter maps are locked by what they hold (src/project/boomer/lock.ts), for every project opened.
    this.addEditHoldRule(lockReason);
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
    // However a question over a drawing window goes away, the drawing comes back.
    if (patch.dialog === null && prev.dialogBehind && !('dialogBehind' in patch)) this.state = { ...this.state, dialog: prev.dialogBehind, dialogBehind: null };
    if (patch.project !== undefined && patch.project !== prev.project) {
      if (patch.project?.assets !== prev.project?.assets || patch.project?.id !== prev.project?.id) this.syncArt();
      // The project's Weapon Studio weapons are the game's before anything reads the weapons (nothing when unchanged).
      this.syncWeapons();
      this.onProjectChanged(prev);
    }
    // Panel choices made on a small screen are not kept for the big layout.
    if ((patch.layers || patch.panels) && !this.state.compact) writeLocal(LS_LAYOUT, { layers: this.state.layers, panels: this.state.panels });
    for (const fn of this.listeners) fn();
  }

  // ------------------------------------------------------------ TSAVE: saving by itself every 15 minutes

  /** When the open project was last saved (or opened): the next timed save is TIMED_SAVE_MINUTES after it. */
  private savedAt = Date.now();
  private timedSaveClock: ReturnType<typeof setInterval> | null = null;

  /** Look every half minute whether the open project is due a timed save (started once, when a project opens). */
  private startTimedSave(): void {
    if (this.timedSaveClock || typeof setInterval !== 'function') return;
    this.timedSaveClock = setInterval(() => void this.timedSave(), 30_000);
  }

  /**
   * Save the open project if the setting is on, it has unsaved changes and the last save was TIMED_SAVE_MINUTES ago.
   * Never during a playtest, a save under way, or an AI or script request still running (it may hold only part of
   * it). Saved in another tab meanwhile: nothing is asked (a timed save never interrupts), a note says so.
   */
  async timedSave(now = Date.now()): Promise<boolean> {
    const s = this.state;
    if (!s.settings.timedSave || !s.project || s.screen !== 'editor' || !this.dirty || s.saving || s.play || this.batch) return false;
    if (now - this.savedAt < TIMED_SAVE_MINUTES * 60_000) return false;
    const ok = await this.save({ quiet: true });
    if (ok) this.log('info', `Saved "${this.state.project?.name ?? ''}" by itself (every ${TIMED_SAVE_MINUTES} minutes; turn it off in Settings).`, true);
    return ok;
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
    const open = this.state.dialog;
    // A question (Ctrl+S, a save conflict, an error) never replaces a drawing window: the drawing
    // waits under it, unsaved work and all. Another drawing window (Animate…) does take its place.
    if (open && isDrawingWindow(open) && !isDrawingWindow(dialog)) {
      this.set({ dialog, dialogBehind: open });
      return;
    }
    this.set(isDrawingWindow(dialog) ? { dialog, dialogBehind: null } : { dialog });
  }

  closeDialog(): void {
    // A drawing window waiting under the question comes back.
    const behind = this.state.dialogBehind;
    this.set(behind && this.state.dialog !== behind ? { dialog: behind, dialogBehind: null } : { dialog: null, dialogBehind: null });
  }

  /**
   * Close window `d` when its work is done (after an await), only if it is still open: a window
   * opened meanwhile (a drawing, a question) is never closed in its place.
   */
  closeDialogIf(d: DialogState | null): void {
    if (!d) return;
    if (this.state.dialog === d) this.closeDialog();
    else if (this.state.dialogBehind === d) this.set({ dialogBehind: null });
  }

  /**
   * Tell the owner something (work that finished late, such as a picture read to import) without
   * closing what they are working in: the window open now, whatever it is (a story document being
   * typed, the sprite sheet window, a drawing), waits under the notice, what was done in it and all,
   * and comes back when the notice is closed. When a window waits under another already (a
   * question over a drawing), it is only said, so neither is replaced.
   */
  noticeOver(title: string, message: string): void {
    const { dialog, dialogBehind } = this.state;
    if (!dialog) this.openDialog({ kind: 'notice', title, message });
    else if (dialogBehind) this.log('warning', `${title}: ${message}`, true);
    // The keyboard stays in that window: what the owner is typing goes on there, and no key presses the notice's OK.
    else this.set({ dialog: { kind: 'notice', title, message, late: true }, dialogBehind: dialog });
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
        if (this.state.project) await this.db?.clearAutosave(this.state.project.id, { tab: this.tabId }).catch(() => {});
        this.set({ savedProject: this.state.project });
        then();
      },
    });
  }

  // ------------------------------------------------------------ startup and projects

  async init(dbName?: string): Promise<void> {
    this.listenToOtherTabs();
    try {
      this.db = await ProjectStore.open(dbName);
      this.versions.open(dbName); // RECOV: Version History's own database, next to it
      await this.refreshProjects();
    } catch (e) {
      this.log('error', `Browser storage is not available, so projects cannot be saved: ${(e as Error).message}`, true);
    }
    this.set({ ready: true });
    const last = localStorage.getItem(LS_LAST);
    // (Not over a project a script opened while storage was opening.)
    if (this.db && last && !this.state.project && this.state.settings.reopenLast && this.state.projects.some((p) => p.id === last)) {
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

  /**
   * Browser storage, waiting while it is still opening (a fresh browser profile can take a while),
   * up to `limitMs`. Throws with the reason when it is not there.
   */
  private async storage(limitMs = 30_000): Promise<ProjectStore> {
    const until = Date.now() + limitMs;
    while (!this.db && !this.state.ready && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
    if (this.db) return this.db;
    throw new Error(
      this.state.ready
        ? 'Browser storage is not available, so projects cannot be saved or opened. (A private window, or a full disk, can cause this.)'
        : `Browser storage did not open within ${limitMs / 1000} seconds. Reload the page and try again.`,
    );
  }

  /**
   * Waits while browser storage is still opening (see storage()), and while the list of projects is read from it just
   * after (`ready`); rejects with the reason when it is not there.
   */
  async storageReady(limitMs = 30_000): Promise<void> {
    const until = Date.now() + limitMs;
    await this.storage(limitMs);
    // TSAVE-4: storage is open before its list of projects has been read. sfm.openProject, called in between, waited
    // for this and then for itself again with no pause, so the list could never be read and the tab stopped answering.
    while (!this.state.ready && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
    if (!this.state.ready) throw new Error(`Browser storage did not open within ${limitMs / 1000} seconds. Reload the page and try again.`);
  }

  /** Make a project from a template, save it right away and open it. */
  async createProject(name: string, template: TemplateId): Promise<void> {
    const project = createProjectFromTemplate(name.trim() || 'Untitled Project', template);
    await (await this.storage()).save(project, this.thumbnailer?.(project));
    this.log('success', `Created project "${project.name}".`, true);
    await this.refreshProjects();
    this.loadIntoEditor(project);
  }

  private loadIntoEditor(project: Project, storedAt: number | null = project.updatedAt): void {
    const levelId = project.levels.some((l) => l.id === project.settings.startLevelId) ? project.settings.startLevelId : project.levels[0].id;
    // Unsaved changes of the project open until now (a script opened another one without asking)
    // keep their recovery copy, so the app offers them back when that project is opened again.
    if (this.dirty) void this.flushAutosave(true);
    else this.cancelAutosave();
    // A request still running is bound to the project open until now: it ends here (see dropBatch).
    this.dropBatch();
    this.storedAt = storedAt;
    // Pictures, sounds and frames of the projects open before are let go; this one's are kept.
    const keep = new Set(project.assets.map((a) => a.file ?? a.id));
    for (const k of [...this.art.keys()]) if (!keep.has(k)) this.art.delete(k);
    for (const k of [...this.soundFiles.keys()]) if (!keep.has(k)) this.soundFiles.delete(k);
    for (const k of [...this.frames.keys()]) if (!keep.has(k.slice(0, k.indexOf('|')))) this.frames.delete(k);
    // A drawing being made stays open, unsaved drawing and all, when the tab goes on with another version of
    // the project (the one saved in another tab, or "Save mine as a copy").
    const open = this.state.dialogBehind ?? this.state.dialog;
    const drawing = open && isDrawingWindow(open) ? open : null;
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
      dialog: drawing,
      dialogBehind: null,
    });
    localStorage.setItem(LS_LAST, project.id);
    // TSAVE: the timed save counts from when the project was opened (or made).
    this.savedAt = Date.now();
    this.startTimedSave();
    this.tell({ kind: 'open', id: project.id });
    this.holdOpenLock(project.id);
    void this.loadArt(project);
    // The map view is fitted by MapCanvas once it knows its real size.
  }

  // ------------------------------------------------------------ the project's own pictures

  /**
   * Files that could not be read ("project id/file key"): not stored, or a picture that does not
   * decode. They are not tried again (syncArt would ask for them again and again) until the
   * asset's file key changes, as it does when its picture or sound is replaced.
   */
  private artFailed = new Set<string>();

  /** Read and decode the project's pixel art (and fetch its sounds) from browser storage. */
  private async loadArt(project: Project): Promise<void> {
    // A sky picture is a picture too (it was fetched as a sound before: never shown, never playable).
    const isPicture = (a: AssetMeta) => a.kind === 'texture' || a.kind === 'sprite' || a.kind === 'sky';
    const failed = (a: AssetMeta) => this.artFailed.has(`${project.id}/${a.file ?? a.id}`);
    // (Tunes made in the app have no file: their recipe is all there is.)
    const wanted = project.assets.filter(
      (a) => !failed(a) && (isPicture(a) ? !this.art.has(a.file ?? a.id) : hasStoredFile(a) && !this.soundFiles.has(a.file ?? a.id)),
    );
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
      if (!bytes) {
        this.artFailed.add(`${project.id}/${key}`);
        continue;
      }
      if (!isPicture(a)) {
        this.soundFiles.set(key, bytes);
        continue;
      }
      const img = await decodeImage(bytes, a.mime);
      if (img) this.art.set(key, img);
      else {
        this.artFailed.add(`${project.id}/${key}`);
        const big = await pictureTooBig(bytes);
        if (big && this.state.project?.id === project.id) this.log('warning', tooBigNote(a.name, big), true);
      }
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
      if (a.kind !== 'texture' && a.kind !== 'sprite' && a.kind !== 'sky') continue;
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
    // Pictures loaded or changed: the Weapon Studio weapons drawn with them too.
    this.syncWeapons();
  }

  private weaponArt = weaponArtSource((a) => this.art.get(a.file ?? a.id) ?? null);
  /** Make the open project's Weapon Studio weapons the game's (src/weaponstudio/engine.ts); cheap when nothing changed. */
  private syncWeapons(): void {
    registerProjectWeapons(this.state.project, this.weaponArt);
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
    const asCaller = this.caller();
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
    if (!this.stillOpen(p, 'Nothing was copied')) return 0;
    for (const c of copies) {
      if (isMadeMusic(c)) continue;
      const data = bytes.get(c.file!)!;
      if (c.kind === 'sound' || c.kind === 'music') this.soundFiles.set(c.file!, data);
      else {
        const img = await decodeImage(data, c.mime);
        if (img) this.art.set(c.file!, img);
      }
    }
    if (!(await this.whenNotDrawing(p, 'Nothing was copied'))) return 0;
    if (!asCaller(() => this.edit(`Copy ${copies.length} from "${other.name}"`, (proj) => ({ ...proj, assets: [...proj.assets, ...copies] })))) return 0;
    this.log(
      'success',
      `Copied ${copies.length} picture${copies.length === 1 ? '' : 's'} and sound${copies.length === 1 ? '' : 's'} from "${other.name}".`,
      true,
    );
    return copies.length;
  }

  // ------------------------------------------------------------ bringing in parts of another project

  /** Read another project (a backup or an exported game) and offer its maps, campaigns, episodes and story to import. */
  async importPartsFile(file: Blob, fileName: string): Promise<void> {
    // It opens only in place of the window it was chosen in (or none): a window the owner opened
    // while the file was read is never replaced or closed (see noticeOver).
    const from = this.state.dialog;
    try {
      const source = await readImportSource(new Uint8Array(await file.arrayBuffer()));
      if (this.state.dialog === from) this.openDialog({ kind: 'import-parts', source, fileName });
      else
        this.noticeOver(
          'The file was not opened',
          `"${fileName}" was not opened, so that the window you opened meanwhile stays as it is, with what you did in it. Close that window, then choose the file again.`,
        );
    } catch (e) {
      const msg = e instanceof ProjectError ? e.message : `Could not read "${fileName}".`;
      this.noticeOver('Could not read that file', msg);
    }
  }

  /** Another project saved in this browser, to import from (null: it is gone or cannot be read; lastError-style note logged). */
  async importSourceFromProject(id: string): Promise<ImportSource | null> {
    const db = this.requireDb();
    if (id === this.state.project?.id) return null;
    try {
      const { project, repairs } = await db.load(id);
      return { project, repairs, files: await db.getFiles(id) };
    } catch {
      return null;
    }
  }

  /** Open the import window for another project saved in this browser. */
  async importPartsFromProject(id: string): Promise<boolean> {
    const from = this.state.dialog;
    const source = await this.importSourceFromProject(id);
    if (!source) {
      this.noticeOver('Could not read that project', 'That project could not be opened. It may have been deleted in another tab.');
      return false;
    }
    if (this.state.dialog !== from) return false; // a window opened meanwhile stays as it is
    this.openDialog({ kind: 'import-parts', source, fileName: source.project.name });
    return true;
  }

  /** What importing `pick` (left out: everything) from `source` would bring in; nothing changes. */
  async planImportFrom(source: ImportSource, pick?: ImportPick): Promise<ImportPlan | null> {
    const p = this.state.project;
    if (!p) return null;
    const files = await this.projectFiles();
    return planImport(p, source, pick, (a) => files.get(a.file ?? a.id) ?? null);
  }

  /**
   * Import maps, campaigns, episodes, story sequences and documents from another project into this one (one
   * undoable step); `pick` left out: everything. What they use comes too (see project/importing.ts): nothing here is
   * replaced, a name already used here gets " (Imported)", and a picture or sound already here byte for byte is not
   * copied again. All or nothing: when it cannot finish, the files it stored are taken out again and the project is
   * as it was. Returns how many parts came in (0: none).
   */
  async importParts(
    source: ImportSource,
    pick?: { levels?: readonly string[]; episodes?: readonly string[]; campaigns?: readonly string[]; sequences?: readonly string[]; documents?: readonly string[] },
  ): Promise<number> {
    const p = this.state.project;
    if (!p) return 0;
    const src = source.project;
    const plan = await this.planImportFrom(source, pick);
    if (!plan || !plan.preview.count) return 0;
    if (!this.stillOpen(p, 'Nothing was imported')) return 0;
    const tooBig = projectTooBig(this.state.project!, { levels: [...this.state.project!.levels, ...plan.levels] });
    if (tooBig) return this.refuseTooBig(tooBig) || 0;
    const asCaller = this.caller();
    const db = this.requireDb();
    let stored = false;
    let committed = false;
    // Undo what was done so far: the files stored for it are taken out again.
    const rollBack = async () => {
      if (stored) await db.deleteFiles(p.id, plan.files.keys()).catch(() => {});
      for (const k of plan.files.keys()) {
        this.art.delete(k);
        this.soundFiles.delete(k);
      }
    };
    try {
      if (plan.files.size) {
        stored = true;
        await db.putFiles(p.id, plan.files);
      }
      if (!this.stillOpen(p, 'Nothing was imported')) return (await rollBack(), 0);
      for (const a of plan.assets) {
        if (!a.file) continue; // a tune made in the app
        const data = plan.files.get(a.file)!;
        if (a.kind === 'sound' || a.kind === 'music') this.soundFiles.set(a.file, data);
        else {
          const img = await decodeImage(data, a.mime);
          if (img) this.art.set(a.file, img);
        }
      }
      if (!(await this.whenNotDrawing(p, 'Nothing was imported'))) return (await rollBack(), 0);
      const count = plan.preview.count;
      let repairs: string[] = [];
      const added = asCaller(() =>
        this.edit(`Import ${count} part${count === 1 ? '' : 's'} from "${src.name}"`, (proj) => {
          // Run it through the same checks as any loaded project, so nothing broken gets in.
          const checked = normalizeProject(JSON.parse(serializeProject(applyImport(proj, plan))));
          repairs = checked.repairs;
          return checked.project;
        }),
      );
      if (!added) return (await rollBack(), 0);
      committed = true;
      this.log('success', `Imported ${importSummary(plan.preview)} from "${src.name}".`, true);
      if (repairs.length)
        this.openDialog({ kind: 'notice', title: 'Imported with repairs', message: `Some parts from "${src.name}" needed fixing:`, items: repairs });
      return count;
    } catch (e) {
      if (committed) throw e;
      await rollBack();
      if (this.scriptCalls > 0) throw e;
      this.noticeOver('The import did not work', `Nothing was imported, and the project is as it was: ${(e as Error).message}`);
      return 0;
    }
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
    const asCaller = this.caller();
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
    if (!this.stillOpen(p, `"${fileName}" was not added`)) return null;
    const db = this.requireDb();
    const id = makeId('snd');
    const key = `${id}.${Date.now().toString(36)}`;
    await db.putFiles(p.id, new Map([[key, bytes]]));
    // The file went with the project open when the sound was chosen: it must not land in another one.
    // (And a sound finished while the owner holds the mouse is added when they let go.)
    if (!(await this.whenNotDrawing(p, `"${fileName}" was not added`))) return null;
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
    if (!asCaller(() => this.edit(`Add sound "${meta.name}"`, (proj) => ({ ...proj, assets: [...proj.assets, meta] })))) {
      this.log('error', `"${meta.name}" could not be added.`, true);
      return null;
    }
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
      // QSV-1: right after the title, where reading a file puts it (a saved project reads back byte for byte).
      const { title, titleMusic: _old, ...rest } = s;
      return id ? { title, titleMusic: id, ...rest } : { title, ...rest };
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

  /**
   * Environmental audio (Game settings → Sounds): hear a sound as the player would hear their own in a typical place
   * of a kind, with the game's reverb, quality and the sound's tweaks. `id`: a game sound, a sound preset or a weapon
   * sound preset.
   */
  previewSoundInRoom(id: string, room: RoomType, own?: SoundTweak): void {
    this.previewAudio?.stop();
    this.previewAudio = null;
    try {
      this.previewCtx ??= new AudioContext();
      const ctx = this.previewCtx;
      if (ctx.state === 'suspended') void ctx.resume();
      const pv = roomPreview(ctx, ctx.destination, room, this.state.project?.settings.audio);
      const sounds = new Sounds(ctx);
      sounds.env = pv.sink;
      const place = pv.place(id, undefined, own);
      if (GAME_SOUNDS.some((s) => s.id === id)) sounds.play(id as SoundId, 0, place);
      else if (WEAPON_SOUNDS.some((s) => s.id === id)) sounds.weapon(id, { place });
      else sounds.preset(id, { place });
      // The reverb tail rings out, then its nodes go.
      setTimeout(() => pv.dispose(), 9000);
      this.set({ previewing: `room:${id}` });
      setTimeout(() => this.state.previewing === `room:${id}` && this.set({ previewing: null }), 1200);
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
        message: 'The browser did not let Simple FPS Maker - Retro use a microphone. Check that one is connected, and allow it when the browser asks.',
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
    kind: 'texture' | 'sprite' | 'sky';
    category?: 'wall' | 'floor' | 'ceiling';
    canvas: HTMLCanvasElement;
    /** Sprite sheet, adjustments, scale, how the Asset Studio made it; absent fields are dropped, except a texture keeps its scale. */
    extra?: Pick<AssetMeta, 'sheet' | 'adjust' | 'scale' | 'pixelArt' | 'studio' | 'gen'>;
  }): Promise<string | null> {
    const p = this.state.project;
    if (!p) return null;
    const asCaller = this.caller();
    const db = this.requireDb();
    const id = o.id ?? makeId(o.kind === 'texture' ? 'tex' : o.kind === 'sky' ? 'sky' : 'spr');
    const bytes = await encodePng(o.canvas);
    const file = `${id}.${Date.now().toString(36)}`;
    await db.putFiles(p.id, new Map([[file, bytes]]));
    if (!(await this.whenNotDrawing(p, `"${o.name}" was not added`))) return null;
    this.art.set(file, cloneCanvas(o.canvas));
    const meta: AssetMeta = {
      id,
      name: o.name.trim().slice(0, 80) || (o.kind === 'texture' ? 'My texture' : o.kind === 'sky' ? 'My sky' : 'My sprite'),
      kind: o.kind,
      mime: 'image/png',
      size: bytes.length,
      width: o.canvas.width,
      height: o.canvas.height,
      file,
    };
    const old = this.state.project!.assets.find((a) => a.id === id);
    if (o.kind === 'texture') meta.category = o.category ?? 'wall';
    meta.pixelArt = true; // QSV-1: after the category, as reading a file orders them

    if (o.kind === 'texture' && old?.scale) meta.scale = old.scale;
    if (o.extra) {
      for (const [k, v] of Object.entries(o.extra) as [keyof AssetMeta, never][]) {
        if (v === undefined || v === false) delete meta[k];
        else meta[k] = v;
      }
    }
    const exists = !!old;
    const added = asCaller(() =>
      this.edit(exists ? `Edit "${meta.name}"` : `Add "${meta.name}"`, (proj) => ({
        ...proj,
        assets: exists ? proj.assets.map((a) => (a.id === id ? meta : a)) : [...proj.assets, meta],
      })),
    );
    if (!added) {
      this.log('error', `"${meta.name}" could not be added.`, true);
      return null;
    }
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

  /** ORIG: the source, creator and license of an imported file (empty parts left out; all empty removes them). */
  setArtCredit(id: string, credit: { source?: string; creator?: string; license?: string }): void {
    const c = normalizeCredit(credit);
    this.edit('Source and license', (p) => ({
      ...p,
      assets: p.assets.map((a) => (a.id !== id ? a : c ? { ...a, credit: c } : (({ credit: _c, ...rest }) => rest)(a))),
    }));
  }

  /** Open a saved project, offering to recover unsaved changes if any were left behind. */
  async openProject(id: string): Promise<void> {
    const db = await this.storage();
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
    // RECOV: opening repaired or upgraded it: the stored project as it was found goes into Version History first;
    // then the project as opened (when it differs from its newest version).
    const opened = loaded.project;
    void db
      .loadRaw(id)
      .then((raw) => {
        const v = (raw as { version?: number } | null)?.version;
        if (raw && (loaded.repairs.length || v !== opened.version))
          this.versions.beforeMigration(raw, opened, loaded.repairs.length ? 'Before Repairs When Opening' : 'Before Upgrading to This Version');
      })
      .catch(() => {})
      .finally(() => this.versions.opened(opened));
    // Unsaved changes left behind (the page was closed or crashed) are offered back, whatever
    // part of the project they are in: maps, name, settings, story, art or episodes. Each tab that
    // left some has a copy of its own, and each is offered; a tab still open with the project keeps its copy.
    const autos = await db.getAutosaves(id).catch((): Autosave[] => []);
    const saved = projectFingerprint(loaded.project);
    const same = autos.filter((a) => projectFingerprint(a.project) === saved);
    for (const a of same) await db.clearAutosave(id, { key: a.key }).catch(() => {});
    let left = autos.filter((a) => !same.includes(a));
    if (left.some((a) => a.tab && a.tab !== this.tabId)) {
      const alive = await this.tabsWith(id);
      // DQA-32: a tab that did not answer but whose lock is still held may have only just closed (the browser lets its
      // lock go a moment later): its copy is offered when the lock goes, not skipped until the project is next opened.
      const answered = new Set([...this.otherTabs].filter(([, open]) => open === id).map(([tab]) => tab));
      for (const a of left) if (a.tab && a.tab !== this.tabId && alive.has(a.tab) && !answered.has(a.tab)) this.offerWhenGone(id, a.tab, a.key, saved);
      left = left.filter((a) => !a.tab || !alive.has(a.tab));
    }
    const recover = left.reduceRight<DialogState | null>(
      (next, a, i) => ({
        kind: 'recover',
        projectName: loaded.project.name,
        savedAt: a.savedAt,
        recovered: a.project,
        key: a.key,
        tab: a.tab,
        base: a.base,
        here: !!a.tab && a.tab === this.tabId,
        ...(a.during ? { during: a.during } : {}),
        ...(left.length > 1 ? { n: i + 1, of: left.length } : {}),
        ...(next ? { next } : {}),
      }),
      null,
    );
    if (this.state.project?.id !== id) return; // another project was opened meanwhile
    if (loaded.repairs.length) {
      this.log('warning', `"${loaded.project.name}" needed repairs when it was opened.`);
      this.openDialog({
        kind: 'notice',
        title: 'Project repaired',
        message: 'Some parts of this project were damaged. They were fixed like this:',
        items: loaded.repairs,
        // Then the recovery copy, if there is one.
        ...(recover ? { next: recover } : {}),
      });
      return;
    }
    if (recover) this.openDialog(recover);
  }

  /** Accept the recovery copy: it becomes the open project, with unsaved changes. */
  acceptRecovery(recovered: Project): void {
    const current = this.state.project;
    if (!current) return;
    const d = this.state.dialog?.kind === 'recover' ? this.state.dialog : null;
    const level = recovered.levels.find((l) => l.id === this.state.levelId) ?? recovered.levels[0];
    const floorId = getFloor(level, this.state.floorId ?? '') ? this.state.floorId : defaultFloorId(level);
    const step = { project: current, levelId: this.state.levelId!, floorId: this.state.floorId, label: 'Recover unsaved changes' };
    // A request still running is bound to the version open until now: it ends here (see dropBatch),
    // and nothing it did or does is in the recovered version or its undo steps.
    this.dropBatch();
    this.set({
      project: recovered,
      past: [step],
      future: [],
      dialog: null,
      levelId: level.id,
      floorId,
      selection: { cells: [], things: [] },
    });
    // A save of them must still find out whether the project was saved elsewhere since they began
    // (the copy may be older than the saved project): then the owner is asked, nothing is replaced.
    this.storedAt = d?.base ?? recovered.updatedAt;
    // This tab's own recovery copy holds them now (or the save does); then the copy they came from can go.
    const from = d && d.tab !== this.tabId ? d.key : undefined;
    // RECOV-LOOP (owner P0, 2026-12-11: Recover showed the same window again at every start): recovering saves them at
    // once, so the project opens with them next time. The saved version they replace goes into Version History first;
    // when it cannot, or the copy may hold only part of a request (`during`), they stay unsaved, as before. A project
    // saved elsewhere since they began is asked about by the save itself (nothing is replaced without asking).
    const keptSaved = d?.during ? Promise.resolve(null) : this.versions.keep(current, 'destructive', 'Before Recovering Unsaved Changes', { skipSame: true });
    void keptSaved
      .then(async (kept) => {
        if (kept && this.state.project?.id === current.id && (await this.save())) {
          this.log('success', 'Recovered your unsaved changes and saved them.', true);
          return true;
        }
        this.log('success', 'Recovered your unsaved changes. Save to keep them.', true);
        return from ? this.flushAutosave(true) : false;
      })
      .then((ok) => (ok && from ? this.db?.clearAutosave(current.id, { key: from }) : undefined))
      .catch(() => {});
    if (d?.next) this.openDialog(afterRecovered(d.next));
  }

  /**
   * RECOV-LOOP (owner P0, 2026-12-11): the projects with unsaved work left behind (a recovery copy that differs from
   * the saved project), newest first, for the home screen's Recover window. Opening one offers the work back.
   */
  async unsavedWork(): Promise<{ id: string; name: string; savedAt: number }[]> {
    const db = this.db;
    if (!db) return [];
    const out: { id: string; name: string; savedAt: number }[] = [];
    for (const p of this.state.projects) {
      try {
        const copies = await db.getAutosaves(p.id);
        if (!copies.length) continue;
        const saved = projectFingerprint((await db.load(p.id)).project);
        const left = copies.filter((a) => projectFingerprint(a.project) !== saved);
        if (left.length) out.push({ id: p.id, name: p.name, savedAt: left[0].savedAt });
      } catch {
        // A project that cannot be read is listed by the project list itself (with its own message).
      }
    }
    return out.sort((a, b) => b.savedAt - a.savedAt);
  }

  async discardRecovery(): Promise<void> {
    const d = this.state.dialog?.kind === 'recover' ? this.state.dialog : null;
    const p = this.state.project;
    // RECOV: never gone for good: the copy is kept in Version History first (its clean-up keeps a few).
    // RECOV-R1: and it goes only when it was kept there (before, it went even when Version History could not keep it).
    const kept = d ? (await this.versions.keep({ ...d.recovered, id: p?.id ?? d.recovered.id }, 'emergency', 'Unsaved Changes From an Interrupted Session', { unsaved: true })) !== null : true;
    if (p && kept) await this.db?.clearAutosave(p.id, d?.key ? { key: d.key } : { tab: this.tabId }).catch(() => {});
    if (d) this.closeDialogIf(d);
    else this.closeDialog();
    if (kept) this.log('info', 'Opened the last saved version. The unsaved changes were kept in Version History (Recovery copy).');
    else this.log('warning', 'Opened the last saved version. The unsaved changes could not be kept in Version History, so their recovery copy stays: they are offered again next time.', true);
    if (d?.next) this.openDialog(d.next);
  }

  /** Keep the recovery copy offered as a project of its own; the open project is not touched. */
  async keepRecoveryAsCopy(): Promise<string | null> {
    const d = this.state.dialog?.kind === 'recover' ? this.state.dialog : null;
    const p = this.state.project;
    if (!d || !p) return null;
    this.closeDialog();
    const now = Date.now();
    const r = d.recovered;
    const name = `${r.name} (recovered)`;
    const copy: Project = {
      ...r,
      id: makeId('prj'),
      name,
      createdAt: now,
      updatedAt: now,
      settings: { ...r.settings, title: r.settings.title === r.name ? name : r.settings.title },
    };
    try {
      const db = this.requireDb();
      await db.putFiles(copy.id, await db.getFiles(p.id));
      await db.save(copy, this.thumbnailer?.(copy), this.tabId);
      if (d.key) await db.clearAutosave(p.id, { key: d.key });
      await this.refreshProjects();
      this.log('success', `Kept those unsaved changes as a new project, "${name}".`, true);
    } catch (e) {
      this.log('error', `Could not keep them as a new project: ${(e as Error).message}. They are offered again next time.`, true);
      return null;
    } finally {
      if (d.next) this.openDialog(d.next);
    }
    return copy.id;
  }

  /**
   * RECOV: put a restored version (Version History, see versionKeeper.restore) in place of the open project and save
   * it. Undo starts again from here, so undoing cannot mix the two versions. If it cannot be saved, the project is
   * put back exactly as it was (its changes, undo steps and all). Resolves true when it is in and saved.
   */
  async putVersion(restored: Project): Promise<boolean> {
    const s = this.state;
    if (!s.project || s.project.id !== restored.id || this.batch) return false;
    const before = { project: s.project, savedProject: s.savedProject, past: s.past, future: s.future, levelId: s.levelId, floorId: s.floorId };
    const level = restored.levels.find((l) => l.id === s.levelId) ?? restored.levels.find((l) => l.id === restored.settings.startLevelId) ?? restored.levels[0];
    const floorId = getFloor(level, s.floorId ?? '') ? s.floorId : defaultFloorId(level);
    this.set({ project: restored, past: [], future: [], levelId: level.id, floorId, selection: { cells: [], things: [] } });
    void this.loadArt(restored);
    let ok = false;
    try {
      ok = await this.save();
    } catch {
      ok = false;
    }
    if (!ok && this.state.project?.id === before.project.id) this.set({ ...before, selection: { cells: [], things: [] } });
    return ok;
  }

  /** RECOV: a saved project as it is stored (null when it cannot be read), e.g. to compare a version with. */
  async storedProject(id: string): Promise<Project | null> {
    try {
      return (await (await this.storage()).load(id)).project;
    } catch {
      return null;
    }
  }

  async openBackup(id: string): Promise<void> {
    try {
      const db = this.requireDb();
      const { project, savedAt } = await db.loadBackup(id);
      const stored = await db.summary(id);
      this.loadIntoEditor(project, stored?.updatedAt ?? null);
      this.set({ savedProject: null }); // marks it unsaved so the user decides to keep it
      this.log('warning', `Opened the backup from ${new Date(savedAt).toLocaleString()}. Save to make it the current copy.`, true);
    } catch (e) {
      this.log('error', (e as Error).message, true);
    }
  }

  closeProject(): void {
    this.guardUnsaved(() => {
      this.cancelAutosave();
      this.dropBatch(); // a request still running is bound to this project (see dropBatch)
      localStorage.removeItem(LS_LAST);
      this.storedAt = null;
      this.tell({ kind: 'open', id: null });
      this.holdOpenLock(null);
      // A tune or sound being listened to stops with the project.
      this.previewSound(null);
      this.set({ screen: 'home', project: null, savedProject: null, levelId: null, floorId: null, past: [], future: [] });
      void this.refreshProjects();
    }, 'close it');
  }

  /**
   * Save the open project. Changes made while it is being written are kept (unsaved). If it
   * was saved in another tab or window since this tab opened or saved it, nothing is replaced:
   * the owner is asked which version to keep (`force` keeps this one).
   */
  save(opts: { force?: boolean; quiet?: boolean } = {}): Promise<boolean> {
    if (!this.state.project) return Promise.resolve(false);
    this.settle();
    if (this.saveQueued) return this.saveQueued;
    if (this.saveRunning) {
      // Saving again while a save is being written (Ctrl+S twice): one more save after it, of what is open then.
      this.saveQueued = this.saveRunning.then((ok) => {
        this.saveQueued = null;
        return ok && this.dirty ? this.save(opts) : ok;
      });
      return this.saveQueued;
    }
    const run = this.saveNow(opts).finally(() => {
      if (this.saveRunning === run) this.saveRunning = null;
    });
    this.saveRunning = run;
    return run;
  }

  private saveRunning: Promise<boolean> | null = null;
  private saveQueued: Promise<boolean> | null = null;

  private async saveNow(opts: { force?: boolean; quiet?: boolean }): Promise<boolean> {
    const { project } = this.state;
    if (!project) return false;
    // The stored version these changes began from: only that one may be saved over (`force`: any),
    // or one this tab wrote itself since (a signing key saved meanwhile).
    const began = this.storedAt;
    this.set({ saving: true });
    const endTurn = await this.writeTurn();
    try {
      const db = await this.storage();
      const expect = opts.force ? null : this.knownVersion(project.id, began);
      // Drawn first, so nothing comes between checking what storage has and writing (one transaction):
      // of two tabs saving at the same moment, one saves and the other is asked.
      const thumbnail = this.thumbnailer?.(project);
      const saved = await db.saveChecked(project, expect, thumbnail, this.tabId);
      if (!saved) {
        this.set({ saving: false });
        if (opts.quiet) this.log('warning', `"${project.name}" was not saved by itself: it was saved in another tab or window meanwhile. Save it yourself to choose which to keep.`, true);
        else if (this.state.project?.id === project.id) this.askAboutOtherSave(project);
        else this.log('warning', `"${project.name}" was not saved: it was saved in another tab or window meanwhile.`, true);
        return false;
      }
      this.wroteHere.add(`${saved.id}@${saved.updatedAt}`);
      this.savedAt = Date.now();
      this.tell({ kind: 'saved', id: saved.id });
      const swap = () => this.remapHistory((e) => (e.project === project ? { ...e, project: saved } : e));
      if (this.state.project?.id !== project.id) {
        this.set({ saving: false }); // another project was opened meanwhile
      } else if (this.state.project === project) {
        this.cancelAutosave();
        this.storedAt = saved.updatedAt;
        for (const h of this.batch?.open ?? []) if (h.base === project) h.base = saved;
        // Swap in the saved object everywhere so undo history stays consistent.
        this.set({ project: saved, savedProject: saved, ...swap(), saving: false, autosavedAt: null });
      } else {
        // Changes made while it was being written stay open, unsaved, with a new recovery copy (saving cleared the old one).
        this.storedAt = saved.updatedAt;
        for (const h of this.batch?.open ?? []) if (h.base === project) h.base = saved;
        this.set({ savedProject: saved, ...swap(), saving: false });
        if (this.dirty && this.state.settings.autosave) this.scheduleAutosave();
      }
      if (!opts.quiet) this.log('success', `Saved "${saved.name}".`, true);
      void this.refreshProjects();
      this.askToKeepStorage();
      return true;
    } catch (e) {
      this.set({ saving: false });
      this.log('error', `Could not save: ${(e as Error).message}. Your changes are still open; try again or export a backup.`, true);
      return false;
    } finally {
      endTurn();
    }
  }

  /** This tab's writes of the project (a save, a signing key) take turns: see writeTurn. */
  private writeQueue: Promise<void> = Promise.resolve();
  /** Versions this tab wrote itself ("project id@updatedAt"): never taken for another tab's save. */
  private wroteHere = new Set<string>();

  /**
   * Wait for this tab's turn to write the project: one write at a time, each starting from what the
   * one before it wrote, so this tab's own writes never look like another tab's. Returns the
   * function that ends the turn.
   */
  private async writeTurn(): Promise<() => void> {
    let end!: () => void;
    const turn = new Promise<void>((r) => (end = r));
    const before = this.writeQueue;
    this.writeQueue = before.then(() => turn);
    await before;
    return end;
  }

  /** The stored version a write of project `id` may replace: `began` (when the change began), or a later one this tab wrote itself. */
  private knownVersion(id: string, began: number | null): number | null {
    const now = this.storedAt;
    return this.state.project?.id === id && now !== null && this.wroteHere.has(`${id}@${now}`) ? now : began;
  }

  /** The project was saved somewhere else (another tab or window) since this tab opened it: ask which version to keep. */
  private askAboutOtherSave(project: Project): void {
    this.log('warning', `"${project.name}" was not saved: it was saved in another tab or window after you opened it here.`, true);
    this.openDialog({
      kind: 'confirm',
      title: 'Saved somewhere else meanwhile',
      message: `"${project.name}" was saved in another tab or window after you opened it here. Saving here now would replace the version saved there. "Save mine as a copy" keeps both.`,
      confirmLabel: 'Save mine as a copy',
      onConfirm: () => {
        this.closeDialog();
        void this.saveAsCopy();
      },
      altLabel: 'Open the other copy (drop mine)',
      altDanger: true,
      onAlt: () => {
        this.closeDialog();
        void this.reloadTheirs(project.id);
      },
      moreLabel: 'Keep mine (replace the other)',
      onMore: () => {
        this.closeDialog();
        // RECOV: the version saved there goes into Version History before it is replaced.
        void this.versions
          .keepStored(project.id, 'destructive', 'Before Replacing a Version Saved in Another Tab')
          .then(() => this.save({ force: true }))
          .catch((e: Error) => this.log('error', `Nothing was replaced: the other version could not be kept first (${e.message}).`, true));
      },
    });
  }

  /** Save the open project as a new project (with its pictures and sounds) and go on with the copy. Returns its id. */
  async saveAsCopy(): Promise<string | null> {
    const p = this.state.project;
    if (!p) return null;
    const now = Date.now();
    const name = `${p.name} (copy)`;
    // An AI request still waiting ends as the copy opens (see dropBatch): the copy is made without what it changed so far.
    const b = this.batch;
    const mine = b?.async && b.outer.base?.id === p.id && b.parts.length ? this.rebase(b, b.outer.base, b.outer.seqAt, () => true).out : p;
    const copy: Project = {
      ...mine,
      id: makeId('prj'),
      name,
      createdAt: now,
      updatedAt: now,
      settings: { ...mine.settings, title: mine.settings.title === p.name ? name : mine.settings.title },
    };
    try {
      const db = this.requireDb();
      await db.putFiles(copy.id, await db.getFiles(p.id));
      await db.save(copy, this.thumbnailer?.(copy));
    } catch (e) {
      this.log('error', `Could not save a copy: ${(e as Error).message}`, true);
      return null;
    }
    if (this.state.project === p) this.set({ savedProject: p }); // the changes are safe in the copy
    this.loadIntoEditor(copy);
    await this.refreshProjects();
    this.log('success', `Saved your version as "${name}". The other version is still "${p.name}".`, true);
    return copy.id;
  }

  /** Drop the open project's unsaved changes and open what storage has now. */
  private async reloadTheirs(id: string): Promise<void> {
    // RECOV: the unsaved changes dropped here go into Version History first.
    const mine = this.state.project;
    // RECOV-R1: when they cannot be kept there, this tab's recovery copy of them stays (offered again, not deleted).
    const kept = mine?.id === id && this.dirty ? (await this.versions.keep(mine, 'destructive', "Unsaved Changes Dropped for the Other Tab’s Version", { unsaved: true })) !== null : true;
    if (this.state.project?.id === id) this.set({ savedProject: this.state.project });
    if (kept) await this.db?.clearAutosave(id, { tab: this.tabId }).catch(() => {});
    await this.openProject(id);
  }

  /**
   * Before an async method's last change: wait while the owner holds the mouse (a stroke takes no
   * other change until it ends), then check `p` is still the open project.
   */
  private async whenNotDrawing(p: Project, what: string): Promise<boolean> {
    while (this.inStroke) await new Promise((r) => setTimeout(r, 30));
    return this.stillOpen(p, what);
  }

  /** After an await: is `p` still the open project? If not, say what did not happen. */
  private stillOpen(p: Project, what: string): boolean {
    if (this.state.project?.id === p.id) return true;
    this.log('warning', `${what}: another project was opened meanwhile.`, true);
    return false;
  }

  // ------------------------------------------------------------ other tabs

  private listenToOtherTabs(): void {
    if (this.channel || typeof window === 'undefined' || typeof BroadcastChannel !== 'function') return;
    this.channel = new BroadcastChannel('simple-fps-maker');
    this.channel.onmessage = (e: MessageEvent) => this.heardFromTab(e.data as TabNote);
    window.addEventListener('pagehide', () => this.tell({ kind: 'open', id: null }));
    this.tell({ kind: 'hello', id: null });
  }

  private tell(note: Omit<TabNote, 'tab'>): void {
    try {
      this.channel?.postMessage({ ...note, tab: this.tabId });
    } catch {
      /* the channel is closed */
    }
  }

  private heardFromTab(n: TabNote): void {
    if (!n || typeof n.tab !== 'string' || n.tab === this.tabId) return;
    const mine = this.state.project?.id ?? null;
    if (n.kind === 'hello') {
      this.tell({ kind: 'here', id: mine });
      return;
    }
    if (n.kind === 'saved') {
      if (mine && n.id === mine)
        this.announce('warning', 'This project was just saved in another tab. If you save here too, you are asked which version to keep.');
      return;
    }
    const had = this.otherTabs.get(n.tab);
    this.otherTabs.set(n.tab, n.id);
    if (n.kind === 'open' && mine && n.id === mine) this.tell({ kind: 'here', id: mine });
    if (mine && n.id === mine && had !== mine)
      this.announce('warning', "This project is open in another tab too. Work on it in one tab only: a save in one tab can replace the other tab's work.");
  }

  /** Is this project open in another tab? */
  private async openElsewhere(id: string): Promise<boolean> {
    return (await this.tabsWith(id)).size > 0;
  }

  /**
   * While a project is open here, this tab holds a browser lock named after it and the tab. The browser lets
   * go of it when the tab closes or crashes, and keeps it while the tab is busy for a while (an export, a big
   * picture) and cannot answer the others in time: so a busy tab is never taken for a closed one (FXB-1).
   */
  private holdOpenLock(id: string | null): void {
    this.openLock?.();
    this.openLock = null;
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (!id || !locks?.request) return;
    const held = new Promise<void>((r) => (this.openLock = r));
    locks.request(`sfm-open~${id}~${this.tabId}`, () => held).catch(() => {});
  }

  /**
   * DQA-32: when the tab that left recovery copy `key` really goes (the browser grants its lock), offer the copy, if
   * this project is still open here, nothing else is being asked, and the copy still differs from the saved project.
   */
  private offerWhenGone(id: string, tab: string, key: string, saved: string): void {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (!locks?.request) return;
    locks
      .request(`sfm-open~${id}~${tab}`, async () => {})
      .then(async () => {
        const open = this.state.project;
        if (open?.id !== id || this.state.dialog) return;
        const db = this.db;
        if (!db) return;
        const a = (await db.getAutosaves(id).catch((): Autosave[] => [])).find((x: Autosave) => x.key === key);
        if (!a || projectFingerprint(a.project) === saved || this.state.project?.id !== id || this.state.dialog) return;
        this.openDialog({
          kind: 'recover',
          projectName: open.name,
          savedAt: a.savedAt,
          recovered: a.project,
          key: a.key,
          tab: a.tab,
          base: a.base,
          here: false,
          ...(a.during ? { during: a.during } : {}),
        });
      })
      .catch(() => {});
  }

  /** The other tabs that have this project open now. (Asks them, as a tab that closed may not have said so.) */
  private async tabsWith(id: string): Promise<Set<string>> {
    if (!this.channel) return new Set();
    this.otherTabs.clear();
    this.tell({ kind: 'hello', id: null });
    await new Promise((r) => setTimeout(r, 250));
    const out = new Set([...this.otherTabs].filter(([, open]) => open === id).map(([tab]) => tab));
    // And those too busy to answer: their lock is still held (holdOpenLock).
    const prefix = `sfm-open~${id}~`;
    const state = await navigator.locks?.query?.().catch(() => null);
    for (const l of state?.held ?? []) if (l.name?.startsWith(prefix) && l.name.slice(prefix.length) !== this.tabId) out.add(l.name.slice(prefix.length));
    return out;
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
    try {
      await this.requireDb().rename(id, clean);
    } catch (e) {
      this.openDialog({ kind: 'notice', title: 'This project cannot be renamed', message: (e as Error).message });
      return;
    }
    await this.refreshProjects();
    this.log('success', `Renamed project to "${clean}".`);
  }

  async duplicateStoredProject(id: string): Promise<void> {
    const src = this.state.projects.find((p) => p.id === id);
    let copy;
    try {
      copy = await this.requireDb().duplicate(id, `${src?.name ?? 'Project'} (copy)`);
    } catch (e) {
      this.openDialog({ kind: 'notice', title: 'This project cannot be copied', message: (e as Error).message });
      return;
    }
    await this.refreshProjects();
    this.log('success', `Duplicated as "${copy.name}".`, true);
  }

  deleteStoredProject(id: string): void {
    const src = this.state.projects.find((p) => p.id === id);
    const run = async () => {
      this.closeDialog();
      // Its pictures and sounds would go too, from under the tab that has it open.
      if (await this.openElsewhere(id)) {
        this.openDialog({ kind: 'notice', title: 'This project is open in another tab', message: 'Close it in the other tab first, then delete it here.' });
        return;
      }
      // RECOV: its last saved version goes into Version History first, so Recover Project can bring it back.
      // (Deleting still goes ahead when it cannot be kept, e.g. with storage full: deleting is how space is freed. Said so.)
      // RECOV-R9: and its unsaved recovery copies too (deleting the project deletes them; before, they were simply gone).
      for (const a of await this.requireDb().getAutosaves(id).catch((): Autosave[] => []))
        await this.versions.keep({ ...a.project, id }, 'emergency', 'Unsaved Changes Before Deleting the Project', { unsaved: true });
      const kept = await this.versions.keepStored(id, 'destructive', 'Before Deleting the Project', true).then(
        (m) => m !== null,
        () => false,
      );
      await this.requireDb().delete(id);
      if (!kept) this.log('warning', `"${src?.name ?? 'The project'}" could not be kept in Version History first: only its older versions there, if it has any, can bring it back.`, true);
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
      message: `"${src?.name}" will be removed from this browser. Its last version stays in Version History, so "Recover a project" on this screen can bring it back until you delete its versions there. To keep a copy outside this browser, export a backup file first.`,
      confirmLabel: 'Delete Project',
      danger: true,
      onConfirm: () => void run(),
    });
  }

  /** The open project as package bytes (.sfm), with its own pictures and sounds, unsaved changes included. */
  async packageBytes(): Promise<{ name: string; bytes: Uint8Array }> {
    const project = this.state.project;
    if (!project) throw new Error('No project is open.');
    const files = await (await this.storage()).getFiles(project.id);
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
  async importPackage(file: Blob, fileName = 'file', opts: { open?: boolean; asCopy?: boolean } = {}): Promise<{ id: string; repairs: string[] } | null> {
    const db = await this.storage();
    let pkg;
    try {
      pkg = await readAnyProject(new Uint8Array(await file.arrayBuffer()));
    } catch (e) {
      const msg = e instanceof ProjectError ? e.message : `Could not read "${fileName}".`;
      this.log('error', `Import failed: ${msg}`, true);
      this.openDialog({ kind: 'notice', title: 'Import failed', message: msg });
      return null;
    }
    // A picture too big for the app stays in the file but is not shown: said with the repairs.
    for (const a of pkg.project.assets) {
      const data = a.kind === 'texture' || a.kind === 'sprite' || a.kind === 'sky' ? pkg.files.get(a.file ?? a.id) : undefined;
      const big = data ? await pictureTooBig(data) : null;
      if (big) pkg.repairs.push(tooBigNote(a.name, big));
    }
    let asked: DialogState | null = null; // the question asked below, if one was
    const finish = async (project: Project) => {
      this.closeDialogIf(asked);
      await db.putFiles(project.id, pkg.files);
      await db.save(project, this.thumbnailer?.(project));
      await this.refreshProjects();
      // EXPM: an older file brought up to date says so (not a repair: nothing was lost).
      const migrated = pkg.migrations?.length ? ` ${pkg.migrations.join(' ')}` : '';
      this.log('success', `Imported "${project.name}".${migrated}`, true);
      if (opts.open && !this.state.project) await this.openProject(project.id);
      if (pkg.repairs.length)
        this.openDialog({
          kind: 'notice',
          title: 'Imported with repairs',
          message: `"${project.name}" was imported. Some parts needed fixing:`,
          items: pkg.repairs,
        });
      return { id: project.id, repairs: pkg.repairs };
    };
    const asCopy = (): Project => {
      const now = Date.now();
      return { ...pkg.project, id: makeId('prj'), name: `${pkg.project.name} (imported)`, createdAt: now, updatedAt: now };
    };
    const existing = await db.summary(pkg.project.id);
    if (!existing) return finish(pkg.project);
    // Scripts never wait for a question: the import is added as a copy.
    if (opts.asCopy) return finish(asCopy());
    this.openDialog({
      kind: 'import-conflict',
      existingName: existing.name,
      onCopy: () => void finish(asCopy()),
      onReplace: () => {
        if (this.state.project?.id === pkg.project.id) {
          this.log('warning', 'Close the project before replacing it with an import.', true);
          this.closeDialog();
          return;
        }
        // Later than the copy it replaces: a tab with that project open is asked before saving over the import.
        // RECOV: the project replaced goes into Version History first; nothing is replaced if it cannot be kept.
        void this.versions
          .keepStored(existing.id, 'destructive', 'Before Replacing With an Imported File')
          .then(() => finish({ ...pkg.project, updatedAt: Math.max(Date.now(), existing.updatedAt + 1) }))
          .catch((e: Error) => {
            this.closeDialogIf(asked);
            this.log('error', `Nothing was replaced: the project there now could not be kept first (${e.message}).`, true);
          });
      },
    });
    asked = this.state.dialog;
    return null;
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
      if (project && sameProject && wasDirty) void this.db.clearAutosave(project.id, { tab: this.tabId }).catch(() => {});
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

  /**
   * Write the recovery copy now (also called when the page is being closed). `force`: even with
   * autosave turned off (a script is about to open another project over unsaved changes).
   */
  async flushAutosave(force = false): Promise<boolean> {
    this.cancelAutosave();
    const { project } = this.state;
    if (!this.db || !project || !this.dirty || (!this.state.settings.autosave && !force)) return false;
    try {
      // This tab's own copy, marked with the saved version its changes began from.
      // RECOV: one written while an AI or script request still runs says so: it may hold only part of it.
      const at = await this.db.saveAutosave(project, { tab: this.tabId, base: this.storedAt, during: this.asyncBatch });
      if (this.state.project === project) this.set({ autosavedAt: at });
      return true;
    } catch (e) {
      this.log('warning', `Could not write the recovery copy: ${(e as Error).message}`);
      return false;
    }
  }

  // ------------------------------------------------------------ editing and history

  /**
   * New objects in place of undo steps (a save or a signing key changes the projects in them). The
   * batch waiting keeps knowing which steps are the owner's own (see finishBatch), so its failure
   * still takes only its own changes out of them.
   */
  private remapHistory(fn: (e: HistoryEntry) => HistoryEntry): Pick<EditorState, 'past' | 'future'> {
    const moved = new Map<HistoryEntry, HistoryEntry>();
    const map = (list: HistoryEntry[]) =>
      list.map((e) => {
        const n = fn(e);
        if (n !== e) moved.set(e, n);
        return n;
      });
    const out = { past: map(this.state.past), future: map(this.state.future) };
    const b = this.batch;
    if (b) {
      // The owner's steps no longer in the history too, and the projects their steps made.
      b.hand = b.hand.map((e) => moved.get(e) ?? fn(e));
      b.made = b.made.map((m, i) => {
        const after = fn({ ...b.hand[i], project: m.after }).project;
        return after === m.after ? m : { ...m, after };
      });
    }
    return out;
  }

  /** A change would make the project too big: a script gets an error, the owner a note. */
  private refuseTooBig(why: string): false {
    if (this.scriptCalls > 0) throw new Error(why);
    this.log('warning', why, true);
    return false;
  }

  /** Apply one undoable change to the project. */
  edit(label: string, fn: (p: Project) => Project, levelId = this.state.levelId ?? ''): boolean {
    const { project } = this.state;
    if (!project || this.strokeBase) return false;
    // A request whose project was replaced while it waited changes nothing in the one open now (see dropBatch);
    // nor does a script while the owner is asked whether to recover unsaved changes (this version may be replaced).
    if (this.scriptCalls > 0 && (this.dropped.size || this.askingToRecover)) return false;
    // Editing held back (an AI batch waiting, a locked map): refused, with a note (see holdEditing).
    if (this.heldBack(label)) return false;
    const next = fn(project);
    if (next === project) return false;
    if (this.heldBack(label, (id) => levelById(project, id) !== levelById(next, id)) || this.heldByRule(label, project, next, levelId)) return false;
    // No change may take the project past what it can hold (every way to add maps or cells comes here).
    const tooBig = projectTooBig(project, next);
    if (tooBig) return this.refuseTooBig(tooBig);
    if (this.apart && this.apart.base.id === project.id) {
      // A batch run apart (see runApart): one undo step when it ends.
      this.set({ project: next });
      return true;
    }
    let b = this.batch;
    if (b && b.outer.base?.id !== project.id) {
      // Never into a project other than its own (opening one ends it first: see loadIntoEditor).
      this.dropBatch();
      b = null;
      if (this.scriptCalls > 0) return false;
    }
    if (b) {
      // Inside a batch every change joins one undo step, made when the batch ends.
      if (!b.started || b.outer.base === project) Object.assign(b, { started: true, levelId, floorId: this.state.floorId });
      if (b.async) this.notePart(b, project, next);
      this.set({ project: next });
      return true;
    }
    // RECOV: a risky change (generating, every map, checkpoints, an import, deleting a map…) must pass its check,
    // and the project from before it goes into Version History (versionKeeper.ts).
    if (!this.versions.admit(label, project, next)) return false;
    const past = [...this.state.past, { project, levelId, floorId: this.state.floorId, label }].slice(-HISTORY_LIMIT);
    this.set({ project: next, past, future: [] });
    return true;
  }

  /** CKGEN: work waiting to put derived numbers in (see amendDerived), done at once before a save, a play or an export. */
  readonly settlers = new Set<() => void>();

  settle(): void {
    for (const f of this.settlers) f();
  }

  /**
   * CKGEN (owner checkpoint spec Block 7): put numbers worked out from the map into the project, with no undo step of
   * their own (checkpoints numbered by the player's path belong to the change that made them due: undo goes back past
   * both, and redo keeps working). Only when nothing else is going on (no batch, stroke, batch run apart or question
   * about recovering); false: not now, try again later. `clean`: a project with no unsaved changes stays so (an old
   * project numbered as it opens).
   */
  amendDerived(fn: (p: Project) => Project, clean = false): boolean {
    const { project, savedProject } = this.state;
    if (!project || this.strokeBase || this.batch || this.apart || this.askingToRecover) return false;
    const next = fn(project);
    if (next === project) return true;
    this.set({ project: next, ...(clean && savedProject === project ? { savedProject: next } : {}) });
    return true;
  }

  /**
   * Start a batch: every change until endBatch() becomes ONE undo step called `label`
   * (an AI request, a scripted build). A batch started inside a batch joins the outer one.
   * Returns the batch, to end exactly this one (an async batch may end after others began).
   */
  beginBatch(label: string): BatchHandle {
    const project = this.state.project;
    const b = this.batch;
    if (b) {
      const h: BatchHandle = {
        label,
        root: b,
        parent: this.currentHandle(b),
        base: project,
        async: false,
        partsAt: b.parts.length,
        handAt: b.hand.length,
        seqAt: b.tick,
      };
      const last = b.parts.at(-1);
      if (last) last.sealed = true;
      b.open.push(h);
      return h;
    }
    const root = {
      label,
      levelId: this.state.levelId ?? '',
      floorId: this.state.floorId,
      started: false,
      open: [],
      parts: [],
      hand: [],
      made: [],
      tick: 0,
      async: false,
      outerOk: false,
      finished: false,
      closed: false,
      ok: null,
      recorded: false,
      error: null,
    } as unknown as BatchRoot;
    const h: BatchHandle = { label, root, parent: null, base: project, async: false, partsAt: 0, handAt: 0, seqAt: 0 };
    root.outer = h;
    root.open.push(h);
    this.batch = root;
    return h;
  }

  /**
   * End a batch (the innermost one when none is given). `keep` false takes back what that
   * batch changed (no undo step). When the outermost batch, and every batch inside it, has
   * ended having changed the project, its one undo step is added and the project from before
   * its changes is returned; otherwise null.
   */
  endBatch(keep: boolean, handle?: BatchHandle): Project | null {
    const h = handle ?? this.batch?.open.at(-1);
    if (!h) return null;
    const b = h.root;
    const i = b.open.indexOf(h);
    if (i < 0) return null;
    b.open.splice(i, 1);
    const last = b.parts.at(-1);
    if (last) last.sealed = true;
    if (b.finished) {
      // Ended early by the owner, or its outer batch failed, or its project was replaced (see dropBatch).
      if (!b.open.length) this.dropped.delete(b);
      return null;
    }
    if (h === b.outer) {
      if (!keep || !b.open.length) return this.finishBatch(b, keep);
      // Batches begun inside it still run: it finishes with the last of them.
      b.outerOk = true;
      b.async = true;
      return null;
    }
    if (!keep) this.takeBackInner(b, h);
    return b.open.length ? null : this.finishBatch(b, b.outerOk);
  }

  get inBatch(): boolean {
    return !!this.batch;
  }

  /** The label of an async batch still running (an AI request waiting for something), or null. */
  get asyncBatch(): string | null {
    return this.batch?.async ? this.batch.label : null;
  }

  /** A batch's function is running right now (not waiting): sfm.batch calls made now are inside it. */
  get inBatchCode(): boolean {
    return this.batchRunning.length > 0;
  }

  /** A batch running apart (see runApart). */
  private apart: { base: Project; levelId: string; floorId: string | null } | null = null;

  /**
   * Run a batch that does not wait while another batch waits (other code's request): its changes
   * become one undo step of their own, kept apart like the owner's work, so the waiting batch
   * failing does not take them back. If fn throws, or `refuse` says no to what it returned, its
   * changes are taken back. `before`: the project from before them, if it changed.
   */
  runApart<T>(label: string, fn: () => T, refuse?: (out: T) => boolean): { out: T; before: Project | null; refused: boolean } {
    const base = this.state.project;
    const back = () => {
      if (base && this.state.project !== base && this.state.project?.id === base.id) this.set({ project: base });
    };
    if (this.apart || !base) {
      // A batch inside it: part of it.
      try {
        const out = fn();
        if (refuse?.(out)) {
          back();
          return { out, before: null, refused: true };
        }
        return { out, before: null, refused: false };
      } catch (e) {
        back();
        throw e;
      }
    }
    this.apart = { base, levelId: this.state.levelId ?? '', floorId: this.state.floorId };
    let out: T;
    try {
      out = fn();
    } catch (e) {
      this.apart = null;
      back();
      throw e;
    }
    const a = this.apart;
    this.apart = null;
    if (refuse?.(out)) {
      back();
      return { out, before: null, refused: true };
    }
    const now = this.state.project;
    if (!now || now === base || now.id !== base.id) return { out, before: null, refused: false };
    const entry = { project: base, levelId: a.levelId, floorId: a.floorId, label };
    this.noteHand(entry, now);
    this.set({ past: [...this.state.past, entry].slice(-HISTORY_LIMIT), future: [] });
    return { out, before: base, refused: false };
  }

  /** Run a batch's function: changes made while it runs are that batch's. */
  runBatch<T>(h: BatchHandle, fn: () => T): T {
    this.batchRunning.push(h);
    try {
      return fn();
    } finally {
      this.batchRunning.pop();
    }
  }

  /**
   * For an async method: what it changes after an await is the change of whoever called it. Called
   * at its start; a script's call (window.sfm) stays the script's, though the owner may work
   * meanwhile and only the script's own code that runs right now counts as the script.
   */
  private caller(): <T>(fn: () => T) => T {
    const script = this.scriptCalls > 0;
    return (fn) => (script ? this.asScript(fn, false) : fn());
  }

  /**
   * Run a call made by a script (window.sfm). Changes made meanwhile are the script's, not the
   * owner's. `untilSettled`: an async call counts until its promise settles.
   */
  asScript<T>(fn: () => T, untilSettled = true): T {
    this.scriptCalls++;
    let out: T;
    try {
      out = fn();
    } catch (e) {
      this.scriptCalls--;
      throw e;
    }
    if (untilSettled && out instanceof Promise) return out.finally(() => this.scriptCalls--) as T;
    this.scriptCalls--;
    return out;
  }

  /**
   * A batch's function returned a promise: it runs on while it waits, and the owner may edit
   * meanwhile. From now on its changes are noted one by one, so they can be told apart.
   */
  markBatchAsync(h: BatchHandle): void {
    const b = h.root;
    if (b !== this.batch || !b.open.includes(h)) return;
    h.async = true;
    if (b.async) return;
    b.async = true;
    // The owner chose (2026-12-07): their editing waits while it runs (the batch's own calls go on).
    b.release = this.holdEditing({ reason: `"${b.label}" is still working. Wait for it to finish, or press Stop.`, scripts: false });
    this.set({ working: b.label });
    // What it changed so far (nothing else could change the project while it ran).
    const now = this.state.project;
    const base = b.outer.base;
    if (now && base && base.id === now.id) {
      if (h.base && h.base !== base && h.base.id === now.id) b.parts.push({ before: base, after: h.base, by: b.outer, sealed: true, seq: 1 });
      if (h.base && h.base !== now && h.base.id === now.id) b.parts.push({ before: h.base, after: now, by: h, sealed: true, seq: 2 });
    }
    b.tick = 2;
    for (const x of b.open) {
      x.partsAt = 0;
      x.handAt = 0;
      // Begun before the change in its first part, before the one in its second, or after both.
      x.seqAt = x.base === base ? 0 : x.base === h.base ? 1 : 2;
    }
  }

  /** The batch a change made now belongs to: the one running now, or else the innermost one waiting. */
  private currentHandle(b: BatchRoot): BatchHandle {
    const innermost = b.open.at(-1);
    // A batch that is not async never waits: if it is open, its code is running now.
    return innermost && !innermost.async ? innermost : (this.batchRunning.at(-1) ?? innermost ?? b.outer);
  }

  /** Note a change made by an async batch. */
  private notePart(b: BatchRoot, before: Project, after: Project): void {
    const by = this.currentHandle(b);
    const last = b.parts.at(-1);
    if (last && !last.sealed && last.after === before && last.by === by) last.after = after;
    else b.parts.push({ before, after, by, seq: ++b.tick });
  }

  /**
   * An undo step kept apart from an AI batch waiting (see runApart), and what it made: the batch
   * failing lays it again over the project without the batch's changes (see rebase).
   */
  private noteHand(entry: HistoryEntry, after: Project): void {
    const b = this.batch;
    if (!b) return;
    b.hand.push(entry);
    b.made.push({ after, seq: ++b.tick });
  }

  /** A batch inside a batch failed: take back what it changed (and only that). */
  private takeBackInner(b: BatchRoot, h: BatchHandle): void {
    const within = (by: BatchHandle) => {
      for (let x: BatchHandle | null = by; x; x = x.parent) if (x === h) return true;
      return false;
    };
    const now = this.state.project;
    const own = (part: BatchPart) => part.seq > h.seqAt && within(part.by);
    if (!now || !h.base || h.base.id !== now.id || h.base === now) {
      b.parts = b.parts.filter((part) => !own(part));
      return;
    }
    const view = (p: Project) => this.levelAfterHistory(p, { project: p, levelId: this.state.levelId ?? b.levelId, floorId: this.state.floorId, label: b.label }, this.state.levelId);
    if (!b.async) {
      // Nothing else could change the project while it ran: simply back to how it was.
      this.set({ project: h.base, ...view(h.base) });
      return;
    }
    // What was done after it began (by the batches around it, or run apart) is done again on the
    // project from then, without its changes (see rebase).
    const r = this.rebase(b, h.base, h.seqAt, own);
    b.parts = b.parts.filter((part) => !own(part));
    for (const part of b.parts) Object.assign(part, r.parts.get(part) ?? {});
    // Batches begun after it go back to what is left of the project they began on.
    for (const x of b.open) if (x.seqAt > h.seqAt) x.base = r.atTick(x.seqAt);
    const past = this.rebasedHistory(b, r);
    if (r.out !== now) this.set({ project: r.out, past, ...view(r.out) });
  }

  /** The outermost batch (and all inside it) ended: its one undo step, or taking it all back. */
  private finishBatch(b: BatchRoot, keep: boolean): Project | null {
    this.batch = null;
    this.stopWorking(b);
    b.finished = true;
    b.ok = keep;
    const now = this.state.project;
    const base = b.outer.base;
    if (!now || !base || base.id !== now.id) return null;
    const step = (project: Project): HistoryEntry => ({ project, levelId: b.levelId, floorId: b.floorId, label: b.label });
    if (!b.hand.length) {
      // Nothing but the batch changed the project (the owner's editing waited: see holdEditing).
      if (!keep) {
        if (base !== now) this.set({ project: base, ...this.levelAfterHistory(base, step(base), this.state.levelId) });
        return null;
      }
      if (base === now) return null;
      this.set({ past: [...this.state.past, step(base)].slice(-HISTORY_LIMIT), future: [] });
      return base;
    }
    // Other code's batches ran apart meanwhile (see runApart): they are laid again, in order, over
    // the project from before the batch, so their undo steps no longer hold anything of it.
    if (!b.parts.length) return null; // it changed nothing
    const r = this.rebase(b, base, b.outer.seqAt, () => true);
    const past = this.rebasedHistory(b, r);
    const theirs = r.out;
    if (!keep) {
      const view = { project: theirs, levelId: this.state.levelId ?? b.levelId, floorId: this.state.floorId, label: b.label };
      this.set({ project: theirs, past, ...this.levelAfterHistory(theirs, view, this.state.levelId) });
      this.announce(
        'warning',
        `"${b.label}" did not finish, so its changes were taken back. The changes made apart from it meanwhile are kept.` +
          (r.kept ? ' Some of them were made on top of its changes, so those parts of its changes were kept with them: look them over.' : ''),
      );
      return null;
    }
    if (alike({ ...theirs, updatedAt: 0 }, { ...now, updatedAt: 0 })) {
      this.set({ past });
      return null;
    }
    // Its one undo step comes last: Ctrl+Z takes back what it did and keeps what was made apart.
    this.set({ past: [...past, step(theirs)].slice(-HISTORY_LIMIT), future: [] });
    return theirs;
  }

  /**
   * The project without the changes of batch b that `drop` picks. From `start` (the project at its
   * tick `from`), all that was done after then is laid over again, in order: the batch's other
   * changes and the steps run apart (layOver; `kept`: some of those were made on top of a change
   * taken out, which stays under them). Also: the project each step run apart now begins from
   * (`before`) and makes (`made`, by its place in b.hand), what each change kept now goes from and
   * to, and the project as it is now at a tick (`atTick`).
   */
  private rebase(b: BatchRoot, start: Project, from: number, drop: (part: BatchPart) => boolean) {
    let kept = false;
    const clash = () => (kept = true);
    const items = [
      ...b.parts.filter((part) => part.seq > from).map((part) => ({ seq: part.seq, part, hand: -1 })),
      ...b.made.flatMap((m, hand) => (m.seq > from ? [{ seq: m.seq, part: null, hand }] : [])),
    ].sort((x, y) => x.seq - y.seq);
    const before = new Map<HistoryEntry, Project>();
    const made = new Map<number, Project>();
    const parts = new Map<BatchPart, { before: Project; after: Project }>();
    const ticks: { seq: number; project: Project }[] = [];
    let p = start;
    for (const it of items) {
      if (it.part) {
        if (drop(it.part)) continue;
        const q = layOver(it.part.before, it.part.after, p);
        parts.set(it.part, { before: p, after: q });
        p = q;
      } else {
        const e = b.hand[it.hand];
        const m = b.made[it.hand];
        if (!e || !m) continue;
        before.set(e, p);
        p = e.project === p ? m.after : layOver(e.project, m.after, p, clash);
        made.set(it.hand, p);
      }
      ticks.push({ seq: it.seq, project: p });
    }
    const atTick = (seq: number) => {
      let out = start;
      for (const t of ticks) if (t.seq <= seq) out = t.project;
      return out;
    };
    return { out: p, before, made, parts, atTick, kept };
  }

  /** The undo steps run apart while batch b waited, as they are without the changes rebase took out (in b too). */
  private rebasedHistory(b: BatchRoot, r: { before: Map<HistoryEntry, Project>; made: Map<number, Project> }): HistoryEntry[] {
    const moved = new Map<HistoryEntry, HistoryEntry>();
    b.hand = b.hand.map((e) => {
      const p = r.before.get(e);
      if (!p || p === e.project) return e;
      const n = { ...e, project: p };
      moved.set(e, n);
      return n;
    });
    for (const [i, after] of r.made) if (b.made[i]) b.made[i] = { ...b.made[i], after };
    return this.state.past.map((e) => moved.get(e) ?? e);
  }

  /**
   * Hold editing back until the returned function is called: every change to what it covers is refused,
   * with a short note (`"<what>" was not done: <reason>`, at most every few seconds). `levelId`: only
   * changes to that map (a map whose content is locked); left out, the whole project. `scripts` (true
   * if left out): window.sfm's changes are held too; false holds only the owner's. Every way to change
   * the project comes through here: edit (2D and 3D tools, Properties, paste, replace, restyle, sfm.*
   * calls), paint strokes (beginStroke) and undo/redo. An AI batch waiting holds the owner's editing
   * (the owner chose this, 2026-12-07: they can look around, pan and zoom, or press Stop).
   */
  holdEditing(hold: { reason: string; levelId?: string | null; scripts?: boolean }): () => void {
    const h: EditHold = { reason: hold.reason, levelId: hold.levelId ?? null, scripts: hold.scripts ?? true };
    this.holds.add(h);
    return () => void this.holds.delete(h);
  }
  private readonly holds = new Set<EditHold>();

  /** What holds editing back now (see holdEditing). */
  get editHolds(): readonly EditHold[] {
    return [...this.holds];
  }

  /**
   * Is the change `what` held back (see holdEditing)? Without `touches`, by the holds on the whole
   * project; with it (does the change touch map `id`?), by the holds on one map. Says so when it is.
   */
  private heldBack(what: string, touches?: (levelId: string) => boolean): boolean {
    const script = this.scriptCalls > 0 || !!this.apart;
    for (const h of this.holds) {
      if (script && !h.scripts) continue;
      if (touches ? h.levelId === null || !touches(h.levelId) : h.levelId !== null) continue;
      return this.sayHeld(what, h.reason);
    }
    return false;
  }

  /** Is the change `what` (from `before` to `after`, made on map `levelId`) held back by a rule (see addEditHoldRule)? Says so when it is. */
  private heldByRule(what: string, before: Project, after: Project | null, levelId?: string): boolean {
    for (const rule of this.holdRules) {
      const why = rule(before, after, levelId);
      if (why) return this.sayHeld(what, why);
    }
    return false;
  }
  private sayHeld(what: string, reason: string): true {
    // A script's step held back: counted, with why, so its sfm call answers that it did not happen (automation.ts).
    if (this.scriptCalls > 0) {
      this.scriptHeld.times++;
      this.scriptHeld.why = reason;
    }
    const now = Date.now();
    // One note per reason every few seconds (a drag or a stroke tried again and again says it once).
    if (now - this.heldNoteAt > 3000 || reason !== this.heldNote) {
      this.heldNoteAt = now;
      this.heldNote = reason;
      // The owner's own step is told on screen even while a script's call waits (and keeps the
      // editor's hints quiet); a script's step is told through log(), so the script hears why.
      if (this.scriptCalls > 0) this.log('warning', `"${what}" was not done: ${reason}`, true);
      else this.announce('warning', `"${what}" was not done: ${reason}`);
    }
    return true;
  }
  private heldNoteAt = 0;
  private heldNote = '';
  /** Changes made by scripts (window.sfm) that a hold or a rule refused, and the last one's reason. */
  readonly scriptHeld = { times: 0, why: '' };

  /**
   * A rule that holds editing back by what the project holds (a map saved as locked: it lasts through
   * reloads, imports and undo). `rule(before, after, levelId)` gives the reason the change waits, or
   * null: `before` is the project now, `after` what the change would make (null for a paint stroke
   * starting; for undo/redo the version it brings back), `levelId` the map it is made on. Asked at
   * the same places as holdEditing (edit, beginStroke, undo/redo), for scripts' changes too; a
   * reason refuses the change with the same note. Returns the way to remove it.
   */
  addEditHoldRule(rule: EditHoldRule): () => void {
    this.holdRules.add(rule);
    return () => void this.holdRules.delete(rule);
  }
  private readonly holdRules = new Set<EditHoldRule>();

  /** Batch b no longer runs: the owner's editing goes on (see markBatchAsync). */
  private stopWorking(b: BatchRoot): void {
    b.release?.();
    b.release = undefined;
    if (this.state.working) this.set({ working: null });
  }

  /**
   * The owner pressed Stop while an AI or script batch waits: it ends here and everything it changed
   * is taken back. Its function may still run: every change it makes is refused until it ends (as
   * when its project is replaced: see dropBatch and replacedBatch).
   */
  stopBatch(): void {
    const b = this.batch;
    if (!b?.async) return;
    const label = b.label;
    this.finishBatch(b, false);
    b.closed = true;
    b.stopped = true;
    if (b.open.length) this.dropped.add(b);
    this.announce('info', `Stopped "${label}": everything it changed was taken back.`);
  }

  /**
   * The open project was replaced (opened again, the other tab's copy, a backup, an import,
   * recovered changes, another project, or closed) while a batch runs: the batch is bound to the
   * project it began on, so it ends here. Its later success or failure changes nothing, as the
   * version it began from is gone (it must never come back, or be saved over the version open
   * now). While its function still runs, every change a script makes is refused (see edit and
   * replacedBatch): nothing it does goes into the project open now.
   */
  private dropBatch(): void {
    const b = this.batch;
    if (!b) return;
    this.batch = null;
    this.stopWorking(b);
    b.finished = true;
    b.closed = true;
    b.gone = true;
    if (b.open.length) this.dropped.add(b);
    this.announce(
      'warning',
      `"${b.label}" was still working when the project it began on was replaced (opened again, another copy of it, recovered changes, or another project). Nothing more it does goes into the project open now, and what it changed before is not in it.`,
    );
  }

  /** Requests whose project was replaced while they still ran (see dropBatch). */
  private dropped = new Set<BatchRoot>();

  /** The owner is asked whether to recover unsaved changes, maybe under a notice for work that finished late (see noticeOver). */
  get askingToRecover(): boolean {
    return this.state.dialog?.kind === 'recover' || this.state.dialogBehind?.kind === 'recover';
  }

  /** The label of a request whose project was replaced while it still runs: the changes scripts make are refused meanwhile. */
  get replacedBatch(): string | null {
    for (const b of this.dropped) return b.label;
    return null;
  }

  /** That request was stopped by the owner (stopBatch), not ended by its project being replaced. */
  get replacedBatchStopped(): boolean {
    for (const b of this.dropped) return !!b.stopped;
    return false;
  }

  /**
   * Undo or redo (to `to`): never during a batch while a script runs; the owner's waits while an AI
   * batch waits; and never while editing is held back (see holdEditing).
   */
  private historyBlocked(what: string, to: HistoryEntry | undefined): boolean {
    if (this.batch && (!this.batch.async || this.scriptCalls > 0)) return true;
    if (this.heldBack(what)) return true;
    const now = this.state.project;
    if (!to || !now) return false;
    return this.heldBack(what, (id) => levelById(to.project, id) !== levelById(now, id)) || this.heldByRule(what, now, to.project, to.levelId);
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
    if (!project || !levelId || this.heldBack(label) || this.heldBack(label, (id) => id === levelId) || this.heldByRule(label, project, null, levelId)) return;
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
    if (next === project) return;
    (this.strokeBase.fns ??= []).push(fn);
    this.set({ project: next });
  }

  endStroke(): void {
    const base = this.strokeBase;
    this.strokeBase = null;
    // During a batch the stroke is part of the batch's one undo step (while an AI batch waits, the
    // owner's strokes are held back: see beginStroke).
    if (!base || base.project === this.state.project || (this.batch && !this.batch.async)) return;
    const entry = { project: base.project, levelId: base.levelId, floorId: base.floorId, label: base.label };
    const now = this.state.project;
    if (now) this.noteHand(entry, now);
    this.set({ past: [...this.state.past, entry].slice(-HISTORY_LIMIT), future: [] });
  }

  /** Throw away a stroke in progress (a second finger turned a paint stroke into a pinch). */
  cancelStroke(): void {
    const base = this.strokeBase;
    this.strokeBase = null;
    if (base && base.project !== this.state.project) this.set({ project: base.project });
  }

  /**
   * The owner is holding the mouse (or a finger) on the map, or dragging something from a list onto
   * it: a room, corridor or selection drag, a move, a pan. What it does lands when they let go, so the
   * automation API waits or answers busy meanwhile, as during a paint stroke (see inStroke). `who`: what
   * holds ('map', or 'menu' while the map's right-click menu is open, 'slider' or 'field' while a
   * Properties control is being changed): each acts on what is selected, so nothing may change it meanwhile.
   */
  private held = new Set<string>();
  holdPointer(on: boolean, who = 'map'): void {
    if (on) this.held.add(who);
    else this.held.delete(who);
  }

  /** A paint stroke, or any other gesture of the owner's on the map or a control, is in progress. */
  get inStroke(): boolean {
    return !!this.strokeBase || this.held.size > 0;
  }

  undo(): void {
    if (this.strokeBase || this.historyBlocked('Undo', this.state.past.at(-1))) return;
    const { past, project, levelId } = this.state;
    if (this.batch || !past.length || !project) return;
    const entry = past[past.length - 1];
    this.set({
      project: entry.project,
      past: past.slice(0, -1),
      future: [{ project, levelId: entry.levelId, floorId: entry.floorId, label: entry.label }, ...this.state.future],
      ...this.levelAfterHistory(entry.project, entry, levelId),
    });
  }

  redo(): void {
    if (this.strokeBase || this.historyBlocked('Redo', this.state.future[0])) return;
    const { future, project, levelId } = this.state;
    if (this.batch || !future.length || !project) return;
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
    // After undoing or redoing a map resize the same cell numbers are other cells: drop the selection.
    const was = curFloor ? this.state.project?.levels.find((l) => l.id === current)?.floors.find((f) => f.id === curFloor) : undefined;
    const sameSize = !!was && was.width === floor.width && was.height === floor.height;
    // "Pick doors" goes on only while its switch is still on the floor shown.
    const linking = this.state.linking;
    patch.linking = linking && floor.things.some((t) => t.id === linking) ? linking : null;
    patch.selection =
      target === current && floorId === curFloor && sameSize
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

  /** Map, Map + 3D or 3D (remembered in this browser). */
  setViewMode(viewMode: ViewMode): void {
    if (viewMode === this.state.viewMode) return;
    try {
      localStorage.setItem(LS_VIEW, viewMode);
    } catch {
      /* storage blocked: the choice lasts until the page closes */
    }
    this.set({ viewMode });
  }

  /** The next view: Map, Map + 3D, 3D, and round again. */
  cycleViewMode(): void {
    this.setViewMode(nextViewMode(this.state.viewMode));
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
    this.set({ levelId: id, floorId: defaultFloorId(level), selection: { cells: [], things: [] }, linking: null });
    this.endPickForMap();
    this.fitView();
  }

  switchLevel(id: string): void {
    if (id === this.state.levelId || !this.state.project?.levels.some((l) => l.id === id)) return;
    const hadView = !!this.state.views[id];
    const level = this.state.project.levels.find((l) => l.id === id)!;
    this.set({ levelId: id, floorId: defaultFloorId(level), selection: { cells: [], things: [] }, linking: null });
    this.endPickForMap();
    if (!hadView) this.fitView();
  }

  // ------------------------------------------------------------ floors

  switchFloor(id: string): void {
    const level = this.level;
    if (!level || id === this.state.floorId || !getFloor(level, id)) return;
    this.set({ floorId: id, selection: { cells: [], things: [] }, linking: null });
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
    if (!this.editLevel(where === 'top' ? 'Add floor above' : 'Add floor below', () => res.level)) return;
    this.set({ floorId: floor.id, selection: { cells: [], things: [] }, linking: null });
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
    if (!this.editLevel('Duplicate floor', () => res.level)) return;
    this.set({ floorId: floor.id, selection: { cells: [], things: [] }, linking: null });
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

  /** Add a map from a template; `size`: make it that many cells a side (bigger than the template only; what it has stays at the top left). */
  addLevel(template: TemplateId = 'starter-room', name?: string, size?: number, kind: NewMapKind = 'map', episode?: string): void {
    const p = this.state.project;
    if (!p) return;
    let level = buildTemplateLevel(template, name?.trim() || nextMapName(p));
    if (size) {
      const side = Math.max(MIN_MAP_SIZE, Math.min(MAX_MAP_SIZE, Math.round(size)));
      const w = Math.max(level.width, side);
      const h = Math.max(level.height, side);
      if (level.floors.length <= maxFloorsFor(w, h)) level = resizeMap(level, w, h);
    }
    // What it is for, and its starter markers (a Horde map's entries, an Arena's starts); in an episode, last in it.
    level = prepareNewMap(level, episode ? 'campaign' : kind);
    const inEp = episode && p.episodes.some((e) => e.id === episode) ? episode : null;
    const add = (proj: Project): Project => ({
      ...proj,
      levels: [...proj.levels, level],
      episodes: inEp ? proj.episodes.map((e) => (e.id === inEp ? { ...e, levels: [...e.levels, level.id] } : e)) : proj.episodes,
    });
    if (!this.edit('Add map', add, level.id)) return;
    this.switchLevel(level.id);
    this.log('info', `Added map "${level.name}".`);
  }

  duplicateLevel(id: string): void {
    const p = this.state.project;
    const src = p?.levels.find((l) => l.id === id);
    if (!p || !src) return;
    const copy = duplicateMap(src, `${src.name} (copy)`);
    const done = this.edit(
      'Duplicate map',
      (proj) => {
        const i = proj.levels.findIndex((l) => l.id === id);
        const levels = [...proj.levels];
        levels.splice(i + 1, 0, copy);
        return { ...proj, levels };
      },
      copy.id,
    );
    if (!done) return;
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

  /**
   * Move a map up or down: past its neighbour in the whole list, or, with `among` (the ids of the list it is shown in,
   * in that order: a section of the Maps panel), past the map shown next to it there, the two swapping places in the
   * project (a map imported last stood next to maps of other sections, so moving it seemed to do nothing).
   */
  moveLevel(id: string, delta: number, among?: readonly string[]): void {
    this.edit(
      'Reorder maps',
      (p) => {
        const i = p.levels.findIndex((l) => l.id === id);
        const k = among ? among.indexOf(id) : -1;
        const other = among ? (k < 0 ? undefined : among[k + delta]) : undefined;
        const j = among ? (other === undefined ? -1 : p.levels.findIndex((l) => l.id === other)) : i + delta;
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
   * Play the current map in the real game. What follows it is what players get: the campaign (or else the episode)
   * the map is in, with episode endings and intros, or else every map in order. `{ kind: 'map', id }` plays this map
   * only. `fromTitle`: start at the target's title screen, as players will see it. `intros`: on the first map of an
   * episode, its title card and intro come first (false: straight into the map). Errors (like no player start) are
   * shown instead.
   */
  /**
   * Playtest. `from`: start there instead of at the player start (the 3D view's Play from here): the
   * game gets a copy of the project with the start moved; the project itself is not changed.
   */
  startPlay(
    target?: PlayTarget,
    fromTitle = false,
    intros = true,
    from?: { floorId: string; x: number; y: number; angle: number },
    opts?: { difficulty?: Difficulty },
  ): boolean {
    if (!this.state.play) this.settle();
    let level = this.level;
    let project = this.state.project;
    if (!level || !project || this.state.play) return false;
    if (from) {
      const id = level.id;
      project = replaceLevel(project, id, (l) => {
        const moved = setMapPlayerStart(l, from.floorId, { x: Math.floor(from.x), y: Math.floor(from.y) }, from.angle);
        return { ...moved, floors: moved.floors.map((f) => ({ ...f, things: f.things.map((t) => (t.type === 'player_start' ? { ...t, x: from.x, y: from.y } : t)) })) };
      });
      level = project.levels.find((l) => l.id === id)!;
    }
    target ??= playTargetFor(project, level.id);
    const plan = makePlan(project, target);
    const ids = fromTitle ? [...new Set(plan.episodes.flatMap((e) => e.levels))] : [level.id];
    const errors: string[] = [];
    for (const id of ids) {
      const l = project.levels.find((x) => x.id === id);
      if (!l) continue;
      for (const p of levelProblems(l).filter((q) => q.severity === 'error'))
        errors.push(`${fromTitle ? `"${l.name}": ` : ''}${p.hint ? `${p.message} ${p.hint}` : p.message}`);
    }
    // A game of multiplayer maps only has no maps to play alone, but its title screen offers the multiplayer modes.
    if (fromTitle && !ids.length && !MATCH_MODES.some((m) => titleModes(project, 0)[m])) errors.push('There are no maps in it yet. Add some first.');
    if (errors.length) {
      this.openDialog({ kind: 'notice', title: 'Not ready to play yet', message: 'Fix this first, then press Play again:', items: errors });
      return false;
    }
    void this.flushAutosave();
    this.previewSound(null);
    this.set({ play: { level, bundle: this.bundle(project), target, fromTitle, intros, ...(opts?.difficulty ? { difficulty: opts.difficulty } : {}) } });
    this.log(
      'info',
      fromTitle
        ? `Playing "${plan.title}" from its title screen.`
        : `Playtest of "${level.name}" started${target.kind === 'campaign' || target.kind === 'episode' ? ` (it goes on in "${plan.title}")` : ''}.`,
    );
    return true;
  }

  /**
   * Try a weapon in a test range (the Weapon Studio's Feel tab, Game settings → Weapons → Feel…): the real game, on a
   * range map of its own with the weapon in hand, played from a copy (the project and its maps are not changed).
   */
  tryWeapon(w: WeaponId, name: string): boolean {
    if (!this.state.play) this.settle();
    const project = this.state.project;
    if (!project || this.state.play) return false;
    const level = testRange(w, name);
    const copy = { ...project, levels: [...project.levels, level] };
    void this.flushAutosave();
    this.previewSound(null);
    this.closeDialog();
    this.set({ play: { level, bundle: this.bundle(copy), target: { kind: 'map', id: level.id }, fromTitle: false, intros: false } });
    this.log('info', `Trying the ${name} in a test range (Esc, then Stop, to come back).`);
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

  /** The creator picked something (or cancelled with null): the window comes back, if what it edits is still there. */
  finishPick(v: PickResult | null): void {
    const done = this.pickDone;
    const stash = this.pickStash;
    const dialog = stash && this.storyItemThere(stash) ? stash : null;
    this.pickDone = null;
    this.pickStash = null;
    this.set({ picking: null, dialog });
    if (v && done && (dialog || !stash)) done(v);
  }

  /** Going to another map ends a pick: the window waiting for it edits the map left behind. */
  private endPickForMap(): void {
    if (!this.state.picking) return;
    this.finishPick(null);
    this.log('info', 'Picking on the map stopped: you went to another map.', true);
  }

  /** Is the story item a window edits still there (events and cutscenes: on the current map)? */
  private storyItemThere(d: DialogState): boolean {
    const story = this.state.project?.story;
    const local = this.level?.story;
    const has = (list: { id: string }[] | undefined, id: string) => !!list?.some((x) => x.id === id);
    switch (d.kind) {
      case 'story-doc':
        return has(story?.documents, d.id);
      case 'story-seq':
        return has(story?.sequences, d.id);
      case 'story-dialogue':
        return has(story?.dialogues, d.id);
      case 'story-speaker':
        return has(story?.speakers, d.id);
      case 'story-event':
        return d.episode ? has(this.state.project?.episodes.find((e) => e.id === d.episode)?.story?.events, d.id) : has(local?.events, d.id);
      case 'story-cutscene':
        return has(local?.cutscenes, d.id);
      default:
        return true;
    }
  }

  // ------------------------------------------------------------ story, episodes and campaigns

  /**
   * Change the project's story library (sequences and documents). Removed ones are taken out of every map.
   * NOTES (owner, 2026-12-11): a note on a map only shows its document, so the notes that showed a deleted document
   * (the map generator's and hand-placed ones) are deleted with it, in the same undo step. A computer or terminal is a
   * machine and stays (it shows nothing until another document is chosen).
   */
  editStory(label: string, fn: (s: Story) => Story): boolean {
    let notes = 0;
    const ok = this.edit(label, (p) => {
      const story = fn(p.story);
      const kept = new Set(story.documents.map((d) => d.id));
      const gone = new Set(p.story.documents.filter((d) => !kept.has(d.id)).map((d) => d.id));
      notes = 0;
      const levels = p.levels.map((l0) => {
        let l = l0;
        if (gone.size) {
          const floors = l.floors.map((f) => {
            const ids = f.things.filter((t) => t.type === 'document' && gone.has(String(t.props.doc ?? ''))).map((t) => t.id);
            notes += ids.length;
            return ids.length ? removeThings(f, ids) : f;
          });
          if (floors.some((f, k) => f !== l.floors[k])) l = { ...l, floors };
        }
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
    if (ok && notes) this.log('info', `Also deleted the ${notes === 1 ? 'note' : `${notes} notes`} on the maps that showed it (Undo brings ${notes === 1 ? 'it' : 'them'} back).`, true);
    return ok;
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

  /**
   * Change the campaigns. The export plays the first campaign made (as every map, it would leave out its episodes,
   * cards, intros and endings); when the one it plays is deleted, it plays the next, or every map again.
   */
  editCampaigns(label: string, fn: (c: Campaign[]) => Campaign[]): boolean {
    return this.edit(label, (p) => {
      const campaigns = fn(p.campaigns);
      const ex = p.settings.export;
      const t = parseTarget(ex.play);
      let play = ex.play;
      if (t.kind === 'maps' && !p.campaigns.length && campaigns.length) play = `campaign:${campaigns[0].id}`;
      else if (t.kind === 'campaign' && p.campaigns.some((c) => c.id === t.id) && !campaigns.some((c) => c.id === t.id))
        play = campaigns.length ? `campaign:${campaigns[0].id}` : 'maps';
      return { ...p, campaigns, settings: play === ex.play ? p.settings : { ...p.settings, export: { ...ex, play } } };
    });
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
    const play = this.state.play;
    if (!play) return;
    // A game of another project (an online guest) may have put its weapons in: the open project's again.
    this.syncWeapons();
    this.set({ play: null });
    // Its sounds' URLs are freed (the next playtest makes its own).
    releaseSounds(play.bundle);
  }

  /** Choose the map's sky. The fog colour follows it, so far-away open areas fade into the sky. */
  setSky(sky: SkyId): boolean {
    return this.setEnvironment({ sky, fogColor: SKIES[sky].fog });
  }

  /** Change the current map's atmosphere (sky, fog, light, rain). */
  /** Which multiplayer modes the map can be played in. */
  setMapModes(modes: MapModes): boolean {
    return this.setMapTypes(this.state.levelId ?? '', modes);
  }

  /** Change the running playtest's game copy or its start (editor/playModes.ts: map pictures, Test Multiplayer). Not the project. */
  patchPlay(fn: (p: PlayState) => PlayState): void {
    const play = this.state.play;
    if (play) this.set({ play: fn(play) });
  }

  /** What a map is for (mapTypes.ts): the types given change, the others stay. One undo step; false when nothing changed. */
  setMapTypes(levelId: string, patch: Partial<MapTypes>): boolean {
    const p = this.state.project;
    const level = p?.levels.find((l) => l.id === levelId);
    if (!p || !level) return false;
    const next = setMapTypes(level, patch);
    if (next === level) return false;
    return this.edit('Change what this map is for', (proj) => replaceLevel(proj, levelId, () => next), levelId);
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
      // The map's acoustics are an object: the same settings again change nothing.
      const same = (Object.keys(patch) as (keyof typeof env)[]).every((k) =>
        k === 'acoustics' ? JSON.stringify(l.environment.acoustics) === JSON.stringify(env.acoustics) : l.environment[k] === env[k],
      );
      if (same) return l;
      if (env.acoustics === undefined) delete env.acoustics;
      return { ...l, environment: env };
    });
  }

  /**
   * How this map sounds (environmental audio, Map properties → Sound of this map): a kind of place, size, decay,
   * reflections, absorption and texture materials on top of what is worked out from the map. null: all automatic.
   */
  setMapAcoustics(patch: Partial<MapAcoustics> | null, label = 'Change the sound of this map'): boolean {
    return this.editLevel(label, (l) => {
      const next = patch === null ? undefined : normalizeMapAcoustics({ ...l.environment.acoustics, ...patch });
      if (JSON.stringify(next) === JSON.stringify(l.environment.acoustics)) return l;
      const { acoustics: _was, ...rest } = l.environment;
      void _was;
      return { ...l, environment: next ? { ...rest, acoustics: next } : rest };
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
  /**
   * The project's Weapon Studio weapons (src/weaponstudio), changed as one undoable step. The game knows them as soon as
   * the project changes (see syncWeapons).
   */
  setStudioWeapons(label: string, list: readonly WeaponDesign[]): void {
    this.edit(label, (p) => {
      if (JSON.stringify(p.weapons ?? []) === JSON.stringify(list)) return p;
      const { weapons: _old, ...rest } = p;
      return list.length ? { ...rest, weapons: list.map((w) => structuredClone(w)) } : rest;
    });
  }

  /** Hear a weapon sound preset (src/runtime/sound.ts WEAPON_SOUNDS) at a pitch. */
  previewWeaponSound(preset: string, pitch = 1): void {
    try {
      this.previewCtx ??= new AudioContext();
      if (this.previewCtx.state === 'suspended') void this.previewCtx.resume();
      new Sounds(this.previewCtx).weapon(preset, { pitch });
    } catch {
      /* no sound in this browser */
    }
  }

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
    const { project, savedProject } = this.state;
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
    // A batch waiting, or a stroke, goes back to these if it fails: they keep the key too.
    const b = this.batch;
    if (b) {
      for (const h of b.open) if (h.base) h.base = add(h.base);
      b.parts = b.parts.map((x) => ({ ...x, before: add(x.before), after: add(x.after) }));
    }
    if (this.strokeBase) this.strokeBase = { ...this.strokeBase, project: add(this.strokeBase.project) };
    this.set({ project: next, savedProject: saved, ...this.remapHistory((e) => ({ ...e, project: add(e.project) })) });
    if (!saved || !this.db) return;
    // Into the saved copy at once, as a save does: never over a save made in another tab or window since.
    const db = this.db;
    const began = this.storedAt; // the stored version this tab has, as the call began
    const keepUnsaved = (why: string) => {
      if (this.state.savedProject === saved) this.set({ savedProject }); // the key is an unsaved change now
      void this.flushAutosave(true);
      this.log('warning', `The new signing key is not saved yet: ${why} Save the project (Ctrl+S) to keep it.`, true);
    };
    const endTurn = await this.writeTurn();
    try {
      // Its turn: a save of this tab's may have finished meanwhile; then the key goes into what that saved.
      const base = this.knownVersion(saved.id, began);
      const now = this.state.savedProject;
      const from = now && now !== saved && base !== began && this.state.project?.id === saved.id ? now : saved;
      const toWrite = from === saved ? saved : add(from);
      // Checked and written at once, as a save is (see saveNow).
      const out = await db.saveChecked(toWrite, base, this.thumbnailer?.(toWrite), this.tabId);
      if (!out) {
        keepUnsaved('this project was saved in another tab or window meanwhile, and saving here asks which version to keep.');
        return;
      }
      this.wroteHere.add(`${out.id}@${out.updatedAt}`);
      this.tell({ kind: 'saved', id: out.id });
      const cur = this.state.project;
      if (cur?.id === out.id) {
        this.storedAt = out.updatedAt;
        // The project open is what was written when it holds the same (the key put into what a save of
        // this tab wrote meanwhile is another object than the key put into the project as that save began).
        const written = cur === from || cur === toWrite || alike({ ...cur, updatedAt: 0 }, { ...toWrite, updatedAt: 0 });
        const swap = (p: Project) => (p === from || p === toWrite || (written && p === cur) ? out : p);
        for (const h of this.batch?.open ?? []) if (h.base) h.base = swap(h.base);
        if (this.strokeBase) this.strokeBase = { ...this.strokeBase, project: swap(this.strokeBase.project) };
        this.set({
          project: swap(cur),
          savedProject: this.state.savedProject && swap(this.state.savedProject),
          ...this.remapHistory((e) => (e.project === from || e.project === toWrite ? { ...e, project: out } : e)),
        });
      }
    } catch (e) {
      keepUnsaved(`it could not be written (${(e as Error).message}).`);
      return;
    } finally {
      endTurn();
    }
    // Saving clears this tab's recovery copy; unsaved changes need a new one.
    await this.flushAutosave();
  }

  setAllowJump(allowJump: boolean): void {
    this.edit(allowJump ? 'Allow jumping' : 'Turn jumping off', (p) =>
      p.settings.allowJump === allowJump ? p : { ...p, settings: { ...p.settings, allowJump } },
    );
  }
}

/** Map `id` of project p (undefined if it has none): a change to it gives another object. */
const levelById = (p: Project, id: string): Level | undefined => p.levels.find((l) => l.id === id);

export function replaceLevel(p: Project, id: string, fn: (l: Level) => Level): Project {
  let changed = false;
  const levels = p.levels.map((l) => {
    if (l.id !== id) return l;
    // Checkpoints stay numbered 1..N in the same undo step (a new one goes last, a deleted one leaves no gap).
    const n = numberCheckpoints(fn(l), l);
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
