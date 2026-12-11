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
import { flushSync } from 'react-dom';
import { BUILTIN_TEXTURES, decorationProps, textureExists } from '../assets/builtin';
import { CREATURE_GROUPS, MOVES, TEMPERS } from '../assets/creatures';
import { PROP_MOUNTS } from '../assets/props';
import { CREATURE_LIST, PROP_LIST, getCreature, getProp, type Creature, type Prop } from '../assets/library';
import { enemyDefaults, enemySettingsOf, normalizeRules, withEnemySettings } from '../project/rules';
import { decodeImage, MAX_PICTURE_SIDE, pictureSize } from '../editor/art';
import { LOOKS, normalizeSheet, SHEET_LIMITS, type LookId, type SpriteSheet } from '../project/media';
import { dataUrlBytes } from '../studio/bytes';
import { commands, floorAbove } from '../editor/commands';
import type { GameState } from '../editor/components/PlayView';
import { getActiveGame, getShell, getSplitGames, requestDifficulty } from '../player/active';
import { onlineControl } from '../net/control';
import { copyEpisode, newCampaign, newEpisode, parseTarget, withoutEpisode, type Campaign, type Episode, type PlayTarget } from '../project/campaign';
import { eventForMap } from '../project/story-maps';
import {
  DOC_KINDS,
  DOC_STYLES,
  GOALS,
  newObjective,
  type GoalKind,
  type Objective,
  newCutscene,
  newDocument,
  newEvent,
  newSequence,
  newSlide,
  normalizeLevelStory,
  normalizeStory,
  TRIGGERS,
  type ArtifactInfo,
  type AssetCheck,
  type Cutscene,
  type DocKind,
  type EventAction,
  type SignStyle,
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
import { buildStairs } from '../project/stairs';
import { buildSteps, planSteps } from '../project/stairSteps';
import type { Actions, Controls, QuickSave } from '../runtime/game';
import { gpuLimits, type Preset } from '../runtime/renderer';
import { store } from '../editor/store';
import { MAP_TYPES, mapTypesOf, mapsByType, testModeFor, type MapType, type MapTypes } from '../project/mapTypes';
import { NOT_CAMPAIGN, withEpisodeMaps } from '../editor/episodeMaps';
import { MATCH_MODES, TEAM_GOALS, type MatchMode } from '../project/multiplayer';
import { playFromTitle, testMultiplayer, testProblem, testSplitScreen } from '../editor/playModes';
import { deletePreset, exportChecks, exportedProject, findPreset, gameHtmlFor, presetsOf, savePreset } from '../editor/releases';
import { isPackExport, stuckMaps, stuckMessage } from '../editor/exportPlayable';
import { readImportSource } from '../editor/importSource';
import type { ImportPick, ImportPreview, ImportSource } from '../project/importing';
import { exportSummary, presetProblems, selectsNothing, trimProject, type ExportPreset, type ExportSelection, type ExportSummary } from '../project/release';
import { safeFileName } from '../export/desktop';
import { cameraFor, resetCamera, view3d } from '../editor/view3d/state';
import { cameraForApi, clampCamera, groundAt, type ViewMode } from '../editor/view3d/camera';
import { project as projectPoint } from '../editor/view3d/pick';
import { UNIT } from '../runtime/mesh';
import { levelProblems } from '../editor/problems';
import { fixFor, fixProblem } from '../editor/fixes';
import { TEMPLATES, type TemplateId } from '../project/templates';
import { buildLevel, type LevelPlan } from '../project/build';
import { createPresetRoom, getRoomPreset, ROOM_PRESETS } from '../project/presets';
import {
  replaceTextures,
  restyleRooms,
  roomCells,
  searchTextures,
  selectionCells,
  SURFACE_DEFAULTS,
  SURFACES,
  texturePacks,
  textureSurfaces,
  type RoomCells,
  type RoomLook,
  type Surface,
  type TextureFilter,
} from '../project/surfaces';
import {
  DEFAULT_FLOOR_HEIGHT,
  LIGHT_FX,
  MAX_HEIGHT,
  MAX_MAP_SIZE,
  MIN_HEIGHT,
  MIN_MAP_SIZE,
  OPEN,
  PLAYER_HEIGHT,
  SKY,
  type AmmoType,
  type Cell,
  type CellPos,
  type Difficulty,
  type Environment,
  type Floor,
  type EnemySettings,
  type GameSettings,
  type WeaponSettings,
  type HazardKind,
  type Level,
  type Lift,
  type LightFx,
  type Project,
  type ThingType,
  type WeatherKind,
  WEATHER_KINDS,
  WEATHER_NAMES,
} from '../project/types';
import { EMITTERS } from '../runtime/effects';
import { copyArea, pasteArea, type MapClip } from '../project/clip';
import { HAZARDS, POWERS, POWER_DURATIONS, isDuration, isTimed } from '../project/powers';
import { GLOVES, HAND_FINISHES, SKINS, SLEEVES, normalizeHands, rgbToHex, type HandSettings } from '../project/hands';
import { currentAngle, type WaterPatch } from '../project/water';
import { PLACEABLE, isEnemy, isSwitch, isThingType, isWallThing, thingInfo, type WeaponId } from '../project/things';
import { AMMO_NAMES, DIFFICULTIES, WEAPON_AMMO, WEAPON_IDS, isWeapon, weaponSettingsOf, withWeaponSettings } from '../project/rules';
import { LEFT_OUT_WEAPONS, PACK_WEAPON_LIST, findPackWeapons, getPackWeapon, type PackWeaponKind } from '../assets/weaponPacks';
import { renameSettingsPatch, thingTypeId, weaponId } from '../assets/renamed';
import { AIM_STYLES } from '../project/aiming';
import { ACTION_KINDS as FEEL_ACTIONS, CASING_KINDS, DISCHARGES, EJECT_WHEN, FEEL_GROUPS, RELOAD_MOVES, kindFeel } from '../project/feel';
import { BOSS_BARS, CROSSHAIRS, HUD_LIMITS, HUD_STYLES, hudOf, normalizeHud, type HudSettings } from '../project/hud';
import {
  ACOUSTIC_MATERIALS,
  ACOUSTIC_ROOMS,
  AUDIO_LIMITS,
  AUDIO_QUALITIES,
  SOUND_CATEGORIES,
  audioOf,
  isTweakKey,
  normalizeMapAcoustics,
  withAudio,
  withSoundTweak,
} from '../project/audioSettings';
import type { AudioSettings, PowerId, PowerSettings, SoundTweak } from '../project/types';
import type { EnvPrefs } from '../runtime/envaudio';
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
  int,
  isObject,
  lastError,
  num,
  onlyKeys,
  quoteList,
  setError,
  shown,
  texture,
  SfmInputError,
  type ApiError,
} from './errors';
import { checkArgs, helpText, HELP } from './help';
import { generatorApi, generatorCalls } from './generatorApi';
import { backupsApi } from './backupsApi';
import { packCalls } from './packApi';
import { playableCalls } from './playableApi';
import { checkpointCalls } from './checkpointApi';
import { spawnCalls } from './spawnApi';
import { exportCalls } from './exportApi';
import { describeChanges, plainChanges, type BatchRecord } from './changes';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** What a call uses when an option is left out (never the editor's brush or tool options). */
const DEFAULTS = { ...DEFAULT_TEXTURES, floorHeight: 0, roomHeight: 8, corridorWidth: 1, stairsWidth: 1, stairsStep: 1 } as const;
const textureIds = () => BUILTIN_TEXTURES.map((t) => t.id);
const SURFACE_WORDS = new Set(['wall', 'floor', 'ceiling', 'step', 'door']);
/**
 * A texture id for `what`. For a surface ('wall', 'floor', 'ceiling', 'step', 'door'), 'open' (a hole)
 * only goes in a floor and 'sky' only on a ceiling: anywhere else they show nothing. `where` names the place in a plan.
 */
const tex = (v: unknown, what: string, where?: string) => {
  const t = texture(v, what, textureIds);
  if (SURFACE_WORDS.has(what) && ((t === OPEN && what !== 'floor') || (t === SKY && what !== 'ceiling')))
    bad(
      `${where ? `${where}.` : ''}${what}: '${t}' ${t === OPEN ? '(a hole) is only for floors' : 'is only for ceilings'}, not for a ${what}. Give a texture from sfm.textures({ surface: '${what}' }).`,
    );
  return t;
};

function needLevel(): Level {
  const l = store.level;
  if (!l) throw new Error('No map is open. Open or create a project first: await sfm.newProject(name, "empty").');
  return l;
}

/** The 3D camera of a map, framed on the floor being edited the first time (view3d/state.ts cameraFor). */
const cameraOf = (level: Level) => cameraFor(level, store.floor ? Math.max(0, level.floors.indexOf(store.floor)) : 0);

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

const ENV_KEYS = [
  'sky',
  'fogColor',
  'fogDensity',
  'ambientLight',
  'lightTint',
  'music',
  'rain',
  'weather',
  'weatherStrength',
  'skyPicture',
  'acoustics',
] as const;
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
  'stuckHelp',
  'preventResourceSoftlocks',
  'checkpointRespawn',
  'viewKick',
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
  'goto',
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

/** Settings every placed object can have: on each difficulty (false: left out), the multiplayer modes, hidden until an event shows it. */
const COMMON_PROPS = ['easy', 'medium', 'hard', 'insane', 'modes', 'hidden'] as const;
/**
 * `friendly`: it does not fight or count as an enemy, and can be talked to (isFriendly). `dialogue`: what a friendly
 * one (a library person, or one made friendly) says when the player talks to it (E).
 */
const ENEMY_PROPS: readonly (keyof EnemySettings | 'ambush' | 'boss' | 'name' | 'dialogue' | 'friendly')[] = [
  'health',
  'damage',
  'speed',
  'aggression',
  'sight',
  'ambush',
  'boss',
  'name',
  'dialogue',
  'friendly',
];
const SIGN_PROPS: readonly (keyof SignStyle | 'template' | 'size' | 'image')[] = ['template', 'text', 'fg', 'bg', 'border', 'font', 'icon', 'size', 'image'];
const ARTIFACT_PROPS: readonly (keyof ArtifactInfo)[] = ['name', 'text', 'detail', 'art', 'image', 'collect', 'key', 'sequence', 'sound'];
/** The settings of each kind of object besides those (Thing in src/project/types.ts; signStyle and artifactInfo in story.ts). */
const TYPE_PROPS: Partial<Record<ThingType, readonly string[]>> = {
  switch: ['exit'],
  button: ['exit'],
  teleporter: ['to'],
  teleport_dest: ['name'],
  checkpoint: ['order'],
  decoration: ['art', 'size', 'solid'],
  sign: SIGN_PROPS,
  sign_post: SIGN_PROPS,
  document: ['doc', 'art'],
  terminal: ['doc'],
  computer: ['doc'],
  artifact: ARTIFACT_PROPS,
  npc: ['name', 'dialogue', 'art', 'color'],
  // PWR: a timed power-up's own duration ('15', '30', '60', 'round' or 'game'), instead of the game settings'.
  ...Object.fromEntries(POWERS.filter((p) => isTimed(p.id)).map((p) => [p.thing, ['lasts']])),
};

/** An object's settings may only be ones its type has: a misspelt one would do nothing. */
function checkProps(type: ThingType, props: Record<string, unknown>, what: string): void {
  const allowed = [...COMMON_PROPS, ...(isEnemy(type) ? ENEMY_PROPS : (TYPE_PROPS[type] ?? []))];
  onlyKeys(props, allowed, `${what} (a ${thingInfo(type).name.toLowerCase()})`);
  if (props.lasts !== undefined && !isDuration(props.lasts))
    bad(`${what}.lasts must be one of ${POWER_DURATIONS.map((d) => `'${d}'`).join(', ')}, not ${shown(props.lasts)}.`);
  // A boss's or a person's name shows over the boss bar or the words they say: the editor and the game keep 40 letters.
  if (typeof props.name === 'string' && props.name.trim().length > 40)
    bad(`${what}.name is ${props.name.trim().length} letters long${emojiNote(props.name)}; a name shown in the game can have up to 40.`);
}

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
    const full = environmentPatch(patch, 'setEnvironment');
    // A map that already looks as asked answers true too.
    return (
      store.setEnvironment(full) ||
      (Object.keys(full) as (keyof Environment)[]).every((k) =>
        k === 'acoustics' ? JSON.stringify(needLevel().environment.acoustics) === JSON.stringify(full.acoustics) : needLevel().environment[k] === full[k],
      )
    );
  },
  /** The map's weather (snow, a storm, a sandstorm…; 'none' for none) and how strong it is, 0 to 100. A storm also turns the rain on. */
  setWeather(kind: WeatherKind, strength?: number): boolean {
    oneOfOr(kind, WEATHER_KINDS, 'setWeather: kind');
    if (strength !== undefined && (typeof strength !== 'number' || strength < 0 || strength > 100))
      bad(`setWeather: strength must be from 0 to 100, not ${shown(strength)}.`);
    return api.setEnvironment({ weather: kind, ...(strength !== undefined ? { weatherStrength: Math.round(strength) } : {}) });
  },
  /** Every kind of weather a map can have: id, name and what it does. */
  weatherKinds() {
    return WEATHER_KINDS.map((id) => ({ id, ...WEATHER_NAMES[id] }));
  },
  /**
   * The placeable effects (fires, steam vents, drips, sparks, portals, spell glows, bleeding walls,
   * ghosts…): place one with placeThing(x, y, 'decoration', { props: { art: id } }); props.size scales it.
   */
  effects() {
    return Object.entries(EMITTERS).map(([id, e]) => ({ id, name: e.name, ...(e.stand ? { stands: true } : {}), ...(e.mount ? { mount: e.mount } : {}) }));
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
  /** The built-in textures, searchable like sfm.props(): by words (name, tags, packs), category, the surface they suit, or pack. */
  textures(filter?: string | { search?: string; category?: string; surface?: string; pack?: string; match?: 'all' | 'any' }) {
    const f = typeof filter === 'string' ? { search: filter } : (filter ?? {});
    if ('match' in f && f.match !== undefined) oneOfNear(f.match, ['all', 'any'], 'textures: filter.match');
    if (f.category !== undefined) oneOfNear(f.category, TEXTURE_CATEGORIES, 'textures: filter.category');
    if (f.surface !== undefined) oneOfNear(f.surface, SURFACES, 'textures: filter.surface');
    if (f.pack !== undefined) oneOfNear(f.pack, texturePacks(), 'textures: filter.pack');
    libraryWords(f.search);
    return searchTextures(f as TextureFilter).map((t) => ({
      id: t.id,
      name: t.name,
      category: t.category,
      surfaces: textureSurfaces(t.id),
      packs: [...(t.packs ?? [])],
      tags: [...(t.tags ?? [])],
      avg: t.avg,
    }));
  },
  /**
   * Replace a texture wherever it is used: on one surface or all, in some rooms or everywhere, on
   * this map or every map. `from` null: every texture that does not exist (a broken reference),
   * with `to` or, left out, the default of each surface. One undo step; returns what changed.
   */
  replaceTexture(
    from: string | null,
    to?: string,
    opts: { surface?: Surface; rooms?: RoomSpec; map?: string } = {},
  ): { replaced: number; surfaces: Record<Surface, number>; maps: { id: string; name: string; replaced: number }[] } | null {
    const project = needProject();
    const current = needLevel();
    if (opts.surface !== undefined) oneOfNear(opts.surface, SURFACES, 'replaceTexture: opts.surface');
    const surfaces = opts.surface ? [opts.surface] : SURFACES;
    if (opts.map !== undefined && opts.map !== 'all' && !project.levels.some((l) => l.id === opts.map))
      bad(
        `replaceTexture: opts.map "${opts.map}" is not a map of this project.${didYouMean(
          opts.map,
          project.levels.map((l) => l.id),
        )} Use a map id from sfm.getProject().levels, or 'all'.`,
      );
    if (opts.rooms !== undefined && opts.map !== undefined && opts.map !== current.id)
      bad('replaceTexture: rooms are on the floor being edited, so opts.map must be left out with them (or be the open map).');
    const used = (id: string) =>
      project.levels.some((l) =>
        l.floors.some((f) => f.cells.some((c) => c.kind !== 'empty' && (c.wall === id || c.floor === id || c.ceiling === id || c.door?.texture === id))),
      );
    if (from !== null && !textureExists(from) && !used(from))
      bad(
        `replaceTexture: "${from}" is not a texture, and nothing uses it.${didYouMean(from, [...textureIds(), ...project.assets.filter((x) => x.kind === 'texture').map((x) => x.id)])} sfm.textures() lists them.`,
      );
    if (from !== null && to === undefined)
      bad(`replaceTexture: give the texture to put in place of "${from}", e.g. sfm.replaceTexture('${from}', 'wall_brick').`);
    if (to !== undefined) {
      tex(to, 'replaceTexture: to');
      if (to === SKY && !(surfaces.length === 1 && surfaces[0] === 'ceiling')) bad("replaceTexture: 'sky' is only for ceilings: add { surface: 'ceiling' }.");
      if (to === OPEN && !(surfaces.length === 1 && surfaces[0] === 'floor'))
        bad("replaceTexture: 'open' (a hole) is only for floors: add { surface: 'floor' }.");
    }
    let cells: Set<number> | null = null;
    if (opts.rooms !== undefined) {
      const rooms = roomsOf(opts.rooms, 'replaceTexture: opts.rooms');
      if (!rooms) return null;
      cells = new Set(rooms.flatMap((r) => [...r.area, ...r.walls, ...r.doors]));
    }
    const floorId = store.floor?.id;
    // PBS: 'all' leaves locked generated maps as they are.
    const maps =
      opts.rooms !== undefined || opts.map === undefined ? [current.id] : opts.map === 'all' ? project.levels.filter((l) => !l.generated?.locked).map((l) => l.id) : [opts.map];
    const surfacesCount: Record<Surface, number> = { wall: 0, floor: 0, ceiling: 0, step: 0, door: 0 };
    const perMap = new Map<string, number>();
    const target = to ?? ((s: Surface) => SURFACE_DEFAULTS[s]);
    const next = {
      ...project,
      levels: project.levels.map((l) => {
        if (!maps.includes(l.id)) return l;
        let n = 0;
        const floors = l.floors.map((f) => {
          if (cells && f.id !== floorId) return f;
          const r = replaceTextures(f, from, target, textureExists, { surfaces, cells: cells ?? undefined });
          for (const s of SURFACES) {
            surfacesCount[s] += r.counts[s];
            n += r.counts[s];
          }
          return r.floor;
        });
        perMap.set(l.id, n);
        return n ? { ...l, floors } : l;
      }),
    };
    const replaced = [...perMap.values()].reduce((a, b) => a + b, 0);
    if (replaced) store.edit(from === null ? 'Replace missing textures' : `Replace ${from}`, () => next, current.id);
    return {
      replaced,
      surfaces: surfacesCount,
      maps: project.levels.filter((l) => perMap.has(l.id)).map((l) => ({ id: l.id, name: l.name, replaced: perMap.get(l.id)! })),
    };
  },
  /**
   * Give existing rooms a room style's look (sfm.roomPresets()): floor, ceiling, walls and light,
   * and its furniture only when asked. One undo step; returns what changed.
   */
  applyRoomStyle(
    rooms: RoomSpec,
    style: string | { wall?: string; floor?: string; ceiling?: string; light?: number; lightFx?: LightFx | null },
    opts: { surfaces?: ('floor' | 'ceiling' | 'walls')[]; light?: boolean; furniture?: boolean } = {},
  ): { style: string | null; rooms: number; cells: number; walls: number; furniture: number } | null {
    const parts = roomParts(opts.surfaces, 'applyRoomStyle: opts.surfaces');
    // A room style by id, or a look of your own made from library textures.
    const p = typeof style === 'string' ? getRoomPreset(style) : null;
    if (typeof style === 'string' && !p)
      bad(
        `applyRoomStyle: there is no room style "${style}".${didYouMean(
          style,
          ROOM_PRESETS.map((q) => q.id),
        )} sfm.roomPresets() lists them.`,
      );
    const own = p ? null : ownLook(style, 'applyRoomStyle: style');
    if (own && opts.furniture) bad("applyRoomStyle: furniture comes with a room style: give a style id such as 'lab', or add objects with placeThing.");
    // A style's light comes with it when the whole look is asked for (no surfaces given), or with light: true;
    // { surfaces: ['floor'] } changes the floor and nothing else. A look of your own's light is asked for by name.
    const light = opts.light ?? (own ? true : opts.surfaces === undefined);
    const from: RoomLook = p ? { wall: p.wall, floor: p.floor, ceiling: p.ceiling, light: p.light, lightFx: p.lightFx ?? null } : own!;
    const look: RoomLook = {
      ...(parts.includes('floor') && from.floor !== undefined ? { floor: from.floor } : {}),
      ...(parts.includes('ceiling') && from.ceiling !== undefined ? { ceiling: from.ceiling } : {}),
      ...(parts.includes('walls') && from.wall !== undefined ? { wall: from.wall } : {}),
      ...(light && from.light !== undefined ? { light: from.light } : {}),
      ...(light && from.lightFx !== undefined ? { lightFx: from.lightFx } : {}),
    };
    const list = roomsOf(rooms, 'applyRoomStyle: rooms');
    if (!list) return null;
    const r = restyleRooms(needFloor(), list, look, opts.furniture && p ? p.id : undefined);
    store.editFloor(p ? `Room style: ${p.name.toLowerCase()}` : 'Room look', () => r.floor);
    return { style: p?.id ?? null, rooms: list.length, cells: r.cells, walls: r.walls, furniture: r.furniture };
  },
  /**
   * Put rooms' floor, ceiling and walls back to the default textures, the ones a new room gets
   * (wall_concrete, floor_concrete, ceil_panels). Light, doors and objects stay. One undo step.
   */
  resetRoomTextures(rooms: RoomSpec, opts: { surfaces?: ('floor' | 'ceiling' | 'walls')[] } = {}): { rooms: number; cells: number; walls: number } | null {
    const parts = roomParts(opts.surfaces, 'resetRoomTextures: opts.surfaces');
    const look: RoomLook = {
      ...(parts.includes('floor') ? { floor: SURFACE_DEFAULTS.floor } : {}),
      ...(parts.includes('ceiling') ? { ceiling: SURFACE_DEFAULTS.ceiling } : {}),
      ...(parts.includes('walls') ? { wall: SURFACE_DEFAULTS.wall } : {}),
    };
    const list = roomsOf(rooms, 'resetRoomTextures: rooms');
    if (!list) return null;
    const r = restyleRooms(needFloor(), list, look);
    store.editFloor('Reset room textures', () => r.floor);
    return { rooms: list.length, cells: r.cells, walls: r.walls };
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
    nameOf(name, 'newProject: name');
    const t = templateOf(template);
    // Unsaved changes of the open project get a recovery copy first: the app offers them back when it is opened again.
    // The owner may start drawing while that copy is written: the new project waits until they let go (see readyToLeave).
    return readyToLeave().then(() => store.createProject(name, t));
  },
  openProject(id: string): Promise<void> {
    // A fresh browser profile may still be opening its storage: the list of projects comes with it.
    if (!store.getState().ready) return store.storageReady().then(() => api.openProject(id));
    if (!store.getState().projects.some((p) => p.id === id))
      bad(
        `There is no project "${id}" in this browser.${didYouMean(
          id,
          store.getState().projects.map((p) => p.id),
        )} sfm.listProjects() lists them.`,
      );
    // Unsaved changes of the open project get a recovery copy first (see newProject).
    return readyToLeave().then(() => store.openProject(id));
  },
  save(): Promise<boolean> {
    const st = store.getState();
    if (!st.project) return Promise.resolve(fail('no_project', 'No project is open.', 'Open or create one first: await sfm.newProject(name, "empty").'));
    if (st.saving) return Promise.resolve(fail('saving', 'The project is being saved already.', 'Wait for that save (await it), then save again.'));
    // When it was saved in another tab meanwhile, nothing is written and the owner is asked what to keep: its reason is in lastError().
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
    // Unsaved changes of the open project get a recovery copy first (see newProject).
    await store.flushAutosave(true);
    const added = await store.importPackage(new Blob([bytes]), 'backup.sfm', { asCopy: true });
    if (!added) {
      const d = store.getState().dialog;
      if (d?.kind === 'notice') store.closeDialog();
      return failNull(
        'import_failed',
        `The file could not be imported: ${d?.kind === 'notice' ? d.message : 'it could not be read.'}`,
        'Give a .sfm backup file (or an exported game .html), base64-encoded.',
      );
    }
    await readyToLeave();
    await store.openProject(added.id);
    // Imported with repairs is still imported; the owner sees what was fixed (opening it closed that note).
    const open = store.getState();
    if (added.repairs.length && open.project?.id === added.id && !open.dialog)
      store.openDialog({
        kind: 'notice',
        title: 'Imported with repairs',
        message: `"${open.project.name}" was imported. Some parts needed fixing:`,
        items: added.repairs,
      });
    return added.id;
  },
  // --- releases: Import from Another Project, export presets, exporting (spec 1, §8 and §10.4–10.5)
  /**
   * What importing from another project would bring in, without changing anything (the preview the Import window
   * shows). `from`: a project id from sfm.listProjects() or a backup file (.sfm, or an exported game) as base64.
   */
  async importPreview(from: string, pick: ImportPickArg = {}): Promise<ImportPreview | null> {
    needProject();
    const src = await importSourceOf(from);
    if (!src) return null;
    const plan = await store.planImportFrom(src, importPickOf(src, pick, 'importPreview'));
    return plan ? clone(plan.preview) : failNull('no_project', 'No project is open.');
  },
  /**
   * Import from another project, the same safe way as the Import window: nothing here is replaced, clashing names get
   * " (Imported)", pictures already here byte for byte are not copied again, and it is one undo step (all or nothing).
   */
  async importProject(from: string, pick: ImportPickArg = {}): Promise<(ImportPreview & { imported: number }) | null> {
    needProject();
    const src = await importSourceOf(from);
    if (!src) return null;
    const chosen = importPickOf(src, pick, 'importProject');
    const plan = await store.planImportFrom(src, chosen);
    if (!plan) return failNull('no_project', 'No project is open.');
    if (!plan.preview.count)
      return failNull('nothing_given', `There is nothing to import from "${src.project.name}" with that choice.`, 'Leave the choice out to import everything.');
    const n = await store.importParts(src, chosen);
    if (!n) return failNull('import_failed', `Nothing was imported from "${src.project.name}"; the project is as it was.`, 'See the Activity list for why.');
    return { ...clone(plan.preview), imported: n };
  },
  exportPreset: {
    /**
     * Save a named export preset in the project (a new one, or the one with that name changed, keeping its id): what
     * an exported game includes, by stable ids. Returns it.
     */
    save(name: string, selection: ExportSelectionArg = {}): ExportPreset | null {
      const p = needProject();
      nameOf(name, 'exportPreset.save: name', 60);
      if (!name.trim()) bad('exportPreset.save needs a name, like "itch demo".');
      const sel = selectionOf(p, selection, 'exportPreset.save');
      if (selectsNothing(sel))
        bad('exportPreset.save needs something to include: { campaigns, episodes, maps } (ids) and/or horde: true, arena: true. Everything is the default export.');
      const saved = savePreset(name, sel);
      return saved ? clone(saved) : failNull('failed', 'The preset could not be saved here.', 'Try again when nothing else is changing the project.');
    },
    /** The project's export presets, each with what it includes and any problems (content it names that was deleted). */
    list(): (ExportPreset & { includes: { campaigns: string[]; episodes: string[]; maps: string[] }; problems: string[] })[] {
      const p = needProject();
      return presetsOf(p).map((x) => {
        const t = trimProject(p, x).project;
        return {
          ...clone(x),
          includes: { campaigns: t.campaigns.map((c) => c.name), episodes: t.episodes.map((e) => e.name), maps: t.levels.map((l) => l.name) },
          problems: presetProblems(p, x),
        };
      });
    },
    /** Delete an export preset (by name or id). */
    delete(preset: string): boolean {
      const p = needProject();
      const x = findPreset(p, preset);
      if (!x) return fail('no_such_preset', `There is no export preset "${preset}".`, presetHint(p));
      return deletePreset(x.id) || fail('failed', 'The preset could not be deleted here.');
    },
  },
  /** What an export holds (everything, or a preset): the export summary of the Export window, and its checks. */
  exportSummary(preset?: string): {
    summary: ExportSummary;
    includes: { campaigns: string[]; episodes: string[]; maps: string[] };
    plays: string;
    problems: { severity: 'error' | 'warning'; message: string }[];
    stuck: { mapId: string; map: string; mode: string; reason: string }[];
  } | null {
    const p = needProject();
    const x = preset === undefined ? undefined : findPreset(p, preset);
    if (preset !== undefined && !x) return failNull('no_such_preset', `There is no export preset "${preset}".`, presetHint(p));
    const { project: part, target } = exportedProject(p, x ?? null);
    return {
      summary: exportSummary(part),
      includes: { campaigns: part.campaigns.map((c) => c.name), episodes: part.episodes.map((e) => e.name), maps: part.levels.map((l) => l.name) },
      plays: part.settings.export.play,
      problems: exportChecks(p, part, target, 'html', x),
      // CMP (DQA-19): maps a player could not finish (a pack's preset: strict, and they are errors above too).
      stuck: stuckMaps(p, part, isPackExport(p, x)),
    };
  },
  /**
   * Export the game as one web page (.html), as Export does: everything, or what a saved preset includes. For a
   * script to write to disk. Null when the checks find a problem that stops the export (lastError lists them).
   */
  async exportGame(
    opts: { preset?: string } = {},
  ): Promise<{ name: string; base64: string; bytes: number; summary: ExportSummary; stuck: { mapId: string; map: string; mode: string; reason: string }[] } | null> {
    store.settle(); // CKGEN: checkpoint numbers waiting to be put in go in first (Block 7)
    const p = needProject();
    const x = opts.preset === undefined ? undefined : findPreset(p, opts.preset);
    if (opts.preset !== undefined && !x) return failNull('no_such_preset', `There is no export preset "${opts.preset}".`, presetHint(p));
    const { project: part, target } = exportedProject(p, x ?? null);
    const errors = exportChecks(p, part, target, 'html', x).filter((e) => e.severity === 'error');
    if (errors.length)
      return failNull('not_ready', `The game cannot be exported yet: ${errors.map((e) => e.message).join(' ')}`, 'Fix those first (sfm.exportSummary() lists the checks).');
    // CMP (DQA-19): the creator's own export is never refused for maps a player would be stuck on; they are listed
    // in the answer (and the log). A game pack's preset refused them above.
    const stuck = isPackExport(p, x) ? [] : stuckMaps(p, part, false);
    if (stuck.length) store.log('warning', `Exported with maps that cannot be finished yet: ${stuck.map(stuckMessage).join(' ')}`);
    const { html, title } = await gameHtmlFor(p, x ?? null);
    let bin = '';
    for (let i = 0; i < html.length; i += 0x8000) bin += String.fromCharCode(...html.subarray(i, i + 0x8000));
    return { name: `${safeFileName(title)}.html`, base64: btoa(bin), bytes: html.length, summary: exportSummary(part), stuck };
  },
  // --- map types and game modes (spec 1 §10): what each map is for, and which modes the game offers
  /** What a map is for (the current map when left out): { campaign, coop, deathmatch, team, horde }. */
  mapTypes(mapId?: string): MapTypes {
    return { ...mapTypesOf(typedMap(mapId, 'mapTypes')) };
  },
  /**
   * Change what a map is for, e.g. setMapTypes(id, { horde: true, campaign: false }); types left out stay. One undo step.
   * Returns the map's types. Taking Campaign off a map in an episode keeps it there (the checker says the campaign skips it).
   */
  setMapTypes(mapId: string, patch: Partial<MapTypes>): MapTypes {
    const level = typedMap(mapId, 'setMapTypes');
    if (!isObject(patch)) bad(`setMapTypes: the types must be an object like { horde: true, campaign: false }, not ${shown(patch)}.`);
    for (const [k, v] of Object.entries(patch)) {
      if (!(MAP_TYPES as readonly string[]).includes(k)) bad(`setMapTypes: "${k}" is not a map type.${didYouMean(k, [...MAP_TYPES])} Types: ${MAP_TYPES.join(', ')}.`);
      if (typeof v !== 'boolean') bad(`setMapTypes: ${k} must be true or false, not ${shown(v)}.`);
    }
    store.setMapTypes(level.id, patch);
    return api.mapTypes(level.id);
  },
  /** The maps marked for a type ('campaign', 'coop', 'deathmatch', 'team' or 'horde'), in the project's order. */
  mapsByType(type: MapType): { id: string; name: string }[] {
    if (!(MAP_TYPES as readonly string[]).includes(type)) bad(`mapsByType: ${shown(type)} is not a map type.${didYouMean(String(type), [...MAP_TYPES])} Types: ${MAP_TYPES.join(', ')}.`);
    return mapsByType(needProject(), type).map((l) => ({ id: l.id, name: l.name }));
  },
  /** MULTIPLAYER on or off (Game settings): off hides Co-op, Horde and Deathmatch from the game and the editor; nothing is deleted. */
  setMultiplayer(on: boolean): boolean {
    if (typeof on !== 'boolean') bad(`setMultiplayer: give true or false, not ${shown(on)}.`);
    needProject();
    store.updateGameSettings(on ? 'Turn multiplayer on' : 'Turn multiplayer off', (s) => ({ ...s, multiplayer: { ...s.multiplayer, enabled: on } }));
    return on;
  },
  /**
   * A new map made for a type, with its starter markers, as the Maps panel's New map buttons make it:
   * 'campaign' (Campaign + Co-op), 'coop' (Co-op only), 'horde' (2 Horde entries), 'arena' (Deathmatch + Team, 4 starts).
   * It becomes the current map. Returns its id, name, types and the markers it got.
   */
  newMap(opts: { type?: 'campaign' | 'coop' | 'horde' | 'arena'; name?: string; template?: TemplateId } = {}): {
    id: string;
    name: string;
    types: MapTypes;
    markers: Partial<Record<ThingType, number>>;
  } {
    if (!isObject(opts)) bad(`newMap: give an object like { type: 'horde', name: 'The Pit' }, not ${shown(opts)}.`);
    onlyKeys(opts, ['type', 'name', 'template'], 'newMap');
    const kinds = ['campaign', 'coop', 'horde', 'arena'] as const;
    const type = opts.type ?? 'campaign';
    if (!(kinds as readonly string[]).includes(type)) bad(`newMap: type ${shown(type)} is not one of ${kinds.map((k) => `'${k}'`).join(', ')}.`);
    if (opts.name !== undefined) nameOf(opts.name, 'newMap: name');
    needProject();
    store.addLevel(templateOf(opts.template ?? 'starter-room'), opts.name, undefined, type);
    const level = store.level!;
    const markers: Partial<Record<ThingType, number>> = {};
    for (const f of level.floors) for (const t of f.things) markers[t.type] = (markers[t.type] ?? 0) + 1;
    return { id: level.id, name: level.name, types: { ...mapTypesOf(level) }, markers };
  },
  /** Put a map in an episode (at `index`, else at the end). Only Campaign maps: makeCampaign: true makes it one too (one undo step). */
  addMapToEpisode(episodeId: string, mapId: string, opts: { index?: number; makeCampaign?: boolean } = {}): boolean {
    const ep = episodeOf(episodeId, 'addMapToEpisode');
    const level = typedMap(mapId, 'addMapToEpisode');
    if (ep.levels.includes(level.id)) return fail('already_there', `"${level.name}" is in the episode "${ep.name}" already.`, 'moveMapInEpisode changes its place.');
    if (!mapTypesOf(level).campaign && !opts.makeCampaign)
      return fail('not_campaign', `${NOT_CAMPAIGN} ("${level.name}")`, `Pass { makeCampaign: true } to make it one too, or sfm.setMapTypes('${level.id}', { campaign: true }) first.`);
    const ids = [...ep.levels];
    const at = opts.index === undefined ? ids.length : Math.max(0, Math.min(ids.length, Math.floor(opts.index)));
    ids.splice(at, 0, level.id);
    store.edit('Add a map to the episode', (q) => withEpisodeMaps(q, ep.id, ids, mapTypesOf(level).campaign ? [] : [level.id]));
    return true;
  },
  /** Take a map out of an episode (the map stays in the project). */
  removeMapFromEpisode(episodeId: string, mapId: string): boolean {
    const ep = episodeOf(episodeId, 'removeMapFromEpisode');
    if (!ep.levels.includes(mapId)) return fail('not_there', `"${mapId}" is not in the episode "${ep.name}".`, `Its maps: ${ep.levels.join(', ') || 'none'}.`);
    store.edit('Take a map out of the episode', (q) => withEpisodeMaps(q, ep.id, ep.levels.filter((id) => id !== mapId)));
    return true;
  },
  /** Move a map to another place in its episode (0 = first). */
  moveMapInEpisode(episodeId: string, mapId: string, index: number): boolean {
    const ep = episodeOf(episodeId, 'moveMapInEpisode');
    if (!ep.levels.includes(mapId)) return fail('not_there', `"${mapId}" is not in the episode "${ep.name}".`, `Its maps: ${ep.levels.join(', ') || 'none'}.`);
    if (typeof index !== 'number' || !Number.isFinite(index)) bad(`moveMapInEpisode: index must be a number, not ${shown(index)}.`);
    const ids = ep.levels.filter((id) => id !== mapId);
    ids.splice(Math.max(0, Math.min(ids.length, Math.floor(index))), 0, mapId);
    store.edit('Move a map in the episode', (q) => withEpisodeMaps(q, ep.id, ids));
    return true;
  },
  addMap(template: TemplateId = 'empty', name?: string): string {
    if (name !== undefined) nameOf(name, 'addMap: name');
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
    return ROOM_PRESETS.map(({ id, name, group, description, wall, floor, ceiling, centre }) => ({
      id,
      name,
      group,
      description,
      wall,
      floor,
      ceiling,
      ...(centre ? { centre: { ...centre, ...(centre.water ? { water: { ...centre.water } } : {}) } } : {}),
    }));
  },
  buildLevel(plan: LevelPlan, opts: { replace?: boolean } = {}): { mapId: string; notes: string[]; problems: { severity: string; message: string }[] } {
    const project = store.getState().project;
    if (!project) throw new Error('No project is open. Open or create a project first: await sfm.newProject(name, "empty").');
    // Old ids of renamed creatures and weapons still work (src/assets/renamed.ts).
    if (Array.isArray(plan.things))
      plan = { ...plan, things: plan.things.map((t) => (isObject(t) && typeof t.type === 'string' ? { ...t, type: thingTypeId(t.type) } : t)) };
    // Textures, sizes, the atmosphere and objects' settings are checked here, so a typo throws with "did you mean" like every other call.
    if (!Array.isArray(plan.rooms)) bad(`sfm.buildLevel: plan.rooms must be a list of rooms [{ id, x, y, w, h, … }], not ${shown(plan.rooms)}.`);
    if (typeof plan.start !== 'string') bad(`sfm.buildLevel: plan.start must be the id of the room the player starts in, not ${shown(plan.start)}.`);
    for (const k of ['width', 'height'] as const)
      if (plan[k] !== undefined && (int(plan[k], `sfm.buildLevel: plan.${k}`) < MIN_MAP_SIZE || plan[k] > MAX_MAP_SIZE))
        bad(`sfm.buildLevel: plan.${k} must be from ${MIN_MAP_SIZE} to ${MAX_MAP_SIZE} cells, not ${plan[k]}.`);
    const environment = plan.environment === undefined ? undefined : environmentPatch(plan.environment, 'sfm.buildLevel: plan.environment');
    const each = (list: unknown[] | undefined, what: string, like: string) =>
      (list ?? []).map((v, i) => (isObject(v) ? v : bad(`sfm.buildLevel: every ${what} must be an object ${like}, not ${shown(v)} (${what}s[${i}]).`)));
    // A misspelt key throws (naming it), and light and heights are what the map keeps when it is opened again.
    const rooms = (each(plan.rooms, 'room', '{ id, x, y, w, h, … }') as unknown as LevelPlan['rooms']).map((r, i) => {
      const at = `sfm.buildLevel: rooms[${i}]`;
      onlyKeys(r as unknown as Record<string, unknown>, PLAN_ROOM_KEYS, at);
      for (const k of ['wall', 'floor', 'ceiling'] as const) if (r[k] !== undefined) tex(r[k], k, at);
      const whole = (k: 'light' | 'floorHeight' | 'ceilingHeight', range: [number, number]) =>
        r[k] === undefined ? {} : { [k]: Math.round(num(r[k], `${at}.${k}`, range)) };
      const look = {
        ...whole('light', [0, 100]),
        ...whole('floorHeight', [MIN_HEIGHT, MAX_HEIGHT - PLAYER_HEIGHT]),
        ...whole('ceilingHeight', [MIN_HEIGHT, MAX_HEIGHT]),
      };
      const low = (look.floorHeight ?? DEFAULT_FLOOR_HEIGHT) + PLAYER_HEIGHT;
      if (look.ceilingHeight !== undefined && look.ceilingHeight < low)
        bad(`${at}.ceilingHeight must be at least ${low} (the floor height and the player's ${PLAYER_HEIGHT} steps), not ${r.ceilingHeight}.`);
      return { ...r, ...look };
    });
    for (const [i, l] of (each(plan.links, 'link', '{ from, to, door?, key?, … }') as unknown as NonNullable<LevelPlan['links']>).entries()) {
      onlyKeys(l as unknown as Record<string, unknown>, PLAN_LINK_KEYS, `sfm.buildLevel: links[${i}]`);
      for (const k of ['wall', 'floor', 'ceiling'] as const) if (l[k] !== undefined) tex(l[k], k, `sfm.buildLevel: links[${i}]`);
      if (typeof l.door === 'string') tex(l.door, 'door', `sfm.buildLevel: links[${i}]`);
      if (l.width !== undefined && ![1, 2, 3].includes(int(l.width, `sfm.buildLevel: links[${i}].width`)))
        bad(`sfm.buildLevel: links[${i}].width must be 1, 2 or 3 cells, not ${l.width}.`);
    }
    each(plan.things, 'thing', '{ type, room, count?, props? }').forEach((t, i) => {
      onlyKeys(t, PLAN_THING_KEYS, `sfm.buildLevel: things[${i}]`);
      if (t.count !== undefined && (int(t.count, `sfm.buildLevel: things[${i}].count`) < 1 || (t.count as number) > 50))
        bad(`sfm.buildLevel: things[${i}].count must be from 1 to 50, not ${t.count}.`);
      if (t.props === undefined) return;
      if (!isObject(t.props)) bad(`sfm.buildLevel: things[${i}].props must be an object like { ambush: true }, not ${shown(t.props)}.`);
      checkProps(typeof t.type === 'string' && isThingType(t.type) ? t.type : 'decoration', t.props, `sfm.buildLevel: things[${i}].props`);
    });
    const { level, notes } = buildLevel({ ...plan, rooms, ...(environment ? { environment } : {}) });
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
    // The same stairs as the editor's: up to the next floor, the floor above gets the opening they climb through (GEO-3).
    store.editLevel('Build stairs', (l) =>
      buildStairs(
        l,
        l.floors.findIndex((x) => x.id === floor.id),
        a,
        b,
        {
          ...look,
          width,
          stepHeight: opts.stepHeight ?? DEFAULTS.stairsStep,
          direction: direction === 'down' ? 'down' : 'up',
          targetHeight,
        },
      ).level,
    );
    return true;
  },
  /**
   * One step, as a click with the Stairs tool's "One step at a time": a new step on open floor, or, right in front of
   * the top step of a staircase, the next step of it (one higher, as wide). One undo step.
   */
  addStep(at: CellPos, opts: { stepHeight?: 1 | 2; width?: number; step?: string; wall?: string; floor?: string; ceiling?: string } = {}): boolean {
    const p = cellPos(at, 'addStep: at');
    const look = {
      step: tex(opts.step ?? DEFAULTS.step, 'step'),
      wall: tex(opts.wall ?? DEFAULTS.wall, 'wall'),
      floor: tex(opts.floor ?? DEFAULTS.floor, 'floor'),
      ceiling: tex(opts.ceiling ?? DEFAULTS.ceiling, 'ceiling'),
    };
    const width = opts.width ?? DEFAULTS.stairsWidth;
    if (width < 1 || width > 4) bad(`addStep: width must be 1 to 4 cells, not ${width}.`);
    const floor = needFloor();
    if (!inBounds(floor, p.x, p.y)) return offMap(floor, 'The step', [p]);
    const level = store.level!;
    const f = level.floors.findIndex((x) => x.id === floor.id);
    const o = { ...look, width, stepHeight: opts.stepHeight ?? DEFAULTS.stairsStep, direction: 'up' as const };
    const s = planSteps(level, f, p, p, o);
    if (s.why || !s.plan.cells.length)
      return fail(
        'failed',
        s.why ? `No step was added at (${p.x}, ${p.y}): ${s.why}.` : `No step was added at (${p.x}, ${p.y}): ${s.label}.`,
        'A step goes on open floor, or right in front of the top step of a staircase (the next step of it).',
      );
    store.editLevel('Add step', (l) => buildSteps(l, f, s, o));
    return true;
  },
  /** A door; remote: true makes it open only with a linked switch or button. One undo step. */
  placeDoor(x: number, y: number, opts: { texture?: string; key?: 'red' | 'blue' | 'yellow' | null; remote?: boolean } = {}): boolean {
    const doorTex = onSurface(tex(opts.texture ?? DEFAULTS.door, 'texture'), 'door', 'placeDoor');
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
    // An old id of a renamed creature or weapon still works (src/assets/renamed.ts).
    if (typeof type === 'string') type = thingTypeId(type) as typeof type;
    if (!isThingType(type))
      bad(
        `"${type}" is not an object type.${didYouMean(type, [...PLACEABLE.map((t) => t.type), ...CREATURE_LIST.map((c) => `enemy_${c.id}`), 'decoration'])} Use one from sfm.thingTypes(), 'enemy_' + an id from sfm.creatures(), or 'decoration'.`,
      );
    const broken = thingInfo(type).broken;
    if (broken) bad(`"${type}" is left out of the weapon library (${broken}).`);
    let props = opts.props ?? {};
    if (!isObject(props)) bad(`placeThing: props must be an object like { ambush: true }, not ${shown(props)}.`);
    for (const [k, v] of Object.entries(props))
      if (!['string', 'number', 'boolean'].includes(typeof v)) bad(`placeThing: props.${k} must be a string, number or boolean, not ${shown(v)}.`);
    checkProps(type, props, 'placeThing: props');
    if (type === 'decoration' && !props.art)
      bad('A decoration needs props.art: a prop from sfm.props() or one of your sprites (sfm.art()), e.g. { props: { art: id } }.');
    // A library prop that blocks the way is solid unless props.solid says otherwise (as in the editor).
    if (type === 'decoration' && typeof props.art === 'string' && getProp(props.art)) props = { ...decorationProps(props.art), ...props };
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
    if (cell.door && isEnemy(type))
      return failNull(
        'door_cell',
        `(${x}, ${y}) is a doorway: the door closes there, so an enemy cannot stand in it.`,
        'Put it on open floor beside the door.',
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
    // A checkpoint gets the next number by itself; props.order then moves it to that number (the others make room).
    const order = type === 'checkpoint' ? props.order : undefined;
    if (order !== undefined) {
      if (typeof order !== 'number' || !Number.isInteger(order) || order < 1)
        bad(`placeThing: props.order must be a whole number from 1, not ${shown(order)}.`);
      props = { ...props };
      delete props.order;
    }
    const changed = commands.placeThing({ x, y }, type, { toward: angle, props });
    const placed = needFloor().things.find((t) => t.type === type && Math.floor(t.x) === x && Math.floor(t.y) === y);
    if (!placed) return failNull('failed', `The ${name} could not be placed at (${x}, ${y}).`, "See sfm.help('placeThing').");
    if (order !== undefined && placed.props.order !== order) commands.setThingProps(placed.id, { order }, `Make it checkpoint ${order}`);
    // The same object was already there: it stays, turned as asked.
    if (!changed && angle !== undefined && placed.angle !== normAngle(angle)) commands.setThingAngle(placed.id, angle);
    return placed.id;
  },
  /** Change an object's settings, e.g. setThingProps(id, { health: 200, ambush: true, hard: false }). undefined removes one. */
  setThingProps(id: string, patch: Record<string, string | number | boolean | undefined>): boolean {
    for (const [k, v] of Object.entries(patch))
      if (v !== undefined && !['string', 'number', 'boolean'].includes(typeof v))
        bad(`setThingProps: ${k} must be a string, number or boolean (or undefined to remove it), not ${shown(v)}.`);
    const thing = needThing(id);
    if (!thing) return fail('no_such_thing', `There is no object "${id}" on the floor being edited.`, whereIs(id).trim());
    // A setting may be taken away (undefined) whatever it is called; a new one must be one the object has.
    checkProps(thing.type, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)), 'setThingProps: patch');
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
    // What a map can hold, so the lift reads the same when the project is opened again.
    if (lift?.to !== undefined && (!Number.isInteger(lift.to) || lift.to < MIN_HEIGHT || lift.to > MAX_HEIGHT))
      bad(`setLift: lift.to must be a whole number of steps from ${MIN_HEIGHT} to ${MAX_HEIGHT}, not ${shown(lift.to)}.`);
    if (lift?.wait !== undefined) num(lift.wait, 'setLift: lift.wait', [0, 60]);
    if (lift?.speed !== undefined) num(lift.speed, 'setLift: lift.speed', [1, 64]);
    if (!onOpenFloor(cells, 'lift', (c) => !c.door && !c.window)) return false;
    onCells(cells, () => commands.setSelectionLift(lift));
    return true;
  },
  /** Mark cells as a secret area (counted on the score screen when the player steps in). */
  setSecret(cells: CellPos[], on = true): boolean {
    if (!onOpenFloor(cells, 'secret area')) return false;
    onCells(cells, () => commands.setSelectionSecret(on));
    return true;
  },
  /**
   * Make floors hurt: 'slime', 'acid' or 'lava' (null: stop). `texture` also paints the matching
   * floor. A floor painted with the lava, acid or slime texture hurts by itself; null makes it harmless.
   */
  setHazard(cells: CellPos[], kind: HazardKind | null, texture = true): boolean {
    if (!onOpenFloor(cells, 'floor that hurts')) return false;
    onCells(cells, () => commands.setSelectionHazard(kind, texture));
    return true;
  },
  /** A light effect: 'flicker', 'pulse', 'strobe' or 'fire' (null: steady light). */
  setLightEffect(cells: CellPos[], fx: LightFx | null): boolean {
    if (!onOpenFloor(cells, 'light effect')) return false;
    onCells(cells, () => commands.setSelectionLightFx(fx));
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
    const cells = areaCells(area, 'setWater: area', needFloor());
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
    if (opts === null) {
      onCells(cells, () => commands.setSelectionWater(null));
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
    onCells(cells, () => commands.setSelectionWater(patch, { keepFloor: opts.keepFloor }));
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
    const floors = needLevel().floors;
    const there =
      opts.destFloor === undefined ? here : (typeof opts.destFloor === 'number' ? floors[opts.destFloor] : floors.find((f) => f.id === opts.destFloor))?.id;
    if (there === here && x === destX && y === destY)
      return failNull(
        'same_point',
        `The teleporter and its destination would both be at (${x}, ${y}) on this floor: one object per cell, so the pad would replace its own destination.`,
        'Put the destination on another cell, or on another floor (opts.destFloor).',
      );
    // One object per cell: a pad or destination on the exit would replace it, and the map would have no way out.
    const exitAt = (floorId: string | undefined, cx: number, cy: number) =>
      floors.find((f) => f.id === floorId)?.things.some((t) => t.type === 'exit' && Math.floor(t.x) === cx && Math.floor(t.y) === cy) ?? false;
    const onExit = exitAt(here, x, y) ? [x, y] : exitAt(there, destX, destY) ? [destX, destY] : null;
    if (onExit)
      return failNull(
        'exit_in_the_way',
        `The exit is at (${onExit[0]}, ${onExit[1]}): one object per cell, so the teleporter would replace it and the map would have no way out.`,
        'Put the teleporter and its destination on cells beside the exit.',
      );
    const selection = store.getState().selection;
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
      // Going to the other floor and back clears the selection: the owner's is put back.
      if (store.getState().selection !== selection) store.setSelection(selection);
    }
  },
  /** Copy part of the floor being edited (a rectangle, or a list of cells) with the objects in it. Returns its size, or null. */
  copyArea(area: { x: number; y: number; w: number; h: number } | CellPos[]): { w: number; h: number } | null {
    const l = needFloor();
    const cells = areaCells(area, 'copyArea: area', l);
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
    const s = clone(needProject().settings);
    // Help when stuck is on unless turned off: say which (the project stores only "off").
    // Prevent resource softlocks: say on or off (the project stores only "on"; projects from before it: off).
    return {
      ...s,
      stuckHelp: s.stuckHelp !== false,
      preventResourceSoftlocks: s.preventResourceSoftlocks === true,
      checkpointRespawn: s.checkpointRespawn === 'persistent' ? ('persistent' as const) : ('normal' as const),
      // Shots kick the view: on unless turned off (the project stores only "off").
      viewKick: s.viewKick !== false,
    };
  },
  /** Change game settings, e.g. setGameSettings({ enemies: { zombie: { health: 10 } } }). Missing parts stay as they are. */
  setGameSettings(patch: DeepPartial<Pick<GameSettings, (typeof SETTINGS_KEYS)[number]>>): void {
    // Old ids of renamed creatures and weapons still work (src/assets/renamed.ts).
    patch = renameSettingsPatch(patch);
    const base = needProject().settings;
    checkSettings(patch as Record<string, unknown>, base);
    checkMatchRules(patch.multiplayer);
    if (patch.hands) checkHands(patch.hands as Partial<HandSettings>);
    // Library creatures' numbers start from their pack's; only changed ones are kept.
    const libraryIds = Object.keys(patch.enemies ?? {}).filter((id) => getCreature(id));
    // So do weapon library weapons' (Game settings → Weapons).
    const packIds = Object.keys(patch.weapons ?? {}).filter((id) => getPackWeapon(id));
    const out = merge(
      {
        ...base,
        enemies: Object.fromEntries(Object.entries(base.enemies).filter(([id]) => !libraryIds.includes(id))),
        weapons: Object.fromEntries(Object.entries(base.weapons).filter(([id]) => !packIds.includes(id))),
      },
      patch,
    );
    let enemies = { ...base.enemies, ...out.enemies } as GameSettings['enemies'];
    for (const id of libraryIds)
      enemies = withEnemySettings(enemies, id, { ...enemySettingsOf(base, id), ...(patch.enemies as Record<string, Partial<EnemySettings>>)[id] });
    let weapons = { ...base.weapons, ...out.weapons } as GameSettings['weapons'];
    for (const id of packIds) {
      const was = weaponSettingsOf(base, id);
      const p = (patch.weapons as Record<string, DeepPartial<WeaponSettings>>)[id];
      weapons = withWeaponSettings(weapons, id, merge(was, p));
    }
    // PWR: a power-up given seconds (and no lasts) lasts those seconds; lasts null goes back to its seconds.
    const pw = (patch.powerups ?? {}) as Record<string, { seconds?: unknown; lasts?: unknown } | undefined>;
    if (isObject(out.powerups))
      for (const [id, p] of Object.entries(pw)) {
        const cur = (out.powerups as Record<string, PowerSettings>)[id];
        if (!p || !cur) continue;
        if (p.lasts === null || (p.seconds !== undefined && p.lasts === undefined)) {
          const c = { ...cur };
          delete c.lasts;
          (out.powerups as Record<string, PowerSettings>)[id] = c;
        }
      }
    const next: GameSettings = { ...out, enemies, weapons, hands: normalizeHands(out.hands), hazardEnemies: out.hazardEnemies !== false };
    // What is played now is what a saved game plays: the parts changed are kept as the game keeps them when it loads them.
    const kept = checkKept('setGameSettings', patch, next, (v) => normalizeRules(v as Record<string, unknown>)) as Record<string, unknown>;
    const settings = { ...next, ...Object.fromEntries(Object.keys(patch).flatMap((k) => (k in kept ? [[k, kept[k]]] : []))) } as GameSettings;
    // Help when stuck: stored only when off, as the loader keeps it.
    if (settings.stuckHelp !== false) delete settings.stuckHelp;
    // Prevent resource softlocks: stored only when on, as the loader keeps it.
    if (settings.preventResourceSoftlocks !== true) delete settings.preventResourceSoftlocks;
    if (settings.checkpointRespawn !== 'persistent') delete settings.checkpointRespawn;
    if (settings.viewKick !== false) delete settings.viewKick;
    store.updateGameSettings('Change game settings', (s) => (JSON.stringify(s) === JSON.stringify(settings) ? s : settings));
  },
  /** The game's HUD: its style, crosshair, which helpers it shows, the boss bar's look and the end credits. */
  hud(): HudSettings {
    return clone(hudOf(needProject().settings));
  },
  /** The HUD styles, crosshairs and boss bar looks there are, and the crosshair size limits. */
  hudStyles() {
    return {
      styles: HUD_STYLES.map((s) => ({ ...s })),
      crosshairs: CROSSHAIRS.map((c) => ({ ...c })),
      bossBars: BOSS_BARS.map((b) => ({ ...b })),
      crosshairSize: [...HUD_LIMITS.crosshairSize],
    };
  },
  /** Change the HUD, e.g. setHud({ style: 'scifi', compass: true }). Only what is given changes. */
  setHud(patch: Partial<HudSettings>): void {
    const have = hudOf(needProject().settings) as unknown as Record<string, unknown>;
    if (!isObject(patch)) bad(`setHud needs an object like { style: 'scifi' }, not ${shown(patch)}.`);
    onlyKeys(patch as Record<string, unknown>, Object.keys(have), 'setHud: patch');
    const ids = (l: readonly { id: string }[]) => l.map((x) => x.id);
    if (patch.style !== undefined) oneOfOr(patch.style, ids(HUD_STYLES), 'setHud: style');
    if (patch.crosshair !== undefined) oneOfOr(patch.crosshair, ids(CROSSHAIRS), 'setHud: crosshair');
    if (patch.bossBar !== undefined) oneOfOr(patch.bossBar, ids(BOSS_BARS), 'setHud: bossBar');
    if (patch.crosshairColor !== undefined && (typeof patch.crosshairColor !== 'string' || !HEX.test(patch.crosshairColor)))
      bad(`setHud: crosshairColor must be a colour like '#ffecc8', not ${shown(patch.crosshairColor)}.`);
    const [lo, hi] = HUD_LIMITS.crosshairSize;
    if (patch.crosshairSize !== undefined && (typeof patch.crosshairSize !== 'number' || !(patch.crosshairSize >= lo && patch.crosshairSize <= hi)))
      bad(`setHud: crosshairSize must be a number from ${lo} to ${hi}, not ${shown(patch.crosshairSize)}.`);
    if (patch.credits !== undefined) textOf(patch.credits, 'setHud: credits', 6000);
    for (const [k, v] of Object.entries(patch))
      if (typeof have[k] === 'boolean' && typeof v !== 'boolean') bad(`setHud: ${k} must be true or false, not ${shown(v)}.`);
    store.updateGameSettings('Change the HUD', (s) => ({ ...s, hud: normalizeHud({ ...hudOf(s), ...patch }) }));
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
    const hands = checkKept('setHands', patch, { ...cur, ...patch }, normalizeHands) as HandSettings;
    store.updateGameSettings('Change the hands', (s) => ({ ...s, hands }));
    return clone(hands);
  },
  // --- environmental audio
  /** The environmental audio settings (Game settings → Sounds), defaults filled in, with what each can be. */
  audioSettings() {
    return {
      ...clone(audioOf(needProject().settings)),
      rooms: ACOUSTIC_ROOMS.map((r) => r.id),
      materials: ACOUSTIC_MATERIALS.map((m) => m.id),
      categories: SOUND_CATEGORIES.map((c) => c.id),
      qualities: AUDIO_QUALITIES.map((q) => q.id),
      limits: clone(AUDIO_LIMITS),
    };
  },
  /**
   * Change the environmental audio, e.g. setAudio({ reverb: 150, occlusion: false }). Only what is given changes;
   * null puts a setting back to its default. Returns the settings now.
   */
  setAudio(patch: { [K in Exclude<keyof AudioSettings, 'sounds'>]?: AudioSettings[K] | null }) {
    if (!isObject(patch)) bad(`setAudio needs an object like { reverb: 150 }, not ${shown(patch)}.`);
    const p = patch as Record<string, unknown>;
    onlyKeys(p, ['environment', 'reverb', 'spatial', 'occlusion', 'footsteps', 'doors', 'ambience', 'quality'], 'setAudio: patch');
    for (const k of ['environment', 'spatial', 'occlusion', 'footsteps', 'doors'])
      if (p[k] != null && typeof p[k] !== 'boolean') bad(`setAudio: ${k} must be true or false, not ${shown(p[k])}.`);
    for (const k of ['reverb', 'ambience'] as const) if (p[k] != null) num(p[k], `setAudio: ${k}`, AUDIO_LIMITS[k]);
    if (p.quality != null)
      oneOfOr(
        p.quality,
        AUDIO_QUALITIES.map((q) => q.id),
        'setAudio: quality',
      );
    const clean = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v === null ? undefined : v])) as Partial<AudioSettings>;
    store.updateGameSettings('Change the environmental audio', (s) => {
      const next = withAudio(s, clean);
      return JSON.stringify(next.audio) === JSON.stringify(s.audio) ? s : next;
    });
    return clone(audioOf(needProject().settings));
  },
  /**
   * How one kind of sound ('cat:gunshot', 'cat:footstep'…) or one sound ('pistol', 'step-metal') plays: its volume,
   * reverb, reach, muffling, direction, pitch variation. null: as it comes.
   */
  setSoundTweak(key: string, tweak: SoundTweak | null): boolean {
    if (typeof key !== 'string' || !isTweakKey(key))
      bad(`setSoundTweak: ${shown(key)} is not a kind of sound ('cat:' and one of ${SOUND_CATEGORIES.map((c) => c.id).join(', ')}) or a sound id.`);
    const t = tweak === null ? null : checkTweak(tweak, 'setSoundTweak: tweak');
    store.updateGameSettings('Change how a sound plays', (s) => {
      const next = withSoundTweak(s, key, t);
      return JSON.stringify(next.audio) === JSON.stringify(s.audio) ? s : next;
    });
    return true;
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
    if (opts.name !== undefined) textOf(opts.name.trim(), 'makeMusic: name', 80);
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
    // The map already playing that tune is as asked: true.
    return withMusic(id, 'setMapMusic', (m) => store.setMusic(m) || needLevel().environment.music === m);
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
    nameOf(name, 'addSheet: name');
    const bytes = dataUrlBytes(png);
    // Too big a picture is refused before it is decoded, saying how big it may be.
    const big = (w: number, h: number) =>
      bad(
        `addSheet: the picture is ${w} × ${h} pixels; a sprite sheet can be up to ${SHEET_LIMITS.maxImage} × ${SHEET_LIMITS.maxImage}. Use fewer or smaller frames.`,
      );
    const size = pictureSize(bytes);
    if (size && (size.w > SHEET_LIMITS.maxImage || size.h > SHEET_LIMITS.maxImage)) big(size.w, size.h);
    const img = await decodeImage(bytes);
    if (!img)
      throw new SfmInputError(
        `The sheet picture could not be read. Give a PNG as a data URL ("data:image/png;base64,…"), up to ${Math.min(MAX_PICTURE_SIDE, SHEET_LIMITS.maxImage)} pixels across.`,
      );
    if (img.width > SHEET_LIMITS.maxImage || img.height > SHEET_LIMITS.maxImage) big(img.width, img.height);
    if (!isObject(sheet)) bad(`addSheet: sheet must be an object like { frameW: 32, frameH: 48, animations: […] }, not ${shown(sheet)}.`);
    for (const k of ['frameW', 'frameH'] as const) {
      const v = num(sheet[k], `addSheet: sheet.${k}`, [SHEET_LIMITS.minFrame, SHEET_LIMITS.maxFrame]);
      if (v > (k === 'frameW' ? img.width : img.height))
        bad(`addSheet: sheet.${k} is ${v} pixels, but the picture is only ${k === 'frameW' ? `${img.width} wide` : `${img.height} high`}.`);
    }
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
    nameOf(name, 'addArt: name');
    const n = rows.length;
    if (!n) bad('addArt: rows is empty. Give rows of colours, e.g. 16 rows of 16 "#rrggbb" strings.');
    // As big as a picture the project takes from a file (addSheet), and checked before anything is drawn.
    const max = SHEET_LIMITS.maxImage;
    if (n > max) bad(`addArt: rows has ${n} rows; a picture can be up to ${max} × ${max}. Pixel art is usually 16, 32 or 64 across.`);
    // Every pixel is read once, straight into the picture (a hole in a list is not a colour).
    const pixels = new Uint32Array(n * n);
    const seen = new Map<string, number>([['', 0]]);
    const little = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
    for (let y = 0; y < n; y++) {
      const row = rows[y];
      if (!Array.isArray(row)) bad(`addArt: rows[${y}] must be a list of colours, not ${shown(row)}.`);
      if (row.length !== n) bad(`addArt: rows[${y}] has ${row.length} colours, but there are ${n} rows. The picture is square: give every row ${n} colours.`);
      for (let x = 0; x < n; x++) {
        const col = row[x];
        let v = seen.get(col);
        if (v === undefined) {
          const m = typeof col === 'string' ? /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(col) : null;
          if (!m) bad(`addArt: rows[${y}][${x}] must be a colour like "#a0785a" (or "" for see-through), not ${shown(col)}.`);
          const h = m[1].length === 3 ? [...m[1]].map((d) => d + d).join('') : m[1];
          const [r, g, b, a] = [0, 2, 4, 6].map((i) => (i < h.length ? parseInt(h.slice(i, i + 2), 16) : 255));
          v = little ? ((a << 24) | (b << 16) | (g << 8) | r) >>> 0 : ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
          seen.set(col, v);
        }
        pixels[y * n + x] = v;
      }
    }
    const c = document.createElement('canvas');
    c.width = n;
    c.height = n;
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer), n, n), 0, 0);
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
  /**
   * The weapon library: firearms, bows, melee, thrown, energy and magic weapons from the weapon packs.
   * Place one with placeThing(x, y, 'weapon_' + id), give one in play with play.give(id), or start with
   * one (Game settings → Weapons). filter: words to search for, or { search, group, pack, tags, kind, base }.
   */
  weapons(filter?: string | { search?: string; group?: string; pack?: string; tags?: string[]; kind?: string; base?: string }) {
    const f = typeof filter === 'string' ? { search: filter } : (filter ?? {});
    if (!isObject(f)) bad(`weapons: filter must be words or an object like { group: 'Pistols' }, not ${shown(filter)}.`);
    const kinds: PackWeaponKind[] = ['firearm', 'shotgun', 'launcher', 'energy', 'magic', 'melee', 'bow', 'crossbow', 'thrown'];
    if (f.kind !== undefined) oneOfOr(f.kind, kinds, 'weapons: filter.kind');
    if (f.tags !== undefined && !(Array.isArray(f.tags) && f.tags.every((t) => typeof t === 'string')))
      bad(`weapons: filter.tags must be a list of words, not ${shown(f.tags)}.`);
    libraryWords(f.search);
    // Its numbers in the project open (Game settings → Weapons), or as it comes.
    const settings = store.getState().project?.settings ?? { weapons: {} as GameSettings['weapons'] };
    return findPackWeapons({ ...f, kind: f.kind as PackWeaponKind | undefined }).map((p) => {
      const ws = weaponSettingsOf(settings, p.id);
      const ammo = WEAPON_AMMO[p.id as WeaponId];
      return {
        id: p.id,
        type: `weapon_${p.id}`,
        name: p.name,
        kind: p.kind,
        base: p.base,
        group: p.group,
        pack: p.pack,
        packs: [...p.packs],
        tags: [...p.tags],
        ammo: ammo ? AMMO_NAMES[ammo] : null,
        numbers: { damage: ws.damage, shotsPerSecond: ws.shotsPerSecond, magazine: ws.magazine, reload: ws.reload, range: ws.range, start: ws.start },
        ...(p.stats.scope ? { scope: p.stats.scope } : {}),
        ...(p.stats.burst ? { burst: p.stats.burst } : {}),
        ...(p.stats.spinUp ? { spinUp: p.stats.spinUp } : {}),
        ...(p.stats.pellets ? { pellets: p.stats.pellets } : {}),
        ...(p.stats.heavyDamage ? { heavyDamage: p.stats.heavyDamage } : {}),
        notes: p.notes,
      };
    });
  },
  /** Everything the Place Object tool can put down. */
  thingTypes() {
    return PLACEABLE.map(({ type, name, tab }) => ({ type, name, tab }));
  },
  /**
   * The creature library: monsters, animals and people from the creature packs (place one with
   * placeThing(x, y, 'enemy_' + id)). filter: words to search for, or { search, group, pack, temper, moves }.
   */
  creatures(filter?: string | { search?: string; group?: string; pack?: string; temper?: string; moves?: string }) {
    const f = typeof filter === 'string' ? { search: filter } : (filter ?? {});
    if (f.group !== undefined)
      oneOfOr(
        f.group,
        CREATURE_GROUPS.map((g) => g.id),
        'creatures: filter.group',
      );
    if (f.temper !== undefined) oneOfOr(f.temper, TEMPERS, 'creatures: filter.temper');
    if (f.moves !== undefined) oneOfOr(f.moves, MOVES, 'creatures: filter.moves');
    const words = libraryWords(f.search);
    const text = (c: Creature) =>
      [c.id, c.name, c.family, c.group, CREATURE_GROUPS.find((g) => g.id === c.group)?.name ?? '', c.temper, c.moves, ...c.tags, ...c.packs]
        .join(' ')
        .toLowerCase();
    return CREATURE_LIST.filter(
      (c) =>
        (f.group === undefined || c.group === f.group) &&
        (f.pack === undefined || c.packs.includes(f.pack)) &&
        (f.temper === undefined || c.temper === f.temper) &&
        (f.moves === undefined || c.moves === f.moves) &&
        words.every((w) => text(c).includes(w)),
    ).map((c) => ({
      id: c.id,
      type: `enemy_${c.id}`,
      name: c.name,
      group: c.group,
      family: c.family,
      temper: c.temper,
      moves: c.moves,
      packs: [...c.packs],
      tags: [...c.tags],
      enemy: c.counts,
      boss: c.boss,
      size: c.sheet.tiles,
      radius: c.def.radius,
      height: c.def.height,
      flyHeight: c.flyHeight,
      numbers: clone(enemyDefaults(c.id)),
    }));
  },
  /**
   * The prop library: furniture, machines, plants, lamps and more from the prop packs (place one with
   * placeThing(x, y, 'decoration', { props: { art: id } })). filter: words, or { search, group, pack, mount }.
   */
  props(filter?: string | { search?: string; group?: string; pack?: string; mount?: string }) {
    const f = typeof filter === 'string' ? { search: filter } : (filter ?? {});
    if (f.mount !== undefined) oneOfOr(f.mount, PROP_MOUNTS, 'props: filter.mount');
    const words = libraryWords(f.search);
    const text = (p: Prop) => [p.id, p.name, p.group, p.mount, ...p.tags, ...p.packs].join(' ').toLowerCase();
    return PROP_LIST.filter(
      (p) =>
        (f.group === undefined || p.group.toLowerCase() === f.group.toLowerCase()) &&
        (f.pack === undefined || p.packs.includes(f.pack)) &&
        (f.mount === undefined || p.mount === f.mount) &&
        words.every((w) => text(p).includes(w)),
    ).map((p) => ({
      id: p.id,
      name: p.name,
      group: p.group,
      mount: p.mount,
      views: p.views,
      solid: p.solid,
      size: p.size,
      light: p.light ? clone(p.light) : null,
      packs: [...p.packs],
      tags: [...p.tags],
    }));
  },
  /** The creator's "Players can jump" setting. */
  setAllowJump(on: boolean): void {
    store.setAllowJump(on);
  },
  /** Paint cells as wall, floor or ceiling, or erase them. The texture defaults to the built-in one (never the editor's brush). */
  paint(cells: CellPos[], what: 'wall' | 'floor' | 'ceiling' | 'erase', texture?: string): boolean {
    const list = cellList(cells, 'paint: cells');
    const t = what === 'erase' ? '' : onSurface(tex(texture ?? DEFAULTS[what], 'texture'), what, 'paint');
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
    const t = onSurface(tex(texture ?? DEFAULTS[layer], 'texture'), layer, 'fill');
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
    const list = cellList(cells, 'select: cells');
    store.setSelection({ cells: list.filter((c) => inBounds(l, c.x, c.y)).map((c) => cellIndex(l, c.x, c.y)) });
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
    onSurface(tex(texture, 'texture'), slot, 'setTexture');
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
    if (store.inStroke) whileDrawing('undo');
    store.undo();
  },
  redo(): void {
    if (store.inBatch) bad('sfm.redo() cannot be used inside sfm.batch.');
    if (store.inStroke) whileDrawing('redo');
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
    nameOf(name, 'addSpeaker: name', 60);
    // The same limits the game keeps a speaker to when it loads the project (dialogue.ts).
    if (opts.pitch !== undefined) num(opts.pitch, 'addSpeaker: opts.pitch', [0, 2]);
    if (opts.rate !== undefined) num(opts.rate, 'addSpeaker: opts.rate', [0.5, 2]);
    if (opts.color !== undefined && !HEX.test(opts.color)) bad(`addSpeaker: opts.color must be a colour like '#ffcf5a', not ${shown(opts.color)}.`);
    if (opts.voice !== undefined && opts.voice.length > 200) bad(`addSpeaker: opts.voice must be a voice name of up to 200 letters, not ${shown(opts.voice)}.`);
    const pictures = needProject().assets.filter((a) => a.kind === 'texture' || a.kind === 'sprite' || a.kind === 'sky');
    if (opts.portrait != null && !pictures.some((a) => a.id === opts.portrait))
      bad(
        `addSpeaker: opts.portrait "${opts.portrait}" is not one of your pictures.${didYouMean(
          String(opts.portrait),
          pictures.map((a) => a.id),
        )} sfm.art() lists them; null for none.`,
      );
    if (name.trim().length > 60) bad(`addSpeaker: name is ${name.trim().length} letters long; a speaker's name can have up to 60.`);
    if (needProject().story.speakers.length >= 200) bad('addSpeaker: the project already has 200 speakers, as many as the game keeps.');
    const sp = newSpeaker(name.trim(), opts);
    store.editStory('New speaker', (s) => ({ ...s, speakers: [...s.speakers, sp] }));
    return sp.id;
  },
  /** A new, empty dialogue (add lines with addLine). `pause`: freeze the game while it plays (default true). Returns its id. */
  addDialogue(name: string, opts: { pause?: boolean; skippable?: boolean } = {}): string {
    if (name.trim().length > 80) bad(`addDialogue: name is ${name.trim().length} letters long; a dialogue's name can have up to 80.`);
    if (needProject().story.dialogues.length >= 500) bad('addDialogue: the project already has 500 dialogues, as many as the game keeps.');
    const d = newDialogue(name.trim() || 'Dialogue', { pause: opts.pause !== false, skippable: opts.skippable !== false });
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
      actions?: ActionInput[];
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
      text: String(text),
      audio: opts.audio == null ? null : soundOf(opts.audio, 'addLine: opts.audio'),
      voiced: opts.voiced !== false,
      when: conditionOf(opts.when),
      set: flagSets(opts.set),
      actions: opts.actions ? checkActions<DialogueLine['actions'][number]>(opts.actions, 'addLine: opts.actions', ACTION_KINDS) : [],
      next: opts.next ?? 'next',
    });
    const at = opts.after ? d.lines.findIndex((l) => l.id === opts.after) : -1;
    if (opts.after && at < 0) bad(`"${opts.after}" is not a line of "${d.name}".`);
    const kept = keptLine('addLine', d, line);
    editDialogue(d.id, 'New line', (x) => ({ ...x, lines: at < 0 ? [...x.lines, kept] : [...x.lines.slice(0, at + 1), kept, ...x.lines.slice(at + 1)] }));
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
      ...(patch.text !== undefined ? { text: String(patch.text) } : {}),
      ...(patch.speaker !== undefined ? { speaker: patch.speaker === null ? null : findSpeaker(patch.speaker) } : {}),
      ...(patch.audio !== undefined ? { audio: patch.audio === null ? null : soundOf(patch.audio, 'setLine: patch.audio') } : {}),
      ...(patch.voiced !== undefined ? { voiced: patch.voiced } : {}),
      ...(patch.when !== undefined ? { when: conditionOf(patch.when) } : {}),
      ...(patch.set !== undefined ? { set: flagSets(patch.set) } : {}),
      ...(patch.next !== undefined ? { next: patch.next } : {}),
    };
    const kept = keptLine('setLine', d, next);
    editDialogue(d.id, 'Change line', (x) => ({ ...x, lines: x.lines.map((l) => (l.id === lineId ? kept : l)) }));
  },
  /**
   * A choice the player can pick after a line; returns its id. `goto`: the line it leads to
   * (absent or null: the dialogue ends). `when` and `set` as in addLine. `actions`: event actions
   * done when it is picked, e.g. [{ do: 'goto', episode: docks }] to go on to another episode.
   */
  addChoice(
    dialogueId: string,
    lineId: string,
    text: string,
    opts: { goto?: string | null; when?: Condition | null; set?: FlagSet[] | Record<string, boolean>; actions?: ActionInput[] } = {},
  ): string {
    const d = needDialogue(dialogueId);
    const line = d.lines.find((l) => l.id === lineId);
    if (!line) bad(`"${lineId}" is not a line of "${d.name}". Use the id addLine returned.`);
    if (line.choices.length >= 6) bad('A line can have at most 6 choices.');
    if (opts.goto && !d.lines.some((l) => l.id === opts.goto))
      bad(`"${opts.goto}" is not a line of "${d.name}". Add the line it leads to first, then the choice.`);
    onlyKeys(opts as Record<string, unknown>, ['goto', 'when', 'set', 'actions'], 'addChoice: opts');
    const actions = opts.actions ? checkActions<EventAction>(opts.actions, 'addChoice: opts.actions', ACTION_KINDS) : [];
    const c = newChoice(String(text), { goto: opts.goto ?? null, when: conditionOf(opts.when), set: flagSets(opts.set), actions });
    const kept = keptLine('addChoice', d, { ...line, choices: [...line.choices, c] });
    editDialogue(d.id, 'New choice', (x) => ({ ...x, lines: x.lines.map((l) => (l.id === lineId ? kept : l)) }));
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
    const e = keptStory('triggerDialogue', 'events', {
      ...newEvent(opts.name ?? `Say: ${d.name}`.slice(0, 80), trigger.kind),
      trigger,
      actions: [{ do: 'dialogue' as const, id: d.id }],
      once: opts.once !== false,
    });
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
      const q = keptStoryPiece('story.addSequence', 'sequences', { ...newSequence(name), ...patch, slides: slides.map((sl) => newSlide(sl)) });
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
      const d = keptStoryPiece('story.addDocument', 'documents', {
        // No text given: one empty page, as the editor starts a new one (its "Write the text here." is only a hint).
        ...newDocument(name, (kind as DocKind | undefined) ?? 'note', ''),
        ...rest,
        ...(pageList ? { pages: pageList } : {}),
      } as StoryDocument);
      store.editStory('New document', (s) => ({ ...s, documents: [...s.documents, d] }));
      return d.id;
    },
    /** An event on the current map: when `trigger` happens, `actions` run. */
    addEvent(name: string, trigger: GameEvent['trigger'] | TriggerSpec, actions: ActionInput[], once = true): string {
      const t = isObject(trigger) && 'kind' in trigger ? checkTrigger(trigger as GameEvent['trigger']) : triggerOf(trigger as TriggerSpec);
      const list = checkActions<GameEvent['actions'][number]>(actions, 'story.addEvent: actions', ACTION_KINDS);
      const e = keptStory('story.addEvent', 'events', { ...newEvent(name, t.kind), trigger: t, actions: list, once });
      store.editLevelStory('New event', (s) => ({ ...s, events: [...s.events, e] }));
      return e.id;
    },
    /** A cutscene on the current map. */
    addCutscene(name: string, steps: (Exclude<Step, { do: 'goto' }> | GotoInput)[], skippable = true): string {
      const list = checkActions<Cutscene['steps'][number]>(steps, 'story.addCutscene: steps', STEP_KINDS);
      const c = keptStory('story.addCutscene', 'cutscenes', { ...newCutscene(name), steps: list, skippable });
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
    /** The current map's objectives, in order, and whether they come one after another. */
    objectives(): { chain: boolean; list: Objective[] } {
      const st = needLevel().story;
      return { chain: st.chain !== false, list: clone(st.objectives ?? []) };
    },
    /**
     * An objective on the current map, shown on the HUD until it is done. goal: what finishes it
     * ('take', 'kill', 'reach', 'read' need patch.thing; 'flag' needs patch.flag; 'event' needs patch.event).
     */
    addObjective(text: string, goal: GoalKind = 'exit', patch: Partial<Omit<Objective, 'id' | 'text' | 'goal'>> = {}): string {
      const level = needLevel();
      if (typeof text !== 'string' || !text.trim()) bad(`story.addObjective: text must say what to do, like 'Find the red key', not ${shown(text)}.`);
      textOf(text.trim(), 'story.addObjective: text', 120);
      if ((level.story.objectives ?? []).length >= 100) bad('story.addObjective: this map already has 100 objectives, as many as the game keeps.');
      oneOfOr(
        goal,
        GOALS.map((g) => g.id),
        'story.addObjective: goal',
      );
      onlyKeys(patch as Record<string, unknown>, ['thing', 'flag', 'event', 'optional', 'marker'], 'story.addObjective: patch');
      const need = GOALS.find((g) => g.id === goal)!.needs;
      const things = level.floors.flatMap((f) => f.things.map((t) => t.id));
      if (patch.thing != null && !things.includes(patch.thing))
        bad(`story.addObjective: thing "${patch.thing}" is not on this map.${didYouMean(String(patch.thing), things)} Use an id from sfm.things().`);
      if (need === 'thing' && !patch.thing)
        bad(`story.addObjective: a '${goal}' objective needs patch.thing, the id of a thing on this map (see sfm.things()).`);
      if (need === 'flag' && !(typeof patch.flag === 'string' && patch.flag.trim()))
        bad("story.addObjective: a 'flag' objective needs patch.flag, the flag's name.");
      const events = level.story.events.map((e) => e.id);
      if (need === 'event' && !(typeof patch.event === 'string' && events.includes(patch.event)))
        bad(
          `story.addObjective: an 'event' objective needs patch.event, the id of an event on this map.${didYouMean(String(patch.event ?? ''), events)} Make one with sfm.story.addEvent.`,
        );
      // A flag as events and dialogues store it (SIGNAL FOUND is signal_found).
      const o = newObjective(text.trim(), goal, typeof patch.flag === 'string' ? { ...patch, flag: flagName(patch.flag) } : patch);
      store.editLevelStory('New objective', (s) => ({ ...s, objectives: [...(s.objectives ?? []), o] }));
      return o.id;
    },
    /** true: objectives show one after another (the next when the last is done); false: all at once. */
    setObjectiveChain(on: boolean): void {
      needLevel();
      store.editLevelStory(on ? 'Objectives in order' : 'Objectives all at once', (s) => ({ ...s, chain: on }));
    },
    /** Remove an objective from the current map. */
    removeObjective(id: string): boolean {
      if (!(needLevel().story.objectives ?? []).some((o) => o.id === id))
        return fail('no_such_objective', `No objective "${id}" on this map.`, 'See sfm.story.objectives().');
      store.editLevelStory('Remove an objective', (s) => ({ ...s, objectives: (s.objectives ?? []).filter((o) => o.id !== id) }));
      return true;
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
        // Only Campaign maps go in an episode (spec 1 §4.3).
        const level = maps.find((l) => l.id === id)!;
        if (!mapTypesOf(level).campaign)
          bad(`story.addEpisode: levels[${i}] "${level.name}": ${NOT_CAMPAIGN} Make it one first with sfm.setMapTypes('${id}', { campaign: true }).`);
      });
      onlyKeys(patch, EPISODE_KEYS, 'story.addEpisode: patch');
      textOf(name, 'story.addEpisode: name', 80);
      if (patch.description !== undefined) textOf(patch.description, 'story.addEpisode: patch.description', 2000);
      if (needProject().episodes.length >= 200) bad('story.addEpisode: the project already has 200 episodes, as many as the game keeps.');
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
      textOf(name, 'story.addCampaign: name', 80);
      if (patch.description !== undefined) textOf(patch.description, 'story.addCampaign: patch.description', 2000);
      if (needProject().campaigns.length >= 100) bad('story.addCampaign: the project already has 100 campaigns, as many as the game keeps.');
      const c = { ...newCampaign(name, episodes), ...patch };
      store.editCampaigns('New campaign', (list) => [...list, c]);
      return c.id;
    },
    /** Copy an episode: copies of its maps (and of its own story items), so changing one never changes the other. Returns the copy's id. */
    copyEpisode(id: string, name?: string): string {
      const p = needProject();
      if (!p.episodes.some((e) => e.id === id))
        bad(
          `story.copyEpisode: "${id}" is not an episode.${didYouMean(
            String(id),
            p.episodes.map((e) => e.id),
          )}`,
        );
      if (name !== undefined) textOf(name, 'story.copyEpisode: name', 80);
      // A copy is one more episode: the same limit as addEpisode (C5-13, FXB).
      if (p.episodes.length >= 200) bad('story.copyEpisode: the project already has 200 episodes, as many as the game keeps.');
      const made = copyEpisode(p, id, name?.trim() || `${p.episodes.find((e) => e.id === id)!.name} (copy)`);
      if (!made) return bad(`story.copyEpisode: "${id}" cannot be copied.`);
      store.edit('Copy episode', () => made.project);
      return made.episode.id;
    },
    /**
     * Delete an episode: out of its campaigns; "go to" actions that led there lead nowhere (they go on to the next map,
     * and the checker says so); its own story items are shared again. Its maps stay.
     */
    deleteEpisode(id: string): void {
      const p = needProject();
      if (!p.episodes.some((e) => e.id === id))
        bad(
          `story.deleteEpisode: "${id}" is not an episode.${didYouMean(
            String(id),
            p.episodes.map((e) => e.id),
          )}`,
        );
      store.edit('Delete episode', (q) => withoutEpisode(q, id));
    },
    /** Where a dialogue, document or story sequence plays: one episode only (elsewhere it does not start), or null for every episode. */
    setScope(id: string, episode: string | null): void {
      const p = needProject();
      const st = p.story;
      if (![...st.dialogues, ...st.documents, ...st.sequences].some((x) => x.id === id))
        bad(
          `story.setScope: "${id}" is not a dialogue, document or story sequence.${didYouMean(
            String(id),
            [...st.dialogues, ...st.documents, ...st.sequences].map((x) => x.id),
          )}`,
        );
      if (episode !== null && !p.episodes.some((e) => e.id === episode))
        bad(
          `story.setScope: "${episode}" is not an episode.${didYouMean(
            String(episode),
            p.episodes.map((e) => e.id),
          )} null: every episode.`,
        );
      const scope = <T extends { id: string; scope?: { episode: string } }>(list: T[]): T[] =>
        list.map((x) => {
          if (x.id !== id) return x;
          const out = { ...x };
          if (episode) out.scope = { episode };
          else delete out.scope;
          return out;
        });
      store.editStory('Set where it plays', (s) => ({ ...s, dialogues: scope(s.dialogues), documents: scope(s.documents), sequences: scope(s.sequences) }));
    },
    /**
     * Move (or with copy, copy) an event of the current map to another map. Places stay on the same cells of the floor
     * with the same number; objects and cutscenes the other map does not have are left empty, and `lost` says which.
     */
    moveEvent(eventId: string, levelId: string, copy = false): { id: string; lost: string[] } {
      const p = needProject();
      const from = needLevel();
      const ev = from.story.events.find((e) => e.id === eventId);
      if (!ev)
        bad(
          `story.moveEvent: "${eventId}" is not an event of this map.${didYouMean(
            String(eventId),
            from.story.events.map((e) => e.id),
          )}`,
        );
      const to = p.levels.find((l) => l.id === levelId);
      if (!to || to.id === from.id)
        bad(
          `story.moveEvent: "${levelId}" is not another map of this project.${didYouMean(
            String(levelId),
            p.levels.filter((l) => l.id !== from.id).map((l) => l.id),
          )}`,
        );
      const { event, lost } = eventForMap(ev!, from, to!, copy);
      store.edit(copy ? 'Copy event to map' : 'Move event to map', (q) => ({
        ...q,
        levels: q.levels.map((l) =>
          l.id === to!.id
            ? { ...l, story: { ...l.story, events: [...l.story.events, event] } }
            : l.id === from.id && !copy
              ? { ...l, story: { ...l.story, events: l.story.events.filter((e) => e.id !== eventId) } }
              : l,
        ),
      }));
      return { id: event.id, lost };
    },
    /**
     * What a dialogue choice does when it is picked (its actions, replaced): event actions, e.g.
     * [{ do: 'goto', episode: docks }] to leave for another episode, or [] for none.
     */
    setChoiceActions(dialogueId: string, choiceId: string, actions: ActionInput[]): void {
      const d = needDialogue(dialogueId);
      const line = d.lines.find((l) => l.choices.some((c) => c.id === choiceId));
      if (!line)
        bad(
          `story.setChoiceActions: "${choiceId}" is not a choice of "${d.name}".${didYouMean(
            String(choiceId),
            d.lines.flatMap((l) => l.choices.map((c) => c.id)),
          )} Use the id sfm.addChoice returned.`,
        );
      const list = checkActions<EventAction>(actions, 'story.setChoiceActions: actions', ACTION_KINDS);
      const kept = keptLine('story.setChoiceActions', d, { ...line, choices: line.choices.map((c) => (c.id === choiceId ? { ...c, actions: list } : c)) });
      editDialogue(d.id, 'Change what a choice does', (x) => ({ ...x, lines: x.lines.map((l) => (l.id === line.id ? kept : l)) }));
    },
  },
  /** The game's own screens (title, story, episode cards) while playing from the title screen. */
  shell: {
    screen(): string | null {
      return getShell()?.screen() ?? null;
    },
    skipStory(): boolean {
      const shell = getShell();
      if (!shell) return fail('not_here', 'No game with its title screens is running.', 'Start one with await sfm.play.startGame().');
      if (shell.skipStory()) return true;
      return fail(
        'nothing_to_skip',
        'No story screen, document or artifact view is showing, so there is nothing to skip.',
        'Call it while one shows: sfm.shell.screen() says what is on screen.',
      );
    },
    position() {
      return getShell()?.position() ?? null;
    },
    journal(): string[] {
      return getShell()?.journal() ?? [];
    },
  },
  /** The 3D view: Map, Map + 3D or 3D, its camera and its picture (an editor preference: never saved in the project). */
  view: {
    mode(): ViewMode {
      return store.getState().viewMode;
    },
    setMode(mode: ViewMode): void {
      store.setViewMode(mode);
    },
    camera(): { x: number; y: number; z: number; yaw: number; pitch: number } | null {
      const level = store.level;
      return level ? cameraForApi(cameraOf(level)) : null;
    },
    setCamera(cam: { x?: number; y?: number; z?: number; yaw?: number; pitch?: number }): { x: number; y: number; z: number; yaw: number; pitch: number } {
      const level = needLevel();
      const now = cameraOf(level);
      const rad = (deg: number | undefined, had: number) => (deg === undefined ? had : (deg * Math.PI) / 180);
      const next = clampCamera(
        { x: cam.x ?? now.x, y: cam.y ?? now.y, z: cam.z ?? now.z, yaw: rad(cam.yaw, now.yaw), pitch: rad(cam.pitch, now.pitch) },
        level,
      );
      view3d.setCamera(level.id, next);
      return cameraForApi(next);
    },
    reset(): { x: number; y: number; z: number; yaw: number; pitch: number } {
      return cameraForApi(resetCamera(needLevel()));
    },
    screenPoint(x: number, y: number, z?: number): { x: number; y: number } | null {
      const level = needLevel();
      const canvas = view3d.canvas;
      if (!canvas || !view3d.live) return null;
      const r = canvas.getBoundingClientRect();
      const p = projectPoint(cameraOf(level), [x, (z ?? groundAt(level, x, y)) * UNIT, y], r.width, r.height);
      if (!p || p.x < 0 || p.y < 0 || p.x > r.width || p.y > r.height) return null;
      return { x: Math.round((r.left + p.x) * 10) / 10, y: Math.round((r.top + p.y) * 10) / 10 };
    },
    sample(): { brightness: number; coverage: number; center: [number, number, number]; builds: number; frames: number; buildMs: number } | null {
      const live = view3d.live;
      return live ? { ...live.sample(), builds: live.builds, frames: live.frames, buildMs: live.buildMs } : null;
    },
  },
  /** The playtest: start it, drive it and read it. */
  play: {
    /**
     * Start playing the current map, as the Play button does (at its exit the game goes on through the campaign or
     * episode the map is in, else every map in order), but straight into the map: no episode title card or intro
     * first. Resolves once the game is running (false if it cannot start).
     */
    async start(timeoutMs = 10_000): Promise<boolean> {
      needLevel();
      if (!store.getState().play && !startPlaying(undefined, false, false)) return false;
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        const g = getActiveGame();
        if (g && g.frames > 0) return true;
        await new Promise((r) => setTimeout(r, 30));
      }
      return fail('timeout', `The game did not start within ${timeoutMs} ms.`, 'Try again with a longer timeout, e.g. sfm.play.start(20000).');
    },
    /** Play the whole game ('maps', 'episode:<id>', 'campaign:<id>') from its title screen. Resolves when the title screen shows. */
    async startGame(target = 'maps', timeoutMs = 10_000): Promise<boolean> {
      const project = needProject();
      const t = parseTarget(target);
      const ids =
        t.kind === 'map' ? project.levels.map((l) => l.id) : t.kind === 'episode' ? project.episodes.map((e) => e.id) : project.campaigns.map((c) => c.id);
      if (t.kind === 'maps' ? target !== 'maps' : !ids.includes(t.id))
        bad(
          `play.startGame: ${shown(target)} is not something to play.${t.kind === 'maps' ? '' : didYouMean(t.id, ids)} Use 'maps', 'map:<id>', 'episode:<id>' or 'campaign:<id>'.`,
        );
      if (store.getState().play) return fail('already_playing', 'A game is already running.', 'Stop it first with sfm.play.stop().');
      if (!startPlaying(t, true)) return false;
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        if (getShell()?.screen() === 'title') return true;
        await new Promise((r) => setTimeout(r, 30));
      }
      return fail('timeout', `The title screen did not show within ${timeoutMs} ms.`, 'Try again with a longer timeout.');
    },
    /** Play the game as players get it, from its title screen (the toolbar's Play from Title Screen). Resolves when the title screen shows. */
    async fromTitle(timeoutMs = 10_000): Promise<boolean> {
      needProject();
      if (store.getState().play) return fail('already_playing', 'A game is already running.', 'Stop it first with sfm.play.stop().');
      if (!(await playFromTitle())) return fail('cannot_play', 'The game cannot start now.', 'sfm.problems() lists what to fix.');
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        if (getShell()?.screen() === 'title') return true;
        await new Promise((r) => setTimeout(r, 30));
      }
      return fail('timeout', `The title screen did not show within ${timeoutMs} ms.`, 'Try again with a longer timeout.');
    },
    /**
     * Test Multiplayer (the toolbar's button): the multiplayer setup with a map (the current one when left out), a mode
     * (one the map is for when left out) and bots (3 when left out), ready to start (click Start, or press its button).
     */
    async testMultiplayer(opts: { mapId?: string; mode?: MatchMode; bots?: number } = {}, timeoutMs = 10_000): Promise<boolean> {
      if (!isObject(opts)) bad(`play.testMultiplayer: give an object like { mode: 'horde', bots: 3 }, not ${shown(opts)}.`);
      onlyKeys(opts, ['mapId', 'mode', 'bots'], 'play.testMultiplayer');
      const level = typedMap(opts.mapId, 'play.testMultiplayer');
      if (opts.mode !== undefined && !MATCH_MODES.includes(opts.mode))
        bad(`play.testMultiplayer: mode ${shown(opts.mode)} is not a mode.${didYouMean(String(opts.mode), [...MATCH_MODES])} Modes: ${MATCH_MODES.join(', ')}.`);
      if (opts.bots !== undefined && (typeof opts.bots !== 'number' || !Number.isInteger(opts.bots) || opts.bots < 0))
        bad(`play.testMultiplayer: bots must be a whole number from 0, not ${shown(opts.bots)}.`);
      if (store.getState().play) return fail('already_playing', 'A game is already running.', 'Stop it first with sfm.play.stop().');
      const why = testProblem(needProject(), level.id, opts.mode ?? testModeFor(level, needProject()));
      if (why) return fail('not_here', why, `sfm.setMapTypes('${level.id}', { ... }) marks what the map is for.`);
      if (!(await testMultiplayer({ levelId: level.id, mode: opts.mode, bots: opts.bots }))) return fail('cannot_play', 'The game cannot start now.', 'sfm.problems() lists what to fix.');
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        if (getShell()?.screen() === 'multiplayer') return true;
        await new Promise((r) => setTimeout(r, 30));
      }
      return fail('timeout', `The multiplayer setup did not show within ${timeoutMs} ms.`, 'Try again with a longer timeout.');
    },
    /**
     * Split-screen on a map (the current one when left out): its setup screen, where controllers join (A) and Start
     * starts. Co-op by default; a versus mode needs a map made for it. Resolves when the setup shows.
     */
    async splitScreen(opts: { mapId?: string; mode?: MatchMode } = {}, timeoutMs = 10_000): Promise<boolean> {
      if (!isObject(opts)) bad(`play.splitScreen: give an object like { mode: 'coop' }, not ${shown(opts)}.`);
      onlyKeys(opts, ['mapId', 'mode'], 'play.splitScreen');
      const level = typedMap(opts.mapId, 'play.splitScreen');
      if (opts.mode !== undefined && !MATCH_MODES.includes(opts.mode))
        bad(`play.splitScreen: mode ${shown(opts.mode)} is not a mode.${didYouMean(String(opts.mode), [...MATCH_MODES])} Modes: ${MATCH_MODES.join(', ')}.`);
      if (store.getState().play) return fail('already_playing', 'A game is already running.', 'Stop it first with sfm.play.stop().');
      const why = opts.mode && opts.mode !== 'coop' ? testProblem(needProject(), level.id, opts.mode) : null;
      if (why) return fail('not_here', why, `sfm.setMapTypes('${level.id}', { ... }) marks what the map is for.`);
      if (!(await testSplitScreen({ levelId: level.id, mode: opts.mode }))) return fail('cannot_play', 'The game cannot start now.', 'sfm.problems() lists what to fix.');
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        if (getShell()?.screen() === 'split') return true;
        await new Promise((r) => setTimeout(r, 30));
      }
      return fail('timeout', `The split-screen setup did not show within ${timeoutMs} ms.`, 'Try again with a longer timeout.');
    },
    /** Split-screen: each player's game (player 1 first), or [] when no split screen is being played. */
    split() {
      return [...getSplitGames()].sort((a, b) => a[0] - b[0]).map(([p, g]) => ({ ...g.state(), player: p + 1, match: g.matchInfo() }));
    },
    stop(): void {
      // QGN-4: the game and its screens go now, not at the next frame: a start straight after (play.start, startGame,
      // fromTitle, testMultiplayer) saw the old game or kept its screens (the title screen never showed).
      flushSync(() => store.stopPlay());
    },
    playCutscene(id: string): boolean {
      const g = needGame();
      if (g.playCutscene(id)) return true;
      const ids = (g.level.story?.cutscenes ?? []).map((c) => c.id);
      if (g.match && g.match.mode !== 'coop') return fail('not_here', 'Cutscenes do not play in this multiplayer mode.', 'Play the map alone or in co-op.');
      return fail(
        'no_such_cutscene',
        `The running map has no cutscene "${id}".${didYouMean(id, ids)}`,
        ids.length ? `Its cutscenes: ${ids.join(', ')}.` : 'Add one with sfm.story.addCutscene, then start the game again.',
      );
    },
    skipCutscene(): void {
      needGame().skipCutscene();
    },
    state(): GameState | null {
      return getActiveGame()?.state() ?? null;
    },
    /** The enemy controller aim assist would help with now (its id; q: 0 on its middle, 1 at the edge), or null. */
    aimAssist(): { id: string | null; q: number } | null {
      return getActiveGame()?.assistTarget() ?? null;
    },
    /**
     * How a sound at (x, y) would reach the player now (environmental audio): its level, how muffled (occlusion 0 … 1,
     * low-pass Hz) and the way it came (direct, an opening, a door, a wall, a floor). z: its height in steps.
     */
    hear(x: number, y: number, z?: number) {
      num(x, 'play.hear: x');
      num(y, 'play.hear: y');
      if (z !== undefined) num(z, 'play.hear: z');
      return needGame().hearAt(x, y, z);
    },
    /** The place the player is in as the environmental audio hears it: kind, reverb time, reflections, echoes, the last sounds. */
    acoustics() {
      return getActiveGame()?.acoustics() ?? null;
    },
    /** The player's own environmental audio choices while playing (as Options → Sound sets them). */
    setAudioPrefs(prefs: Partial<EnvPrefs>): boolean {
      if (!isObject(prefs)) bad(`play.setAudioPrefs needs an object like { reverb: 0.5 }, not ${shown(prefs)}.`);
      onlyKeys(prefs as Record<string, unknown>, ['reverb', 'spatial', 'quality', 'ambience'], 'play.setAudioPrefs');
      if (prefs.reverb !== undefined) num(prefs.reverb, 'play.setAudioPrefs: reverb', [0, 1.5]);
      if (prefs.ambience !== undefined) num(prefs.ambience, 'play.setAudioPrefs: ambience', [0, 1.5]);
      if (prefs.spatial !== undefined && typeof prefs.spatial !== 'boolean') bad(`play.setAudioPrefs: spatial must be true or false.`);
      if (prefs.quality !== undefined) oneOfOr(prefs.quality, ['auto', ...AUDIO_QUALITIES.map((q) => q.id)], 'play.setAudioPrefs: quality');
      needGame().setAudioPrefs(prefs);
      return true;
    },
    /** The dialogue line on screen (null: none), with its speaker and choices. */
    dialogue() {
      return getActiveGame()?.talk.view() ?? null;
    },
    /** Start a dialogue now. */
    talk(dialogueId: string): boolean {
      const g = needGame();
      if (g.startDialogue(dialogueId)) return true;
      if (g.match && g.match.mode !== 'coop') return fail('not_here', 'Dialogues do not play in this multiplayer mode.', 'Play the map alone or in co-op.');
      const ids = (store.getState().play?.bundle.project ?? needProject()).story.dialogues.map((d) => d.id);
      if (ids.includes(dialogueId)) return fail('not_here', 'In an online co-op game only the host starts dialogues.', 'Call it on the host.');
      return fail(
        'no_such_dialogue',
        `The running game has no dialogue "${dialogueId}".${didYouMean(dialogueId, ids)}`,
        ids.length ? `Its dialogues: ${ids.join(', ')}.` : 'Add one with sfm.addDialogue, then start the game again.',
      );
    },
    /** Go on to the next line (as Space does). */
    dialogueNext(): void {
      needGame().talk.next();
    },
    /** Pick choice i (from 0) of the line on screen. */
    choose(i: number): boolean {
      const g = needGame();
      if (g.talk.choose(i)) return true;
      const v = g.talk.view();
      if (!v) return fail('no_dialogue', 'No dialogue line is on screen.', 'Start one with sfm.play.talk(id) first.');
      if (!v.choices.length) return fail('no_choices', 'The line on screen has no choices.', 'Go on with sfm.play.dialogueNext().');
      return fail('no_such_choice', `The line on screen has no choice ${i}: it has ${v.choices.length}, from 0.`, `Its choices: ${v.choices.join(' / ')}.`);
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
      if (!g.match) return fail('not_multiplayer', 'Only a multiplayer game brings the player back.', 'Alone, sfm.play.restart() starts the map again.');
      if (!g.dead) return fail('not_dead', 'The player is alive.', 'There is nothing to come back from.');
      const wait = g.respawnWait() - g.deadTime;
      if (wait > 0)
        return fail('too_soon', `The player can come back in ${Math.ceil(wait)} s.`, 'Let time pass with sfm.play.simulate({}, seconds), then try again.');
      g.respawnLocal();
      return true;
    },
    // --- NET builder (spec §7): the online game of the open Multiplayer menu.
    /** Everyone in the online game (or the bots game) of the open Multiplayer menu: name, host, team, ping, status. */
    players() {
      return onlineControl()?.players() ?? [];
    },
    /** Host: make a fresh invite code (the same as Invite a player in the lobby or the in-game menu). */
    async invite(): Promise<string | null> {
      const c = onlineControl();
      if (c?.role !== 'host') return failNull('not_host', 'Only the host of an online game makes invite codes.', 'Open the Multiplayer menu and choose Host a game first.');
      const code = await c.invite();
      return code || failNull('no_invite', onlineControl()?.error() || 'The invite code could not be made.', 'Try again.');
    },
    /** Host: paste the reply code to the newest invite. Resolves true once the player is connected (they then join). */
    async acceptReply(reply: string): Promise<boolean> {
      const c = onlineControl();
      if (c?.role !== 'host') return fail('not_host', 'Only the host of an online game pastes reply codes.', 'Open the Multiplayer menu and choose Host a game first.');
      if (await c.connect(reply)) return true;
      return fail('not_connected', onlineControl()?.error() || 'The reply code did not connect.', 'Make a new invite code (sfm.play.invite()) and ask the player for a new reply.');
    },
    /** Host: kick a player (or take a bot out) by their slot (see sfm.play.players()). */
    kick(slot: number): boolean {
      const c = onlineControl();
      if (c?.role !== 'host') return fail('not_host', 'Only the host of an online game can kick players.', '');
      if (slot === 0) return fail('bad_slot', 'The host cannot kick themselves.', 'Close the game instead.');
      return c.kick(slot) || fail('no_such_player', `Nobody is in slot ${slot}.`, 'sfm.play.players() lists the slots.');
    },
    /** Join a game: paste the host's invite code. Resolves with the reply code to send back to the host. */
    async join(invite: string): Promise<string | null> {
      const c = onlineControl();
      if (!c || c.role) return failNull('not_here', 'Join from the Multiplayer menu, not while in an online game.', 'sfm.play.startGame() then open Multiplayer.');
      const reply = await c.join(invite);
      return reply || failNull('bad_invite', onlineControl()?.error() || 'That invite code could not be used.', 'Ask the host for a new invite code.');
    },
    // --- end NET builder
    /** Hold the given controls for `seconds` of game time (runs instantly), then draw a frame. */
    simulate(controls: Partial<Controls> & Actions, seconds: number): GameState {
      const g = needGame();
      g.simulate(controls, gameSeconds(seconds, 'play.simulate'));
      return g.state();
    },
    /** Turn to face a compass angle in degrees (0 east, 90 south, 180 west, 270 north); pitch in radians, kept within ±1.15 as the mouse is. */
    face(angle: number, pitch = 0): GameState {
      const g = needGame();
      g.player.yaw = (angle * Math.PI) / 180;
      g.player.pitch = Number.isFinite(pitch) ? Math.max(-1.15, Math.min(1.15, pitch)) : 0;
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
    /** Change the weather in the running game (not the map setting: see setWeather). */
    setWeather(kind: WeatherKind, strength = 50): GameState {
      oneOfOr(kind, WEATHER_KINDS, 'play.setWeather: kind');
      const g = needGame();
      g.setWeather(kind, strength);
      return g.state();
    },
    /** Make an effect at a map position in the running game: any effect kind ('sparks', 'smoke', 'blast', 'blood'…) or 'explosion'. */
    effect(kind: string, x: number, y: number, height?: number): boolean {
      const g = needGame();
      if (!g.spawnEffect(kind, x, y, height))
        bad(`play.effect: "${kind}" is not an effect. Try 'sparks', 'dust', 'smoke', 'blast', 'explosion', 'heal' or 'ghost'.`);
      return true;
    },
    /** The fear screen effect (a dark pulsing edge, the picture wavering) for some seconds; strength 0 … 1. */
    fear(seconds = 3, strength = 1): GameState {
      const g = needGame();
      g.fear(seconds, strength);
      return g.state();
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
     * Tests: pretend the graphics card holds at most `layers` pictures in one texture array (every
     * card holds 256; most 2048), from the next play start. null: as the card says.
     */
    limitGpu(limits: { layers: number | null }): void {
      gpuLimits.layers = limits.layers === null ? null : Math.max(2, Math.floor(Number(limits.layers) || 256));
    },
    /** How the running game's pictures sit on the graphics card: layers in each texture array, the bigger pictures, any left out. */
    gpu() {
      const r = needGame().renderer;
      return { ...structuredClone(r.textureStats), lost: r.lost, failed: r.failed };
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
      g.simulate({ ...controls, fire: true }, gameSeconds(seconds, 'play.fire'));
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
      g.simulate({ ...controls, fire: true }, gameSeconds(seconds, 'play.drawAndRelease'));
      g.simulate({ ...controls, fire: false }, 1 / 60);
      return g.state();
    },
    /** Give a weapon: one of the game's own (pistol…) or from the weapon library (an id from sfm.weapons()). */
    give(weapon: WeaponId): GameState {
      if (typeof weapon === 'string') weapon = weaponId(weapon) as WeaponId;
      if (!isWeapon(weapon)) {
        const left = typeof weapon === 'string' ? LEFT_OUT_WEAPONS.get(weapon) : undefined;
        if (left) bad(`"${weapon}" (${left.name}) is left out of the weapon library: ${left.message}.`);
        bad(
          `"${weapon}" is not a weapon.${didYouMean(weapon, [...WEAPON_IDS, ...PACK_WEAPON_LIST.map((p) => p.id)])} Weapons: ${WEAPON_IDS.join(', ')}, or an id from sfm.weapons().`,
        );
      }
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
    // NET builder: hurt a bot (or this player) in a multiplayer game, e.g. to try down, not out.
    /** Hurt the bot (or this computer's player) in `slot` of a multiplayer game this computer runs (bots, or the host). */
    hurtFighter(slot: number, amount: number, by?: number): boolean {
      const g = needGame();
      if (!g.match) return fail('not_multiplayer', 'Only a multiplayer game has bots and other players.', 'Start one from the Multiplayer menu.');
      const f = g.fighter(slot);
      if (!f || f.left) return fail('no_such_player', `Nobody is in slot ${slot}.`, 'sfm.play.match().fighters lists the slots.');
      if (f.kind === 'remote') return fail('not_here', 'A player at another computer is hurt only by the game itself.', 'Hurt bots, or this player.');
      if (f.dead) return fail('not_here', `${f.name} is already down.`, '');
      // NET: `by`: the slot of the fighter who did it (a kill scores for them).
      const who = by === undefined ? null : g.fighter(by);
      if (by !== undefined && (!who || who.left)) return fail('no_such_player', `Nobody is in slot ${by}.`, 'sfm.play.match().fighters lists the slots.');
      g.hurtFighter(f, amount, who, who ? 'was shot by' : 'was hurt');
      g.simulate({}, 0);
      return true;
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
      g.simulate({ use: true }, gameSeconds(seconds, 'play.use'));
      return g.state();
    },
    /** Quick save (like F5 in the game). False when it cannot save now (dead, finished, in a cutscene). */
    quickSave(): boolean {
      const g = needGame();
      const snap = g.snapshot();
      if (!snap)
        return fail(
          'cannot_save',
          `The game cannot be saved now: ${g.state().health <= 0 ? 'the player is dead' : 'the map is finished, or a cutscene or conversation is on'}.`,
          'Quick save while the player is alive and walking about, outside cutscenes and conversations.',
        );
      quickSaved = snap;
      return true;
    },
    /** Go back to the last quick save (like F9). Returns the state, or null without one. */
    quickLoad(): GameState | null {
      const g = needGame();
      if (!quickSaved) return failNull('no_quick_save', 'There is no quick save to go back to yet.', 'Make one first with sfm.play.quickSave().');
      if (!g.restore(quickSaved))
        return failNull('not_here', 'The quick save was made on another map.', 'Quick load on the map it was made on, or quick save again here.');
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
  // GENERATOR: the built-in map generator (src/api/generatorApi.ts).
  generator: generatorApi,
  // RECOV: Version History (src/api/backupsApi.ts).
  backups: backupsApi,
  ...generatorCalls,
  // CMP: game packs (src/api/packApi.ts).
  ...packCalls,
  // PROG: can a map or campaign be finished, and the fixer (src/api/playableApi.ts).
  ...playableCalls,
  // CKGEN: place, check, renumber and fix checkpoints (src/api/checkpointApi.ts).
  ...checkpointCalls,
  // SPWN-ED: check and fix spawn points (src/api/spawnApi.ts).
  ...spawnCalls,
  // EXPM: several formats in one export session (src/api/exportApi.ts).
  ...exportCalls,
};

type DeepPartial<T> = { [K in keyof T]?: NonNullable<T[K]> extends object ? DeepPartial<NonNullable<T[K]>> : T[K] };

/** Search words for creatures() and props(). */
function libraryWords(search: unknown): string[] {
  if (search === undefined) return [];
  if (typeof search !== 'string') bad(`filter.search must be a string, not ${shown(search)}.`);
  // A few words find what is wanted; a page of them only takes time.
  if (search.length > 200) bad(`filter.search is ${search.length} letters long; give a few words (up to 200 letters), like 'cracked concrete'.`);
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (new Set(words).size > 20) bad(`filter.search has ${new Set(words).size} different words; give up to 20.`);
  return words;
}

function merge<T>(base: T, patch: unknown): T {
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) return (patch === undefined ? base : patch) as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch)) out[k] = merge(out[k], v);
  return out as T;
}

