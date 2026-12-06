/**
 * window.sfm: a stable, documented way for scripts, tests and AI helpers to
 * drive the editor without clicking pixels. Every change goes through the
 * same undo history as the mouse, so the owner can undo, edit and play
 * whatever a script builds.
 *
 * Coordinates are map cells: x to the right, y downwards, from 0.
 *
 * Rules every call keeps (docs/SFM_API.md, "Reference"; sfm.help()):
 * - Wrong input throws an Error that says what was wrong and what is allowed.
 * - A call that cannot work here answers false or null and records the
 *   reason: sfm.lastError() → { code, message, hint }.
 * - Calls never read or change the editor's brush or tool options: options
 *   left out get fixed defaults, so the same call always does the same thing.
 * - The editor's mouse hints never pop up during a call.
 * - sfm.batch(label, fn) makes everything fn does one undo step.
 */
import { BUILTIN_TEXTURES } from '../assets/builtin';
import { decodeImage } from '../editor/art';
import { LOOKS, normalizeSheet, type LookId, type SpriteSheet } from '../project/media';
import { dataUrlBytes } from '../studio/bytes';
import { commands, floorAbove } from '../editor/commands';
import type { GameState } from '../editor/components/PlayView';
import { getActiveGame, getShell, requestDifficulty } from '../player/active';
import { newCampaign, newEpisode, parseTarget, type Campaign, type Episode } from '../project/campaign';
import {
  DOC_KINDS,
  DOC_STYLES,
  newCutscene,
  newDocument,
  newEvent,
  newSequence,
  newSlide,
  type Cutscene,
  type DocKind,
  type GameEvent,
  type Slide,
  type StoryDocument,
  type StorySequence,
} from '../project/story';
import {
  MIN_ROOM_SIZE,
  cellAt,
  cellIndex,
  createCorridor,
  createRoom,
  createStairs,
  fillArea,
  inBounds,
  normAngle,
  paintCells,
  placeDoor,
  placeWindow,
  wallSides,
  type WindowSize,
} from '../project/ops';
import {
  flagName,
  newChoice,
  newDialogue,
  newLine,
  newSpeaker,
  normCondition,
  type Condition,
  type Dialogue,
  type DialogueLine,
  type FlagSet,
  type Speaker,
} from '../project/dialogue';
import { voiceLog } from '../player/voice';
import type { Actions, Controls, QuickSave } from '../runtime/game';
import type { Preset } from '../runtime/renderer';
import { store } from '../editor/store';
import { levelProblems } from '../editor/problems';
import { fixFor, fixProblem } from '../editor/fixes';
import { TEMPLATES, type TemplateId } from '../project/templates';
import { buildLevel, type LevelPlan } from '../project/build';
import { createPresetRoom, getRoomPreset, ROOM_PRESETS } from '../project/presets';
import {
  OPEN,
  type AmmoType,
  type Cell,
  type CellPos,
  type Difficulty,
  type Environment,
  type Floor,
  type GameSettings,
  type HazardKind,
  type Level,
  type Lift,
  type LightFx,
  type Project,
  type ThingType,
} from '../project/types';
import { copyArea, pasteArea, type MapClip } from '../project/clip';
import { HAZARDS, POWERS } from '../project/powers';
import { GLOVES, HAND_FINISHES, SKINS, SLEEVES, normalizeHands, rgbToHex, type HandSettings } from '../project/hands';
import { currentAngle, type WaterPatch } from '../project/water';
import { PLACEABLE, isSwitch, isThingType, isWallThing, thingInfo, type WeaponId } from '../project/things';
import { DIFFICULTIES, WEAPON_IDS } from '../project/rules';
import { AIM_STYLES } from '../project/aiming';
import { SKIES } from '../project/skies';
import { DEFAULT_TEXTURES } from '../project/defaults';
import { cannotAddFloor } from '../project/maps';
import { MOODS, MUSIC_GENRES, MUSIC_LIBRARY, cleanRecipe, variation, type GenreId, type MoodId, type MusicRecipe } from '../music';
import { isMadeMusic, libraryTrack } from '../project/music';
import type { ToolId } from '../editor/types';
import {
  areaCells,
  bad,
  cellList,
  cellPos,
  clearError,
  didYouMean,
  fail,
  failNull,
  isObject,
  lastError,
  onlyKeys,
  quoteList,
  setError,
  shown,
  texture,
  SfmInputError,
  type ApiError,
} from './errors';
import { checkArgs, helpText, HELP } from './help';
import { describeChanges, plainChanges, type BatchRecord } from './changes';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** What a call uses when an option is left out (never the editor's brush or tool options). */
const DEFAULTS = { ...DEFAULT_TEXTURES, floorHeight: 0, roomHeight: 8, corridorWidth: 1, stairsWidth: 1, stairsStep: 1 } as const;
const textureIds = () => BUILTIN_TEXTURES.map((t) => t.id);
const tex = (v: unknown, what: string) => texture(v, what, textureIds);

function needLevel(): Level {
  const l = store.level;
  if (!l) throw new Error('No map is open. Open or create a project first: await sfm.newProject(name, "empty").');
  return l;
}

function needFloor(): Floor {
  needLevel();
  return store.floor!;
}

/** "empty space", "a wall", "open floor"… for messages. */
function whatIs(c: Cell | null): string {
  if (!c) return 'off the map';
  if (c.kind === 'empty') return 'empty space';
  if (c.kind === 'wall') return 'a wall';
  if (c.window) return 'a window';
  if (c.door) return 'a door';
  if (c.floor === OPEN) return 'a hole in the floor';
  return 'open floor';
}

function offMap(floor: Floor, what: string, cells: CellPos[]): false {
  const bad = cells.filter((c) => !inBounds(floor, c.x, c.y)).map((c) => `(${c.x}, ${c.y})`);
  return fail(
    'off_map',
    `${what} ${bad.join(' and ')} ${bad.length > 1 ? 'are' : 'is'} outside the map, which is ${floor.width} × ${floor.height} cells (x 0 to ${floor.width - 1}, y 0 to ${floor.height - 1}).`,
    'getLevel().width and getLevel().height give the map size.',
  );
}

const ANGLE_NAMES: Record<number, string> = { 0: 'east', 90: 'south', 180: 'west', 270: 'north' };
const round90 = (a: number) => normAngle(Math.round(a / 90) * 90);

/** Where an object is, when it is not on the floor being edited. */
function whereIs(id: string): string {
  for (const l of store.getState().project?.levels ?? [])
    for (const f of l.floors)
      if (f.things.some((t) => t.id === id))
        return l.id === store.getState().levelId
          ? ` It is on floor "${f.name}": sfm.switchFloor('${f.id}') first.`
          : ` It is on map "${l.name}": sfm.switchMap('${l.id}') first.`;
  return ' sfm.things() lists the objects on this floor.';
}

function needThing(id: string) {
  return needFloor().things.find((t) => t.id === id) ?? null;
}

/** The private copy for copyArea/pasteArea (the editor's own Ctrl+C clipboard is left alone). */
let copied: MapClip | null = null;
let quickSaved: QuickSave | null = null;
const batches: BatchRecord[] = [];

const ENV_KEYS = ['sky', 'fogColor', 'fogDensity', 'ambientLight', 'lightTint', 'music', 'rain'] as const;
const HEX = /^#[0-9a-f]{6}$/i;
const SETTINGS_KEYS = [
  'difficulty',
  'weapons',
  'enemies',
  'player',
  'powerups',
  'hazards',
  'hazardEnemies',
  'hands',
  'barrels',
  'multiplayer',
  'flashlight',
  'aim',
] as const;
const ACTION_KINDS = [
  'sequence',
  'cutscene',
  'document',
  'message',
  'sound',
  'music',
  'door',
  'show',
  'hide',
  'light',
  'give',
  'dialogue',
  'flag',
  'end',
] as const;
const STEP_KINDS = [...ACTION_KINDS, 'camera', 'wait', 'fade', 'text', 'walk'] as const;
const TRIGGER_KINDS = ['start', 'enter', 'use', 'door', 'kill', 'all_killed', 'pickup', 'read', 'artifact', 'time', 'finish', 'flag'] as const;
const SLIDE_KEYS = ['image', 'portrait', 'title', 'text', 'subtext', 'sound', 'narration', 'seconds', 'fade'] as const;
const SEQUENCE_KEYS = ['music', 'narration', 'advance', 'speak', 'voice', 'rate', 'skippable'] as const;
const DOCUMENT_KEYS = ['kind', 'title', 'author', 'date', 'pages', 'text', 'style', 'background', 'audio'] as const;
const EPISODE_KEYS = ['description', 'cover', 'titleImage', 'intro', 'ending', 'difficulty'] as const;
const CAMPAIGN_KEYS = [
  'description',
  'cover',
  'titleImage',
  'titleMusic',
  'intro',
  'ending',
  'difficulty',
  'carryMaps',
  'carryEpisodes',
  'titleCards',
  'stats',
  'preview',
  'transitionMusic',
] as const;

/** A tune's recipe from a built-in tune id or one of the project's made tunes. */
function recipeOf(id: string, call: string): MusicRecipe {
  const lib = libraryTrack(id);
  if (lib) return structuredClone(lib.recipe);
  const a = needProject().assets.find((x) => x.id === id);
  if (isMadeMusic(a)) return structuredClone(a.recipe);
  if (a) bad(`${call}: "${a.name}" is a sound file, not a tune made in the app, so it has no recipe to start from.`);
  const ids = [
    ...MUSIC_LIBRARY.map((t) => t.id),
    ...needProject()
      .assets.filter(isMadeMusic)
      .map((x) => x.id),
  ];
  bad(`${call}: no tune "${id}".${didYouMean(id, ids)}`, 'sfm.musicLibrary() lists the built-in tunes; sfm.sounds() the project’s.');
}

/** Use music by id: a project sound or tune, or a built-in tune (added first, in the same undo step). */
function withMusic(id: string | null, call: string, use: (assetId: string | null) => boolean): boolean {
  if (id === null) return use(null);
  const project = needProject();
  const a = project.assets.find((x) => x.id === id);
  if (a) {
    if (a.kind !== 'sound' && a.kind !== 'music') bad(`${call}: "${a.name}" is a picture, not a sound or tune.`);
    return use(id);
  }
  const lib = libraryTrack(id);
  if (!lib) {
    const ids = [...MUSIC_LIBRARY.map((t) => t.id), ...project.assets.filter((x) => x.kind === 'sound' || x.kind === 'music').map((x) => x.id)];
    bad(`${call}: no sound or tune "${id}".${didYouMean(id, ids)}`, 'sfm.musicLibrary() lists the built-in tunes; sfm.sounds() the project’s.');
  }
  store.beginBatch(`Music: ${lib.name}`);
  let ok = false;
  try {
    const added = store.addMadeMusic(lib.recipe, lib.name);
    ok = !!added && use(added);
    return ok;
  } finally {
    store.endBatch(ok);
  }
}

const api = {
  /**
   * 12: reliable for AI helpers: wrong input throws a clear error, "can't do that here" answers false or
   *    null and sfm.lastError() says why; calls never use or change the editor's brush or tool options;
   *    sfm.batch(label, fn) makes one undo step; sfm.changes(); sfm.help() and sfm.help(name).
   * 11: the player's hands (handLooks, setHands; settings.hands: skin, gloves, sleeves, size, left-handed);
   *    a lava, acid or slime floor texture hurts by itself (setHazard(cells, null) makes it harmless);
   *    floors that hurt hurt enemies too (settings.hazardEnemies).
   * 10: water (setWater, getWater; play.state().water: wading, swimming, breath), docs/SFM_API.md.
   * 9: dialogue and narration: speakers, dialogues, lines, choices, flags, people to talk to (docs/SFM_API.md).
   * 8: the Animation studio (window.studio, docs/STUDIO_API.md); addSheet and setLook; an enemy's own
   *    sprite sheet can have side and back views; a weapon's own sheet can have a reload animation.
   * 7: new weapons, bows and crossbows (archery settings, drawAndRelease), aiming down the sights
   *    (settings.aim, weapons[w].aim), the flashlight (settings.flashlight, play.flashlight), number-key
   *    slots (play.slot), four enemies, wall stations (charger, medic_station), more pickups.
   * 6: multiplayer (Advanced mode), bots, play.match and play.respawn.
   * 5: lifts, secret areas, floors that hurt, light effects, exploding barrels, teleporters,
   *    power-ups (and their settings), the Warlord boss, copy and paste, quick save, the automap.
   * 4: enemies, keys, switches and exits; game settings and difficulty; pixel art.
   * 3: weapons and pickups (placeThing), jumping, shooting. 2: maps have floors.
   */
  version: 12,

  // --- help, errors, batches
  /** This reference: every call in one line, or one call in full (sfm.help('createRoom')). */
  help(name?: string): string {
    if (name !== undefined && typeof name !== 'string') bad(`sfm.help takes the name of a call, like sfm.help('createRoom'), not ${shown(name)}.`);
    return helpText(name);
  },
  /** Why the last call could not do what it was asked: { code, message, hint }, or null after a success. */
  lastError(): ApiError | null {
    return lastError();
  },
  /** What the last few batches changed (oldest first, up to 10). */
  changes(): BatchRecord[] {
    return clone(batches);
  },

  // --- reading
  /** A copy of the open project (changes to it do nothing). */
  getProject(): Project | null {
    const p = store.getState().project;
    return p ? clone(p) : null;
  },
  /** A copy of the map being edited. */
  getLevel(): Level | null {
    return store.level ? clone(store.level) : null;
  },
  getCell(x: number, y: number) {
    const l = needFloor();
    return inBounds(l, x, y) ? clone(l.cells[cellIndex(l, x, y)]) : null;
  },
  // --- floors
  /** The floors of the current map, bottom to top, and which one is being edited. */
  floors(): { id: string; name: string; elevation: number; current: boolean }[] {
    const cur = needFloor().id;
    return needLevel().floors.map((f) => ({ id: f.id, name: f.name, elevation: f.elevation, current: f.id === cur }));
  },
  /** Edit another floor, by id or by number from the bottom (0 = lowest). */
  switchFloor(which: string | number): boolean {
    const l = needLevel();
    const f = typeof which === 'number' ? l.floors[which] : l.floors.find((x) => x.id === which);
    if (!f)
      return fail(
        'no_such_floor',
        `There is no floor ${shown(which)} on this map.`,
        `It has ${l.floors.length} floor${l.floors.length === 1 ? '' : 's'}: ${l.floors.map((x, i) => `${i} "${x.id}"`).join(', ')}. sfm.addFloor() adds one.`,
      );
    store.switchFloor(f.id);
    return store.floor?.id === f.id;
  },
  /** Add an empty floor on top of the building (or below it) and switch to it. Returns its id. */
  addFloor(where: 'top' | 'bottom' = 'top'): string | null {
    const level = needLevel();
    const why = cannotAddFloor(level);
    if (why) return failNull('cannot_add_floor', why, 'A bigger map can hold more floors; or build upwards on the floors you have.');
    const before = level.floors.length;
    store.addFloor(where);
    return needLevel().floors.length > before ? store.floor!.id : null;
  },
  /** Change the map's atmosphere, e.g. setEnvironment({ rain: true }). Choosing a sky sets the fog colour to suit it, as in the editor. */
  setEnvironment(patch: Partial<Environment>): boolean {
    onlyKeys(patch, ENV_KEYS, 'setEnvironment');
    for (const k of ['fogColor', 'lightTint'] as const)
      if (patch[k] !== undefined && !HEX.test(patch[k]!)) bad(`setEnvironment: ${k} must be a colour like "#405060", not ${shown(patch[k])}.`);
    for (const k of ['fogDensity', 'ambientLight'] as const)
      if (patch[k] !== undefined && (patch[k]! < 0 || patch[k]! > 100)) bad(`setEnvironment: ${k} must be from 0 to 100, not ${patch[k]}.`);
    const full = patch.sky !== undefined && patch.fogColor === undefined ? { ...patch, fogColor: SKIES[patch.sky].fog } : patch;
    return store.setEnvironment(full);
  },
  /** Problems on the current map, as shown in the Problems panel. */
  /** Problems on the current map, as shown in the Problems panel; `fix` says what sfm.fixProblem(id) would do (null: fix it by hand). */
  problems() {
    return clone(levelProblems(needLevel())).map((p) => ({ ...p, fix: fixFor(p) }));
  },
  /**
   * Fix a problem the way the Problems panel's "Fix it" button does (one undo step): a missing player
   * start or exit, a key for a locked door, a door not set in a wall. Give its id from sfm.problems()
   * (or the problem itself). Returns what was done, or null when it cannot be fixed (lastError says why).
   */
  fixProblem(problem: string | { id: string }): { problem: string; did: string } | null {
    const id =
      typeof problem === 'string'
        ? problem
        : isObject(problem) && typeof problem.id === 'string'
          ? problem.id
          : bad(`fixProblem needs a problem id from sfm.problems(), such as 'no-start', not ${shown(problem)}.`);
    const list = levelProblems(needLevel());
    const p = list.find((x) => x.id === id);
    if (!p)
      return failNull(
        'no_such_problem',
        `The map has no problem "${id}" now.${list.length ? '' : ' It has no problems at all.'}`,
        list.length
          ? `sfm.problems() lists them. Their ids now: ${list
              .map((x) => `'${x.id}'`)
              .slice(0, 10)
              .join(', ')}.`
          : 'Nothing to fix.',
      );
    if (!fixFor(p))
      return failNull(
        'no_fix',
        `"${p.message}" has no one-click fix.`,
        `${p.hint ? `${p.hint} ` : ''}Fixes exist for: ${
          list
            .filter((x) => fixFor(x))
            .map((x) => `'${x.id}'`)
            .join(', ') || 'none of the problems this map has now'
        }.`,
      );
    const heard: string[] = [];
    const did = quietly(heard, () => fixProblem(p));
    if (!did) return failNull('cannot_fix', heard.at(-1) ?? `"${p.message}" could not be fixed here.`, p.hint ?? 'Fix it by hand.');
    return { problem: p.id, did };
  },
  textures() {
    return BUILTIN_TEXTURES.map(({ id, name, category }) => ({ id, name, category }));
  },
  templates() {
    return TEMPLATES.map(({ id, name, description, group }) => ({ id, name, description, group }));
  },
  /** The map view: pixels per cell and where the map's corner is on the canvas (for tests and tools that must click). */
  getView() {
    return { ...store.view };
  },
  /** Move or zoom the map view (any of zoom, x, y). */
  setView(view: Partial<{ zoom: number; x: number; y: number }>): void {
    store.setView({ ...store.view, ...view });
  },
  /** Names of the steps Undo and Redo would take, oldest first. */
  history(): { undo: string[]; redo: string[] } {
    const s = store.getState();
    return { undo: s.past.map((e) => e.label), redo: s.future.map((e) => e.label) };
  },
  isDirty(): boolean {
    return store.dirty;
  },
  listProjects() {
    return clone(store.getState().projects);
  },

  // --- projects
  newProject(name: string, template: TemplateId = 'starter-room'): Promise<void> {
    return store.createProject(name, templateOf(template));
  },
  openProject(id: string): Promise<void> {
    if (!store.getState().projects.some((p) => p.id === id))
      bad(
        `There is no project "${id}" in this browser.${didYouMean(
          id,
          store.getState().projects.map((p) => p.id),
        )} sfm.listProjects() lists them.`,
      );
    return store.openProject(id);
  },
  save(): Promise<boolean> {
    return store.save();
  },
  /**
   * The open project as a backup file (.sfm, the same as Backup in the editor), for a script to save to disk:
   * `fs.writeFileSync(name, Buffer.from(base64, 'base64'))`. The owner opens it with Open → Import.
   */
  async backupFile(): Promise<{ name: string; base64: string; bytes: number }> {
    const { name, bytes } = await store.packageBytes();
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { name, base64: btoa(bin), bytes: bytes.length };
  },
  /**
   * Add a project from a backup file (.sfm, or an exported game .html) given as base64, and open it.
   * If this browser already has that project, the import is added as a copy. Returns its id, or null.
   */
  async importBackup(base64: string): Promise<string | null> {
    let bin: string;
    try {
      bin = atob(base64.replace(/\s+/g, ''));
    } catch {
      bad('importBackup needs the file as base64 text (in Node: fs.readFileSync(file).toString("base64")).');
    }
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const before = new Set(store.getState().projects.map((p) => p.id));
    await store.importPackage(new Blob([bytes]), 'backup.sfm');
    const d = store.getState().dialog;
    if (d?.kind === 'import-conflict') d.onCopy();
    if (d?.kind === 'notice') {
      store.closeDialog();
      return failNull('import_failed', `The file could not be imported: ${d.message}`, 'Give a .sfm backup file (or an exported game .html), base64-encoded.');
    }
    const newOne = () => store.getState().projects.find((p) => !before.has(p.id));
    for (let i = 0; i < 100 && !newOne(); i++) await new Promise((r) => setTimeout(r, 30));
    const added = newOne();
    if (!added) return failNull('import_failed', 'The file was read, but no project was added.', 'Try again, or open it by hand with Open → Import.');
    await store.openProject(added.id);
    return added.id;
  },
  addMap(template: TemplateId = 'empty', name?: string): string {
    store.addLevel(templateOf(template), name);
    return store.getState().levelId!;
  },
  switchMap(id: string): void {
    const levels = store.getState().project?.levels ?? [];
    if (!levels.some((l) => l.id === id))
      bad(
        `There is no map "${id}" in this project.${didYouMean(
          id,
          levels.map((l) => l.id),
        )} Maps: ${levels.map((l) => `"${l.id}" (${l.name})`).join(', ')}.`,
      );
    store.switchLevel(id);
  },

  // --- building (each call is one undo step)
  createRoom(
    x: number,
    y: number,
    w: number,
    h: number,
    opts: { wall?: string; floor?: string; ceiling?: string; floorHeight?: number; roomHeight?: number } = {},
  ): boolean {
    const look = {
      wall: tex(opts.wall ?? DEFAULTS.wall, 'wall'),
      floor: tex(opts.floor ?? DEFAULTS.floor, 'floor'),
      ceiling: tex(opts.ceiling ?? DEFAULTS.ceiling, 'ceiling'),
    };
    const floorHeight = opts.floorHeight ?? DEFAULTS.floorHeight;
    const roomHeight = opts.roomHeight ?? DEFAULTS.roomHeight;
    const floor = needFloor();
    if (w < MIN_ROOM_SIZE || h < MIN_ROOM_SIZE)
      return fail(
        'too_small',
        `A room needs at least ${MIN_ROOM_SIZE} × ${MIN_ROOM_SIZE} cells with its walls; this one is ${w} × ${h}.`,
        'w and h include the walls: the floor inside is (w - 2) × (h - 2). Use 5 or more for a room to walk around in.',
      );
    if (x < 0 || y < 0 || x + w > floor.width || y + h > floor.height)
      return fail(
        'off_map',
        `The room from (${x}, ${y}) to (${x + w - 1}, ${y + h - 1}) does not fit inside the map, which is ${floor.width} × ${floor.height} cells (x 0 to ${floor.width - 1}, y 0 to ${floor.height - 1}).`,
        'Move it or make it smaller. getLevel().width and getLevel().height give the map size.',
      );
    store.editFloor('Draw room', (l) => createRoom(l, { x, y, w, h }, { ...look, floorHeight, ceilingHeight: floorHeight + roomHeight }));
    return true;
  },
  addRoomPreset(
    x: number,
    y: number,
    w: number,
    h: number,
    preset: string,
    opts: { wall?: string; floor?: string; ceiling?: string; floorHeight?: number; roomHeight?: number } = {},
  ): boolean {
    const p = getRoomPreset(preset);
    if (!p)
      bad(
        `sfm.addRoomPreset: there is no room style "${preset}".${didYouMean(
          preset,
          ROOM_PRESETS.map((r) => r.id),
        )} Styles: ${ROOM_PRESETS.map((r) => r.id).join(', ')}.`,
      );
    const floor = needFloor();
    if (w < MIN_ROOM_SIZE || h < MIN_ROOM_SIZE)
      return fail(
        'too_small',
        `A room needs at least ${MIN_ROOM_SIZE} × ${MIN_ROOM_SIZE} cells with its walls; this one is ${w} × ${h}.`,
        'w and h include the walls.',
      );
    if (x < 0 || y < 0 || x + w > floor.width || y + h > floor.height)
      return fail(
        'off_map',
        `The room from (${x}, ${y}) to (${x + w - 1}, ${y + h - 1}) does not fit inside the map, which is ${floor.width} × ${floor.height} cells.`,
        'Move it or make it smaller. getLevel().width and getLevel().height give the map size.',
      );
    const floorHeight = opts.floorHeight ?? DEFAULTS.floorHeight;
    const look = {
      wall: opts.wall === undefined ? undefined : tex(opts.wall, 'wall'),
      floor: opts.floor === undefined ? undefined : tex(opts.floor, 'floor'),
      ceiling: opts.ceiling === undefined ? undefined : tex(opts.ceiling, 'ceiling'),
      floorHeight,
      ceilingHeight: floorHeight + (opts.roomHeight ?? DEFAULTS.roomHeight),
    };
    store.editFloor(`Draw ${p.name.toLowerCase()}`, (l) => createPresetRoom(l, { x, y, w, h }, p.id, look));
    return true;
  },
  roomPresets() {
    return ROOM_PRESETS.map(({ id, name, description, wall, floor, ceiling }) => ({ id, name, description, wall, floor, ceiling }));
  },
  buildLevel(plan: LevelPlan, opts: { replace?: boolean } = {}): { mapId: string; notes: string[]; problems: { severity: string; message: string }[] } {
    const project = store.getState().project;
    if (!project) throw new Error('No project is open. Open or create a project first: await sfm.newProject(name, "empty").');
    // Textures are checked here, so a typo throws with "did you mean" like every other call.
    for (const r of plan.rooms ?? []) {
      if (typeof r !== 'object' || r === null) bad('sfm.buildLevel: every room must be an object { id, x, y, w, h, … }.');
      for (const k of ['wall', 'floor', 'ceiling'] as const) if (r[k] !== undefined) tex(r[k], k);
    }
    for (const l of plan.links ?? []) {
      for (const k of ['wall', 'floor', 'ceiling'] as const) if (l[k] !== undefined) tex(l[k], k);
      if (typeof l.door === 'string') tex(l.door, 'door');
    }
    const { level, notes } = buildLevel(plan);
    const current = store.getState().levelId;
    let mapId = level.id;
    if (opts.replace && current) {
      const old = project.levels.find((l) => l.id === current)!;
      mapId = current;
      store.edit(
        'Build map',
        (p) => ({
          ...p,
          levels: p.levels.map((l) =>
            l.id === current
              ? {
                  ...level,
                  id: current,
                  name: plan.name ?? old.name,
                  // The ground floor keeps its id, so what changed reads as a changed floor, not a new one.
                  floors: level.floors.map((f, i) => (i === 0 && old.floors[0] ? { ...f, id: old.floors[0].id, name: old.floors[0].name } : f)),
                }
              : l,
          ),
        }),
        current,
      );
      // The floors may be new: show the one with the start.
      store.reopenLevel(current);
    } else {
      store.edit('Build map', (p) => ({ ...p, levels: [...p.levels, level] }), level.id);
      store.switchLevel(level.id);
    }
    const built = store.getState().project!.levels.find((l) => l.id === mapId)!;
    return { mapId, notes, problems: levelProblems(built).map((p) => ({ severity: p.severity, message: p.message })) };
  },
  /** Connect two points with a corridor; it cuts through walls on the way. */
  connect(
    from: CellPos,
    to: CellPos,
    opts: { width?: number; bend?: 'horizontal-first' | 'vertical-first'; wall?: string; floor?: string; ceiling?: string } = {},
  ): boolean {
    const a = cellPos(from, 'connect: from');
    const b = cellPos(to, 'connect: to');
    const look = {
      wall: tex(opts.wall ?? DEFAULTS.wall, 'wall'),
      floor: tex(opts.floor ?? DEFAULTS.floor, 'floor'),
      ceiling: tex(opts.ceiling ?? DEFAULTS.ceiling, 'ceiling'),
    };
    const width = opts.width ?? DEFAULTS.corridorWidth;
    if (width < 1 || width > 4) bad(`connect: width must be 1 to 4 cells, not ${width}.`);
    const floor = needFloor();
    if (!inBounds(floor, a.x, a.y) || !inBounds(floor, b.x, b.y)) return offMap(floor, 'The corridor end', [a, b]);
    if (cellAt(floor, a.x, a.y)!.kind === 'empty' && cellAt(floor, b.x, b.y)!.kind === 'empty')
      return fail(
        'not_from_a_room',
        `Both ends of the corridor, (${a.x}, ${a.y}) and (${b.x}, ${b.y}), are empty space, so it would not join anything.`,
        'Start or end it inside a room or on a room wall. Make the rooms first with createRoom.',
      );
    store.editFloor('Draw corridor', (l) => createCorridor(l, a, b, { ...look, width, bend: opts.bend ?? 'horizontal-first' }));
    return true;
  },
  createStairs(
    from: CellPos,
    to: CellPos,
    opts: { direction?: 'up' | 'down' | 'next-floor'; stepHeight?: 1 | 2; width?: number; step?: string; wall?: string; floor?: string; ceiling?: string } = {},
  ): boolean {
    const a = cellPos(from, 'createStairs: from');
    const b = cellPos(to, 'createStairs: to');
    const look = {
      step: tex(opts.step ?? DEFAULTS.step, 'step'),
      wall: tex(opts.wall ?? DEFAULTS.wall, 'wall'),
      floor: tex(opts.floor ?? DEFAULTS.floor, 'floor'),
      ceiling: tex(opts.ceiling ?? DEFAULTS.ceiling, 'ceiling'),
    };
    const width = opts.width ?? DEFAULTS.stairsWidth;
    if (width < 1 || width > 4) bad(`createStairs: width must be 1 to 4 cells, not ${width}.`);
    const floor = needFloor();
    if (!inBounds(floor, a.x, a.y) || !inBounds(floor, b.x, b.y)) return offMap(floor, 'The stairs end', [a, b]);
    if (a.x === b.x && a.y === b.y)
      return fail(
        'same_point',
        `The stairs start and end at the same cell (${a.x}, ${a.y}), so they have no direction.`,
        'Give `to` another cell: the stairs run from `from` towards `to`, one stair per cell.',
      );
    const direction = opts.direction ?? 'up';
    let targetHeight: number | undefined;
    if (direction === 'next-floor') {
      const above = floorAbove();
      if (!above)
        return fail(
          'no_floor_above',
          'There is no floor above this one to climb to.',
          "Add one with sfm.addFloor('top') (then switchFloor back), or use direction 'up'.",
        );
      targetHeight = above.elevation - floor.elevation;
    }
    store.editFloor('Build stairs', (l) =>
      createStairs(l, a, b, {
        ...look,
        width,
        stepHeight: opts.stepHeight ?? DEFAULTS.stairsStep,
        direction: direction === 'down' ? 'down' : 'up',
        targetHeight,
      }),
    );
    return true;
  },
  /** A door; remote: true makes it open only with a linked switch or button. One undo step. */
  placeDoor(x: number, y: number, opts: { texture?: string; key?: 'red' | 'blue' | 'yellow' | null; remote?: boolean } = {}): boolean {
    const doorTex = tex(opts.texture ?? DEFAULTS.door, 'texture');
    const floor = needFloor();
    const cell = cellAt(floor, x, y);
    if (!cell) return offMap(floor, 'The door', [{ x, y }]);
    const hint = 'A door goes in a doorway: across a corridor, or in a wall between two rooms.';
    if (cell.kind === 'empty') return fail('empty_space', `There is nothing at (${x}, ${y}): it is empty space.`, hint);
    const around = [cellAt(floor, x + 1, y), cellAt(floor, x - 1, y), cellAt(floor, x, y + 1), cellAt(floor, x, y - 1)];
    if (around.every((c) => c?.kind === 'floor'))
      return fail('not_in_wall', `(${x}, ${y}) is out in the open: a door there would have no wall beside it.`, hint);
    if (cell.kind === 'wall' && !around.some((c) => c?.kind === 'floor'))
      return fail('not_in_wall', `The wall at (${x}, ${y}) has no open floor beside it: a door there would lead nowhere.`, hint);
    store.editFloor('Place door', (l) => placeDoor(l, { x, y }, { texture: doorTex, key: opts.key ?? null, remote: !!opts.remote }));
    return true;
  },
  placePlayerStart(x: number, y: number, angle?: number): boolean {
    const floor = needFloor();
    const cell = cellAt(floor, x, y);
    if (!cell) return offMap(floor, 'The player start', [{ x, y }]);
    if (cell.kind !== 'floor' || cell.floor === OPEN || cell.window)
      return fail(
        'not_open_floor',
        `(${x}, ${y}) is ${whatIs(cell)}: the player starts on open floor.`,
        'Pick a cell inside a room (getCell(x, y).kind is "floor").',
      );
    commands.playerStart({ x, y }, angle);
    return true;
  },
  /**
   * Put an object on an open floor cell of the floor being edited, e.g. placeThing(4, 3, 'weapon_shotgun').
   * Returns its id, or null if it cannot go there. Switches and buttons need a wall beside the cell;
   * angle picks which wall (0 east, 90 south, 180 west, 270 north). Decorations need props.art.
   */
  placeThing(
    x: number,
    y: number,
    type: Exclude<ThingType, 'player_start'>,
    opts: { angle?: number; props?: Record<string, string | number | boolean> } = {},
  ): string | null {
    if ((type as string) === 'player_start') bad('The player start is placed with sfm.placePlayerStart(x, y, angle).');
    if (!isThingType(type))
      bad(
        `"${type}" is not an object type.${didYouMean(type, [...PLACEABLE.map((t) => t.type), 'decoration'])} Use one from sfm.thingTypes() (or 'decoration').`,
      );
    const props = opts.props ?? {};
    if (!isObject(props)) bad(`placeThing: props must be an object like { ambush: true }, not ${shown(props)}.`);
    for (const [k, v] of Object.entries(props))
      if (!['string', 'number', 'boolean'].includes(typeof v)) bad(`placeThing: props.${k} must be a string, number or boolean, not ${shown(v)}.`);
    if (type === 'decoration' && !props.art) bad('A decoration needs props.art: one of your sprites (sfm.art()), e.g. { props: { art: id } }.');
    const floor = needFloor();
    const cell = cellAt(floor, x, y);
    const name = thingInfo(type).name.toLowerCase();
    if (!cell) {
      offMap(floor, `The ${name}`, [{ x, y }]);
      return null;
    }
    if (cell.kind !== 'floor' || cell.floor === OPEN || cell.window)
      return failNull(
        'not_open_floor',
        `(${x}, ${y}) is ${whatIs(cell)}: objects go on open floor.`,
        'Pick a cell inside a room (getCell(x, y).kind is "floor").',
      );
    let angle = opts.angle;
    if (isWallThing(type)) {
      const sides = wallSides(floor, { x, y });
      if (!sides.length)
        return failNull(
          'no_wall_beside',
          `A ${name} hangs on a wall, but (${x}, ${y}) has no wall beside it.`,
          'Pick an open floor cell right next to a wall.',
        );
      if (angle !== undefined) {
        angle = round90(angle);
        if (!sides.includes(angle))
          return failNull(
            'no_wall_that_side',
            `There is no wall on the ${ANGLE_NAMES[angle]} side of (${x}, ${y}) for the ${name} to hang on.`,
            `Use angle ${sides.map((s) => `${s} (${ANGLE_NAMES[s]})`).join(' or ')} here, or leave angle out.`,
          );
      }
    }
    const changed = commands.placeThing({ x, y }, type, { toward: angle, props });
    const placed = needFloor().things.find((t) => t.type === type && Math.floor(t.x) === x && Math.floor(t.y) === y);
    if (!placed) return failNull('failed', `The ${name} could not be placed at (${x}, ${y}).`, "See sfm.help('placeThing').");
    // The same object was already there: it stays, turned as asked.
    if (!changed && angle !== undefined && placed.angle !== normAngle(angle)) commands.setThingAngle(placed.id, angle);
    return placed.id;
  },
  /** Change an object's settings, e.g. setThingProps(id, { health: 200, ambush: true, hard: false }). undefined removes one. */
  setThingProps(id: string, patch: Record<string, string | number | boolean | undefined>): boolean {
    for (const [k, v] of Object.entries(patch))
      if (v !== undefined && !['string', 'number', 'boolean'].includes(typeof v))
        bad(`setThingProps: ${k} must be a string, number or boolean (or undefined to remove it), not ${shown(v)}.`);
    if (!needThing(id)) return fail('no_such_thing', `There is no object "${id}" on the floor being edited.`, whereIs(id).trim());
    commands.setThingProps(id, patch);
    return true;
  },
  /** Link (or unlink, if already linked) the door at x, y to a switch or button. Lift cells can be linked too. */
  linkDoor(switchId: string, x: number, y: number): boolean {
    return api.linkSwitch(switchId, x, y);
  },
  /** Link (or unlink) a door or lift cell to a switch or button. */
  linkSwitch(switchId: string, x: number, y: number): boolean {
    const t = needThing(switchId);
    if (!t) return fail('no_such_thing', `There is no switch or button "${switchId}" on the floor being edited.`, whereIs(switchId).trim());
    if (!isSwitch(t.type))
      return fail(
        'not_a_switch',
        `"${switchId}" is a ${thingInfo(t.type).name.toLowerCase()}, not a switch or button.`,
        "Place one with placeThing(x, y, 'switch' or 'button').",
      );
    const floor = needFloor();
    const cell = cellAt(floor, x, y);
    if (!cell) return offMap(floor, 'The cell', [{ x, y }]);
    const linked = t.links?.some((l) => l.x === x && l.y === y);
    if (!linked && !(cell.kind === 'floor' && (cell.door || cell.lift)))
      return fail(
        'not_a_door',
        `(${x}, ${y}) is ${whatIs(cell)}: only doors and lifts can be linked to a switch.`,
        'Make a door there first (placeDoor), or a lift (setLift).',
      );
    return commands.toggleLink(switchId, { x, y });
  },

  // --- special cells (version 5). Each works on the given floor cells of the floor being edited.
  /**
   * Make cells a lift (null: stop being one). `to` is the other end of its trip in height steps,
   * like floorHeight (default: one wall, 8 steps, above where it rests). `wait` seconds at the top (3),
   * `speed` steps per second (16), `touch`: goes when stepped on (otherwise E, or a linked switch).
   * Joined lift cells with the same settings move together.
   */
  setLift(cells: CellPos[], lift: Partial<Lift> | null = {}): boolean {
    if (!onOpenFloor(cells, 'lift', (c) => !c.door && !c.window)) return false;
    api.select(cells);
    commands.setSelectionLift(lift);
    return true;
  },
  /** Mark cells as a secret area (counted on the score screen when the player steps in). */
  setSecret(cells: CellPos[], on = true): boolean {
    if (!onOpenFloor(cells, 'secret area')) return false;
    api.select(cells);
    commands.setSelectionSecret(on);
    return true;
  },
  /**
   * Make floors hurt: 'slime', 'acid' or 'lava' (null: stop). `texture` also paints the matching
   * floor. A floor painted with the lava, acid or slime texture hurts by itself; null makes it harmless.
   */
  setHazard(cells: CellPos[], kind: HazardKind | null, texture = true): boolean {
    if (!onOpenFloor(cells, 'floor that hurts')) return false;
    api.select(cells);
    commands.setSelectionHazard(kind, texture);
    return true;
  },
  /** A light effect: 'flicker', 'pulse', 'strobe' or 'fire' (null: steady light). */
  setLightEffect(cells: CellPos[], fx: LightFx | null): boolean {
    if (!onOpenFloor(cells, 'light effect')) return false;
    api.select(cells);
    commands.setSelectionLightFx(fx);
    return true;
  },
  /**
   * Water (version 10) over floor cells of the floor being edited: `area` is a rectangle
   * { x, y, w, h } or a list of cells. `depth`: 'shallow' (wading), 'deep' (swimming) or
   * how deep in height steps (a wall is 8; more than 4 is swum in). `colour` (or `color`):
   * 'clear', 'murky', 'sewer' or 'blood'. `current`: { angle (0 east, 90 south) or dir
   * ('north', 'east', ...), speed (cells per second) }, or null for none. `hazard`: 'slime',
   * 'acid' or 'lava' makes the water burn (null: it does not). `sink`: bodies and items sink
   * instead of floating. Only what is given changes; new water starts shallow and clear.
   * `null` instead of options drains the water. Doors, windows and lifts never hold water.
   * The water's top stays level with where the floor was: new water digs the floor down by
   * its depth, a new depth moves the bottom, and draining fills the floor back in.
   * `keepFloor: true` leaves the floor where it is (for a pool you have already shaped).
   */
  setWater(
    area: { x: number; y: number; w: number; h: number } | CellPos[],
    opts: {
      depth?: number | 'shallow' | 'deep';
      colour?: WaterPatch['color'];
      color?: WaterPatch['color'];
      current?: { angle?: number; dir?: string; speed?: number } | null;
      hazard?: HazardKind | null;
      sink?: boolean;
      keepFloor?: boolean;
    } | null = {},
  ): boolean {
    const cells = areaCells(area, 'setWater: area');
    if (opts && typeof opts.depth === 'number' && (opts.depth < 1 || opts.depth > 64))
      bad(`setWater: depth must be 1 to 64 steps (or 'shallow' or 'deep'), not ${opts.depth}.`);
    if (opts?.current) {
      onlyKeys(opts.current, ['angle', 'dir', 'speed'], 'setWater: current');
      const c = opts.current;
      if (c.dir !== undefined && !['north', 'east', 'south', 'west', 'n', 'e', 's', 'w'].includes(String(c.dir).toLowerCase()))
        bad(`setWater: current.dir must be 'north', 'east', 'south' or 'west', not ${shown(c.dir)}.`);
      if (c.angle !== undefined && (typeof c.angle !== 'number' || !Number.isFinite(c.angle)))
        bad(`setWater: current.angle must be a number, not ${shown(c.angle)}.`);
      if (c.speed !== undefined && (typeof c.speed !== 'number' || c.speed < 0 || c.speed > 8))
        bad(`setWater: current.speed must be 0 to 8 cells a second, not ${shown(c.speed)}.`);
    }
    if (!onOpenFloor(cells, 'water', (c) => !c.door && !c.window && !c.lift)) return false;
    api.select(cells);
    if (opts === null) {
      commands.setSelectionWater(null);
      return true;
    }
    const patch: WaterPatch = {};
    if (opts.depth !== undefined) patch.depth = opts.depth;
    const color = opts.colour ?? opts.color;
    if (color) patch.color = color;
    if (opts.current !== undefined)
      patch.current = opts.current ? { angle: currentAngle(opts.current.angle ?? opts.current.dir), speed: opts.current.speed ?? 2 } : null;
    if (opts.hazard !== undefined) patch.hazard = opts.hazard;
    if (opts.sink !== undefined) patch.sink = opts.sink;
    commands.setSelectionWater(patch, { keepFloor: opts.keepFloor });
    return true;
  },
  /** The water in a cell of the floor being edited, or null when it is dry (version 10). */
  getWater(x: number, y: number) {
    const l = needFloor();
    const c = cellAt(l, x, y);
    return c?.kind === 'floor' && c.water ? clone(c.water) : null;
  },
  /**
   * A teleporter pad at x, y and its destination at destX, destY (on `destFloor`, default the same floor),
   * where the player arrives facing `angle` (0 east, 90 south, 180 west, 270 north).
   * Returns both ids, or null if either cannot go there. One undo step.
   */
  placeTeleporter(
    x: number,
    y: number,
    destX: number,
    destY: number,
    opts: { destFloor?: string | number; angle?: number } = {},
  ): { teleporter: string; destination: string } | null {
    const here = needFloor().id;
    store.beginBatch('Place teleporter');
    let ok = false;
    try {
      if (opts.destFloor !== undefined && !api.switchFloor(opts.destFloor)) return null;
      const destination = api.placeThing(destX, destY, 'teleport_dest', { angle: opts.angle ?? 0 });
      if (needFloor().id !== here) store.switchFloor(here);
      if (!destination) return null;
      const teleporter = api.placeThing(x, y, 'teleporter', { props: { to: destination } });
      if (!teleporter) return null;
      ok = true;
      return { teleporter, destination };
    } finally {
      store.endBatch(ok);
      if (needFloor().id !== here) store.switchFloor(here);
    }
  },
  /** Copy part of the floor being edited (a rectangle, or a list of cells) with the objects in it. Returns its size, or null. */
  copyArea(area: { x: number; y: number; w: number; h: number } | CellPos[]): { w: number; h: number } | null {
    const l = needFloor();
    const cells = areaCells(area, 'copyArea: area');
    const idx = cells.filter((c) => inBounds(l, c.x, c.y)).map((c) => cellIndex(l, c.x, c.y));
    const clip = copyArea(l, idx);
    if (!clip)
      return failNull('nothing_there', 'There is nothing to copy there: only empty space, or outside the map.', 'Give the area of a room, its walls included.');
    copied = clip;
    return { w: clip.w, h: clip.h };
  },
  /** Paste what copyArea copied with its top-left corner at x, y (on the floor being edited, which may be another floor or map). */
  pasteArea(x: number, y: number): boolean {
    const clip = copied;
    if (!clip) return fail('nothing_copied', 'Nothing has been copied yet.', 'Call sfm.copyArea(area) first.');
    const floor = needFloor();
    if (!inBounds(floor, x, y)) return offMap(floor, 'The corner', [{ x, y }]);
    store.editFloor('Paste', (l) => pasteArea(l, clip, { x, y }).floor);
    return true;
  },
  /** Every power-up: its object type, what it does, and the settings it has (change them with setGameSettings({ powerups: … })). */
  powerUps() {
    const s = needProject().settings.powerups;
    return POWERS.map((p) => ({ id: p.id, type: p.thing, name: p.name, hint: p.hint, fields: p.fields.map((f) => ({ ...f })), settings: { ...s[p.id] } }));
  },
  /** Floors that hurt, with their matching texture and damage per second. */
  hazards() {
    const s = needProject().settings.hazards;
    return HAZARDS.map((h) => ({ ...h, damage: s[h.id] }));
  },
  /** The project's game settings: difficulty levels, weapons, enemies, starting ammo. */
  gameSettings(): GameSettings {
    return clone(needProject().settings);
  },
  /** Change game settings, e.g. setGameSettings({ enemies: { zombie: { health: 10 } } }). Missing parts stay as they are. */
  setGameSettings(patch: DeepPartial<Pick<GameSettings, (typeof SETTINGS_KEYS)[number]>>): void {
    const base = needProject().settings;
    checkSettings(patch as Record<string, unknown>, base);
    if (patch.hands) checkHands(patch.hands as Partial<HandSettings>);
    store.updateGameSettings('Change game settings', (s) => {
      const out = merge(s, patch);
      return { ...out, hands: normalizeHands(out.hands), hazardEnemies: out.hazardEnemies !== false };
    });
  },
  /**
   * The looks the player's hands can have in first person: skins (people of every skin tone,
   * machines, creatures), gloves and sleeves, by id. Any '#rrggbb' colour works as a skin or sleeve too.
   */
  handLooks() {
    return {
      skins: SKINS.map((s) => ({ id: s.id, name: s.name, group: s.group, finish: s.finish, color: rgbToHex(s.color) })),
      gloves: GLOVES.map((g) => ({ id: g.id, name: g.name, fingerless: !!g.fingerless })),
      sleeves: SLEEVES.map((s) => ({ id: s.id, name: s.name, color: rgbToHex(s.color) })),
      finishes: [...HAND_FINISHES],
      size: [60, 140],
      current: clone(needProject().settings.hands),
    };
  },
  /**
   * The player's hands: setHands({ skin: 'skin7', gloves: 'tactical', sleeve: 'black' }), a robot
   * setHands({ skin: 'steel', sleeve: 'armor' }), any colour setHands({ skin: '#3a8f5c', finish: 'skin' }),
   * size (60–140 %), left: true for left-handed, x and y to move them on screen (−60…60, pixels of a
   * 640 × 400 view) and sway (0–200 %). Missing parts stay as they are. Returns the result.
   */
  setHands(patch: Partial<HandSettings>): HandSettings {
    const cur = needProject().settings.hands;
    checkHands(patch);
    const hands = normalizeHands({ ...cur, ...patch });
    store.updateGameSettings('Change the hands', (s) => ({ ...s, hands }));
    return clone(hands);
  },
  // --- music and sounds
  /** The project's sounds and music: imported files, and tunes made in the app (a recipe, no file). */
  sounds() {
    return needProject()
      .assets.filter((a) => a.kind === 'sound' || a.kind === 'music')
      .map((a) => clone(a));
  },
  /** The built-in tunes, to use as they are or to start a tune from. */
  musicLibrary() {
    return MUSIC_LIBRARY.map((t) => ({
      id: t.id,
      name: t.name,
      genre: t.recipe.genre,
      mood: t.recipe.mood,
      energy: Math.round(t.recipe.intensity * 100),
      description: t.description,
      tags: [...t.tags],
    }));
  },
  /** The moods and styles makeMusic takes, each with what it sounds like. */
  musicStyles() {
    return { moods: clone([...MOODS]), genres: clone([...MUSIC_GENRES]) };
  },
  /**
   * Make a tune and add it to the project's music (one undo step). Start from nothing, a built-in
   * tune or one of the project's tunes (from), and set its mood, style, energy, tempo or seed.
   * The same tune twice gives the one already there. Returns its id, for setMapMusic or setTitleMusic.
   */
  makeMusic(opts: { from?: string; mood?: MoodId; genre?: GenreId; energy?: number; tempo?: number; seed?: number; name?: string } = {}): string {
    if (opts.energy !== undefined && (opts.energy < 0 || opts.energy > 100)) bad(`makeMusic: energy must be from 0 to 100, not ${opts.energy}.`);
    if (opts.tempo !== undefined && (opts.tempo < 40 || opts.tempo > 220)) bad(`makeMusic: tempo must be from 40 to 220 beats a minute, not ${opts.tempo}.`);
    const base: MusicRecipe =
      opts.from !== undefined
        ? recipeOf(opts.from, 'makeMusic')
        : { v: 1, name: '', seed: Math.floor(Math.random() * 2147483646) + 1, mood: 'tense', genre: 'horror', intensity: 0.5 };
    const mood = opts.mood ?? base.mood;
    const genre = opts.genre ?? base.genre;
    const recipe = cleanRecipe({
      ...base,
      mood,
      genre,
      ...(opts.energy !== undefined ? { intensity: opts.energy / 100 } : {}),
      ...(opts.tempo !== undefined ? { tempo: opts.tempo } : {}),
      ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
      name: opts.name?.trim() || base.name || `${MUSIC_GENRES.find((g) => g.id === genre)?.name} (${MOODS.find((m) => m.id === mood)?.name.toLowerCase()})`,
    });
    return store.addMadeMusic(recipe, recipe.name) ?? bad('makeMusic: open a project first.');
  },
  /** A new tune in the same style as a built-in tune or one of the project's tunes; n picks which (1, 2, 3…). Added like makeMusic. Returns its id. */
  musicVariation(from: string, n = 1): string {
    if (n < 1) bad(`musicVariation: n must be 1 or more, not ${n}.`);
    const recipe = variation(recipeOf(from, 'musicVariation'), n);
    return store.addMadeMusic(recipe, recipe.name) ?? bad('musicVariation: open a project first.');
  },
  /** The current map's music: one of the project's sounds or tunes (sfm.sounds()), a built-in tune id (added to the project first), or null for none. */
  setMapMusic(id: string | null): boolean {
    needLevel();
    return withMusic(id, 'setMapMusic', (m) => store.setMusic(m));
  },
  /** The title screen's music, the same way as setMapMusic (a campaign's own title music wins in a campaign). */
  setTitleMusic(id: string | null): boolean {
    needProject();
    return withMusic(id, 'setTitleMusic', (m) => store.setTitleMusic(m));
  },
  /** The project's own pictures (pixel art). */
  art() {
    return needProject()
      .assets.filter((a) => a.kind === 'texture' || a.kind === 'sprite')
      .map((a) => clone(a));
  },
  /**
   * Add a sprite sheet to the project's sprites: the picture (a PNG data URL) and its description
   * { frameW, frameH, animations: [{ name, frames, fps, loop }] } (docs/SPRITE_SHEETS.md), as
   * studio.exportSheet() gives them. Returns its id.
   */
  async addSheet(name: string, png: string, sheet: SpriteSheet): Promise<string> {
    const img = await decodeImage(dataUrlBytes(png));
    if (!img) throw new SfmInputError('The sheet picture could not be read. Give a PNG as a data URL ("data:image/png;base64,…").');
    const s = normalizeSheet(sheet, img.width, img.height);
    if (!s) throw new SfmInputError('The sheet description could not be used with this picture: see docs/SPRITE_SHEETS.md.');
    const id = await store.saveSheet({ name, canvas: img, sheet: s });
    if (!id) throw new Error('The sheet could not be added (is a project open?).');
    return id;
  },
  /**
   * Use one of the project's sprites (or sheets) as the look of an enemy, a weapon in hand or an
   * object, e.g. setLook('enemy_zombie', id); null goes back to the built-in look. The ids are in
   * studio.looks().
   */
  setLook(look: LookId, assetId: string | null): void {
    if (!LOOKS.some((l) => l.id === look))
      bad(
        `"${look}" is not something a sprite can be the look of.${didYouMean(
          look,
          LOOKS.map((l) => l.id),
        )} See studio.looks().`,
      );
    if (assetId && !needProject().assets.some((a) => a.id === assetId && a.kind === 'sprite'))
      bad(`There is no sprite "${assetId}" in this project. sfm.art() lists your pictures (kind 'sprite').`);
    store.setLook(look, assetId);
  },
  /** Make a picture for the project from rows of colours ('#rrggbb', or '' for see-through), as a texture or sprite. Returns its id. */
  async addArt(name: string, kind: 'texture' | 'sprite', rows: string[][], category?: 'wall' | 'floor' | 'ceiling'): Promise<string | null> {
    const n = rows.length;
    if (!n) bad('addArt: rows is empty. Give rows of colours, e.g. 16 rows of 16 "#rrggbb" strings.');
    rows.forEach((row, y) => {
      if (!Array.isArray(row)) bad(`addArt: rows[${y}] must be a list of colours, not ${shown(row)}.`);
      row.forEach((col, x) => {
        if (col && (typeof col !== 'string' || !/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(col)))
          bad(`addArt: rows[${y}][${x}] must be a colour like "#a0785a" (or "" for see-through), not ${shown(col)}.`);
      });
    });
    const c = document.createElement('canvas');
    c.width = n;
    c.height = n;
    const g = c.getContext('2d')!;
    rows.forEach((row, y) =>
      row.forEach((col, x) => {
        if (!col) return;
        g.fillStyle = col;
        g.fillRect(x, y, 1, 1);
      }),
    );
    return store.saveArt({ name, kind, category, canvas: c });
  },
  /** Objects on the floor being edited. */
  things(): { id: string; type: ThingType; x: number; y: number; angle: number }[] {
    return needFloor().things.map(({ id, type, x, y, angle }) => ({ id, type, x, y, angle }));
  },
  removeThing(id: string): boolean {
    if (!needThing(id)) return fail('no_such_thing', `There is no object "${id}" on the floor being edited.`, whereIs(id).trim());
    return commands.deleteThing(id);
  },
  /** Everything the Place Object tool can put down. */
  thingTypes() {
    return PLACEABLE.map(({ type, name, tab }) => ({ type, name, tab }));
  },
  /** The creator's "Players can jump" setting. */
  setAllowJump(on: boolean): void {
    store.setAllowJump(on);
  },
  /** Paint cells as wall, floor or ceiling, or erase them. The texture defaults to the built-in one (never the editor's brush). */
  paint(cells: CellPos[], what: 'wall' | 'floor' | 'ceiling' | 'erase', texture?: string): boolean {
    const list = cellList(cells, 'paint: cells');
    const t = what === 'erase' ? '' : tex(texture ?? DEFAULTS[what], 'texture');
    const floor = needFloor();
    const inside = list.filter((c) => inBounds(floor, c.x, c.y));
    if (!inside.length)
      return list.length ? offMap(floor, 'The cell', list.slice(0, 2)) : fail('nothing_given', 'No cells were given.', 'Give a list of cells [{ x, y }, …].');
    if (what === 'ceiling' && !inside.some((c) => cellAt(floor, c.x, c.y)!.kind === 'floor'))
      return fail(
        'not_open_floor',
        'None of these cells is open floor, and only open floor has a ceiling.',
        "Paint them 'floor' first, or pick cells inside a room.",
      );
    const paint =
      what === 'erase'
        ? ({ mode: 'erase' } as const)
        : what === 'wall'
          ? ({ mode: 'wall', texture: t } as const)
          : what === 'floor'
            ? ({ mode: 'floor', texture: t, ceiling: DEFAULTS.ceiling } as const)
            : ({ mode: 'ceiling', texture: t } as const);
    store.editFloor(what === 'erase' ? 'Erase' : `Paint ${what}`, (l) => paintCells(l, inside, paint));
    return true;
  },
  /** Paint-bucket fill from x, y. The texture defaults to the built-in one (never the editor's brush). */
  fill(x: number, y: number, layer: 'floor' | 'wall' | 'ceiling', texture?: string): boolean {
    const t = tex(texture ?? DEFAULTS[layer], 'texture');
    const floor = needFloor();
    const cell = cellAt(floor, x, y);
    if (!cell) return offMap(floor, 'The cell', [{ x, y }]);
    if (layer === 'wall' && cell.kind !== 'wall')
      return fail(
        'wrong_cell',
        `Filling walls starts from a wall, but (${x}, ${y}) is ${whatIs(cell)}.`,
        'Pick a wall cell: the fill repaints the connected walls with the same texture.',
      );
    if (layer === 'ceiling' && cell.kind !== 'floor')
      return fail('wrong_cell', `Filling a ceiling starts from open floor, but (${x}, ${y}) is ${whatIs(cell)}.`, 'Pick a cell inside a room.');
    if (layer === 'floor' && cell.kind === 'wall')
      return fail(
        'wrong_cell',
        `Filling a floor starts from open floor or empty space, but (${x}, ${y}) is a wall.`,
        'Pick a cell inside a room (or inside an area closed in by walls).',
      );
    store.editFloor(`Fill ${layer}`, (l) => fillArea(l, { x, y }, layer, t, DEFAULTS.ceiling));
    return true;
  },
  /** Select cells, then use setHeights / setLight / setTexture on them. */
  select(cells: CellPos[]): void {
    const l = needFloor();
    store.setSelection({ cells: cells.filter((c) => inBounds(l, c.x, c.y)).map((c) => cellIndex(l, c.x, c.y)) });
  },
  selectRoom(x: number, y: number): number {
    commands.selectRoom({ x, y });
    return store.getState().selection.cells.length;
  },
  setHeights(h: { floorHeight?: number; ceilingHeight?: number }): boolean {
    if (h.floorHeight === undefined && h.ceilingHeight === undefined)
      bad('setHeights needs floorHeight and/or ceilingHeight, e.g. setHeights({ floorHeight: 16 }).');
    if (!selected()) return false;
    commands.setSelectionHeights(h);
    return true;
  },
  setLight(light: number): boolean {
    if (!selected()) return false;
    commands.setSelectionLight(light);
    return true;
  },
  setTexture(slot: 'wall' | 'floor' | 'ceiling', texture: string): boolean {
    tex(texture, 'texture');
    if (!selected()) return false;
    const floor = needFloor();
    if (slot !== 'wall' && !store.getState().selection.cells.some((i) => floor.cells[i]?.kind === 'floor'))
      return fail('not_open_floor', `None of the selected cells is open floor, so none has a ${slot}.`, 'Select cells inside a room (selectRoom(x, y)).');
    commands.setSelectionTexture(slot, texture);
    return true;
  },
  undo(): void {
    if (store.inBatch)
      bad('sfm.undo() cannot be used inside sfm.batch: the batch becomes one undo step when it ends. Throw an error inside the batch to undo all of it.');
    store.undo();
  },
  redo(): void {
    if (store.inBatch) bad('sfm.redo() cannot be used inside sfm.batch.');
    store.redo();
  },
  setTool(tool: ToolId): void {
    store.setTool(tool);
  },
  /** Cut a window into the wall at x, y. Returns true, or the reason when it cannot go there (also in lastError()). */
  placeWindow(x: number, y: number, size: WindowSize = 'small'): true | string {
    const floor = needFloor();
    const next = placeWindow(floor, { x, y }, size);
    if (typeof next === 'string') {
      setError({ code: 'no_window_here', message: next, hint: 'A window goes in a wall with open floor on two opposite sides.' });
      return next;
    }
    store.editFloor('Cut window', () => next);
    return true;
  },
  // ------------------------------------------------------------ dialogue (version 9)

  /**
   * Someone who speaks in dialogues. `style`: 'box' (a dialogue box with their `portrait`, an own
   * picture id) or 'radio' (an intercom or radio voice, no face). Voice: `speak` (read aloud with
   * the device voice), `voice` (a device voice name), `pitch` 0–2, `rate` 0.5–2, `radio` (gritty
   * radio sound). Returns their id.
   */
  addSpeaker(name: string, opts: Partial<Omit<Speaker, 'id' | 'name'>> = {}): string {
    if (!name.trim()) bad('A speaker needs a name, e.g. sfm.addSpeaker("Control", { style: "radio" }).');
    const sp = newSpeaker(name.trim().slice(0, 60), opts);
    store.editStory('New speaker', (s) => ({ ...s, speakers: [...s.speakers, sp] }));
    return sp.id;
  },
  /** A new, empty dialogue (add lines with addLine). `pause`: freeze the game while it plays (default true). Returns its id. */
  addDialogue(name: string, opts: { pause?: boolean; skippable?: boolean } = {}): string {
    const d = newDialogue(name.trim().slice(0, 80) || 'Dialogue', { pause: opts.pause !== false, skippable: opts.skippable !== false });
    store.editStory('New dialogue', (s) => ({ ...s, dialogues: [...s.dialogues, d] }));
    return d.id;
  },
  /**
   * Add a line to a dialogue; returns its id. `speaker`: a speaker id or name (absent or null: a
   * narrator). `audio`: an own sound id said instead of the device voice. `voiced` false: text
   * only. `when`: a condition ({ if: 'flag', flag } | { if: 'no_flag', flag } | { if: 'key', key }
   * | { if: 'killed', thing }). `set`: flags to turn on or off ({ met_guard: true }). `actions`:
   * event actions to do when it appears. `next`: 'next' (default), 'end' or a line id. `after`:
   * put it after this line id instead of at the end.
   */
  addLine(
    dialogueId: string,
    text: string,
    opts: {
      speaker?: string | null;
      audio?: string | null;
      voiced?: boolean;
      when?: Condition | null;
      set?: FlagSet[] | Record<string, boolean>;
      actions?: DialogueLine['actions'];
      next?: 'next' | 'end' | string;
      after?: string;
    } = {},
  ): string {
    const d = needDialogue(dialogueId);
    const speaker = opts.speaker == null ? null : findSpeaker(opts.speaker);
    if (opts.next && opts.next !== 'next' && opts.next !== 'end' && !d.lines.some((l) => l.id === opts.next))
      bad(
        `"${opts.next}" is not a line of "${d.name}". Use 'next', 'end' or the id addLine returned (add the line it goes to first, or set it later with setLine).`,
      );
    const line = newLine({
      speaker,
      text: String(text).slice(0, 2000),
      audio: opts.audio ?? null,
      voiced: opts.voiced !== false,
      when: conditionOf(opts.when),
      set: flagSets(opts.set),
      actions: opts.actions ? checkActions<DialogueLine['actions'][number]>(opts.actions, 'addLine: opts.actions', ACTION_KINDS) : [],
      next: opts.next ?? 'next',
    });
    const at = opts.after ? d.lines.findIndex((l) => l.id === opts.after) : -1;
    if (opts.after && at < 0) bad(`"${opts.after}" is not a line of "${d.name}".`);
    editDialogue(d.id, 'New line', (x) => ({ ...x, lines: at < 0 ? [...x.lines, line] : [...x.lines.slice(0, at + 1), line, ...x.lines.slice(at + 1)] }));
    return line.id;
  },
  /** Change a line: any of the addLine options, and `text`. */
  setLine(
    dialogueId: string,
    lineId: string,
    patch: {
      text?: string;
      speaker?: string | null;
      audio?: string | null;
      voiced?: boolean;
      when?: Condition | null;
      set?: FlagSet[] | Record<string, boolean>;
      next?: string;
    },
  ): void {
    const d = needDialogue(dialogueId);
    const line = d.lines.find((l) => l.id === lineId);
    if (!line) bad(`"${lineId}" is not a line of "${d.name}".`);
    if (patch.next && patch.next !== 'next' && patch.next !== 'end' && !d.lines.some((l) => l.id === patch.next))
      bad(`"${patch.next}" is not a line of "${d.name}". Use 'next', 'end' or a line id.`);
    const next: DialogueLine = {
      ...line,
      ...(patch.text !== undefined ? { text: String(patch.text).slice(0, 2000) } : {}),
      ...(patch.speaker !== undefined ? { speaker: patch.speaker === null ? null : findSpeaker(patch.speaker) } : {}),
      ...(patch.audio !== undefined ? { audio: patch.audio } : {}),
      ...(patch.voiced !== undefined ? { voiced: patch.voiced } : {}),
      ...(patch.when !== undefined ? { when: conditionOf(patch.when) } : {}),
      ...(patch.set !== undefined ? { set: flagSets(patch.set) } : {}),
      ...(patch.next !== undefined ? { next: patch.next } : {}),
    };
    editDialogue(d.id, 'Change line', (x) => ({ ...x, lines: x.lines.map((l) => (l.id === lineId ? next : l)) }));
  },
  /**
   * A choice the player can pick after a line; returns its id. `goto`: the line it leads to
   * (absent or null: the dialogue ends). `when` and `set` as in addLine.
   */
  addChoice(
    dialogueId: string,
    lineId: string,
    text: string,
    opts: { goto?: string | null; when?: Condition | null; set?: FlagSet[] | Record<string, boolean> } = {},
  ): string {
    const d = needDialogue(dialogueId);
    const line = d.lines.find((l) => l.id === lineId);
    if (!line) bad(`"${lineId}" is not a line of "${d.name}". Use the id addLine returned.`);
    if (line.choices.length >= 6) bad('A line can have at most 6 choices.');
    if (opts.goto && !d.lines.some((l) => l.id === opts.goto))
      bad(`"${opts.goto}" is not a line of "${d.name}". Add the line it leads to first, then the choice.`);
    const c = newChoice(String(text).slice(0, 200), { goto: opts.goto ?? null, when: conditionOf(opts.when), set: flagSets(opts.set) });
    editDialogue(d.id, 'New choice', (x) => ({ ...x, lines: x.lines.map((l) => (l.id === lineId ? { ...l, choices: [...l.choices, c] } : l)) }));
    return c.id;
  },
  /**
   * Start a dialogue when something happens on the current map (this makes an event; returns its
   * id). `on`: 'start' | 'finish' (at the exit, before the map ends) | 'all_killed' | { enter: { x,
   * y, w, h } } | { use: thingId } | { pickup: thingId } | { kill: thingId } | { read: thingId } |
   * { artifact: thingId } | { door: { x, y } } | { time: seconds } | { flag: name }. `once`
   * (default true): only the first time.
   */
  triggerDialogue(dialogueId: string, on: TriggerSpec, opts: { once?: boolean; name?: string } = {}): string {
    const d = needDialogue(dialogueId);
    const trigger = triggerOf(on);
    const e = {
      ...newEvent(opts.name ?? `Say: ${d.name}`, trigger.kind),
      trigger,
      actions: [{ do: 'dialogue' as const, id: d.id }],
      once: opts.once !== false,
    };
    store.editLevelStory('New event', (s) => ({ ...s, events: [...s.events, e] }));
    return e.id;
  },
  /** Every dialogue: its lines and their choices. */
  dialogues(): Dialogue[] {
    return structuredClone(store.getState().project?.story.dialogues ?? []);
  },
  speakers(): Speaker[] {
    return structuredClone(store.getState().project?.story.speakers ?? []);
  },

  /** Story, episodes and campaigns: add them in code. Each returns the new id. */
  story: {
    /** A story sequence of slides. slides: [{ title, text, subtext, image, … }]; patch: { advance, music, speak, … }. */
    addSequence(name: string, slides: Partial<Slide>[] = [{}], patch: Partial<StorySequence> = {}): string {
      slides.forEach((sl, i) => {
        if (!isObject(sl)) bad(`story.addSequence: slides[${i}] must be an object like { title, text }, not ${shown(sl)}.`);
        onlyKeys(sl, SLIDE_KEYS, `story.addSequence: slides[${i}]`);
      });
      onlyKeys(patch, SEQUENCE_KEYS, 'story.addSequence: patch');
      if (patch.advance !== undefined) oneOfOr(patch.advance, ['click', 'timed', 'narration'], 'story.addSequence: patch.advance');
      const q = { ...newSequence(name), ...patch, slides: slides.map((sl) => newSlide(sl)) };
      store.editStory('New story sequence', (s) => ({ ...s, sequences: [...s.sequences, q] }));
      return q.id;
    },
    /** A document to read. patch: { title, text (one page) or pages, kind, style, author, date, background, audio }. */
    addDocument(name: string, patch: Partial<StoryDocument> & { text?: string; pages?: (StoryDocument['pages'][number] | string)[] } = {}): string {
      onlyKeys(patch, DOCUMENT_KEYS, 'story.addDocument: patch');
      const { text, pages, kind, ...rest } = patch;
      if (kind !== undefined)
        oneOfOr(
          kind,
          DOC_KINDS.map((k) => k.id),
          'story.addDocument: patch.kind',
        );
      if (rest.style !== undefined)
        oneOfOr(
          rest.style,
          DOC_STYLES.map((s) => s.id),
          'story.addDocument: patch.style',
        );
      if (text !== undefined && pages !== undefined) bad('story.addDocument: give text (one page) or pages, not both.');
      if (text !== undefined && typeof text !== 'string') bad(`story.addDocument: text must be a string, not ${shown(text)}.`);
      if (pages !== undefined && !Array.isArray(pages))
        bad(`story.addDocument: pages must be a list like [{ text: '…', image: null }] or ['page 1', 'page 2'], not ${shown(pages)}.`);
      const pageList = text !== undefined ? [{ text, image: null }] : pages?.map((p, i) => pageOf(p, i));
      const d: StoryDocument = { ...newDocument(name, (kind as DocKind | undefined) ?? 'note'), ...rest, ...(pageList ? { pages: pageList } : {}) };
      store.editStory('New document', (s) => ({ ...s, documents: [...s.documents, d] }));
      return d.id;
    },
    /** An event on the current map: when `trigger` happens, `actions` run. */
    addEvent(name: string, trigger: GameEvent['trigger'] | TriggerSpec, actions: GameEvent['actions'], once = true): string {
      const t = isObject(trigger) && 'kind' in trigger ? checkTrigger(trigger as GameEvent['trigger']) : triggerOf(trigger as TriggerSpec);
      const list = checkActions<GameEvent['actions'][number]>(actions, 'story.addEvent: actions', ACTION_KINDS);
      const e = { ...newEvent(name, t.kind), trigger: t, actions: list, once };
      store.editLevelStory('New event', (s) => ({ ...s, events: [...s.events, e] }));
      return e.id;
    },
    /** A cutscene on the current map. */
    addCutscene(name: string, steps: Cutscene['steps'], skippable = true): string {
      const list = checkActions<Cutscene['steps'][number]>(steps, 'story.addCutscene: steps', STEP_KINDS);
      const c = { ...newCutscene(name), steps: list, skippable };
      store.editLevelStory('New cutscene', (s) => ({ ...s, cutscenes: [...s.cutscenes, c] }));
      return c.id;
    },
    /** The sequences shown before (intro) and after (outro) the current map; null for none. */
    setMapStory(patch: { intro?: string | null; outro?: string | null }): void {
      const seqs = needProject().story.sequences;
      for (const k of ['intro', 'outro'] as const)
        if (patch[k] && !seqs.some((q) => q.id === patch[k]))
          bad(
            `story.setMapStory: ${k} "${patch[k]}" is not a story sequence.${didYouMean(
              patch[k]!,
              seqs.map((q) => q.id),
            )} Make one with sfm.story.addSequence and use the id it returns, or null.`,
          );
      store.editLevelStory('Change map story', (s) => ({ ...s, ...patch }));
    },
    /** An episode: map ids in play order. */
    addEpisode(name: string, levels: string[], patch: Partial<Episode> = {}): string {
      const maps = needProject().levels;
      levels.forEach((id, i) => {
        if (!maps.some((l) => l.id === id))
          bad(
            `story.addEpisode: levels[${i}] "${id}" is not a map of this project.${didYouMean(
              String(id),
              maps.map((l) => l.id),
            )} Maps: ${maps.map((l) => `"${l.id}"`).join(', ')}.`,
          );
      });
      onlyKeys(patch, EPISODE_KEYS, 'story.addEpisode: patch');
      const e = { ...newEpisode(name, levels), ...patch };
      store.editEpisodes('New episode', (list) => [...list, e]);
      return e.id;
    },
    /** A campaign: episode ids in play order. */
    addCampaign(name: string, episodes: string[], patch: Partial<Campaign> = {}): string {
      const eps = needProject().episodes;
      episodes.forEach((id, i) => {
        if (!eps.some((e) => e.id === id))
          bad(
            `story.addCampaign: episodes[${i}] "${id}" is not an episode.${didYouMean(
              String(id),
              eps.map((e) => e.id),
            )} Make one with sfm.story.addEpisode first.`,
          );
      });
      onlyKeys(patch, CAMPAIGN_KEYS, 'story.addCampaign: patch');
      const c = { ...newCampaign(name, episodes), ...patch };
      store.editCampaigns('New campaign', (list) => [...list, c]);
      return c.id;
    },
  },
  /** The game's own screens (title, story, episode cards) while playing from the title screen. */
  shell: {
    screen(): string | null {
      return getShell()?.screen() ?? null;
    },
    skipStory(): boolean {
      return getShell()?.skipStory() ?? false;
    },
    position() {
      return getShell()?.position() ?? null;
    },
    journal(): string[] {
      return getShell()?.journal() ?? [];
    },
  },
  /** The playtest: start it, drive it and read it. */
  play: {
    /** Start playing the current map. Resolves once the game is running (false if it cannot start). */
    async start(timeoutMs = 10_000): Promise<boolean> {
      if (!store.startPlay() && !store.getState().play) return false;
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        const g = getActiveGame();
        if (g && g.frames > 0) return true;
        await new Promise((r) => setTimeout(r, 30));
      }
      return false;
    },
    /** Play the whole game ('maps', 'episode:<id>', 'campaign:<id>') from its title screen. Resolves when the title screen shows. */
    async startGame(target = 'maps', timeoutMs = 10_000): Promise<boolean> {
      if (!store.startPlay(parseTarget(target), true)) return false;
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        if (getShell()?.screen() === 'title') return true;
        await new Promise((r) => setTimeout(r, 30));
      }
      return false;
    },
    stop(): void {
      store.stopPlay();
    },
    playCutscene(id: string): boolean {
      return needGame().playCutscene(id);
    },
    skipCutscene(): void {
      needGame().skipCutscene();
    },
    state(): GameState | null {
      return getActiveGame()?.state() ?? null;
    },
    /** The dialogue line on screen (null: none), with its speaker and choices. */
    dialogue() {
      return getActiveGame()?.talk.view() ?? null;
    },
    /** Start a dialogue now. */
    talk(dialogueId: string): boolean {
      return needGame().startDialogue(dialogueId);
    },
    /** Go on to the next line (as Space does). */
    dialogueNext(): void {
      needGame().talk.next();
    },
    /** Pick choice i (from 0) of the line on screen. */
    choose(i: number): boolean {
      return needGame().talk.choose(i);
    },
    /** What was read aloud or played as voices so far: text, voice, pitch, speed, radio. */
    voices() {
      return voiceLog.slice();
    },
    /** The lines said in this map, in order. */
    said() {
      return needGame().talk.log.slice();
    },
    /** A multiplayer game: the mode, the match (scores, clock, wave) and everyone in it. Null when no game is running. */
    match() {
      return getActiveGame()?.matchInfo() ?? null;
    },
    /** Come back after dying in a multiplayer game (when the wait is over). */
    respawn(): boolean {
      const g = needGame();
      if (!g.dead || g.deadTime < g.respawnWait()) return false;
      g.respawnLocal();
      return true;
    },
    /** Hold the given controls for `seconds` of game time (runs instantly), then draw a frame. */
    simulate(controls: Partial<Controls> & Actions, seconds: number): GameState {
      const g = needGame();
      g.simulate(controls, seconds);
      return g.state();
    },
    /** Turn to face a compass angle in degrees (0 east, 90 south, 180 west, 270 north). */
    face(angle: number, pitch = 0): GameState {
      const g = needGame();
      g.player.yaw = (angle * Math.PI) / 180;
      g.player.pitch = pitch;
      g.simulate({}, 0);
      return g.state();
    },
    teleport(x: number, y: number, floor = 0): GameState {
      const g = needGame();
      g.teleport(x, y, floor);
      g.simulate({}, 0);
      return g.state();
    },
    setRain(on: boolean): void {
      needGame().setRain(on);
    },
    setPreset(preset: Preset): void {
      needGame().setPreset(preset);
    },
    addSprite(x: number, y: number, floor = 0): void {
      needGame().addSprite(x, y, floor);
    },
    /** Brightness and coverage of the last picture drawn. */
    sample() {
      return needGame().renderer.sample();
    },
    /**
     * Stop game time from running by itself (true), so that only simulate() and fire()
     * move it on: steps then never depend on how fast the computer is. false lets it run again.
     */
    holdTime(on = true): void {
      const g = needGame();
      g.timeHeld = on;
      g.acc = 0;
    },
    /** Hold fire for `seconds` (with any other controls), then draw a frame. */
    fire(seconds = 0.05, controls: Partial<Controls> & Actions = {}): GameState {
      const g = needGame();
      g.simulate({ ...controls, fire: true }, seconds);
      return g.state();
    },
    /** Turn the flashlight on or off (like F). Does nothing when the game has no flashlight. */
    flashlight(): GameState {
      const g = needGame();
      g.toggleFlashlight();
      g.simulate({}, 0);
      return g.state();
    },
    /** Press a number key: 1 to 9, or 10 for 0. Pressing it again goes to the next weapon in that slot. */
    slot(n: number): GameState {
      const g = needGame();
      g.selectSlot(n);
      g.simulate({}, 0);
      return g.state();
    },
    /** Draw a bow for `seconds`, then let go (it shoots). Other weapons just fire for that long. */
    drawAndRelease(seconds: number, controls: Partial<Controls> & Actions = {}): GameState {
      const g = needGame();
      g.simulate({ ...controls, fire: true }, seconds);
      g.simulate({ ...controls, fire: false }, 1 / 60);
      return g.state();
    },
    give(weapon: WeaponId): GameState {
      if (!WEAPON_IDS.includes(weapon)) bad(`"${weapon}" is not a weapon.${didYouMean(weapon, WEAPON_IDS)} Weapons: ${WEAPON_IDS.join(', ')}.`);
      const g = needGame();
      g.giveWeapon(weapon);
      g.simulate({}, 0);
      return g.state();
    },
    setCondition(health: number, armor?: number): GameState {
      const g = needGame();
      g.setCondition(health, armor);
      g.simulate({}, 0);
      return g.state();
    },
    damage(amount: number): GameState {
      const g = needGame();
      g.damage(amount);
      g.simulate({}, 0);
      return g.state();
    },
    restart(): GameState {
      const g = needGame();
      g.restart();
      g.simulate({}, 0);
      return g.state();
    },
    /** Restart the playtest on another difficulty. Resolves once the new game is running. */
    async setDifficulty(d: Difficulty, timeoutMs = 10_000): Promise<boolean> {
      const old = getActiveGame();
      if (!requestDifficulty(d)) return false;
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        const g = getActiveGame();
        if (g && g !== old && g.frames > 0) return true;
        await new Promise((r) => setTimeout(r, 30));
      }
      return false;
    },
    setReserve(ammo: AmmoType, n: number): GameState {
      const g = needGame();
      g.setReserve(ammo, n);
      g.simulate({}, 0);
      return g.state();
    },
    /** Every enemy notices the player at once. */
    wakeAll(): GameState {
      const g = needGame();
      g.wakeAll();
      g.simulate({}, 0);
      return g.state();
    },
    moveEnemy(id: string, x: number, y: number, floor = 0): GameState {
      const g = needGame();
      g.moveEnemy(id, x, y, floor);
      g.simulate({}, 0);
      return g.state();
    },
    /** Press E once (doors, switches, buttons) and let `seconds` pass. */
    use(seconds = 0.05): GameState {
      const g = needGame();
      g.simulate({ use: true }, seconds);
      return g.state();
    },
    /** Quick save (like F5 in the game). False when it cannot save now (dead, finished, in a cutscene). */
    quickSave(): boolean {
      const g = needGame();
      const snap = g.snapshot();
      if (!snap) return false;
      quickSaved = snap;
      return true;
    },
    /** Go back to the last quick save (like F9). Returns the state, or null without one. */
    quickLoad(): GameState | null {
      const g = needGame();
      if (!quickSaved || !g.restore(quickSaved)) return null;
      return g.state();
    },
    /** What the automap (Tab) shows: the player's floor, seen cells, doors, lifts, exits, teleporters. */
    automap() {
      const v = needGame().automap();
      return { ...v, seen: Array.from(v.seen) };
    },
    /** Steps an enemy at x, y, z would walk to reach the player (-1: no way there). */
    navDistance(x: number, y: number, z = 0): number {
      return needGame().navDistance(x, y, z);
    },
  },
};