/** A map of the project by id (the current map when left out), for the map type calls. */
function typedMap(mapId: string | undefined, what: string): Level {
  const p = needProject();
  if (mapId === undefined) return needLevel();
  const level = p.levels.find((l) => l.id === mapId);
  if (!level)
    bad(
      `${what}: there is no map ${shown(mapId)} in this project.${didYouMean(
        String(mapId),
        p.levels.map((l) => l.id),
      )} Maps: ${p.levels.map((l) => `"${l.id}" (${l.name})`).join(', ')}.`,
    );
  return level!;
}

function episodeOf(id: string, what: string): Episode {
  const p = needProject();
  const ep = p.episodes.find((e) => e.id === id);
  if (!ep) bad(`${what}: ${shown(id)} is not an episode.${didYouMean(String(id), p.episodes.map((e) => e.id))} sfm.story.episodes() lists them.`);
  return ep!;
}

function needProject(): Project {
  const p = store.getState().project;
  if (!p) throw new Error('No project is open. Open or create one first: await sfm.newProject(name, "empty").');
  return p;
}

// ---------------------------------------------------------------- releases (import from another project, export presets)

type ImportPickArg = { maps?: string[]; campaigns?: string[]; episodes?: string[]; sequences?: string[]; documents?: string[] };
type ExportSelectionArg = { campaigns?: string[]; episodes?: string[]; maps?: string[]; horde?: boolean; arena?: boolean };