type DeepPartial<T> = { [K in keyof T]?: NonNullable<T[K]> extends object ? DeepPartial<NonNullable<T[K]>> : T[K] };

function merge<T>(base: T, patch: unknown): T {
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) return (patch === undefined ? base : patch) as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch)) out[k] = merge(out[k], v);
  return out as T;
}

function needProject(): Project {
  const p = store.getState().project;
  if (!p) throw new Error('No project is open. Open or create one first: await sfm.newProject(name, "empty").');
  return p;
}

/**
 * Check that at least one of the cells is open floor that can take `what` (and `can` allows);
 * otherwise record why and answer false.
 */
function onOpenFloor(cells: CellPos[], what: string, can: (c: Cell) => boolean = () => true): boolean {
  const list = cellList(cells, 'cells');
  const floor = needFloor();
  const inside = list.filter((c) => inBounds(floor, c.x, c.y));
  if (!list.length) return fail('nothing_given', 'No cells were given.', 'Give a list of cells [{ x, y }, …].');
  if (!inside.length) return offMap(floor, 'The cell', list.slice(0, 2));
  if (
    inside.some((c) => {
      const cell = cellAt(floor, c.x, c.y)!;
      return cell.kind === 'floor' && can(cell);
    })
  )
    return true;
  const first = cellAt(floor, inside[0].x, inside[0].y)!;
  return fail(
    'not_open_floor',
    `None of these cells can take a ${what}: (${inside[0].x}, ${inside[0].y}) is ${whatIs(first)}${inside.length > 1 ? ', and so on' : ''}.`,
    'Give cells of open floor inside a room (getCell(x, y).kind is "floor"; doors and windows do not count).',
  );
}

/** A template id from TEMPLATES (the list is read from the templates, so it never drifts), or throw listing them. */
function templateOf(id: unknown): TemplateId {
  const ids = TEMPLATES.map((t) => t.id);
  if (typeof id === 'string' && (ids as string[]).includes(id)) return id as TemplateId;
  const list = (group: 'start' | 'game') => quoteList(TEMPLATES.filter((t) => t.group === group).map((t) => t.id));
  bad(
    `${shown(id)} is not a template.${typeof id === 'string' ? didYouMean(id, ids) : ''} To start from: ${list('start')}. Small ready-to-play games in a style: ${list('game')}. sfm.templates() lists them.`,
  );
}

/** Some cells are selected; otherwise record why and answer false. */
function selected(): boolean {
  needFloor();
  if (store.getState().selection.cells.length) return true;
  return fail('nothing_selected', 'No cells are selected.', 'Select some first with sfm.select(cells) or sfm.selectRoom(x, y).');
}

/** A string from a list, or throw listing it. */
function oneOfOr(value: unknown, allowed: readonly string[], what: string): void {
  if (typeof value !== 'string' || !allowed.includes(value)) bad(`${what} must be one of ${quoteList(allowed)}, not ${shown(value)}.`);
}

function pageOf(p: unknown, i: number): StoryDocument['pages'][number] {
  if (typeof p === 'string') return { text: p, image: null };
  if (!isObject(p) || typeof p.text !== 'string') bad(`story.addDocument: pages[${i}] must be a string or { text: '…', image: null }, not ${shown(p)}.`);
  onlyKeys(p, ['text', 'image'], `story.addDocument: pages[${i}]`);
  return { text: p.text as string, image: typeof p.image === 'string' ? p.image : null };
}