/** A project saved here (by id), or a file given as base64; null (lastError says why) when it cannot be read. */
async function importSourceOf(from: string): Promise<ImportSource | null> {
  const here = store.getState().project;
  if (from === here?.id) return failNull('failed', 'That is the project open now.', 'Give another project id from sfm.listProjects(), or a backup file as base64.');
  if (store.getState().projects.some((x) => x.id === from)) {
    const src = await store.importSourceFromProject(from);
    return src ?? failNull('import_failed', 'That project could not be read.', 'It may have been deleted in another tab: sfm.listProjects() lists the projects.');
  }
  let bin: string;
  try {
    bin = atob(from.replace(/\s+/g, ''));
  } catch {
    return bad(`"${from.slice(0, 40)}" is not a project id from sfm.listProjects() or a file as base64 (in Node: fs.readFileSync(file).toString("base64")).`);
  }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  try {
    return await readImportSource(bytes);
  } catch (e) {
    return failNull(
      'import_failed',
      `The file could not be read: ${e instanceof Error ? e.message : String(e)}`,
      'Give a .sfm backup file (or an exported game .html), base64-encoded, or a project id from sfm.listProjects().',
    );
  }
}

/** The ids to import, checked against the other project (left out: everything). */
function importPickOf(src: ImportSource, pick: ImportPickArg, call: string): ImportPick | undefined {
  onlyKeys(pick, ['maps', 'campaigns', 'episodes', 'sequences', 'documents'], call);
  const s = src.project;
  const check = (list: unknown, have: { id: string; name: string }[], what: string): string[] => {
    if (list === undefined) return [];
    if (!Array.isArray(list) || list.some((x) => typeof x !== 'string')) bad(`${call}: ${what}s must be a list of ids.`);
    for (const id of list as string[])
      if (!have.some((x) => x.id === id))
        bad(`${call}: "${s.name}" has no ${what} "${id}". Its ${what}s: ${have.map((x) => `${x.id} (${x.name})`).join(', ') || 'none'}.`);
    return list as string[];
  };
  const out: ImportPick = {
    levels: check(pick.maps, s.levels, 'map'),
    campaigns: check(pick.campaigns, s.campaigns, 'campaign'),
    episodes: check(pick.episodes, s.episodes, 'episode'),
    sequences: check(pick.sequences, s.story.sequences, 'story sequence'),
    documents: check(pick.documents, s.story.documents, 'document'),
  };
  return Object.values(out).some((l) => l && l.length) ? out : undefined;
}

/** What to include, checked against the project: ids that are not in it are refused. */
function selectionOf(p: Project, raw: ExportSelectionArg, call: string): ExportSelection {
  onlyKeys(raw, ['campaigns', 'episodes', 'maps', 'horde', 'arena'], call);
  const check = (list: unknown, have: { id: string; name: string }[], what: string): string[] => {
    if (list === undefined) return [];
    if (!Array.isArray(list) || list.some((x) => typeof x !== 'string')) bad(`${call}: ${what}s must be a list of ids.`);
    for (const id of list as string[])
      if (!have.some((x) => x.id === id)) bad(`${call}: there is no ${what} "${id}". The ${what}s: ${have.map((x) => `${x.id} (${x.name})`).join(', ') || 'none'}.`);
    return [...new Set(list as string[])];
  };
  return {
    campaigns: check(raw.campaigns, p.campaigns, 'campaign'),
    episodes: check(raw.episodes, p.episodes, 'episode'),
    maps: check(raw.maps, p.levels, 'map'),
    horde: raw.horde === true,
    arena: raw.arena === true,
  };
}

const presetHint = (p: Project) => {
  const names = presetsOf(p).map((x) => `"${x.name}"`);
  return names.length ? `The presets: ${names.join(', ')} (sfm.exportPreset.list()).` : 'There are no presets yet: sfm.exportPreset.save(name, { … }).';
};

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