function currentFloorId(): string {
  return store.getState().floorId ?? store.level?.floors[0]?.id ?? '';
}

/** Event actions or cutscene steps: each { do: kind, … }; a missing floor becomes the floor being edited. */
function checkActions<T extends { do: string }>(list: unknown, what: string, kinds: readonly string[]): T[] {
  if (!Array.isArray(list)) bad(`${what} must be a list like [{ do: 'message', text: 'Hello' }], not ${shown(list)}.`);
  return list.map((a, i) => {
    if (!isObject(a)) bad(`${what}[${i}] must be an object like { do: 'message', text: 'Hello' }, not ${shown(a)}.`);
    if (typeof a.do !== 'string' || !kinds.includes(a.do)) bad(`${what}[${i}].do must be one of ${quoteList(kinds)}, not ${shown(a.do)}.`);
    const needsFloor = a.do === 'door' || a.do === 'camera';
    return (needsFloor && a.floor === undefined ? { ...a, floor: currentFloorId() } : a) as unknown as T;
  });
}

/** A full trigger { kind, … }: check the kind and fill in a missing floor. */
function checkTrigger(t: GameEvent['trigger']): GameEvent['trigger'] {
  oneOfOr(t.kind, TRIGGER_KINDS, 'story.addEvent: trigger.kind');
  if (t.kind === 'enter') {
    if (!isObject(t.area)) bad("story.addEvent: an 'enter' trigger needs area: { x, y, w, h } (and floor, the floor id).");
    return { ...t, area: { ...t.area, floor: t.area.floor ?? currentFloorId() } };
  }
  if (t.kind === 'door') {
    if (!isObject(t.door)) bad("story.addEvent: a 'door' trigger needs door: { x, y } (and floor, the floor id).");
    return { ...t, door: { ...t.door, floor: t.door.floor ?? currentFloorId() } };
  }
  return t;
}