/** Run an editor command that works on the selected cells on `cells` instead; the owner's selection is left as it was. */
function onCells<T>(cells: CellPos[], fn: () => T): T {
  const keep = store.getState().selection;
  api.select(cells);
  try {
    return fn();
  } finally {
    store.setSelection(keep);
  }
}

/**
 * A checked change to a map's atmosphere (setEnvironment, buildLevel's plan.environment), with what
 * goes with it as in the editor: a sky brings its fog colour, 'none' takes the weather away and a
 * storm brings the rain unless told otherwise.
 */
function environmentPatch(patch: unknown, call: string): Partial<Environment> {
  if (!isObject(patch)) bad(`${call} must be an object like { sky: 'night', fogDensity: 30 }, not ${shown(patch)}.`);
  onlyKeys(patch, ENV_KEYS, call);
  const p = patch as Partial<Environment>;
  if (p.sky !== undefined) oneOfOr(p.sky, Object.keys(SKIES), `${call}: sky`);
  for (const k of ['fogColor', 'lightTint'] as const) {
    const v: unknown = p[k];
    if (v !== undefined && (typeof v !== 'string' || !HEX.test(v))) bad(`${call}: ${k} must be a colour like "#405060", not ${shown(v)}.`);
  }
  for (const k of ['fogDensity', 'ambientLight', 'weatherStrength'] as const) if (p[k] !== undefined) num(p[k], `${call}: ${k}`, [0, 100]);
  if (p.rain !== undefined && typeof p.rain !== 'boolean') bad(`${call}: rain must be true or false, not ${shown(p.rain)}.`);
  if (p.weather !== undefined) oneOfOr(p.weather, WEATHER_KINDS, `${call}: weather`);
  if (p.skyPicture != null) {
    const pics = needProject().assets.filter((a) => a.kind === 'sky' || ((a.kind === 'texture' || a.kind === 'sprite') && !a.sheet));
    if (!pics.some((a) => a.id === p.skyPicture))
      bad(`${call}: skyPicture ${shown(p.skyPicture)} is not one of the project's pictures.${didYouMean(String(p.skyPicture), pics.map((a) => a.id))} null shows the drawn sky again.`);
  }
  if (p.music != null) {
    const sounds = needProject().assets.filter((a) => a.kind === 'sound' || a.kind === 'music');
    if (!sounds.some((a) => a.id === p.music))
      bad(
        `${call}: music ${shown(p.music)} is not one of the project's sounds or tunes.${didYouMean(
          String(p.music),
          sounds.map((a) => a.id),
        )} sfm.sounds() lists them; for a built-in tune use sfm.setMapMusic('hospital-ward'), which adds it first.`,
      );
  }
  if (p.acoustics != null) checkAcoustics(p.acoustics, `${call}: acoustics`);
  let full: Partial<Environment> = p.sky !== undefined && p.fogColor === undefined ? { ...p, fogColor: SKIES[p.sky].fog } : { ...p };
  if ((full.skyPicture as unknown) === null) full = { ...full, skyPicture: undefined };
  // A map's acoustics (environmental audio): replaced as a whole; null or all automatic takes them away.
  if (full.acoustics !== undefined) full = { ...full, acoustics: full.acoustics === null ? undefined : normalizeMapAcoustics(full.acoustics) };
  if (full.weather === 'none') full = { ...full, weather: undefined };
  else if (full.weather === 'storm' && full.rain === undefined) full = { ...full, rain: true };
  return full;
}