/** The parts of the game settings, and what their keys are called in messages. */
const SETTING_NAMES: Record<string, string> = {
  enemies: 'an enemy',
  weapons: 'a weapon',
  powerups: 'a power-up',
  hazards: 'a floor that hurts (slime, acid, lava)',
  'difficulty.levels': 'a difficulty',
  'player.startAmmo': 'a kind of ammunition',
};

/** Check a setGameSettings patch against the settings it changes: unknown parts and wrong kinds of value throw. */
function checkSettings(patch: Record<string, unknown>, base: GameSettings): void {
  if (!isObject(patch)) bad(`setGameSettings needs an object like { enemies: { zombie: { health: 40 } } }, not ${shown(patch)}.`);
  for (const k of Object.keys(patch))
    if (!(SETTINGS_KEYS as readonly string[]).includes(k))
      bad(`setGameSettings: "${k}" is not a game setting you can change here.${didYouMean(k, SETTINGS_KEYS)} Use: ${SETTINGS_KEYS.join(', ')}.`);
  const walk = (path: string, have: unknown, v: unknown): void => {
    if (v === undefined || have === undefined || have === null) return;
    if (isObject(have)) {
      if (!isObject(v)) bad(`setGameSettings: ${path} must be an object (see gameSettings().${path}), not ${shown(v)}.`);
      const generic = path.replace(/^weapons\.[^.]+$/, 'weapons.*');
      for (const [k, sub] of Object.entries(v)) {
        if (!(k in have)) {
          if (generic === 'weapons.*' && (k === 'archery' || k === 'aim')) {
            if (!isObject(sub)) bad(`setGameSettings: ${path}.${k} must be an object.`);
            continue;
          }
          const keys = Object.keys(have);
          const what = SETTING_NAMES[path];
          bad(
            what
              ? `setGameSettings: "${k}" is not ${what}.${didYouMean(k, keys)} Use one of: ${keys.join(', ')}.`
              : `setGameSettings: ${path} has no "${k}".${didYouMean(k, keys)} It has: ${keys.join(', ')}.`,
          );
        }
        walk(`${path}.${k}`, (have as Record<string, unknown>)[k], sub);
      }
      return;
    }
    if (Array.isArray(have)) {
      if (!Array.isArray(v)) bad(`setGameSettings: ${path} must be a list, like ${JSON.stringify(have)}, not ${shown(v)}.`);
      return;
    }
    if (typeof have === 'number' && (typeof v !== 'number' || !Number.isFinite(v))) bad(`setGameSettings: ${path} must be a number, not ${shown(v)}.`);
    if (typeof have === 'boolean' && typeof v !== 'boolean') bad(`setGameSettings: ${path} must be true or false, not ${shown(v)}.`);
    if (typeof have === 'string' && typeof v !== 'string') bad(`setGameSettings: ${path} must be a string, not ${shown(v)}.`);
  };
  for (const [k, v] of Object.entries(patch)) walk(k, (base as unknown as Record<string, unknown>)[k], v);
  const p = patch as DeepPartial<GameSettings>;
  if (p.difficulty?.default !== undefined) oneOfOr(p.difficulty.default, DIFFICULTIES, 'setGameSettings: difficulty.default');
  if (p.aim?.mode !== undefined) oneOfOr(p.aim.mode, ['off', 'hold', 'toggle'], 'setGameSettings: aim.mode');
  for (const [w, s] of Object.entries(p.weapons ?? {}))
    if (s?.aim?.style !== undefined)
      oneOfOr(
        s.aim.style,
        AIM_STYLES.map((a) => a.id),
        `setGameSettings: weapons.${w}.aim.style`,
      );
}

function checkHands(patch: Partial<HandSettings>): void {
  if (!isObject(patch)) bad(`The hands must be an object like { skin: 'skin7' }, not ${shown(patch)}.`);
  onlyKeys(patch, ['skin', 'finish', 'gloves', 'sleeve', 'size', 'left', 'x', 'y', 'sway'], 'setHands');
  if (patch.skin !== undefined && !/^#[0-9a-f]{6}$/i.test(patch.skin) && !SKINS.some((s) => s.id === patch.skin))
    bad(`"${patch.skin}" is not a skin. Use one from sfm.handLooks().skins, or a colour like "#a0785a".`);
  if (patch.finish !== undefined) oneOfOr(patch.finish, HAND_FINISHES, 'setHands: finish');
  if (patch.gloves !== undefined && !GLOVES.some((g) => g.id === patch.gloves))
    bad(`"${patch.gloves}" is not a kind of glove. Use one of: ${GLOVES.map((g) => g.id).join(', ')}.`);
  if (patch.sleeve !== undefined && !/^#[0-9a-f]{6}$/i.test(patch.sleeve) && !SLEEVES.some((s) => s.id === patch.sleeve))
    bad(`"${patch.sleeve}" is not a sleeve. Use one of: ${SLEEVES.map((s) => s.id).join(', ')}, or a colour like "#334455".`);
}

type TriggerSpec =
  | 'start'
  | 'finish'
  | 'all_killed'
  | { enter: { x: number; y: number; w: number; h: number } }
  | { use: string }
  | { pickup: string }
  | { kill: string }
  | { read: string }
  | { artifact: string }
  | { door: { x: number; y: number } }
  | { time: number }
  | { flag: string };

function triggerOf(on: TriggerSpec): GameEvent['trigger'] {
  const floor = currentFloorId();
  if (on === 'start' || on === 'finish' || on === 'all_killed') return { kind: on };
  if (typeof on !== 'object' || on === null)
    bad(`${shown(on)} is not a trigger. Use 'start', 'finish', 'all_killed' or an object such as { enter: { x, y, w, h } }.`);
  if ('enter' in on)
    return {
      kind: 'enter',
      area: { floor, x: Math.floor(on.enter.x), y: Math.floor(on.enter.y), w: Math.max(1, Math.round(on.enter.w)), h: Math.max(1, Math.round(on.enter.h)) },
    };
  if ('use' in on) return { kind: 'use', thing: on.use };
  if ('pickup' in on) return { kind: 'pickup', thing: on.pickup };
  if ('kill' in on) return { kind: 'kill', thing: on.kill };
  if ('read' in on) return { kind: 'read', thing: on.read };
  if ('artifact' in on) return { kind: 'artifact', thing: on.artifact };
  if ('door' in on) return { kind: 'door', door: { floor, x: Math.floor(on.door.x), y: Math.floor(on.door.y) } };
  if ('time' in on) return { kind: 'time', seconds: Math.max(0, on.time) };
  if ('flag' in on) {
    const f = flagName(on.flag);
    if (!f) bad('A flag trigger needs a flag name, e.g. { flag: "door_opened" }.');
    return { kind: 'flag', flag: f };
  }
  bad(
    `Unknown trigger ${JSON.stringify(on)}. Use 'start', 'finish', 'all_killed', { enter }, { use }, { pickup }, { kill }, { read }, { artifact }, { door }, { time } or { flag }.`,
  );
}

function needDialogue(id: string): Dialogue {
  const d = store.getState().project?.story.dialogues.find((x) => x.id === id || x.name === id);
  if (!d) bad(`There is no dialogue "${id}". Make one with sfm.addDialogue(name) and use the id it returns.`);
  return d;
}

function editDialogue(id: string, label: string, fn: (d: Dialogue) => Dialogue): void {
  store.editStory(label, (s) => ({ ...s, dialogues: s.dialogues.map((d) => (d.id === id ? fn(d) : d)) }));
}

/** A speaker by id or by name. */
function findSpeaker(idOrName: string): string {
  const list = store.getState().project?.story.speakers ?? [];
  const sp = list.find((s) => s.id === idOrName) ?? list.find((s) => s.name.toLowerCase() === idOrName.toLowerCase());
  if (!sp) bad(`There is no speaker "${idOrName}". Add one with sfm.addSpeaker(name) first (or pass null for a narrator).`);
  return sp.id;
}

function conditionOf(c: Condition | null | undefined): Condition | null {
  if (c == null) return null;
  const ok = normCondition(c);
  if (!ok)
    bad(`${JSON.stringify(c)} is not a condition. Use { if: 'flag', flag }, { if: 'no_flag', flag }, { if: 'key', key: 'red' } or { if: 'killed', thing }.`);
  return ok;
}

function flagSets(v: FlagSet[] | Record<string, boolean> | undefined): FlagSet[] {
  if (!v) return [];
  const list = Array.isArray(v) ? v : Object.entries(v).map(([flag, on]) => ({ flag, on }));
  return list.map((x) => ({ flag: flagName(x.flag), on: x.on !== false })).filter((x) => x.flag);
}

function needGame() {
  const g = getActiveGame();
  if (!g) throw new Error('The game is not running. Call await sfm.play.start() first.');
  return g;
}

// ---------------------------------------------------------------- every call: checks, quiet, lastError

/** What each call running now has heard (an async call counts until it settles). */
const listening = new Set<string[]>();
let unhush: (() => void) | null = null;

/** Keep the editor's hints out of sight while `heard` listens; returns the way to stop. */
function hush(heard: string[]): () => void {
  listening.add(heard);
  if (!unhush) {
    const own = Object.prototype.hasOwnProperty.call(store, 'log');
    const prev = store.log;
    store.log = (level, message, toast = false, area) => {
      if (toast) for (const h of listening) h.push(message);
      prev.call(store, level, message, false, area);
    };
    unhush = () => {
      if (own) store.log = prev;
      else delete (store as unknown as { log?: unknown }).log;
    };
  }
  return () => {
    listening.delete(heard);
    if (!listening.size && unhush) {
      unhush();
      unhush = null;
    }
  };
}

/**
 * Run a call with the editor's mouse hints kept out of sight: a hint that would pop up as a
 * toast goes only to the activity log, and is remembered (it may explain a failure). An async
 * call stays quiet until it settles.
 */
function quietly<T>(heard: string[], fn: () => T): T {
  const done = hush(heard);
  let out: T;
  try {
    out = fn();
  } catch (e) {
    done();
    throw e;
  }
  if (out instanceof Promise) return out.finally(done) as T;
  done();
  return out;
}

/** After a call: a false or null answer always comes with a reason in lastError(). */
function settle(name: string, v: unknown, heard: string[]): unknown {
  const fails = HELP[name]?.fails;
  if (!lastError() && ((fails === 'false' && v === false) || (fails === 'null' && v === null)))
    setError({ code: 'failed', message: heard.at(-1) ?? `sfm.${name} could not do that here.`, hint: `See sfm.help('${name}').` });
  return v;
}

function noted(name: string, e: unknown): unknown {
  if (!lastError()) {
    const msg = e instanceof Error ? e.message : String(e);
    setError({
      code: e instanceof SfmInputError ? 'bad_input' : 'error',
      message: msg,
      hint: (e instanceof SfmInputError && e.hint) || `See sfm.help('${name}').`,
    });
  }
  return e;
}

/** Calls that only tell about earlier calls: they keep lastError() as it is. */
const KEEPS_ERROR = new Set(['lastError', 'help', 'changes']);

function guarded(name: string, fn: (...args: unknown[]) => unknown) {
  if (KEEPS_ERROR.has(name)) return fn;
  const call = (...args: unknown[]) => {
    clearError();
    const heard: string[] = [];
    try {
      checkArgs(name, args);
      const out = quietly(heard, () => fn(...args));
      if (out instanceof Promise)
        return out.then(
          (v) => settle(name, v, heard),
          (e) => {
            throw noted(name, e);
          },
        );
      return settle(name, out, heard);
    } catch (e) {
      throw noted(name, e);
    }
  };
  Object.defineProperty(call, 'name', { value: name.split('.').pop() });
  return call;
}

function guardAll<T extends object>(obj: T, prefix = ''): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'function') out[k] = guarded(prefix + k, v as (...args: unknown[]) => unknown);
    else if (!prefix && isObject(v)) out[k] = guardAll(v, `${k}.`);
    else out[k] = v;
  }
  return out as T;
}