/** A map's acoustics (setEnvironment({ acoustics })): known keys, rooms, materials and ranges, or throw. */
function checkAcoustics(v: unknown, what: string): void {
  if (!isObject(v)) bad(`${what} must be an object like { room: 'warehouse', decay: 150 }, or null, not ${shown(v)}.`);
  const a = v as Record<string, unknown>;
  onlyKeys(a, ['room', 'size', 'decay', 'reflections', 'absorption', 'materials'], what);
  if (a.room !== undefined)
    oneOfOr(
      a.room,
      ACOUSTIC_ROOMS.map((r) => r.id),
      `${what}.room`,
    );
  for (const k of ['size', 'decay', 'reflections', 'absorption'] as const) if (a[k] !== undefined) num(a[k], `${what}.${k}`, AUDIO_LIMITS.map[k]);
  if (a.materials !== undefined) {
    if (!isObject(a.materials))
      bad(`${what}.materials must be an object of texture id → material, like { wall_concrete: 'metal' }, not ${shown(a.materials)}.`);
    for (const [t, m] of Object.entries(a.materials as Record<string, unknown>))
      oneOfOr(
        m,
        ACOUSTIC_MATERIALS.map((x) => x.id),
        `${what}.materials.${t}`,
      );
  }
}

/** A sound tweak (setSoundTweak, a weapon's sound): known keys within range, or throw. */
function checkTweak(v: unknown, what: string): SoundTweak {
  if (!isObject(v)) bad(`${what} must be an object like { volume: 80, reverb: 50 }, or null, not ${shown(v)}.`);
  const t = v as Record<string, unknown>;
  const L = AUDIO_LIMITS.tweak;
  onlyKeys(t, [...Object.keys(L), 'spatial', 'environment'], what);
  for (const k of Object.keys(L) as (keyof typeof L)[]) if (t[k] !== undefined) num(t[k], `${what}.${k}`, L[k]);
  for (const k of ['spatial', 'environment'])
    if (t[k] !== undefined && typeof t[k] !== 'boolean') bad(`${what}.${k} must be true or false, not ${shown(t[k])}.`);
  return t as SoundTweak;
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

/** Rooms for the room calls: a cell in a room, a rectangle, a list of them, or 'selection'. */
type RoomSpec = 'selection' | CellPos | { x: number; y: number; w: number; h: number } | (CellPos | { x: number; y: number; w: number; h: number })[];

/** The rooms a RoomSpec names on the floor being edited (each with the doors and windows round it), or false with the reason. */
function roomsOf(spec: unknown, what: string): (RoomCells & { doors: number[] })[] | false {
  const floor = needFloor();
  const withDoors = (r: RoomCells) => {
    const doors = new Set<number>();
    for (const i of r.area)
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const x = (i % floor.width) + dx;
        const y = Math.floor(i / floor.width) + dy;
        const c = cellAt(floor, x, y);
        if (c && (c.door || c.window)) doors.add(cellIndex(floor, x, y));
      }
    return { ...r, doors: [...doors] };
  };
  if (spec === 'selection') {
    const sel = store.getState().selection.cells;
    if (!sel.length) return fail('nothing_selected', 'No cells are selected.', 'Select a room first with sfm.selectRoom(x, y), or name it: { x, y }.');
    const r = selectionCells(floor, sel);
    return r ? [withDoors(r)] : fail('not_open_floor', 'None of the selected cells is open floor or wall.', 'Select the room with sfm.selectRoom(x, y).');
  }
  const list = Array.isArray(spec) ? spec : [spec];
  if (!list.length) return fail('nothing_given', `${what} is an empty list.`, 'Give a cell { x, y } in each room.');
  const out: (RoomCells & { doors: number[] })[] = [];
  const covered = new Set<number>();
  for (const [i, v] of list.entries()) {
    const at = Array.isArray(spec) ? `${what}[${i}]` : what;
    if (!isObject(v)) bad(`${at} must be a cell in the room { x, y }, a rectangle { x, y, w, h } or 'selection', not ${shown(v)}.`);
    const rect = 'w' in v || 'h' in v;
    onlyKeys(v, rect ? ['x', 'y', 'w', 'h'] : ['x', 'y'], at);
    const x = int(v.x, `${at}.x`);
    const y = int(v.y, `${at}.y`);
    if (rect) {
      const w = int(v.w, `${at}.w`);
      const h = int(v.h, `${at}.h`);
      if (w < 1 || h < 1) bad(`${at}.w and ${at}.h must be 1 or more, not ${w} × ${h}.`);
      const r = roomCells(floor, { x, y, w, h });
      if (!r) return fail('not_open_floor', `${at} (${x}, ${y}, ${w} × ${h}) holds no open floor.`, 'Give the rectangle of a room, its walls included.');
      out.push(withDoors(r));
      continue;
    }
    if (!inBounds(floor, x, y)) return offMap(floor, `${at}`, [{ x, y }]);
    // A cell of a room already named (a list of every cell in a room) is that room again.
    if (covered.has(y * floor.width + x)) continue;
    const r = roomCells(floor, { x, y });
    if (!r)
      return fail(
        'not_open_floor',
        `${at} (${x}, ${y}) is ${whatIs(cellAt(floor, x, y))}, not inside a room.`,
        'Name a cell of open floor in the room (not a wall, door or window).',
      );
    for (const i of r.area) covered.add(i);
    out.push(withDoors(r));
  }
  return out;
}

/** A look of one's own for applyRoomStyle: library textures (checked), a light level, a light effect. */
function ownLook(v: unknown, what: string): RoomLook {
  if (!isObject(v)) bad(`${what} must be a room style id (sfm.roomPresets()) or a look like { floor: 'floor_grate', ceiling: 'ceil_metal' }, not ${shown(v)}.`);
  onlyKeys(v, ['wall', 'floor', 'ceiling', 'light', 'lightFx'], what);
  const look: RoomLook = {};
  for (const k of ['wall', 'floor', 'ceiling'] as const) if (v[k] !== undefined) look[k] = tex(v[k], `${what}.${k}`);
  if (look.floor === OPEN) bad(`${what}.floor cannot be 'open': that makes holes. Paint them with sfm.paint(cells, 'floor', 'open').`);
  if (look.wall === OPEN || look.ceiling === OPEN) bad(`${what}: 'open' (a hole) is only for floors; a wall or ceiling needs a texture from sfm.textures().`);
  if (look.wall === SKY || look.floor === SKY) bad(`${what}: 'sky' is only for the ceiling.`);
  if (v.light !== undefined) look.light = Math.round(num(v.light, `${what}.light`, [0, 100]));
  if (v.lightFx !== undefined) {
    if (v.lightFx !== null) oneOfNear(v.lightFx, LIGHT_FX, `${what}.lightFx`);
    look.lightFx = v.lightFx as LightFx | null;
  }
  if (!Object.keys(look).length) bad(`${what} is empty: give floor, ceiling, wall, light or lightFx.`);
  return look;
}

/**
 * A name the owner sees in lists and on library cards: up to 80 letters (60 for a speaker, as the game
 * keeps them when it loads a project), so nothing is cut when the project is opened again.
 */
function nameOf(v: string, what: string, max = 80): string {
  const n = v.trim().length;
  if (n > max) bad(`${what} is ${n} letters long${emojiNote(v)}; a name can have up to ${max}. Give a shorter one.`);
  return v;
}

/** The game counts text in UTF-16 units: an emoji (or another sign outside the basic set) takes two. Said when it matters. */
const emojiNote = (v: string) => (v.length !== [...v].length ? ' (an emoji counts as 2)' : '');

/** A text the game keeps at most `max` letters of: longer is refused, never cut when the project is opened again. */
function textOf(v: unknown, what: string, max: number): string {
  if (typeof v !== 'string') bad(`${what} must be text, not ${shown(v)}.`);
  if (v.length > max) bad(`${what} is ${v.length} letters long${emojiNote(v)}; the game keeps up to ${max}.`);
  return v;
}

/** 'open' (a hole) only goes on floors and 'sky' only on ceilings: anywhere else the game would draw a plain wall. */
function onSurface(t: string, what: string, call: string): string {
  if (t === OPEN && what !== 'floor')
    bad(`${call}: 'open' (a hole) is only for floors, not ${what}s. Give a texture from sfm.textures({ surface: '${what}' }).`);
  if (t === SKY && what !== 'ceiling') bad(`${call}: 'sky' is only for ceilings, not ${what}s. Give a texture from sfm.textures({ surface: '${what}' }).`);
  return t;
}