/**
 * Run fn; every change it makes becomes ONE undo step called `label`. If fn throws (or its
 * promise rejects), what it changed is undone and the error passed on. Returns what fn returns.
 */
function batch<R>(label: string, fn: (sfm: Automation) => R): R {
  if (!label.trim()) bad('sfm.batch needs a label for the undo step, e.g. sfm.batch("AI: build the hospital", () => { … }).');
  store.beginBatch(label.trim());
  const end = (ok: boolean, err?: unknown) => {
    const before = store.endBatch(ok);
    if (store.inBatch) return; // a batch inside a batch: the outer one keeps the record
    const rec = ok && before ? describeChanges(label.trim(), before, store.getState().project) : describeChanges(label.trim(), null, null);
    if (!ok) Object.assign(rec, { ok: false, error: err instanceof Error ? err.message : String(err) });
    else if (before) {
      // Say in the Activity list what the script changed, with a Show button; one note on screen too.
      const { text, area } = plainChanges(rec);
      store.announce('info', `${label.trim()}: ${text}. Ctrl+Z undoes all of it.`, area ?? undefined);
    }
    batches.push(rec);
    if (batches.length > 10) batches.shift();
  };
  let out: R;
  try {
    out = fn(automation);
  } catch (e) {
    end(false, e);
    throw e;
  }
  if (out instanceof Promise)
    return out.then(
      (v) => {
        end(true);
        return v;
      },
      (e) => {
        end(false, e);
        throw e;
      },
    ) as R;
  end(true);
  return out;
}

type Api = typeof api;

/** window.sfm: every call of `api`, plus batch. */
export interface Automation extends Api {
  batch<R>(label: string, fn: (sfm: Automation) => R): R;
}

export const automation: Automation = guardAll({ ...api, batch });

declare global {
  interface Window {
    sfm: Automation;
  }
}