/** Which parts of a room a room call changes: floor, ceiling, walls (all when left out). */
function roomParts(v: unknown, what: string): ('floor' | 'ceiling' | 'walls')[] {
  if (v === undefined) return ['floor', 'ceiling', 'walls'];
  const parts = ['floor', 'ceiling', 'walls'] as const;
  if (!Array.isArray(v) || !v.length) bad(`${what} must be a list of ${quoteList(parts)}, e.g. ['floor', 'ceiling'], not ${shown(v)}.`);
  v.forEach((p, i) => oneOfNear(p, parts, `${what}[${i}]`));
  return v as ('floor' | 'ceiling' | 'walls')[];
}

/** A string from a list, or throw listing it (and the nearest, for a slip). */
function oneOfNear(value: unknown, allowed: readonly string[], what: string): void {
  if (typeof value !== 'string' || !allowed.includes(value))
    bad(`${what} must be one of ${quoteList(allowed)}, not ${shown(value)}.${typeof value === 'string' ? didYouMean(value, allowed) : ''}`);
}

const TEXTURE_CATEGORIES = ['wall', 'floor', 'ceiling', 'door', 'trim'] as const;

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

type Step = Cutscene['steps'][number];

/** A "go to" action as calls take it: an episode and/or a map (level), and a story sequence in between, each may be left out. */
type GotoInput = { do: 'goto'; episode?: string | null; level?: string | null; transition?: string | null };
/** An event action as calls take it. */
type ActionInput = Exclude<EventAction, { do: 'goto' }> | GotoInput;

/** The fields each event action and cutscene step has besides `do` (EventAction and CutsceneStep in src/project/story.ts). */
const STEP_FIELDS: { [K in Step['do']]: readonly Exclude<keyof Extract<Step, { do: K }>, 'do'>[] } = {
  sequence: ['id'],
  cutscene: ['id'],
  document: ['id'],
  dialogue: ['id'],
  message: ['text'],
  sound: ['sound'],
  music: ['asset'],
  door: ['floor', 'x', 'y', 'open'],
  show: ['thing'],
  hide: ['thing'],
  light: ['level'],
  give: ['item'],
  flag: ['flag', 'on'],
  end: [],
  goto: ['episode', 'level', 'transition'],
  camera: ['floor', 'x', 'y', 'angle', 'pitch', 'seconds'],
  wait: ['seconds'],
  fade: ['out', 'seconds'],
  text: ['text', 'seconds'],
  walk: ['thing', 'x', 'y'],
};

/** Event actions or cutscene steps: each { do: kind, … } with that kind's fields only; a missing floor becomes the floor being edited. */
function checkActions<T extends { do: string }>(list: unknown, what: string, kinds: readonly string[]): T[] {
  if (!Array.isArray(list)) bad(`${what} must be a list like [{ do: 'message', text: 'Hello' }], not ${shown(list)}.`);
  return list.map((a, i) => {
    if (!isObject(a)) bad(`${what}[${i}] must be an object like { do: 'message', text: 'Hello' }, not ${shown(a)}.`);
    if (typeof a.do !== 'string' || !kinds.includes(a.do)) bad(`${what}[${i}].do must be one of ${quoteList(kinds)}, not ${shown(a.do)}.`);
    if (a.do === 'goto' && 'map' in a)
      bad(`${what}[${i}] ({ do: 'goto' }) has no "map". Did you mean "level"? A map is given by its id as level, e.g. { do: 'goto', level: mapId }.`);
    onlyKeys(a, ['do', ...(STEP_FIELDS[a.do as Step['do']] ?? [])], `${what}[${i}] ({ do: '${a.do}' })`);
    if (a.do === 'goto') return gotoAction(a, `${what}[${i}]`) as unknown as T;
    // A step that starts something which is not there would be dropped when the project is loaded again.
    const story = needProject().story;
    const starts: Partial<Record<string, { id: string }[]>> = {
      sequence: story.sequences,
      document: story.documents,
      dialogue: story.dialogues,
      cutscene: needLevel().story.cutscenes,
    };
    const there = starts[a.do]?.map((x) => x.id);
    if (there && !there.includes(a.id as string))
      bad(
        `${what}[${i}].id ${shown(a.id)} is not a ${a.do} of this ${a.do === 'cutscene' ? 'map' : 'project'}.${didYouMean(String(a.id), there)} Make it first and use the id it returns.`,
      );
    if ((STEP_FIELDS[a.do as Step['do']] as readonly string[] | undefined)?.includes('thing') && a.thing !== undefined)
      mapThing(a.thing, `${what}[${i}].thing`);
    const needsFloor = a.do === 'door' || a.do === 'camera';
    return (needsFloor && a.floor === undefined ? { ...a, floor: currentFloorId() } : a) as unknown as T;
  });
}

/**
 * A "go to" action as the game keeps it: an episode (its first map) and/or a map of this project, and a story sequence
 * shown in between (each may be left out, but not both the episode and the map).
 */
function gotoAction(a: Record<string, unknown>, what: string): Extract<EventAction, { do: 'goto' }> {
  const p = needProject();
  const given = (v: unknown) => (v === undefined || v === null ? null : v);
  const [episode, level, transition] = [given(a.episode), given(a.level), given(a.transition)];
  if (episode === null && level === null)
    bad(`${what} ({ do: 'goto' }) needs where to go: episode (an episode id: its first map) or level (a map id), e.g. { do: 'goto', episode: docks }.`);
  /** An id of `list`; a name instead of an id is pointed out. */
  const idOf = (v: unknown, list: readonly { id: string; name: string }[], field: string, kind: string, make: string): string => {
    if (typeof v === 'string' && list.some((x) => x.id === v)) return v;
    const byName = typeof v === 'string' ? list.find((x) => x.name.toLowerCase() === v.trim().toLowerCase()) : undefined;
    const ids = list.map((x) => x.id);
    const hint = byName ? ` That is the name of one: use its id "${byName.id}".` : didYouMean(String(v), ids);
    bad(`${what}.${field} ${shown(v)} is not ${kind} of this project.${hint} ${make}`);
  };
  const epId = episode === null ? null : idOf(episode, p.episodes, 'episode', 'an episode', 'sfm.story.addEpisode makes one and returns its id.');
  const ep = p.episodes.find((e) => e.id === epId) ?? null;
  const map = level === null ? null : idOf(level, p.levels, 'level', 'a map', `Maps: ${p.levels.map((l) => `"${l.id}"`).join(', ')}.`);
  if (ep && map && !ep.levels.includes(map))
    bad(
      `${what}.level "${map}" is not in the episode "${ep.name}" (its maps: ${ep.levels.map((id) => `"${id}"`).join(', ') || 'none'}). Leave level out to start at the episode's first map.`,
    );
  if (ep && !ep.levels.length) bad(`${what}.episode: "${ep.name}" has no maps yet, so there is nothing to go to. Add maps to it first.`);
  const seq =
    transition === null
      ? null
      : idOf(transition, p.story.sequences, 'transition', 'a story sequence', 'sfm.story.addSequence makes one; leave transition out for none.');
  return { do: 'goto', episode: ep?.id ?? null, level: map, transition: seq };
}

/** An object of this map (on any floor), by id: a trigger or step naming one that is not there could never happen. */
function mapThing(v: unknown, what: string): string {
  const ids = needLevel().floors.flatMap((f) => f.things.map((t) => t.id));
  if (typeof v !== 'string' || !ids.includes(v))
    bad(`${what} ${shown(v)} is not an object on this map.${didYouMean(String(v), ids)} sfm.things() lists the objects on the floor being edited.`);
  return v;
}

/** The floor a trigger is on: a floor id of this map, or the floor being edited when left out. */
function triggerFloor(v: unknown, what: string): string {
  if (v === undefined) return currentFloorId();
  const floors = needLevel().floors.map((f) => f.id);
  if (typeof v === 'string' && floors.includes(v)) return v;
  bad(`${what} must be a floor id of this map (${quoteList(floors)}), not ${shown(v)}. Leave it out for the floor being edited.`);
}

/** A cell of a trigger (an area's corner, a door) on the map. */
function triggerCell(v: Record<string, unknown>, what: string): { x: number; y: number } {
  const l = needLevel();
  const x = int(v.x, `${what}.x`);
  const y = int(v.y, `${what}.y`);
  if (x < 0 || y < 0 || x >= l.width || y >= l.height) bad(`${what} (${x}, ${y}) is off the map, which is ${l.width} × ${l.height} cells.`);
  return { x, y };
}

/** A trigger's area { x, y, w, h } (and floor), every number given: a half-given one could never happen. */
function triggerArea(v: unknown, what: string, withFloor: boolean): { floor: string; x: number; y: number; w: number; h: number } {
  if (!isObject(v)) bad(`${what} must be an area like { x: 12, y: 5, w: 2, h: 8 }, not ${shown(v)}.`);
  onlyKeys(v, withFloor ? ['floor', 'x', 'y', 'w', 'h'] : ['x', 'y', 'w', 'h'], what);
  const floor = triggerFloor(v.floor, `${what}.floor`);
  const { x, y } = triggerCell(v, what);
  const w = int(v.w, `${what}.w`);
  const h = int(v.h, `${what}.h`);
  if (w < 1 || h < 1 || w > MAX_MAP_SIZE || h > MAX_MAP_SIZE) bad(`${what}.w and ${what}.h must be from 1 to ${MAX_MAP_SIZE} cells, not ${w} × ${h}.`);
  return { floor, x, y, w, h };
}

/** A trigger's door cell { x, y } (and floor). */
function triggerDoor(v: unknown, what: string, withFloor: boolean): { floor: string; x: number; y: number } {
  if (!isObject(v)) bad(`${what} must be a door cell like { x: 13, y: 6 }, not ${shown(v)}.`);
  onlyKeys(v, withFloor ? ['floor', 'x', 'y'] : ['x', 'y'], what);
  return { floor: triggerFloor(v.floor, `${what}.floor`), ...triggerCell(v, what) };
}

/** Seconds after the map starts, as the game keeps them (0 to an hour). */
const triggerSeconds = (v: unknown, what: string) => num(v, what, [0, 3600]);

/** A flag a trigger waits for. */
function triggerFlag(v: unknown, what: string): string {
  const f = typeof v === 'string' ? flagName(v) : '';
  if (!f) bad(`${what} must be a flag name, e.g. "door_opened", not ${shown(v)}.`);
  return f;
}

/** A full trigger { kind, … }: the kind and the one thing it needs (area, thing, door, seconds or flag), all given; a missing floor is filled in. */
function checkTrigger(t: GameEvent['trigger']): GameEvent['trigger'] {
  const what = 'story.addEvent: trigger';
  oneOfOr(t.kind, TRIGGER_KINDS, `${what}.kind`);
  const need = TRIGGERS.find((x) => x.id === t.kind)?.needs;
  onlyKeys(t as unknown as Record<string, unknown>, need ? ['kind', need] : ['kind'], `${what} (kind '${t.kind}')`);
  if (need === 'area') return { kind: t.kind, area: triggerArea(t.area, `${what}.area`, true) };
  if (need === 'door') return { kind: t.kind, door: triggerDoor(t.door, `${what}.door`, true) };
  if (need === 'seconds') return { kind: t.kind, seconds: triggerSeconds(t.seconds, `${what}.seconds`) };
  if (need === 'flag') return { kind: t.kind, flag: triggerFlag(t.flag, `${what}.flag`) };
  if (need === 'thing' && t.thing != null) mapThing(t.thing, `${what}.thing`);
  return { ...t };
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
/** NET builder: the multiplayer match rules' word choices (numbers are checked by checkSettings). */
function checkMatchRules(mp: unknown): void {
  if (!isObject(mp)) return;
  const pick = (path: string, v: unknown, ok: readonly string[]) => {
    if (v !== undefined && !ok.includes(v as string)) bad(`setGameSettings: multiplayer.${path} must be ${quoteList([...ok])}, not ${shown(v)}.`);
  };
  for (const m of ['deathmatch', 'team'] as const) {
    const r = (mp as Record<string, unknown>)[m];
    if (!isObject(r)) continue;
    pick(`${m}.startWith`, r.startWith, ['start', 'pistol', 'all']);
    pick(`${m}.tie`, r.tie, ['sudden', 'draw']);
  }
  // MPH: what a team match plays for.
  const tm = (mp as Record<string, unknown>).team;
  if (isObject(tm)) pick('team.goal', tm.goal, TEAM_GOALS);
  const h = (mp as Record<string, unknown>).horde;
  if (isObject(h)) pick('horde.refill', h.refill, ['none', 'ammo', 'all']);
}

/** A weapon's feel changes (setGameSettings weapons.<id>.feel): known parts, numbers for numbers, one of the choices for a choice. */
function checkFeel(path: string, v: unknown): void {
  if (!isObject(v)) bad(`setGameSettings: ${path} must be an object like { recoil: { up: 2 } }, not ${shown(v)}.`);
  const all = kindFeel('rifle') as unknown as Record<string, Record<string, unknown>>;
  const choices: Record<string, readonly string[]> = {
    'casing.kind': CASING_KINDS,
    'casing.when': EJECT_WHEN,
    'casing.discharge': DISCHARGES,
    'action.action': FEEL_ACTIONS,
    'action.reload': RELOAD_MOVES,
  };
  for (const [g, part] of Object.entries(v)) {
    if (!(g in all)) bad(`setGameSettings: ${path} has no "${g}".${didYouMean(g, FEEL_GROUPS)} It has: ${FEEL_GROUPS.join(', ')}.`);
    if (!isObject(part)) bad(`setGameSettings: ${path}.${g} must be an object, not ${shown(part)}.`);
    const keys = Object.keys(all[g]);
    for (const [k, x] of Object.entries(part)) {
      if (!keys.includes(k)) bad(`setGameSettings: ${path}.${g} has no "${k}".${didYouMean(k, keys)} It has: ${keys.join(', ')}.`);
      const pick = choices[`${g}.${k}`];
      const have = all[g][k];
      if (pick) {
        if (typeof x !== 'string' || !pick.includes(x)) bad(`setGameSettings: ${path}.${g}.${k} must be one of ${pick.join(', ')}, not ${shown(x)}.`);
      } else if (typeof have === 'boolean') {
        if (typeof x !== 'boolean') bad(`setGameSettings: ${path}.${g}.${k} must be true or false, not ${shown(x)}.`);
      } else if (typeof x !== 'number' || !Number.isFinite(x)) bad(`setGameSettings: ${path}.${g}.${k} must be a number, not ${shown(x)}.`);
    }
  }
}

function checkSettings(patch: Record<string, unknown>, base: GameSettings): void {
  if (!isObject(patch)) bad(`setGameSettings needs an object like { enemies: { zombie: { health: 40 } } }, not ${shown(patch)}.`);
  for (const k of Object.keys(patch))
    if (!(SETTINGS_KEYS as readonly string[]).includes(k))
      bad(`setGameSettings: "${k}" is not a game setting you can change here.${didYouMean(k, SETTINGS_KEYS)} Use: ${SETTINGS_KEYS.join(', ')}.`);
  const walk = (path: string, have: unknown, v: unknown): void => {
    // A library creature's numbers can be changed before any is placed: they start from its pack's.
    if (path === 'enemies' && isObject(have) && isObject(v))
      have = { ...Object.fromEntries(Object.keys(v).flatMap((k) => (getCreature(k) ? [[k, enemyDefaults(k)]] : []))), ...have };
    // So can a weapon library weapon's: they start from its pack's.
    if (path === 'weapons' && isObject(have) && isObject(v))
      have = { ...Object.fromEntries(Object.keys(v).flatMap((k) => (getPackWeapon(k) ? [[k, weaponSettingsOf(base, k)]] : []))), ...have };
    if (v === undefined || have === undefined || have === null) return;
    if (isObject(have)) {
      if (!isObject(v)) bad(`setGameSettings: ${path} must be an object (see gameSettings().${path}), not ${shown(v)}.`);
      const generic = path.replace(/^weapons\.[^.]+$/, 'weapons.*');
      for (const [k, sub] of Object.entries(v)) {
        // A weapon's feel (recoil, cases, handling): only the parts changed, checked against every part it can have.
        if (generic === 'weapons.*' && k === 'feel') {
          checkFeel(`${path}.feel`, sub);
          continue;
        }
        // PWR: a timed power-up may last until the end of the round or the entire game (null: its seconds again).
        if (/^powerups.[a-z_]+$/.test(path) && k === 'lasts') {
          const id = path.slice('powerups.'.length) as PowerId;
          if (!isTimed(id)) bad(`setGameSettings: ${path} lasts no time (only timed power-ups have lasts).`);
          if (sub !== null && sub !== 'round' && sub !== 'game') bad(`setGameSettings: ${path}.lasts must be 'round', 'game' or null (its seconds), not ${shown(sub)}.`);
          continue;
        }
        // STARTW: the weapon in hand at the start (absent until one is chosen); null: automatic again.
        if (path === 'player' && k === 'startWeapon') {
          if (sub !== null && !isWeapon(sub)) bad(`setGameSettings: player.startWeapon must be a weapon id (sfm.weapons()) or null (automatic), not ${shown(sub)}.`);
          continue;
        }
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
  if (p.stuckHelp !== undefined && typeof p.stuckHelp !== 'boolean') bad(`setGameSettings: stuckHelp must be true or false, not ${shown(p.stuckHelp)}.`);
  if (p.viewKick !== undefined && typeof p.viewKick !== 'boolean') bad(`setGameSettings: viewKick must be true or false, not ${shown(p.viewKick)}.`);
  if (p.preventResourceSoftlocks !== undefined && typeof p.preventResourceSoftlocks !== 'boolean')
    bad(`setGameSettings: preventResourceSoftlocks must be true or false, not ${shown(p.preventResourceSoftlocks)}.`);
  if (p.checkpointRespawn !== undefined && p.checkpointRespawn !== 'normal' && p.checkpointRespawn !== 'persistent')
    bad(`setGameSettings: checkpointRespawn must be 'normal' or 'persistent', not ${shown(p.checkpointRespawn)}.`);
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

/** The value at a path of keys (array places too), or undefined. */
const valueAt = (v: unknown, path: readonly string[]): unknown =>
  path.reduce<unknown>((o, k) => (typeof o === 'object' && o !== null ? (o as Record<string, unknown>)[k] : undefined), v);

/** A path as it is written in code: actions[0].text. */
const pathName = (path: readonly string[]) => path.reduce((s, k) => (/^\d+$/.test(k) ? `${s}[${k}]` : s ? `${s}.${k}` : k), '');

/**
 * What a call is about to store, as the game keeps it when it loads the project again (`normalize`,
 * the loader's own repair): a call never stores what would change on the next load. Every value the
 * caller gave (`given`) is compared with what is kept: a number out of range throws naming the range
 * (what the loader makes of a huge and a tiny number), a text that would be cut throws with its
 * limit, a list that would be cut throws with its length, anything else replaced throws saying what
 * the game keeps. Rounding (and a colour's capitals) is fine. Returns the kept value, to be stored.
 */
function checkKept(call: string, given: unknown, next: unknown, normalize: (v: unknown) => unknown): unknown {
  const kept = normalize(next);
  const range = (path: string[]) =>
    [-1e12, 1e12].map((n) => {
      const probe = structuredClone(next);
      const parent = valueAt(probe, path.slice(0, -1));
      if (typeof parent === 'object' && parent !== null) (parent as Record<string, unknown>)[path.at(-1)!] = n;
      return valueAt(normalize(probe), path);
    });
  const walk = (v: unknown, path: string[]): void => {
    const got = valueAt(kept, path);
    const where = `${call}: ${pathName(path)}`;
    if (Array.isArray(v)) {
      if (Array.isArray(got) && got.length < v.length) bad(`${where} has ${v.length} entries; the game keeps only ${got.length}.`);
      v.forEach((x, i) => walk(x, [...path, String(i)]));
    } else if (isObject(v)) for (const [k, x] of Object.entries(v)) walk(x, [...path, k]);
    else if (typeof v === 'number' && typeof got === 'number' && got !== v) {
      const [lo, hi] = range(path);
      const isRange = typeof lo === 'number' && typeof hi === 'number' && lo < hi;
      if (isRange && (v < lo || v > hi)) bad(`${where} must be from ${lo} to ${hi}, not ${v}.`);
      // Not a range (a fixed value, or one the game puts back to its own): anything but rounding is refused.
      if (!isRange || Math.abs(got - v) > 0.5) bad(`${where} cannot be ${v}: the game keeps ${got} there.`);
    } else if (typeof v === 'string' && (typeof got === 'string' || got === null) && got !== v && got?.toLowerCase() !== v.toLowerCase()) {
      if (got && v.startsWith(got)) bad(`${where} is ${v.length} letters long; the game keeps up to ${got.length}.`);
      bad(`${where} cannot be ${shown(v)}: the game keeps ${got === null ? 'none' : shown(got)} there.`);
    } else if (typeof v === 'boolean' && typeof got === 'boolean' && got !== v) bad(`${where} cannot be ${v}: the game keeps ${got} there.`);
    // The wrong kind of value (a number for a text, text for a number…): the game would keep something else.
    else if (v != null && typeof v !== 'object' && got !== undefined && typeof v !== typeof got && !(typeof v === 'string' && got === null))
      bad(got === null ? `${where} cannot be ${shown(v)}: the game keeps none there.` : `${where} must be a ${typeof got}, not ${shown(v)}.`);
  };
  walk(given, []);
  return kept;
}

/** The project's pictures and sounds, checked as the loader checks them (normalize.ts). */
function assetCheck(): AssetCheck {
  const kinds = new Map(needProject().assets.map((a) => [a.id, a.kind]));
  return (v, want) => {
    const k = typeof v === 'string' ? kinds.get(v) : undefined;
    const ok = want === 'picture' ? k === 'texture' || k === 'sprite' || k === 'sky' : k === 'sound' || k === 'music';
    return ok ? (v as string) : null;
  };
}

/** A new story sequence or document as the game keeps it when the project is opened again (or throw saying what it would change). */
function keptStoryPiece<T extends StorySequence | StoryDocument>(call: string, list: 'sequences' | 'documents', item: T): T {
  return checkKept(call, item, item, (v) => normalizeStory({ [list]: [v] }, assetCheck())[list][0]) as T;
}

/** A dialogue line (new or changed) as the game keeps it when the project is opened again (or throw saying what it would change). */
function keptLine(call: string, d: Dialogue, line: DialogueLine): DialogueLine {
  const { speakers } = needProject().story;
  const isNew = !d.lines.some((x) => x.id === line.id);
  if (isNew && d.lines.length >= 400) bad(`${call}: "${d.name}" already has 400 lines, as many as the game keeps in one dialogue.`);
  const lines = (l: unknown) => (isNew ? [...d.lines, l] : d.lines.map((x) => (x.id === line.id ? l : x)));
  return checkKept(call, line, line, (v) =>
    normalizeStory({ speakers, dialogues: [{ ...d, lines: lines(v) }] }, assetCheck()).dialogues[0]?.lines.find((l) => l.id === line.id),
  ) as DialogueLine;
}

/** One of the project's sounds (or tunes), by id. */
function soundOf(id: unknown, what: string): string {
  const sounds = needProject().assets.filter((a) => a.kind === 'sound' || a.kind === 'music');
  if (typeof id !== 'string' || !sounds.some((a) => a.id === id))
    bad(
      `${what} must be one of your sounds, not ${shown(id)}.${didYouMean(
        String(id),
        sounds.map((a) => a.id),
      )} sfm.sounds() lists them; null for none.`,
    );
  return id;
}

/** How many of each a map's story keeps when it is loaded (normalizeLevelStory). */
const STORY_LIMITS = { events: 500, cutscenes: 200 } as const;

/** A new event or cutscene as the loader keeps it (or throw saying what it would change), and room for it on the map. */
function keptStory<T extends GameEvent | Cutscene>(call: string, list: 'events' | 'cutscenes', item: T): T {
  if (needLevel().story[list].length >= STORY_LIMITS[list]) bad(`${call}: this map already has ${STORY_LIMITS[list]} ${list}, as many as the game keeps.`);
  return checkKept(call, item, item, (v) => normalizeLevelStory({ [list]: [v] }, assetCheck())[list][0]) as T;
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

const SHORT_TRIGGERS = ['enter', 'use', 'pickup', 'kill', 'read', 'artifact', 'door', 'time', 'flag'] as const;

/** A short-form trigger ('start', { enter: { x, y, w, h } }, { time: 5 }…) as a full one; every part must be given. */
function triggerOf(on: TriggerSpec): GameEvent['trigger'] {
  if (on === 'start' || on === 'finish' || on === 'all_killed') return { kind: on };
  const kinds = `'start', 'finish', 'all_killed', ${SHORT_TRIGGERS.map((k) => `{ ${k} }`).join(', ')}`;
  if (!isObject(on)) bad(`${shown(on)} is not a trigger. Use ${kinds}.`);
  const keys = Object.keys(on);
  const kind = keys[0] as (typeof SHORT_TRIGGERS)[number];
  if (keys.length !== 1 || !SHORT_TRIGGERS.includes(kind)) bad(`${shown(on)} is not a trigger: give one of ${kinds}.`);
  const v = (on as Record<string, unknown>)[kind];
  const what = `The trigger's ${kind}`;
  if (kind === 'enter') return { kind, area: triggerArea(v, what, false) };
  if (kind === 'door') return { kind, door: triggerDoor(v, what, false) };
  if (kind === 'time') return { kind, seconds: triggerSeconds(v, `${what} (seconds after the map starts)`) };
  if (kind === 'flag') return { kind, flag: triggerFlag(v, what) };
  return { kind, thing: mapThing(v, what) };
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
  // 'killed' names an object of this project's maps (an enemy's id from placeThing), as it will be when the line plays.
  if (ok.if === 'killed') {
    const things = (store.getState().project?.levels ?? []).flatMap((l) => l.floors.flatMap((f) => f.things));
    if (c.if === 'killed' && c.thing !== ok.thing) bad(`when.thing is ${c.thing.length} letters long; an object id has up to 80.`);
    if (!things.some((t) => t.id === ok.thing))
      bad(
        `when.thing: there is no object "${ok.thing}" on this project's maps.${didYouMean(
          ok.thing,
          things.filter((t) => t.type.startsWith('enemy_')).map((t) => t.id),
        )} Give the id placeThing answered for the enemy, e.g. { if: 'killed', thing: boss }.`,
      );
    // Only an enemy can be defeated: a line waiting for a medkit or a crate would never show (C5-14, FXB).
    const t = things.find((x) => x.id === ok.thing)!;
    const info = thingInfo(t.type) as ReturnType<typeof thingInfo> | undefined;
    if (!info?.enemy)
      bad(
        `when.thing: "${ok.thing}" is ${info ? `a ${info.name.toLowerCase()}` : 'an object'}, which cannot be defeated, so the line would never show.${didYouMean(
          ok.thing,
          things.filter((x) => thingInfo(x.type)?.enemy).map((x) => x.id),
        )} Give the id placeThing answered for an enemy, e.g. { if: 'killed', thing: boss }.`,
      );
  }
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
/** Changes the editor refused while calls ran, because the owner was drawing with the mouse (a stroke). */
let refusedWhileDrawing = 0;
/** Changes the editor refused while calls ran, because a batch whose project was replaced still runs (store.replacedBatch). */
let refusedReplaced = 0;

/**
 * Keep the editor's hints out of sight while `heard` listens, and count changes refused because
 * the owner is in the middle of a mouse stroke; returns the way to stop.
 */
function hush(heard: string[]): () => void {
  listening.add(heard);
  if (!unhush) {
    const own = Object.prototype.hasOwnProperty.call(store, 'log');
    const prev = store.log;
    store.log = (level, message, toast = false, area) => {
      if (toast) for (const h of listening) h.push(message);
      prev.call(store, level, message, false, area);
    };
    const ownEdit = Object.prototype.hasOwnProperty.call(store, 'edit');
    const prevEdit = store.edit;
    store.edit = (...a: Parameters<typeof store.edit>) => {
      // Only a change that did not happen counts (a paint stroke refuses every other change).
      const drawing = store.inStroke;
      const replaced = store.replacedBatch !== null;
      const done = prevEdit.apply(store, a);
      if (drawing && !done) refusedWhileDrawing++;
      else if (replaced && !done) refusedReplaced++;
      return done;
    };
    unhush = () => {
      if (own) store.log = prev;
      else delete (store as unknown as { log?: unknown }).log;
      if (ownEdit) store.edit = prevEdit;
      else delete (store as unknown as { edit?: unknown }).edit;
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
function quietly<T>(heard: string[], fn: () => T, untilSettled = true): T {
  const done = hush(heard);
  let out: T;
  try {
    out = fn();
  } catch (e) {
    done();
    throw e;
  }
  if (untilSettled && out instanceof Promise) return out.finally(done) as T;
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

/**
 * The owner is drawing on the map with the mouse (a stroke, a drag), or has the map's right-click menu
 * open, or is changing a slider or a number in Properties: what they do acts on what is selected or drawn,
 * so the editor takes no other change until they are done: the call changed nothing. It answers as it does when it cannot work
 * here (false, null or the reason), or throws when it has no such answer.
 */
function whileDrawing(name: string): unknown {
  return refuse(name, {
    code: 'busy',
    message: `The owner is drawing on the map with the mouse right now (painting, or dragging out a room, a corridor, a selection or an object; or using the map's right-click menu, or a slider or number in Properties), so sfm.${name} changed nothing.`,
    hint: 'Call it again once they are done (the mouse button let go, the menu closed).',
  });
}

/** The owner is asked whether to recover unsaved changes: the version open now may be replaced by them, so nothing changes it meanwhile. */
function whileAsked(name: string): unknown {
  return refuse(name, {
    code: 'busy',
    message: `The owner is being asked whether to recover unsaved changes of this project, so sfm.${name} changed nothing: the version open now may be replaced by them.`,
    hint: 'Call it again once they have answered: then the project open is the one to change.',
  });
}

/**
 * A batch was still running when the project it began on was replaced (store.dropBatch): it is
 * bound to that project, so no change goes into the one open now until its function ends.
 */
function whenReplaced(name: string, label: string | null): unknown {
  if (store.replacedBatchStopped)
    return refuse(name, {
      code: 'stopped',
      message: `The batch "${label ?? '…'}" was stopped (the owner pressed Stop), so sfm.${name} changed nothing: everything that batch changed was taken back.`,
      hint: "Changes are refused until that batch's function ends (returns or throws). Then start a new sfm.batch if the owner asks for it.",
    });
  return refuse(name, {
    code: 'project_changed',
    message: `The batch "${label ?? '…'}" was still running when the project it began on was replaced (opened again, another copy of it, recovered changes, or another project), so sfm.${name} changed nothing: nothing of that batch goes into the project open now.`,
    hint: "Changes are refused until that batch's function ends (returns or throws). Then look at the project open now (sfm.getProject()) and start a new sfm.batch on it.",
  });
}

/** A call whose change the editor held back (see store.holdEditing and store.addEditHoldRule): it says why. */
function heldBack(name: string): unknown {
  return refuse(name, {
    code: 'held',
    message: `sfm.${name} was not done: ${store.scriptHeld.why}`,
    hint: 'The editor holds that change back for the reason given: it was not made. Read the project again (sfm.getLevel()) before building on it.',
  });
}

/** A call that did not happen: it answers as it does when it cannot work here (false, null or the reason), or throws when it has no such answer. */
function refuse(name: string, e: { code: string; message: string; hint: string }): unknown {
  setError(e);
  const fails = HELP[name]?.fails;
  if (fails === 'false') return false;
  if (fails === 'null') return null;
  if (fails === 'string') return e.message;
  throw new Error(`${e.message} ${e.hint}`);
}

/** Game time one call may run: it runs at once, so ten minutes is already a long wait for the page. */
const MAX_GAME_SECONDS = 600;
const gameSeconds = (v: unknown, call: string) => num(v, `${call}: seconds`, [0, MAX_GAME_SECONDS]);

/**
 * Start the playtest (store.startPlay). When the map is not ready the owner is shown why; a call
 * gets the same reasons in lastError() instead, and no notice is left open in front of the owner.
 */
function startPlaying(target: PlayTarget | undefined, fromTitle: boolean, intros = true): boolean {
  const before = store.getState().dialog;
  if (store.startPlay(target, fromTitle, intros)) return true;
  const d = store.getState().dialog;
  if (d && d !== before && d.kind === 'notice') {
    store.closeDialog();
    return fail('not_ready', `${d.title}: ${[d.message, ...(d.items ?? [])].join(' ')}`, 'Fix that (sfm.problems() lists it), then start again.');
  }
  return fail('cannot_play', 'The game cannot start now.', 'Is a game already running? sfm.play.stop() ends it.');
}

/** The keys a buildLevel plan's rooms, links and things take (build.ts PlanRoom, PlanLink, PlanThing). */
const PLAN_ROOM_KEYS = ['id', 'x', 'y', 'w', 'h', 'preset', 'wall', 'floor', 'ceiling', 'light', 'floorHeight', 'ceilingHeight'];
const PLAN_LINK_KEYS = ['from', 'to', 'door', 'key', 'width', 'wall', 'floor', 'ceiling'];
const PLAN_THING_KEYS = ['type', 'room', 'count', 'props'];

/** Resolves once the owner lets go of the mouse (at once when they are not drawing). */
function strokeOver(): Promise<void> {
  return new Promise((done) => {
    const check = () => (store.inStroke ? setTimeout(check, 30) : done());
    check();
  });
}

/**
 * Before another project is opened: the open one's recovery copy is written, and when the owner
 * drew meanwhile, it waits until they let go and writes it again, so nothing they drew is lost.
 * It ends with the owner not drawing, and the caller opens the project at once after it.
 */
async function readyToLeave(): Promise<void> {
  await store.flushAutosave(true);
  while (store.inStroke) {
    await strokeOver();
    await store.flushAutosave(true);
  }
}

/** Calls that only read: they work while the owner draws with the mouse. Every other call that is not the game's answers 'busy' then. */
const READS_ONLY = new Set([
  'help',
  'lastError',
  'changes',
  'history',
  'isDirty',
  'listProjects',
  'backupFile',
  'getProject',
  'templates',
  'getLevel',
  'floors',
  'weatherKinds',
  'effects',
  'problems',
  'roomPresets',
  'getCell',
  'textures',
  'getWater',
  'copyArea',
  'things',
  'thingTypes',
  'creatures',
  'props',
  'gameSettings',
  'powerUps',
  'hazards',
  'hud',
  'hudStyles',
  'handLooks',
  'art',
  'sounds',
  'musicLibrary',
  'musicStyles',
  'speakers',
  'dialogues',
  'story.objectives',
  'getView',
  'view.mode',
  'view.camera',
  'view.sample',
  'view.screenPoint',
  'generator.themes',
  // RECOV: reading Version History changes nothing.
  'backups.list',
  'backups.compare',
  'backups.usage',
  'backups.status',
  'generator.settings',
  'generator.options',
  'generator.preview',
  'generator.candidates',
  'generator.plan',
]);

/** Calls that only tell about earlier calls: they keep lastError() as it is. */
const KEEPS_ERROR = new Set(['lastError', 'help', 'changes']);

function guarded(name: string, fn: (...args: unknown[]) => unknown) {
  if (KEEPS_ERROR.has(name)) return fn;
  // A batch's own calls answer for themselves; the game and its screens never change the project.
  const edits = name !== 'batch' && !name.startsWith('play.') && !name.startsWith('shell.');
  const waits = HELP[name]?.returns.startsWith('Promise') ?? false;
  const changes = name === 'batch' || (edits && !READS_ONLY.has(name));
  const call = (...args: unknown[]) => {
    clearError();
    // The owner is drawing with the mouse: a call that would change the project, map, floor,
    // selection or view does nothing and says so (one guard for them all; only reading goes on).
    if (changes && store.inStroke) return waits ? Promise.resolve().then(() => whileDrawing(name)) : whileDrawing(name);
    // The owner is asked whether to recover unsaved changes: nothing changes the version that may be replaced.
    if (changes && name !== 'batch' && store.askingToRecover)
      return waits ? Promise.resolve().then(() => whileAsked(name)) : whileAsked(name);
    // Undo and redo change the project without an edit (which refuses itself): not while a batch whose project was replaced runs.
    if ((name === 'undo' || name === 'redo') && store.replacedBatch !== null) return whenReplaced(name, store.replacedBatch);
    const heard: string[] = [];
    const refused = refusedWhileDrawing;
    const replaced = refusedReplaced;
    const label = store.replacedBatch;
    const busy = () => edits && (refusedWhileDrawing > refused || refusedReplaced > replaced);
    const no = () => (refusedReplaced > replaced ? whenReplaced(name, label ?? store.replacedBatch) : whileDrawing(name));
    // A change the editor held back (store.holdEditing, or a rule such as a generated map's lock): the call did not happen.
    const heldAt = store.scriptHeld.times;
    const held = () => edits && store.scriptHeld.times > heldAt;
    let out: unknown;
    try {
      checkArgs(name, args);
      // A call is the script's (its changes are the script's, not the owner's) only while its own code
      // runs: the owner may work while an async call waits (save, addArt…), and an edit made then is
      // the owner's. (What a call changes after it waited stays the script's: see store.caller.)
      // Hints stay quiet until a call settles, but sfm.batch's calls inside it count for themselves:
      // an AI batch left waiting must not keep the owner's hints hidden.
      const whole = name !== 'batch';
      out = store.asScript(() => quietly(heard, () => fn(...args), whole), false);
    } catch (e) {
      if (busy()) return no();
      if (held()) return heldBack(name);
      throw noted(name, e);
    }
    if (out instanceof Promise)
      return out.then(
        (v) => (busy() ? no() : held() ? heldBack(name) : settle(name, v, heard)),
        (e) => {
          if (busy()) return no();
          if (held()) return heldBack(name);
          throw noted(name, e);
        },
      );
    return busy() ? no() : held() ? heldBack(name) : settle(name, out, heard);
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

const AsyncFunction = (async () => {}).constructor;
const isThenable = (v: unknown): v is PromiseLike<unknown> =>
  (typeof v === 'object' || typeof v === 'function') && v !== null && typeof (v as { then?: unknown }).then === 'function';

/**
 * Run fn; every change it makes becomes ONE undo step called `label`. If fn throws (or its
 * promise rejects), what it changed is undone and the error passed on. Returns what fn returns.
 *
 * An async fn runs on while it waits; meanwhile the owner's editing waits too (the owner chose
 * this, 2026-12-07: their changes are refused with a note, and Stop takes the batch back). Only
 * one async batch runs at a time: another one started
 * meanwhile is refused, unless it is started with the sfm fn is given (`given`), or while fn's
 * code runs: then it is a batch inside this one. One that does not wait, started meanwhile by
 * other code, is a step of its own, kept apart like the owner's work.
 */
function batch<R>(label: string, fn: (sfm: Automation) => R, given = false): R {
  const name = label.trim();
  if (!name) bad('sfm.batch needs a label for the undo step, e.g. sfm.batch("AI: build the hospital", () => { … }).');
  const running = store.asyncBatch;
  // Another batch is waiting: one more that waits too is refused (one that does not wait is a batch inside it).
  const refusable = running !== null && !given && !store.inBatchCode;
  const refusal = (started: boolean) =>
    new SfmInputError(
      `sfm.batch("${name}"): another batch, "${running}", is still running. Two at once would undo each other's changes.` +
        (started ? ' Its function had started: what it did before it first waited was taken back, but what it does after that cannot be stopped.' : ''),
      "Wait for it to finish first (await it). To start a batch inside it, use the sfm its function is given: sfm.batch('…', async (s) => { await s.batch('…', …) }).",
    );
  if (refusable && fn instanceof AsyncFunction) return Promise.reject(refusal(false)) as R;
  if (refusable) return batchApart(name, fn, refusal);
  // RECOV: before an AI or script batch, the project goes into Version History (one for a quick burst of batches).
  if (!store.inBatch) store.versions.beforeBatch(name);
  const h = store.beginBatch(name);
  const end = (ok: boolean, err?: unknown) => {
    const before = store.endBatch(ok, h);
    const root = h.root;
    if (!ok) root.error ??= err instanceof Error ? err.message : String(err);
    // The outermost batch keeps the record, once it and every batch inside it have ended.
    if (root.open.length || root.recorded || !root.finished) return;
    root.recorded = true;
    // Its project replaced while it ran (store.dropBatch): it did not finish, whatever its function returned.
    const gone = root.stopped
      ? 'It was stopped (the owner pressed Stop): everything it changed was taken back, and nothing it did after that went in.'
      : root.gone
        ? 'The project it began on was replaced while it ran: nothing it did after that went into the project open now.'
        : null;
    const fine = !gone && (root.closed ? !root.error : !!root.ok);
    const rec = fine && before ? describeChanges(root.label, before, store.getState().project) : describeChanges(root.label, null, null);
    if (!fine) Object.assign(rec, { ok: false, error: gone ?? root.error ?? 'It did not finish.' });
    else if (before) {
      // Say in the Activity list what the script changed, with a Show button; one note on screen too.
      const { text, area } = plainChanges(rec);
      store.announce('info', `${root.label}: ${text}. Ctrl+Z undoes all of it.`, area ?? undefined);
    }
    if (root.closed && !fine && !gone)
      store.announce('warning', `"${root.label}" stopped with an error after it was ended early. What it changed is kept: Ctrl+Z undoes it.`);
    batches.push(rec);
    if (batches.length > 10) batches.shift();
  };
  let out: R;
  try {
    out = store.runBatch(h, () => fn(insideBatch));
  } catch (e) {
    end(false, e);
    throw e;
  }
  if (isThenable(out)) {
    if (refusable) {
      // A function that returns a promise without being async (.then, or code a tool made): known only now.
      store.endBatch(false, h);
      Promise.resolve(out).then(undefined, () => {});
      return Promise.reject(refusal(true)) as R;
    }
    store.markBatchAsync(h);
    return Promise.resolve(out).then(
      (v) => {
        end(true);
        return v;
      },
      (e) => {
        end(false, e);
        throw e;
      },
    ) as R;
  }
  end(true);
  return out;
}

/**
 * A batch that does not wait, started by other code while another batch waits (a second request):
 * one undo step of its own, kept if the waiting batch fails, with its own record in sfm.changes().
 * One that returns a promise is refused (two waiting batches would undo each other's changes).
 */
function batchApart<R>(name: string, fn: (sfm: Automation) => R, refusal: (started: boolean) => Error): R {
  const record = (rec: ReturnType<typeof describeChanges>) => {
    batches.push(rec);
    if (batches.length > 10) batches.shift();
  };
  let ran: { out: R; before: Project | null; refused: boolean };
  try {
    ran = store.runApart(name, () => fn(automation), isThenable);
  } catch (e) {
    record(Object.assign(describeChanges(name, null, null), { ok: false, error: e instanceof Error ? e.message : String(e) }));
    throw e;
  }
  if (ran.refused) {
    Promise.resolve(ran.out).then(undefined, () => {});
    return Promise.reject(refusal(true)) as R;
  }
  const rec = ran.before ? describeChanges(name, ran.before, store.getState().project) : describeChanges(name, null, null);
  if (ran.before) {
    const { text, area } = plainChanges(rec);
    store.announce('info', `${name}: ${text}. Ctrl+Z undoes all of it.`, area ?? undefined);
  }
  record(rec);
  return ran.out;
}

type Api = typeof api;

/** window.sfm: every call of `api`, plus batch. */
export interface Automation extends Api {
  batch<R>(label: string, fn: (sfm: Automation) => R): R;
}

export const automation: Automation = guardAll({ ...api, batch });

/** The sfm a batch's function is given: a batch started with it belongs inside that batch, even after an await. */
const insideBatch: Automation = {
  ...automation,
  batch: guarded('batch', (...a: unknown[]) => batch(a[0] as string, a[1] as (sfm: Automation) => unknown, true)) as Automation['batch'],
};

declare global {
  interface Window {
    sfm: Automation;
  }
}
