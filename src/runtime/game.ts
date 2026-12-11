/**
 * The game: runs one map of a project. It only reads the project; the editor
 * hands it a copy when Play is pressed, so the playtest is the real game.
 *
 * The simulation runs in fixed steps of 1/60 s, separate from drawing, so it
 * behaves the same on every computer (and tests can run it without waiting).
 * Random choices (enemy aim, weapon spread) come from a seeded generator, so
 * the same inputs always play out the same way.
 */
import { BUILTIN_SPRITES, decorationSize, SPRITE_UNITS, VIEW_BASE, WEAPON_FRAMES } from '../assets/builtin';
import { getCreature, getProp, type Prop } from '../assets/library';
import { DEFAULT_TEXTURES, defaultSettings } from '../project/defaults';
import { findPlayerStart } from '../project/maps';
import { doorAxis } from '../project/ops';
import {
  AMMO_MAX,
  AMMO_NAMES,
  AMMO_PICKUP,
  AMMO_TYPES,
  DIFFICULTIES,
  HEALTH_PACK,
  ALL_WEAPON_IDS,
  THROWN_AMMO,
  WEAPON_AMMO,
  WEAPON_PICKUP_AMMO,
  appearsOn,
  isMelee,
  startWeapons,
  handWeapon,
  weaponSettingsOf,
  enemyStats,
  settingsForMode,
  keptByCount,
  isFoe,
  isFriendly,
  thinnedEnemies,
} from '../project/rules';
import {
  SPAN_ROOF,
  SPAN_SKY,
  bandAt,
  buildSpace,
  canStepSpans,
  cellSpan,
  columnIndex,
  reachableSpans,
  spanAt,
  standHeight,
  type Space,
} from '../project/space';
import { THINGS, WEAPON_IDS, angleDir, isEnemy, isItem, isMarker, isPower, isThingType, npcCreature, thingInfo, type WeaponId } from '../project/things';
import { canTalk, talkerName } from '../project/conversation';
import { flagName } from '../project/dialogue';
import { POWERS, POWER_IDS, floorHazard, isDuration, isTimed, powerInfo, powerOfThing, powerSpan, spanWords, type PowerDuration, type PowerSpan } from '../project/powers';
import { isScope, type AimStyle } from '../project/aiming';
import { collectLifts, liftAt, startLift, stepLifts, type LiftState } from './lifts';
import {
  MAX_STEP_UP,
  PLAYER_HEIGHT,
  type AmmoType,
  type CheckpointRespawn,
  type Difficulty,
  type DifficultyRules,
  type EnemyId,
  type GameSettings,
  type HazardKind,
  type KeyColor,
  type Level,
  type PowerId,
  type Thing,
  type ThingType,
  type ThrownAmmoType,
  type WaterColor,
  type WeatherKind,
} from '../project/types';
import {
  ENEMY_DEFS,
  ENEMY_SHEETS,
  EnemyBrain,
  HEARING,
  countsAsFoe,
  enemyDef,
  enemySheet,
  friendlyDef,
  playCreatureVoice,
  type EnemySheet,
  type VoiceKind,
  enemyFrame,
  viewOf,
  enemyEye,
  enemyMiddle,
  makeEnemy,
  rayHitsBody,
  rayHitsEnemy,
  shotRadius,
  type Enemy,
  type EnemyHost,
  type EnemyMode,
} from './enemies';
import { MeshBuilder, UNIT, buildMapMesh } from './mesh';
import { Effects, FX_LOOKS, PAINTS, SURFACE_IMPACTS, ballOf, countKinds, impactKind, shownKind, surfaceHit, type FxHost, type FxLight, type Paint } from './effects';
import { Weather, type WeatherHost } from './weather';
import { FAR, Nav } from './nav';
import { EYE_HEIGHT, JUMP_HEIGHT, JUMP_SPEED, Mover, PHYSICS_TICK, PLAYER_RADIUS, type Blocker, type Body, type Moving, type PlayerState } from './player';
import {
  AIR_TIME,
  DROWN_DAMAGE,
  DROWN_EVERY,
  SWIM_RISE,
  SWIM_SINK,
  SWIM_SPEED,
  WATER_DRAG,
  buildWaterMesh,
  underWater,
  waterImages,
  waterIn,
  type WaterHere,
} from './water';
import { WATER_LOOKS } from '../project/water';
import { fighterColor, fighterFrame, fighterGround, FIGHTER_SHEET, loadFighterImages, makeFighter, type Fighter } from './fighters';
import { Talk, type DialogueView } from './talk';
import { makeBot, thinkBot, type BotHost, type BotItem, type BotState } from './bots';
import { Match, type MatchHost, type MatchSetup, type MatchStatus, type RosterEntry } from './match';
import { pickSpawn, SPAWN_MEMORY, type SpawnSpot, type SpawnUse } from './spawnPick';
import { CLASSIC_ROLE, pickEntry, roleFrom, type EntrySpot, type Role } from './hordeDirector';
import { botObjective, makeObjectives, type ObjSpot } from './objectives';
import type { SpawnHint } from './match';
import { handsFor } from '../project/hands';
import { PLAYER_COLORS, appearsInMode, type MatchMode, type PlayMode } from '../project/multiplayer';
import { GUEST_EVENTS, HOST_EVENTS, r2, r3, type NetEnemy, type NetEvent, type NetLink, type NetSnapshot, type NetState } from '../net/protocol';
import { DOWNED_SECONDS, REVIVE_HEALTH, enemyScale } from '../project/multiplayer';
import { PLAYER_CAP } from '../project/mapTypes';
import type { NetSync } from '../net/protocol';
import { Renderer, TEX_SIZE, skyLook, type FrameInput, type OverlayItem, type Preset } from './renderer';
import { LightReach } from './lightReach';
import { hexToRgb } from './gl';
import { Sounds, blastSize, isSoundPreset, isWeaponSound, reloadCue, type SoundCue, type SoundId, type SoundPlace } from './sound';
import { ENV_PREFS, GameAudioEnv, type EnvPrefs } from './envaudio';
import type { SoundCategory } from '../project/audioSettings';
import type { SoundTweak } from '../project/types';
import { renderLayer, renderSting, toBuffer } from './tunes';
import type { MusicRecipe, StingerId } from '../music';
import { frameAt, frameId, pickAnimation, pickViewAnimation, type SpriteSheet } from '../project/media';
import type { CarryRules } from '../project/campaign';
import {
  SIGN_SIZES,
  artifactInfo,
  docKindInfo,
  gameSoundOf,
  signStyle,
  type ArtifactInfo,
  type EventAction,
  type GiveItem,
  type GotoTarget,
  type Story,
} from '../project/story';
import { StoryRunner, type Cam, type CutsceneView, type StoryHost } from './storyRunner';
import { drawSign, loadSignFonts, signTiles } from './signs';

const IDLE = ['idle'] as const;
import { fitSquare, loadEnemyImages, loadGameImages, loadPackWeaponSprites, loadPropImages, loadWeaponImages, mapSprites, type GameImage } from './textures';
import { beaconTexture, checkpointImages, padTexture } from './checkpointArt';
import { checkpointStyleOf, type CheckpointStyle } from './checkpointStyle';
import { checkpointWins, checkpointsActive, checkpointsOf } from '../project/checkpoints';
import { respawnTopUp } from './respawnSafety';
import { findSafeSpot, validateSpawn, walkRegion, type SpawnAt, type SpawnBody, type SpawnFound, type SpawnReason, type SpawnSearchOptions, type SpawnVerdict, type SpawnWorld } from './spawnSafety';
import { usedPackWeapons, usedPictures } from '../assets/used';
import { getPackWeapon } from '../assets/weaponPacks';
import { SWITCH_TIME, WEAPONS, type WeaponDef } from './weapons';
import {
  feelKickDegrees,
  feelPicture,
  feelRelease,
  feelSeed,
  feelSettleWeapon,
  feelShot,
  feelStep,
  feelView,
  newFeelState,
  resolveFeel,
  type WeaponFeel,
} from '../project/feel';
import { nextGoal, type StuckRoute } from './stuckHelp';
import { ASSIST_RANGE, assistFollow, assistScale, pickAssistTarget, type AssistPick, type AssistTarget, type AssistView } from './aimassist';
import { assistFor, controllerOf } from '../project/controller';
import { nextGoal as solverNextGoal } from '../project/playable/nextGoal';

const TICK = PHYSICS_TICK;
const RAIN_DROPS = 1400;
const TURN_SPEED = 2.4; // radians per second for keyboard turning
const PITCH_SPEED = 1.5; // radians per second for looking up and down with the keyboard
const DOOR_SPEED = 1.6; // fraction of the door per second
const DOOR_WAIT = 4; // seconds a door stays open
const BUTTON_WAIT = 6; // seconds a door opened by a button stays open
const MAX_HEALTH = 100;
/** How close (map units) the player must step to a teleporter to use it. */
const TELEPORT_REACH = 0.4;
/** A barrel: its radius and height (height steps). */
const BARREL_R = 0.22;
const BARREL_H = 3.8;
/** Rockets and fireballs a little above a barrel still hit it (shots get AIM_HELP, like enemies): a barrel is lower than the player's eyes. */
const BARREL_REACH = BARREL_H + 1.2;
/** Seconds between hurts on a floor that hurts. */
const HAZARD_EVERY = 1;
const TELE_TIME = 0.5;
const ARMOR_VEST = 100;
/** How close (map units) the player must come to collect a pickup. */
const PICKUP_REACH = 0.55;
/** How close the player must be to flip a switch or open a door. */
const USE_REACH = 1.4;
/** Stepping this close to a level exit finishes the map. */
const EXIT_REACH = 0.42;
/** How close to a checkpoint's middle the player walks to reach it (a little wider than its pad, so running past counts). */
const CHECKPOINT_REACH = 0.6;
/**
 * QA2: further out, up to this far, it counts too when nothing solid is between (no wall, closed door, window sill or
 * low ceiling: the way straight there is open, a body wide). Walking down the side of a three-wide corridor reaches it.
 */
const CHECKPOINT_NEAR = 1.5;
/**
 * CKRT (Persistent World Respawn): what an event may do for it to go off again after the player died shut in by it (an
 * arena or a trap): all of it can happen twice with nothing given twice and nothing said or played twice by mistake.
 */
const REARM_ACTIONS: ReadonlySet<EventAction['do']> = new Set(['door', 'show', 'hide', 'light', 'sound', 'music', 'message']);
const PUFF_TIME = 0.3;
const BOOM_TIME = 0.6;
const BLOOD_TIME = 0.36;
const FIRE_TIME = 0.4;
const SPLASH_TIME = 0.45;
const BUBBLE_TIME = 1.3;
/** Rising faster than this in deep water is a leap out (gravity takes over). */
const LEAP_VZ = SWIM_RISE * 1.5;
const FIREBALL_SPEED = 8;
/** Built-in pictures that give off light: colour, reach and strength. */
const GLOWS = new Map(
  BUILTIN_SPRITES.filter((s) => s.glow).map((s) => [s.id, { rgb: hexToRgb(s.glow!.color), radius: s.glow!.radius, strength: s.glow!.strength }]),
);
/** Seconds a held breath keeps a scope steady. */
const BREATH_TIME = 3;
/** How fast arrows and bolts fall at a drop of 100%, and grenades, in height steps per second per second. */
const ARROW_GRAVITY = 24;
/** Seconds between one burst and the next, holding fire (weapon library weapons that fire bursts). */
const BURST_PAUSE = 0.25;
/** No ammunition of any kind (for carries and saved games from before a kind existed). */
/** An ammunition readout: the game's own kinds always, a thrown kind (rocks, javelins…) only when the player can use it or carries some. */
export type AmmoReadout = Record<Exclude<AmmoType, ThrownAmmoType>, number> & Partial<Record<ThrownAmmoType, number>>;
const noAmmo = (): Record<AmmoType, number> => Object.fromEntries(AMMO_TYPES.map((a) => [a, 0])) as Record<AmmoType, number>;
const GRENADE_GRAVITY = 70;
/** Grenades go off this many seconds after leaving the launcher, and keep this much speed when they bounce. */
const GRENADE_FUSE = 2;
const GRENADE_BOUNCE = 0.5;
/** The top part of a body that counts as the head, for arrow and bolt headshots. */
const HEAD_SHARE = 0.2;
const ZAP_TIME = 0.25;
/** Damage over time (Weapon Studio weapons) bites this often, in seconds. */
const DOT_EVERY = 0.5;
/** Health from a vial and a medkit (on Medium), armor from a helmet, and what a health station holds. */
const VIAL = 10;
const MEDKIT = 50;
const HELMET = 25;
const MEDIC_CHARGE = 100;
/** Disable Gore: props tagged with one of these are not drawn (unless in the way). */
const GORE_TAGS = ['blood', 'gore'];
/** How each flying shot looks: its picture (with frame numbers when it has more than one), size and brightness. */
const SHOT_LOOKS: Record<ShotKind, { tex: string; frames: number; size: number; light: number }> = {
  rocket: { tex: 'fx_rocket', frames: 1, size: 0.24, light: 2.2 },
  grenade: { tex: 'fx_grenade', frames: 1, size: 0.18, light: 1.4 },
  plasma: { tex: 'fx_plasma', frames: 2, size: 0.3, light: 3 },
  arrow: { tex: 'fx_arrow', frames: 1, size: 0.34, light: 1.3 },
  quarrel: { tex: 'fx_quarrel', frames: 1, size: 0.28, light: 1.3 },
};
/** Shots that pass just above or below an enemy still hit it (height steps); helps with mouse and touch aiming. */
const AIM_HELP = 2.5;
/** The same for flying shots (rockets, plasma, arrows, bolts), a little less: a level shot still hits a low Skitter or Hellhound. */
const SHOT_HELP = 1.5;
/** Online: most effects a guest keeps from the host's snapshots, how far a guest may be from what it takes or uses (cells), and horde corpses kept. */
const MAX_NET_EFFECTS = 300;
const NET_REACH = 2.5;
const MAX_CORPSES = 24;
/**
 * Online, the host's own idea of each guest: how much faster than a run its place may move (lag comes in bursts),
 * plus cells; how long an event waits for the guest to get there, and how many wait per guest; most rockets a guest
 * has in the air; how long a weapon or ammo drop nobody takes stays in horde and deathmatch, and most of them.
 */
const NET_SPEED_SLACK = 1.1;
const NET_STEP_SLACK = 0.4;
/** Online: seconds of late states (or shots) that may come at once; where everyone was, every so often, for so many times (guests' late hits). */
const NET_LAG = 0.35;
/** NET builder: how close (cells) a co-op player stands to a downed team mate to revive them with Use (spec §7.5). */
const REVIVE_REACH = 1.6;
const NET_FIRE_SLACK = 0.35;
/** Seconds of play with no step towards the next goal before the way to it shows (help for a player who is stuck). */
const STUCK_AFTER = 150;
const NET_TRAIL_EVERY = 0.05;
const NET_TRAIL = 18;
const NET_HOLD = 3;
const NET_HELD_MAX = 40;
const NET_ROCKETS_MAX = 12;
/** Online: seconds a door counts as still as open as it was, for guests' moves (their states come late). */
const NET_DOOR_LATE = 1;
const DROP_LIFE = 60;
const MAX_DROPS = 40;

export interface Controls {
  /** −1 … 1: backwards / forwards. */
  forward: number;
  /** −1 … 1: left / right. */
  strafe: number;
  /** −1 … 1: turn left / right (keyboard). */
  turn: number;
  /** −1 … 1: look down / up (keyboard: the arrow keys in the alternative layout). */
  pitch?: number;
  run: boolean;
  /** Fire held down. */
  fire: boolean;
  /** Aim held down (right mouse button or Q, the phone's aim button, a controller's left trigger). */
  aim?: boolean;
  /** −1 … 1: swim down / up in deep water (C or Ctrl / Space held). */
  rise?: number;
}

/** One-off actions (pressed, not held), for simulate() and tests. */
export interface Actions {
  use?: boolean;
  jump?: boolean;
  reload?: boolean;
  /** Switch to this weapon if the player has it. */
  weapon?: WeaponId;
  /** Next (1) or previous (−1) weapon the player has. */
  cycle?: 1 | -1;
  lookX?: number;
  lookY?: number;
}

/** What the on-screen display shows. */
export interface Hud {
  floorName: string;
  prompt: string | null;
  health: number;
  armor: number;
  weapon: WeaponId;
  weaponName: string;
  /** Rounds in the magazine, or null for the knife. */
  ammo: number | null;
  magazine: number;
  /** Spare rounds for this weapon, or null for the knife. */
  reserve: number | null;
  reloading: boolean;
  owned: WeaponId[];
  keys: KeyColor[];
  dead: boolean;
  /** Power-ups working now: seconds left (null: until the end of the round, or `until`: 'game' for the rest of the game). */
  powers: { id: PowerId; name: string; left: number | null; until?: 'wave' | 'match' | 'game' }[];
  /** The screen tint of the strongest power-up working now (a CSS colour). */
  tint: string | null;
  /** A boss fighting the player: its name and how much health it has left (0 to 1). */
  boss: { name: string; health: number } | null;
  /** The flashlight (null: the game has none): on or off, and the battery left (0 to 1; null: it never runs out). */
  torch: { on: boolean; battery: number | null; charging: boolean } | null;
  /** Aiming down the sights: how far (0 to 1, in tenths), the style, and whether it is a scope. Null: not aiming. */
  aim: { t: number; style: AimStyle; scope: boolean } | null;
  /** The weapon can aim now (the phone shows its aim button). */
  canAim: boolean;
  /** A bow being drawn: how far, 0 to 1 in tenths (null: not drawing). */
  draw: number | null;
  /** Breath left underwater, 0 to 1 in twentieths (null: breathing freely, full). */
  breath: number | null;
  /** Alone: the checkpoint the player can go back to after dying (0: none reached yet). */
  checkpoint?: number;
}

/** RND-17: a door open less than this much (of its height) stops lamp light. */
const DOOR_LIGHT_GAP = 0.25;

interface DoorState {
  x: number;
  y: number;
  column: number;
  floor: number;
  bottom: number;
  top: number;
  key: KeyColor | null;
  /** Opens only from a linked switch or button. */
  remote: boolean;
  texture: string;
  axis: 'x' | 'y' | null;
  open: number;
  target: 0 | 1;
  wait: number;
  /** Kept open by a switch that is on. */
  held: boolean;
}

interface Sprite {
  x: number;
  y: number;
  z: number;
  texture: string;
  size: number;
  light: number;
  body?: Body;
  /** The placed object it comes from (decorations). */
  id?: string;
  /** A library prop: how it is shown (see drawProp). */
  prop?: PropLook;
}

/** A library prop in the world. */
interface PropLook {
  def: Prop;
  /** Its facing (radians): which of its five views the player sees, and which way a floor prop lies. */
  yaw: number;
  /** A wall prop: the wall it hangs on (the cell and the direction of the wall from it). */
  wall: { x: number; y: number; dx: number; dy: number } | null;
  /** A ceiling prop: the ceiling's height (height steps). */
  ceil: number;
  /** A ceiling prop under the open sky (no ceiling): a flat ceiling picture is then not drawn. */
  open?: boolean;
}

/** A sign or a computer screen on a wall. */
interface WallItem {
  id: string;
  kind: 'sign' | 'terminal' | 'charger' | 'medic';
  x: number;
  y: number;
  dx: number;
  dy: number;
  floor: number;
  /** Floor height of its cell, height steps. */
  z: number;
  light: number;
  /** Texture: a sign's tile prefix, or the terminal picture. */
  tex: string;
  /** Size in map units, and how high its bottom edge is above the floor. */
  w: number;
  h: number;
  base: number;
  doc: string | null;
  /** A health station: health it still holds. */
  charge?: number;
}

/** A sign standing on a post (drawn facing the player, like other sprites). */
interface Post {
  id: string;
  x: number;
  y: number;
  z: number;
  light: number;
  prefix: string;
  size: number;
}

/** Something on the floor the player can use: a document, an artifact or a computer. */
interface Usable {
  id: string;
  type: 'document' | 'artifact' | 'computer' | 'npc';
  x: number;
  y: number;
  z: number;
  light: number;
  sprite: string;
  size: number;
  doc: string | null;
  artifact: ArtifactInfo | null;
  gone: boolean;
  body?: Body;
  /** A person to talk to: who, what they say, and how they look. */
  npc?: { name: string; dialogue: string | null; color: number; own: string | null; yaw: number; creature: string | null };
}

/** CKRT (CKP-25, CKP-29): the world at a moment, to tell whether anything happened since (Game.changedSince). */
interface WorldMark {
  mark: string;
  life: number;
  doors: number[];
}

interface Pickup {
  id: string;
  type: ThingType;
  x: number;
  y: number;
  /** Floor height under it, in height steps. */
  z: number;
  sprite: string;
  light: number;
  taken: boolean;
  /** Dropped by an enemy: gives this much, and does not count towards the items score. */
  amount?: number;
  dropped?: boolean;
  /** Lying on a lift: it rides along. */
  lift?: LiftState;
  /** PWR: a power-up's own duration (a generated map's), instead of the game settings'. */
  lasts?: PowerDuration;
}

interface Barrel {
  id: string;
  x: number;
  y: number;
  z: number;
  light: number;
  health: number;
  gone: boolean;
  /** Seconds until it goes off (caught in another blast); -1 when not lit. */
  fuse: number;
  body: Body;
  lift?: LiftState;
  /** Who set it off (fighter slot), for the score. */
  owner?: number;
}

/** Host: a guest as the host believes it (see Game.netTrust). */
interface NetTrust {
  x: number;
  y: number;
  z: number;
  /** When the place was last worked out (see netNow), and how far it may still go now (cells). */
  at: number;
  room: number;
  /** Dead as far as the host knows, since when (see netNow), and brought back by the host (horde): coming back may jump to a start. */
  dead: boolean;
  deadAt: number;
  revived: boolean;
  /** When the host last hurt it (who did is Fighter.lastHurtBy). */
  hurtAt: number;
  /** Weapons it started with or took here, and its ammunition of each kind (counted by the host: never less than it has). */
  owned: Set<WeaponId>;
  ammo: Record<AmmoType, number>;
  /** Power-ups the host saw it take, and until when they last. */
  powers: Map<'damage' | 'berserk' | 'speed', number>;
  /** Its latest shots (by number): the weapon, and how many pellets hit. */
  fired: Map<number, { w: WeaponId; hits: number }>;
  /**
   * Its latest shot (which weapon, when) and the latest of each weapon, each with the seconds by which shots may still
   * come early (late ones that arrive together; it fills again while it waits longer than it must).
   */
  shot: { w: WeaponId | null; at: number; early: number };
  shotOf: Map<WeaponId, { at: number; early: number }>;
  /** Where its latest state said it was. */
  said: { x: number; y: number };
  /** Falling or on a jump: how fast it goes up (height steps a second; 0 on the ground). */
  vz: number;
  /** How many times more ammunition it may carry (a backpack the host saw it take). */
  backpack: number;
  /** NET: a team mate revived it where it lay (co-op): it may stand up there (not only at a start). */
  up?: boolean;
}

interface Teleporter {
  id: string;
  x: number;
  y: number;
  z: number;
  light: number;
  /** Where it sends the player: a teleport destination's id. */
  to: string | null;
  /** Standing on a lift: it rides along. */
  lift?: LiftState;
}

interface TeleportDest {
  id: string;
  x: number;
  y: number;
  floor: number;
  angle: number;
}

/**
 * A bullet puff, an explosion, a splash of blood or a fireball bursting, in world units (y up).
 * Each kind is drawn with its own `fx_<kind><frame>` pictures (see effects.ts FX_LOOKS); 'none' (a
 * creature that does not bleed) is never drawn.
 */
interface Effect {
  // prettier-ignore
  kind: 'puff' | 'boom' | 'blood' | 'ichor' | 'oil' | 'paintb' | 'paintg' | 'pballb' | 'pballg' | 'fire' | 'tele' | 'splinter' | 'zap' | 'splash' | 'ripple' | 'bubble' | 'none' | 'sparks' | 'dust' | 'dirt' | 'glass' | 'powder' | 'acid' | 'frost' | 'magic' | 'shield' | 'smoke' | 'debris' | 'ember' | 'blast' | 'trail' | 'casing' | 'shell' | 'bigcase' | 'cell' | 'core' | 'shard' | 'arc' | 'flame' | 'steam' | 'drip' | 'bleed' | 'heal' | 'sparkle' | 'leaf' | 'mist' | 'gas' | 'gloom' | 'lava' | 'spark' | 'ghost' | 'shade' | 'wisp' | 'curse' | 'holy';
  x: number;
  y: number;
  z: number;
  age: number;
  /** Splashes: the water's colour. */
  c?: WaterColor;
  /** Bubbles: the water's surface (world units), where they stop. */
  top?: number;
  /** Moving effects (debris, sparks, casings, drops, leaves): velocity in world units per second (vy up). */
  vx?: number;
  vy?: number;
  vz?: number;
  /** Size times the kind's usual size (1 when absent). */
  s?: number;
  /** How long it lasts, seconds (the kind's usual time when absent). */
  life?: number;
  /** A falling drop or a casing: its age when it landed (undefined while it flies). */
  land?: number;
  /** A number 0 … 1 of its own (spin, flutter, which way it drifts). */
  r?: number;
  /** A thrown-out case (effects.ts eject): its own gravity and bounce, how fast it tumbles, silent, and whether it has clinked. */
  g?: number;
  b?: number;
  sp?: number;
  q?: boolean;
  k?: boolean;
}

interface Rocket {
  x: number;
  y: number;
  /** Height in height steps. */
  z: number;
  /** Map units per second (vz in height steps per second). */
  vx: number;
  vy: number;
  vz: number;
  age: number;
  /** Map units flown. */
  flown: number;
  /** Who fired it (fighter slot). */
  owner: number;
  /** What flies: a rocket (when absent), a bouncing grenade, a plasma bolt, an arrow or a crossbow bolt. */
  kind?: ShotKind;
  /** The weapon that fired it (the rocket launcher when absent). */
  weapon?: WeaponId;
  /** Damage on a direct hit, worked out when it was fired (arrows, bolts, plasma). */
  damage?: number;
  /** How many times harder its blast hits others: the shooter's damage boost when it was fired (1 when absent). */
  boost?: number;
  /** How fast it falls, height steps per second per second. */
  gravity?: number;
  /** How many more bodies it can pass through, and the ones it already went through. */
  pierce?: number;
  through?: string[];
}

/** What a weapon's shot is when it flies (in snapshot order: the index goes over the network). */
const SHOT_KINDS = ['rocket', 'grenade', 'plasma', 'arrow', 'quarrel'] as const;
type ShotKind = (typeof SHOT_KINDS)[number];

interface Fireball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  damage: number;
  /** A boss rocket: it bursts with a blast. */
  rocket?: boolean;
  /** An energy bolt (the Stalker's): faster, and it zaps instead of burning. */
  bolt?: boolean;
}

interface SwitchState {
  id: string;
  type: 'switch' | 'button';
  /** The cell it is in; it hangs on the wall in direction (dx, dy). */
  x: number;
  y: number;
  dx: number;
  dy: number;
  floor: number;
  /** Floor height of its cell, height steps. */
  z: number;
  on: boolean;
  /** Seconds a pressed button stays pushed in. */
  pressed: number;
  doors: DoorState[];
  /** Lifts it calls (a switch that is on keeps them at the far end). */
  lifts: LiftState[];
  exit: boolean;
  light: number;
}

interface ExitPad {
  x: number;
  y: number;
  z: number;
  light: number;
  /** Standing on a lift: it rides along. */
  lift?: LiftState;
}

/** A checkpoint in the world: its number (1..N on the map), and where the player comes back facing. */
interface CheckpointPad extends ExitPad {
  id: string;
  n: number;
  floor: number;
  /** Degrees: 0 east, 90 south. */
  angle: number;
}

/**
 * The checkpoint reached with the highest number. Alone: `save` is the game as it was then (the player
 * standing on it, facing its way), what "Back to Checkpoint N" loads. Co-op: no save; players who die come
 * back there.
 */
/** SPWN: which way a player was being put somewhere (the spawn safety log: game.spawnChecks()). */
export type SpawnPathway =
  | 'start'
  | 'quickload'
  | 'checkpoint'
  | 'persistent'
  | 'match-start'
  | 'respawn'
  | 'late-join'
  | 'teleporter'
  | 'bot-teleporter'
  | 'revive'
  | 'catch-up'
  | 'event';

/** SPWN: one spawn check: where was asked, whether it was safe, where the player went and how long the check took. */
export interface SpawnRecord {
  pathway: SpawnPathway;
  /** Game time. */
  time: number;
  asked: { floor: number; x: number; y: number };
  /** Why the spot asked for was not safe (empty: it was). */
  reasons: SpawnReason[];
  /** 'safe': as asked; 'moved': the nearest safe spot; 'fallback': another place (see note); 'none': nothing safe found. */
  result: 'safe' | 'moved' | 'fallback' | 'none';
  to: { floor: number; x: number; y: number; z: number } | null;
  steps: number;
  tried: number;
  /** Milliseconds the check took. */
  ms: number;
  note?: string;
}

/** SPWN: spawn checks kept (the newest), so a long match does not keep more and more. */
const SPAWN_LOG_MAX = 200;

/**
 * SPWN: what a saved or revived spot may have that does not make it unsafe (the player stood there themselves). A floor
 * that hurts is not one of them: they are moved off it (the owner's rule: never spawned in a hazard).
 */
const KEPT_SPOT_OK: readonly SpawnReason[] = ['deep_water', 'doorway', 'window', 'lift', 'pit', 'no_floor'];

/** SPWN (SPW-17): Persistent World Respawn: enemies this near the comeback (cells) lose track of the player. */
const COMEBACK_CALM_RANGE = 8;
/** SPWN (SPW-17): seconds before those enemies look for the player again. */
const COMEBACK_LOOK_AGAIN = 3;
/** SPWN (SPW-17): seconds the player cannot be hurt after coming back (firing or using something ends it sooner). */
const COMEBACK_SAFE = 2;

export interface ActiveCheckpoint {
  n: number;
  id: string;
  save: QuickSave | null;
}

/** Where a shot or a rocket stopped. */
export interface Hit {
  x: number;
  y: number;
  /** Height in height steps. */
  z: number;
  /** Distance travelled, map units. */
  dist: number;
  /** It flew out into the open sky (no puff). */
  sky: boolean;
  /** The enemy it hit, if any. */
  enemy?: string;
}

/** What the player takes from one map to the next. */
export interface PlayerCarry {
  health: number;
  armor: number;
  owned: WeaponId[];
  mags: Record<WeaponId, number>;
  reserve: Record<AmmoType, number>;
  weapon: WeaponId;
  /** Carries this many times more ammunition (a backpack). */
  backpack?: number;
  /** Flags turned on by dialogues and events (they last for the whole game). */
  flags?: string[];
  /** Keys a story "give" handed over as the map ended (an answer that gives a key and goes to another map): they come along. */
  keys?: KeyColor[];
  /** PWR: timed power-ups working that last the entire game: they come along to every later map. */
  powers?: PowerId[];
  /** Online co-op host: what each guest (by slot) had to shoot with at the end of the map, as the host counted it. */
  guests?: Record<number, { owned: WeaponId[]; ammo: Record<AmmoType, number>; backpack?: number }>;
}

/** A quick save (F5): everything that changes while playing one map. Kept in memory; F9 goes back to it. */
export interface QuickSave {
  level: string;
  time: number;
  playTime: number;
  player: PlayerState;
  health: number;
  armor: number;
  owned: WeaponId[];
  mags: Record<WeaponId, number>;
  reserve: Record<AmmoType, number>;
  weapon: WeaponId;
  keys: KeyColor[];
  backpack: number;
  /** Seconds left (-1: until the end of the map). */
  powers: [PowerId, number][];
  kills: number;
  itemsTaken: number;
  secrets: number[];
  seen: Uint8Array[];
  mapRevealed: boolean;
  ambient: number | null;
  hidden: string[];
  enemies: Omit<Enemy, 'def' | 'stats' | 'body' | 'attack' | 'leap'>[];
  /** ENM-16: enemies an event hid, as they were when hidden (dead, hurt, where they stood). Older saves: none. */
  hiddenEnemies?: Omit<Enemy, 'def' | 'stats' | 'body' | 'attack' | 'leap'>[];
  pickups: (Omit<Pickup, 'lift'> & { lift: number })[];
  /** CKRT: each door with its place (floor index, cell) to find it by; older saves: by its place in the list. */
  doors: { floor?: number; x?: number; y?: number; open: number; target: 0 | 1; wait: number; held: boolean }[];
  switches: { id: string; on: boolean }[];
  /** CKRT: each lift with a cell of it (floor index, cell) to find it by; older saves: by its place in the list. */
  lifts: { floor?: number; x?: number; y?: number; pos: number; target: number; wait: number; held: boolean }[];
  /** fuse: seconds until a lit barrel goes off, -1 when not lit (older saves: none). */
  barrels: { id: string; gone: boolean; health: number; fuse?: number }[];
  /** The flashlight, the breath left under water (seconds) and what each health station holds (older saves: none). */
  torch?: { on: boolean; battery: number };
  air?: number;
  stations?: { id: string; charge: number }[];
  usables: string[];
  read: string[];
  collected: string[];
  flags?: string[];
  story: ReturnType<StoryRunner['save']>;
  /** The music an event changed to (null: none); missing: the map's own. */
  music?: string | null;
  /** The checkpoint reached then (older saves and none reached: missing). */
  checkpoint?: ActiveCheckpoint;
  /** CKRT (CKP-2): the objectives done then, by id (older saves: missing, worked out again from the map). */
  objectives?: string[];
}

/** What the automap (Tab) draws for the floor the player is on. */
export interface AutomapView {
  floor: number;
  x: number;
  y: number;
  yaw: number;
  /** 1 for each cell of this floor the player has seen. */
  seen: Uint8Array;
  /** The computer map: show everything. */
  revealed: boolean;
  /** axis 'x': people pass through it east-west, so it is drawn north-south. */
  doors: { x: number; y: number; open: number; key: KeyColor | null; axis: 'x' | 'y' | null }[];
  exits: { x: number; y: number }[];
  teleporters: { x: number; y: number }[];
  /** Lift cells (any lift on this floor). */
  lifts: { x: number; y: number }[];
}

/** The end-of-map score. */
export interface LevelStats {
  kills: number;
  enemies: number;
  items: number;
  itemsTotal: number;
  secrets: number;
  secretsTotal: number;
  /** Seconds played. */
  time: number;
}

export interface GameOptions {
  preset: Preset;
  /** null: follow the map's setting. */
  rain: boolean | null;
  /** The creator's "Players can jump" setting (defaults to the project settings). */
  allowJump?: boolean;
  /** The project's game settings: difficulty, weapons, enemies, starting ammo. */
  settings?: GameSettings;
  difficulty?: Difficulty;
  /** Health, weapons and ammo brought from the previous map. */
  carry?: PlayerCarry | null;
  /** Extra pictures: the creator's own pixel art (textures and decorations). */
  images?: GameImage[];
  /** The creator's sky pictures by asset id (Environment.skyPicture): the map's one replaces the drawn sky. */
  skies?: GameImage[];
  /** The creator's own sound files, by asset id: replacements for game sounds and map music. */
  audio?: ReadonlyMap<string, Uint8Array>;
  /** Music made in the app, by asset id: recipes rendered when they are needed. */
  tunes?: ReadonlyMap<string, MusicRecipe>;
  /** The player's Music switch (default on). */
  music?: boolean;
  /** How many cells one repeat of each of the creator's textures covers (only those not 1). */
  textureScales?: Readonly<Record<string, number>>;
  /** Frames and animations of the creator's sprite sheets, by asset id (their frames are in `images` as "id#n"). */
  sheets?: Readonly<Record<string, SpriteSheet>>;
  /** The project's documents and story sequences (for computers, notes and events). */
  story?: Story;
  /** What to keep from `carry` (default: everything). */
  keep?: CarryRules;
  /** Music and sound-effect volume, 0 to 1 (default 1). */
  volumes?: { music: number; sfx: number };
  /** The player's environmental audio choices (Options → Sound): reverb, 3D sound, quality, ambience. */
  audioPrefs?: Partial<EnvPrefs>;
  /** The creator's own textures' names, by asset id (what they are made of, for the environmental audio). */
  textureNames?: Readonly<Record<string, string>>;
  /** The player's Head bob switch (default on). Off, shots kick the view half as much. */
  bob?: boolean;
  /** The player's Calm screen choice (default off): shots never kick the view and the weapon moves less. */
  calm?: boolean;
  /** The player's Disable Gore choice (default off): no blood shows (a hit shows as a puff), nor blood decorations and walls. */
  noGore?: boolean;
  /** The player's Paintball Mode choice (default off): guns, bows, crossbows and plasma shoot blue and green paint balls (only the look). */
  paintball?: boolean;
  /** A multiplayer game (deathmatch, team, co-op, horde), offline with bots or online. */
  match?: MatchSetup;
  /** CKRT: this playthrough's checkpoint behavior (the pause menu's choice, kept for Continue); missing: the game settings'. */
  checkpointRespawn?: CheckpointRespawn;
}

/** The clothes colour of a person to talk to (an index into the multiplayer colours). */
function npcColor(t: Thing): number {
  const c = typeof t.props.color === 'number' ? Math.round(t.props.color) : 7;
  return Math.max(0, Math.min(7, c));
}

export interface GameState {
  /** Help for a player who is stuck (owner spec Stage 4.5): the next goal while the way to it shows, else null. */
  stuck?: { kind: StuckRoute['goal']['kind']; label: string; floor: number; x: number; y: number; z: number; steps: number; asked: boolean } | null;
  x: number;
  y: number;
  z: number;
  floor: number;
  floorName: string;
  yaw: number;
  pitch: number;
  onGround: boolean;
  paused: boolean;
  rain: boolean;
  rainDrops: number;
  preset: Preset;
  quads: number;
  doors: { x: number; y: number; floor: number; open: number }[];
  frames: number;
  eyeZ: number;
  vz: number;
  allowJump: boolean;
  health: number;
  armor: number;
  dead: boolean;
  weapon: WeaponId;
  owned: WeaponId[];
  ammo: number | null;
  /** Spare ammunition: the game's own eight kinds, and a thrown kind (rocks, javelins…) only when a weapon the player has uses it or they carry some. */
  reserve: AmmoReadout;
  reloading: boolean;
  switching: boolean;
  shots: number;
  lastHit: Hit | null;
  /** Bullet marks on walls, floors and ceilings (a puff, sparks, dust, chips…). */
  puffs: number;
  explosions: number;
  blood: number;
  /** Effects and weather now: effects by kind, placed effects running, what was made so far, specks drawn, the fear effect, the weather. */
  /**
   * Weapon feel now (src/project/feel.ts): the view's kick in degrees (up, right), the shots of the string being fired,
   * cases still due out, spent cases held in the weapon in hand (a revolver's), and how much the view may kick (0 … 1).
   */
  recoil: { up: number; side: number; string: number; pending: number; spent: number; view: number };
  fx: {
    kinds: Record<string, number>;
    emitters: Record<string, number>;
    made: Record<string, number>;
    points: number;
    tracers: number;
    fear: number;
    weather: { kind: string; strength: number; particles: number; wind: number; strikes: number; flash: number; outside: number };
  };
  rockets: number;
  fireballs: number;
  /** `z`: the height it is at (in deep water it floats at the top). */
  pickups: { type: ThingType; x: number; y: number; z: number; taken: boolean }[];
  /** `frame`: the built-in picture (e.g. "walk2_r0"), or the creator's own one ("spr_x#3") when Looks gives it one; `flip`: drawn mirrored. */
  enemies: {
    id: string;
    type: EnemyId;
    x: number;
    y: number;
    z: number;
    health: number;
    mode: string;
    awake: boolean;
    sees: boolean;
    frame: string;
    flip: boolean;
    /** Its picture for this frame is loaded (not the checkerboard). */
    loaded: boolean;
    /** It counts as an enemy (classic, hostile or defensive). */
    counts: boolean;
  }[];
  /** Library props on the map: the picture shown now (a view of it), and whether it is loaded. */
  props: { id: string; art: string; mount: string; texture: string; flip: boolean; loaded: boolean; onWall: boolean; light: number }[];
  /** The last 24 library creature voices, oldest first, as "creature id:kind" (alert, attack, pain, death, idle). */
  voices: string[];
  switches: { type: 'switch' | 'button'; x: number; y: number; on: boolean }[];
  keys: KeyColor[];
  difficulty: Difficulty;
  kills: number;
  finished: boolean;
  stats: LevelStats;
  /** Sound: which game sounds use the creator's recordings, the last sound played, the map's music. */
  audio: {
    on: boolean;
    custom: SoundId[];
    last: { id: SoundId; custom: boolean } | null;
    played: number;
    /** The last 16 sounds, oldest first. */
    recent: SoundId[];
    /** The last few weapon sound presets played for shots of weapon library weapons, oldest first. */
    shots: string[];
    music: 'none' | 'loading' | 'playing';
    musicOn: boolean;
    /** Music made in the app: which layer is playing (0 calm, 1 tension, 2 fight; -1 not a made tune) and the stings played. */
    musicLayer: -1 | 0 | 1 | 2;
    layersReady: boolean;
    stings: StingerId[];
    /** Environmental audio: the room the player is in, its reverb, the last sounds placed (null: no sound yet). */
    env: ReturnType<GameAudioEnv['probe']> | null;
  };
  /** The weapon picture drawn last frame, e.g. "pistol/fire1" (null when none). */
  viewFrame: string | null;
  /** That picture is loaded and drawn (false while a weapon given during play is still loading). */
  viewFrameLoaded: boolean | null;
  /** Weapon library pictures still loading (a weapon given during play). */
  picturesLoading: number;
  lifts: { floor: number; x: number; y: number; pos: number; low: number; high: number; moving: boolean }[];
  barrels: { id: string; x: number; y: number; gone: boolean; health: number }[];
  teleporters: { id: string; x: number; y: number; to: string | null }[];
  /** The checkpoint reached with the highest number (0: none yet). */
  checkpoint: number;
  /** The map's checkpoints in this mode (none in deathmatch and horde), and whether each is lit (reached, or passed by a higher one). */
  /** `look`: how checkpoints look on this map (QA2-9: its theme, checkpointStyle.ts). */
  checkpoints: { id: string; n: number; x: number; y: number; floor: number; lit: boolean; look: CheckpointStyle }[];
  powers: { id: PowerId; left: number | null; lasts?: 'round' | 'game' }[];
  secrets: { found: number; total: number };
  hazard: HazardKind | null;
  /** The player and water: in it (wading or swimming), swimming, head under, breath left (seconds), its colour, sound muffled. */
  water: { in: boolean; deep: boolean; swimming: boolean; under: boolean; breath: number; color: WaterColor | null; muffled: boolean };
  /** The most of each kind in `reserve` the player can carry now. */
  maxAmmo: AmmoReadout;
  mapRevealed: boolean;
  /** The flashlight (null when the game has none): on or off, and its battery from 0 to 1. */
  torch: { on: boolean; battery: number; charging: boolean } | null;
  /** How far a bow is drawn now, 0 to 1 (0 when not drawing). */
  draw: number;
  /** Aiming down the sights: how far raised (0 to 1) and how many times closer the view is. */
  aim: { t: number; zoom: number };
  /**
   * Shots flying now: rockets, grenades, plasma, arrows and crossbow bolts. `weapon`: the weapon that fired it
   * (when not the rocket launcher); `picture`: a thrown weapon's picture drawn for it.
   */
  shotsFlying: { kind: string; x: number; y: number; z: number; weapon?: WeaponId; picture?: string }[];
  /** The last arrow or bolt of the player's that hit the head ('head') or critically ('crit'). */
  lastShotNote: 'head' | 'crit' | null;
  /** Recharge and health stations: health left in each health station. */
  stations: { id: string; kind: 'charger' | 'medic'; charge: number | null }[];
  /** Story: events that have happened, documents read and artifacts taken (object ids), the cutscene playing, hidden objects. */
  story: {
    fired: string[];
    read: string[];
    collected: string[];
    cutscene: string | null;
    /** The dialogue line on screen, and the flags that are on. */
    dialogue: DialogueView | null;
    flags: string[];
    hidden: string[];
    /** How dark a "Change the darkness" made the map, in % (0: as built). */
    darkness: number;
    walls: number;
    usables: number;
    posts: number;
  };
}

/** A small, fast random number generator with a fixed start, so games replay the same way. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Every weapon (the game's own and the weapon library's) with the creator's numbers. */
function weaponDefs(settings: GameSettings): Record<WeaponId, WeaponDef> {
  const out = {} as Record<WeaponId, WeaponDef>;
  for (const w of ALL_WEAPON_IDS) {
    const s = weaponSettingsOf(settings, w);
    out[w] = {
      ...WEAPONS[w],
      damage: s.damage,
      rate: 1 / s.shotsPerSecond,
      magazine: isMelee(w) ? 0 : s.magazine,
      reload: isMelee(w) ? 0 : s.reload,
      range: s.range,
    };
    // A melee weapon's heavy attack grows with its damage as the creator set it.
    const hv = WEAPONS[w].heavy;
    if (hv) out[w].heavy = { ...hv, damage: Math.round((hv.damage * s.damage) / Math.max(1, WEAPONS[w].damage)) };
    const ar = s.archery;
    const base = WEAPONS[w].projectile;
    if (ar && base) {
      // Bows hold one arrow at a time: the "reload" is nocking the next one.
      if (ar.draw > 0) out[w].magazine = 1;
      out[w].archery = ar;
      out[w].spread = (ar.spread * Math.PI) / 180;
      out[w].projectile = { ...base, speed: ar.speed };
    }
    // Its feel (recoil, cases, handling) with the creator's changes on top (only what they changed is kept).
    const feel = out[w].feel;
    if (s.feel && feel) out[w].feel = resolveFeel(feel, s.feel);
  }
  return out;
}

/** "a zombie", "an assault rifle". */
const aName = (name: string): string => (/^[aeiou]/i.test(name) ? 'an ' : 'a ') + name.toLowerCase();
/** Enemy modes by number (for messages between computers). */
const ENEMY_MODES: readonly EnemyMode[] = ['idle', 'chase', 'attack', 'pain', 'dead', 'wander', 'flee'];
/** Big creatures walk the map as if this wide, so they fit through one-cell doorways. */
const WALK_RADIUS = 0.45;

/** ADROP: the ammo pickup object for each kind of ammunition (what an enemy's ammo pack looks like and gives). */
const AMMO_THING = new Map(THINGS.filter((t) => t.ammo && t.type.startsWith('ammo_')).map((t) => [t.ammo!, t.type]));

/** ADROP: a steady number 0..99 for a name (FNV-1a): which enemies drop ammo is the same in every replay and for every player. */
const percentOf = (name: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  return (h >>> 0) % 100;
};

/** A steady pseudo-random number in 0..1 for a seed (visual flicker; the same every run). */
const hash01 = (n: number): number => {
  const x = Math.sin(n) * 43758.5453;
  return x - Math.floor(x);
};

/** Sleeve colour for deathmatch and team games: the colour the others see this player in (team's, or own). Null elsewhere. */
function sleeveColour(setup: { mode: string; localSlot: number; roster: { slot: number; color: number; team: number }[] } | null | undefined): string | null {
  if (!setup || (setup.mode !== 'deathmatch' && setup.mode !== 'team')) return null;
  const mine = setup.roster.find((r) => r.slot === setup.localSlot);
  return PLAYER_COLORS[fighterColor({ team: mine?.team ?? -1, color: mine?.color ?? 0 } as Fighter)];
}

export class Game {
  readonly space: Space;
  readonly renderer: Renderer;
  readonly player: PlayerState;
  readonly settings: GameSettings;
  readonly difficulty: Difficulty;
  readonly rules: DifficultyRules;
  readonly defs: Record<WeaponId, WeaponDef>;
  private mover: Mover;
  /** Online, a guest: walks with no doors while one the host shut late is on it (see walkMover). */
  private doorFreeMover: Mover | null = null;
  private nav: Nav;
  private brain: EnemyBrain;
  private doors: DoorState[] = [];
  private doorsByColumn = new Map<number, DoorState[]>();
  private sprites: Sprite[] = [];
  private decorations: Sprite[] = [];
  private pickups: Pickup[] = [];
  private enemies: Enemy[] = [];
  private switches: SwitchState[] = [];
  private exits: ExitPad[] = [];
  private checkpoints: CheckpointPad[] = [];
  /** The checkpoint reached with the highest number (null: none yet). */
  private checkpoint: ActiveCheckpoint | null = null;
  /** Each checkpoint's number on this map (by thing id). */
  private checkpointNumbers: Map<string, number> | null = null;
  /** CKRT (CKP-5): a checkpoint reached while it could not be saved (a dialogue being said): taken once it can be. */
  private cpWaiting: CheckpointPad | null = null;
  /** CKRT (CKP-25): when it was crossed: the world (worldMark), the player's health plus armor, and every door's target. */
  private cpWaitMark: WorldMark | null = null;
  /**
   * CKRT (CKP-29): a Persistent World Respawn comeback while the game could not be kept (a line being said): where it put
   * the player and the world then. The checkpoint's record is brought up to date once the line is over, if nothing
   * happened meanwhile (else the record before stays: a whole game, never one the player was not in).
   */
  private recordDue: { id: string; x: number; y: number; z: number; yaw: number; mark: WorldMark } | null = null;
  /** CKRT (CKP-1): online guest: when it last told the host it was on each checkpoint (game time, by id). */
  private cpAsked = new Map<string, number>();
  /** CKRT (blocks 5 and 6): what dying alone does in this playthrough: Normal Checkpoints or Persistent World Respawn. */
  private respawnBehavior: CheckpointRespawn = 'normal';
  /** CKRT (CKP-7): co-op, every person in the team was down at once last step. */
  private teamWiped = false;
  /** CKP-31: co-op host, each person up (alive and still in the game) last step, and where those down went down. */
  private lockUp = new Map<Fighter, boolean>();
  private lockDown = new Map<Fighter, SpawnAt>();
  /** CKRT (Persistent World Respawn): the doorways the player walked through lately ("floor:x:y"), the latest first. */
  private doorsPassed: string[] = [];
  private effects: Effect[] = [];
  /** Placed effects, casings, tracers and the fear effect (effects.ts); the map's weather (weather.ts). */
  private fx: Effects;
  private weather: Weather;
  private rockets: Rocket[] = [];
  private fireballs: Fireball[] = [];
  private dynamic = new MeshBuilder(64);
  private blockers: Blocker[] = [];
  private bodies: Body[] = [];
  private playerBody: Body = { x: 0, y: 0, z: 0, r: PLAYER_RADIUS, h: PLAYER_HEIGHT, solid: true, fighter: true };
  /** SPWN: the latest spawn checks (at most SPAWN_LOG_MAX), and how many each pathway made since the game began. */
  private spawnRecords: SpawnRecord[] = [];
  private spawnCounts = new Map<SpawnPathway, number>();
  /** SPWN (SPW-17): game time until which enemies cannot hurt the player just back in Persistent World Respawn (0: none). */
  private comebackSafe = 0;
  readonly controls: Controls = { forward: 0, strafe: 0, turn: 0, run: false, fire: false };
  /** What is aiming down the sights right now (keyboard and mouse, controller, touch): letting go of one leaves the others aiming. */
  private aimBy = new Set<string>();
  /** One input starts or stops aiming; the game aims while any input does. */
  setAim(source: string, on: boolean): void {
    if (on) this.aimBy.add(source);
    else this.aimBy.delete(source);
    this.controls.aim = this.aimBy.size > 0;
  }
  private look = { x: 0, y: 0 };
  private useQueued = false;
  private jumpQueued = false;
  private reloadQueued = false;
  readonly allowJump: boolean;
  private carry: PlayerCarry | null;
  // Player condition and weapons.
  health = MAX_HEALTH;
  armor = 0;
  get dead(): boolean {
    return this.me.dead;
  }
  set dead(v: boolean) {
    this.me.dead = v;
  }
  weapon: WeaponId = 'pistol';
  private owned = new Set<WeaponId>();
  private mags = {} as Record<WeaponId, number>;
  private reserve = { bullets: 0, shells: 0, rockets: 0 } as Record<AmmoType, number>;
  private keys = new Set<KeyColor>();
  private cooldown = 0;
  /** Game time when each weapon put away during its wait between shots is ready again (switching back is no quicker). */
  private restUntil = new Map<WeaponId, number>();
  private reloadLeft = 0;
  /** The reload under way: its whole time (the reload pictures are spread over it), and whether the magazine was empty. */
  private reloadTotal = 0;
  private reloadEmpty = false;
  private dryFired = false;
  private switchTo: WeaponId | null = null;
  /** 0 = weapon up, 1 = fully lowered (while switching). */
  private lowered = 0;
  private anim: { frames: readonly [string, number][]; i: number; t: number } | null = null;
  /** Shots left in the burst being fired (weapon library weapons that fire bursts). */
  private burstLeft = 0;
  /** A semi-automatic weapon fired while fire is still held from that shot: it waits for fire to be let go. */
  private semiHeld = false;
  /** A melee swing on its way (weapon library weapons): seconds until it lands. */
  /** A melee swing on its way: seconds to its next strike, and the gaps between any after it (a dual weapon's other hand). */
  private swing: { left: number; def: WeaponDef; more: number[] } | null = null;
  /** The last few weapon sound presets played for shots (for tests). */
  private shotSounds: string[] = [];
  /** Weapon library weapons whose pictures are loaded (or loading), and how many loads are under way. */
  private packLoaded = new Set<string>();
  private picturesLoading = 0;
  private spin = 0;
  private flash = 0;
  private bob = { phase: 0, amount: 0 };
  /** The player's Head bob switch: the view bobs while walking (the weapon always does). */
  viewBobOn = true;
  /** The player's Calm screen choice: shots never kick the view, and the weapon moves less. */
  calmOn = false;
  /**
   * The player's Disable Gore choice (Options; default off): blood and ichor show as a plain puff, falling blood as water, and
   * blood decorations (not in the way) and bleeding or flesh walls are not drawn. Only the look: damage and deaths as they are.
   */
  noGoreOn = false;
  /**
   * The player's Paintball Mode choice (Options; default off): shots from guns, bows, crossbows and plasma fly as blue and green
   * paint balls and splat paint. Only the look: damage, speed, spread, ammo and hits as they are; rockets, grenades and melee
   * weapons as they are.
   */
  paintballOn = false;
  /** Paintball Mode: which colour the next bullet's ball is (blue and green in turn). */
  private paintNext = 0;
  /**
   * Weapon feel (src/project/feel.ts, each weapon's def.feel): the view's kick (recoil) and the weapon picture's
   * movement. Moved only by game ticks, so it holds still while the game is paused.
   */
  private kick = newFeelState();
  /** Cases due out later: when a pump, bolt or lever is worked, or part way into a reload. Dropped on a switch or a death. */
  private ejects: { left: number; w: WeaponId; n: number; reload: boolean }[] = [];
  /** Spent cases still in a weapon that keeps them (a revolver's cylinder, a break action's barrels) until it reloads. */
  private spent: Partial<Record<WeaponId, number>> = {};
  /** The action being worked after a shot (a small movement): when it started (game time), its length and kind. */
  private cycling: { at: number; len: number; kind: WeaponFeel['action']['action'] } | null = null;
  /** Handling: the weapon lagging behind a turn (px), the facing last tick, the fastest fall while in the air, seconds a bow has been held drawn. */
  private turnLag = 0;
  private lastYaw: number | null = null;
  private fallSpeed = 0;
  private drawnFor = 0;
  /** A draw let down without shooting (reload while drawing): fire must be let go before the next draw. */
  private drawCancelled = false;
  /** The player's flashlight: on or off, and its battery (0 to 1). */
  readonly torch = { on: false, battery: 1 };
  /** Called once a frame before the game moves on (the player reads a controller here). */
  onFrame?: (dt: number) => void;
  /** Aiming down the sights: 0 (hip) to 1 (fully aimed); whether the player wants to; seconds of steady breath left. */
  private aimT = 0;
  private aimWant = false;
  private aimHeldBefore = false;
  private breath = BREATH_TIME;
  /** A bow being drawn, and how far (0 to 1). */
  private drawing = false;
  private drawn = 0;
  /** Arrows and bolts that fell where they hit (for their ids). */
  private shafts = 0;
  /** The last arrow or bolt of the player's that hit the head or critically (tests). */
  lastShotNote: 'head' | 'crit' | null = null;
  /** The recharge station filling the flashlight's battery, if any. */
  private charging: { x: number; y: number } | null = null;
  private shots = 0;
  private lastHit: Hit | null = null;
  private viewFrame: string | null = null;
  /** Gunfire this step: wakes enemies that can hear it. */
  private noise = false;
  /** Explosions this step: they wake enemies near where they went off. */
  private noisesAt: { x: number; y: number; z: number }[] = [];
  private navTimer = 0;
  private enemyMoved = false;
  private rand: () => number = seeded(1);
  // The score.
  private kills = 0;
  private itemsTaken = 0;
  private playTime = 0;
  finished = false;
  /** Where a story "go to" action sends the player when the map ends (null: on, as at the exit). The game shell goes there. */
  leaveTo: GotoTarget | null = null;
  /** The map is over, or ends as soon as the conversation or cutscene playing now is done: the mouse stays free for the score screen. */
  get ending(): boolean {
    return this.finished || this.finishWaiting;
  }
  private raf = 0;
  private last = 0;
  /** Real time not yet turned into game steps. */
  acc = 0;
  time = 0;
  frames = 0;
  paused = false;
  /** For tests: game time only moves through simulate(); the picture keeps being drawn. */
  timeHeld = false;
  rain: boolean;
  private rainPos = new Float32Array(RAIN_DROPS * 4); // x, y, z, speed (world units)
  private rainVerts = new Float32Array(RAIN_DROPS * 8);
  private rainCount = 0;
  /** Sound: the rain's volume, and a filter everything goes through (it muffles sound underwater). */
  private audio: { ctx: AudioContext; gain: GainNode; muffle: BiquadFilterNode; rain?: BiquadFilterNode } | null = null;
  /** Environmental audio (reverb, reflections and echoes from the map, walls and doors in the way): made with the sound. */
  private env: GameAudioEnv | null = null;
  private envPrefs: EnvPrefs = { ...ENV_PREFS };
  private textureNames: Readonly<Record<string, string>> = {};
  /** Footsteps: the walk's last step (half swings of the bob), the fastest fall since leaving the ground. */
  private footStep = 0;
  private stepFall = 0;
  /** Under a roof (the rain is heard through it). */
  private underRoof = false;
  private audioFiles: ReadonlyMap<string, Uint8Array>;
  private sheets: Readonly<Record<string, SpriteSheet>>;
  /** The creator's pictures the game has, with their sizes in pixels. */
  readonly ownImages = new Map<string, [number, number]>();
  /** The own picture each enemy with a Look showed last frame. */
  private drawnLooks = new Map<string, string>();
  /** The person the player is talking to (their own sprite plays its "talk" animation while the dialogue is on). */
  private talkingTo: string | null = null;
  /** Enemies whose own picture is drawn mirrored (a side view seen from the other side). */
  private drawnFlips = new Set<string>();
  private music: {
    src: AudioBufferSourceNode;
    gain: GainNode;
    /** A made tune: its recipe, when its loop started, and the tension and fight layers once made. */
    tune?: { recipe: MusicRecipe; start: number; layers: { src: AudioBufferSourceNode; gain: GainNode }[] };
  } | null = null;
  private tunes: ReadonlyMap<string, MusicRecipe>;
  /** Which layer of a made tune fits what is happening (0 calm, 1 tension, 2 fight), and how long it has been calmer. */
  private musicLevel: 0 | 1 | 2 = 0;
  /** Counts music requests: music that finishes loading after a newer request is not started. */
  private musicWant = 0;
  private musicCheck = 0;
  private musicCalm = 0;
  private hurtAt = -99;
  private hadBoss = false;
  private stingsPlayed: StingerId[] = [];
  private duckUntil = 0;
  private musicState: 'none' | 'loading' | 'playing' = 'none';
  /** The music an event changed to (null: none); undefined: the map's own. Kept in quick saves; a restart goes back to the map's own. */
  private musicNow: string | null | undefined = undefined;
  musicOn = true;
  private sounds: Sounds | null = null;
  /** Big library creatures loaded as one picture a frame, to fit the graphics card (see create). */
  private readonly wholeSheets = new Map<string, EnemySheet>();
  /** The way to the player for flying creatures (made when the map has one). */
  private flyNav: Nav | null = null;
  /** The way to the player round deep water, for creatures that do not swim (made when the map has water). */
  private dryNav: Nav | null = null;
  /** How far noises carry (made at the first noise). */
  private hearNav: Nav | null = null;
  /** Library creature voices heard lately ("id:kind"), for the state. */
  private readonly creatureVoices: string[] = [];
  /** Called with short messages for the player (locked doors, pickups). */
  onMessage: (text: string) => void = () => {};
  /** Called when something the HUD shows changes (floor, prompts, health, ammo). */
  onHud: (hud: Hud) => void = () => {};
  /** Called when the player picks something up or gets hurt (for a screen flash). */
  onFlash: (kind: 'pickup' | 'hurt') => void = () => {};
  /** Called once when the player reaches the level exit. */
  onFinish: (stats: LevelStats) => void = () => {};
  /** Called when the checkpoint to go back to changes (null: none, as at the start of the map). */
  onCheckpoint: (cp: ActiveCheckpoint | null) => void = () => {};
  /** CKRT (CKP-2): the objectives done now (ids), kept in quick saves and checkpoints (the player screen's HUD knows them). */
  objectivesDone: (() => string[]) | null = null;
  /** CKRT (CKP-2): a save or checkpoint was loaded, or the map restarted: the objectives done then (null: an older save, work them out again). */
  onObjectives: (done: string[] | null) => void = () => {};
  /** The player opened a document (a note on the floor, a computer, or an event). `screen`: shown on a computer. */
  onRead: (docId: string, thingId: string | null, screen: boolean) => void = () => {};
  /** The player looks at an artifact up close; the shell calls takeArtifact() if they take it. */
  onInspect: (thingId: string, info: ArtifactInfo) => void = () => {};
  /** An event wants a story sequence shown. */
  onStory: (id: string) => void = () => {};
  /** A dialogue line appeared, changed or the dialogue ended (null). */
  onDialogue: (view: DialogueView | null) => void = () => {};
  /** Online, on another player's computer: the host's dialogue line on screen. */
  private remoteTalk: DialogueView | null = null;
  /** Dialogues being said and waiting. */
  readonly talk: Talk;
  /** Flags that are on (set by dialogues and events; carried to the next map). */
  readonly flags = new Set<string>();
  private startFlags: string[] = [];
  /**
   * Flags brought on from earlier maps (or episodes) that this map has not turned on itself yet: turning one on here
   * runs this map's events waiting for it, as if it had been off (an episode's own story does not depend on what an
   * earlier one set).
   */
  private carriedFlags = new Set<string>();
  /** The exit was reached and "finish" events ran; waiting for their dialogue to end. */
  private finishNotified = false;
  private finishWaiting = false;
  /** A cutscene started, changed (fade, caption) or ended (null). */
  onCutscene: (view: CutsceneView | null) => void = () => {};
  private wallItems: WallItem[] = [];
  private posts: Post[] = [];
  private usables: Usable[] = [];
  /** Friendly creatures from the library with something to say, by placed id: who they are and what they say (they walk about). */
  private talkers = new Map<string, Usable>();
  /** Objects that are not in the world now (hidden until an event shows them, or hidden by one). */
  /** Objects hidden by events (or placed hidden). `enemy`: an enemy (or its body) hidden during play, as it was. */
  private hiddenThings = new Map<string, { thing: Thing; floor: number; enemy?: Enemy }>();
  /** Enemies the difficulty's enemy count leaves out of this map (see thinnedEnemies). */
  private thinned = new Set<string>();
  /** Solid things that stay put (props, barrels, computers), by column: enemies' maps go round them. */
  private propColumns = new Map<number, Body[]>();
  readonly storyRunner: StoryRunner;
  private story: Story;
  private keep: CarryRules | null;
  private storyStarted = false;
  /** Darkness set by an event (null: the map's own). */
  /** How dark a story's "Change the darkness" made the map, in % (null: as built). Saved as `ambient`. */
  private ambient: number | null = null;
  private envCache: { from: Level['environment']; ambient: number; env: Level['environment'] } | null = null;
  /** Enemies walking somewhere in a cutscene. */
  private walkers = new Map<string, { x: number; y: number }>();
  /** A walk in legs: the points an enemy walks to next, in turn, once it is where it is walking to now (`walkers`). */
  private walkLegs = new Map<string, { x: number; y: number }[]>();
  /** Documents read and artifacts taken on this map (object ids). */
  readonly readThings = new Set<string>();
  readonly collected = new Set<string>();
  private cutKey = '';
  private decoded = new Map<string, Promise<AudioBuffer | null>>();
  private volumes = { music: 1, sfx: 1 };
  private giveCount = 0;
  /** Keys a story "give" handed over as the map ended: they go on to the next map (see PlayerCarry.keys). */
  private handedKeys = new Set<KeyColor>();
  /** On-screen control helpers (set by the touch controls). */
  assist = { autoFire: false, aim: false };
  private assistFire = false;
  /** Controller aim assist (padLook): what it helps with, worked out once a tick; where things were, for how they move. */
  private assistMemo: { t: number; view: AssistView; targets: AssistTarget[]; pick: AssistPick | null } | null = null;
  private assistSeen = new WeakMap<object, { x: number; y: number; t: number }>();
  /** The turn aim assist's following adds this frame (radians), applied with the look. */
  private assistYaw = 0;
  private hudKey = '';
  // Lifts, secrets, floors that hurt, barrels, teleporters, power-ups, the automap.
  private lifts: LiftState[] = [];
  /** Where each lift's floor is now, by span (NaN elsewhere); the Mover reads it. */
  private liftNow: Float64Array;
  /** Secret areas: group number of each secret cell (key floor * 2^20 + cell). */
  private secretOf = new Map<number, number>();
  private secretCount = 0;
  private secretsFound = new Set<number>();
  private hazardTimer = 0;
  private hazardNow: HazardKind | null = null;
  /** Water: does the map have any, and the player's breath and water state. */
  private hasWater = false;
  private air = AIR_TIME;
  private drownIn = DROWN_EVERY;
  private bubbleIn = 1;
  private strokeIn = 0;
  private wadeStep = 0;
  private wetNow: WaterHere | null = null;
  private swimNow = false;
  private underNow: WaterHere | null = null;
  /** The swimming tip has been shown (once a game). */
  private toldSwim = false;
  private muffled = false;
  private barrels: Barrel[] = [];
  private teleporters: Teleporter[] = [];
  private dests = new Map<string, TeleportDest>();
  /** False just after a teleport, until the player steps off the pad they arrived on. */
  private teleArmed = true;
  /** Bosses (enemy id → name shown on the health bar). */
  private bosses = new Map<string, string>();
  /** Power-ups working now: seconds left (Infinity: until the end of the map). */
  private powers = new Map<PowerId, number>();
  /** PWR: the power-ups in `powers` that last until the end of the round or the entire game (their seconds left: Infinity). */
  private powerScope = new Map<PowerId, 'round' | 'game'>();
  private backpack = 1;
  mapRevealed = false;
  /** Cells the player has seen, per floor (for the automap). */
  readonly seen: Uint8Array[];
  private seenTimer = 0;
  // Multiplayer (see src/runtime/match.ts and src/net).
  /** This computer's player as a fighter (its position is `player`). */
  readonly me: Fighter;
  /** Everyone in the game, this player included (only this player outside multiplayer). */
  fighters: Fighter[] = [];
  match: Match | null = null;
  readonly mode: PlayMode;
  private bots = new Map<number, BotState>();
  /** Where players start and come back in this mode, and where horde enemies come in. */
  private starts: { x: number; y: number; z: number; floor: number; angle: number; team: number }[] = [];
  // MPH: fair starts (spawnPick.ts): open floor to fall back on when every start is in sight, the starts used lately,
  // and fighters not yet placed at the start of a match (their old places do not count).
  private spareStarts: SpawnSpot[] = [];
  private spawnLog: SpawnUse[] = [];
  private unplaced = new Set<Fighter>();
  private hordeSpots: EntrySpot[] = [];
  /** MPH: horde: how often each entry was used this wave (and which wave that is); stuck-enemy watch. */
  private entryUsed: number[] = [];
  private entryWave = 0;
  private stuckWatch = new Map<Enemy, { x: number; y: number; t: number }>();
  /** Taken items that come back (deathmatch): pickup id → game time. */
  private itemBack = new Map<string, number>();
  private hordeCount = 0;
  /** Horde: library creatures the creator chose, and how many classic enemies are chosen too. */
  private hordeCreatures: EnemyId[] = [];
  private hordeClassics = 0;
  /** Who hurt this player last (slot, −1: an enemy or the map) and how, for the "killed by" message. */
  private hurtBy = -1;
  private hurtHow = '';
  /** Seconds this player has been dead (comes back after the match's wait). */
  private deadFor = 0;
  /** This computer joined someone else's game: the host runs the enemies, doors, lifts and items. */
  private readonly guest: boolean;
  /** The connection to the other computers in an online game. */
  net: NetLink | null = null;
  private netTimer = 0;
  private netSounds: [string, number, number][] = [];
  /** Guests: pickups asked for and not answered yet (id → game time asked). */
  private asked = new Map<string, number>();
  private fxSent = new WeakSet<Effect>();
  private doorsMoved = -9;
  private liftsMoved = -9;
  /** Host: when every door and lift goes in the snapshot again. */
  private worldAt = 0;
  private statusAt = 0;
  private exitSent = false;
  private botHostCache: BotHost | null = null;
  /** Guests: where each enemy was last reported. */
  private enemyGoals = new Map<Enemy, { x: number; y: number; z: number; yaw: number }>();
  /** Other players' fighters seen at least once (the first sighting puts them there; after that they glide). */
  private netSeen = new WeakSet<Fighter>();
  /** Host: a guest's "I died", waiting for its state to show it dead too; and the guests whose death this life was counted. */
  private deathNews = new Map<Fighter, { by: number; how: string; at: number }>();
  private deathCounted = new WeakSet<Fighter>();
  /** Host: guests' events from further away than they were last seen, waiting for their next state (see guestNear). */
  private heldEvents: { f: Fighter; ev: NetEvent; at: number }[] = [];
  /**
   * Host: each guest as the host believes it, not as it says: a place that moves no faster than a run (or jumps by a
   * real teleporter, or back to a start after dying), the weapons it was given, and what it may still shoot.
   */
  private netTrust = new Map<Fighter, NetTrust>();
  /** Host: where players, bots and enemies were lately (newest first), and when that is next noted; the way map for guests' moves. */
  private trail = new WeakMap<object, { x: number; y: number; z: number }[]>();
  private trailAt = 0;
  private guestNav: Nav | null = null;
  private guestNavAt = -Infinity;
  /** Host: guests' moves (see guestMover): doors as open as they were lately, and how open each was then (newest first). */
  private guestMovers: { doors: Mover; free: Mover } | null = null;
  private guestBlockers: Blocker[] = [];
  private doorWas = new Map<DoorState, { at: number; open: number }[]>();
  private netClock = { game: 0, real: 0, now: 0 };
  /** Guest: the weapon of its latest shot (its hits name it). */
  private firedWith: WeaponId = 'pistol';
  /** Host: when each weapon or ammo drop appeared (horde and deathmatch drops nobody takes go after a while). */
  private dropBorn = new WeakMap<Pickup, number>();
  /** Things to say about the match (kills, waves), shown like other messages. */
  onAnnounce: (text: string) => void = (t) => this.onMessage(t);
  // NET builder (spec §7): joining a map in progress, downed and revived, enemy scaling.
  /** This player joined a map in progress: where the host put them. */
  private joinSpawn: { x: number; y: number; z: number; angle: number } | null = null;
  /** Host: players who joined during the map and whose game has not sent its first state yet (left out until then). */
  private joining = new WeakSet<Fighter>();
  /** Host: each enemy's own health before scaling for more people, and when scaling is next looked at. */
  private healthBase = new WeakMap<Enemy, number>();
  private scaleIn = 0;

  private constructor(
    readonly canvas: HTMLCanvasElement,
    readonly level: Level,
    renderer: Renderer,
    options: GameOptions,
    private signPrefix: ReadonlyMap<string, string> = new Map(),
    packIds: readonly string[] = [],
  ) {
    this.renderer = renderer;
    for (const id of packIds) this.packLoaded.add(id);
    // Horde, deathmatch and team play Easy's enemies a little harder than the campaign's Easy (see settingsForMode).
    this.settings = settingsForMode(options.settings ?? defaultSettings('', level.id), options.match?.mode ?? 'single');
    this.difficulty = options.difficulty && DIFFICULTIES.includes(options.difficulty) ? options.difficulty : this.settings.difficulty.default;
    this.rules = this.settings.difficulty.levels[this.difficulty];
    this.defs = weaponDefs(this.settings);
    this.carry = options.carry ?? null;
    this.respawnBehavior = (options.checkpointRespawn ?? options.settings?.checkpointRespawn) === 'persistent' ? 'persistent' : 'normal';
    this.allowJump = options.allowJump ?? this.settings.allowJump;
    this.space = buildSpace(level);
    this.mover = new Mover(
      this.space,
      () => this.blockers,
      () => this.bodies,
    );
    this.nav = new Nav(this.space);
    this.brain = new EnemyBrain(this.enemyHost());
    this.story = options.story ?? { sequences: [], documents: [], speakers: [], dialogues: [] };
    this.keep = options.keep ?? null;
    if (options.volumes) this.volumes = { ...options.volumes };
    if (options.audioPrefs) this.envPrefs = { ...ENV_PREFS, ...options.audioPrefs };
    if (options.textureNames) this.textureNames = options.textureNames;
    // Map events run on one computer only: alone, or the host of a co-op game.
    const m = options.match;
    this.guest = m?.role === 'guest';
    const storyOn = !m || (m.mode === 'coop' && m.role === 'host');
    this.storyRunner = new StoryRunner(this.storyHost(), storyOn ? (level.story?.events ?? []) : [], storyOn ? (level.story?.cutscenes ?? []) : []);
    this.talk = new Talk(
      () => this.story,
      {
        flag: (f) => this.flags.has(flagName(f)),
        hasKey: (k) => this.keys.has(k),
        killed: (id) => this.enemies.some((e) => e.id === id && e.mode === 'dead'),
        setFlag: (f, on) => this.setFlag(f, on),
        act: (a) => this.act(a),
      },
      (v) => {
        this.onDialogue(v);
        // Online, everyone sees and hears the host's dialogues.
        if (this.net?.role === 'host') this.net.event({ k: 'talk', v });
      },
      () => this.net !== null,
    );
    // Flags as stored (lower case…), whatever an older save or carried game wrote: SIGNAL_FOUND and signal_found are one flag.
    this.startFlags = [...new Set((options.carry?.flags ?? []).map(flagName).filter(Boolean))];
    for (const f of this.startFlags) this.flags.add(f);
    this.carriedFlags = new Set(this.startFlags);
    this.rain = options.rain ?? level.environment.rain;
    this.fx = new Effects(this.fxHost());
    this.weather = new Weather(this.weatherHost());
    this.weather.set(level.environment.weather, level.environment.weatherStrength);
    this.audioFiles = options.audio ?? new Map();
    this.tunes = options.tunes ?? new Map();
    this.sheets = options.sheets ?? {};
    this.musicOn = options.music !== false;
    this.viewBobOn = options.bob !== false;
    this.calmOn = options.calm === true;
    this.noGoreOn = options.noGore === true;
    this.paintballOn = options.paintball === true;
    this.resetTorch();
    renderer.setPreset(options.preset);
    const mesh = new MeshBuilder(8192);
    const scales = options.textureScales ?? {};
    buildMapMesh(this.space, renderer.layerOf, mesh, (id) => scales[id] ?? 1);
    renderer.setStaticMesh(mesh);
    const waterMesh = new MeshBuilder(64);
    this.hasWater = buildWaterMesh(this.space, renderer.layerOf, waterMesh) > 0 || this.space.waterTop.some((t) => !Number.isNaN(t));
    renderer.setWaterMesh(waterMesh);
    this.collectDoors();
    this.lifts = collectLifts(level, this.space);
    this.liftNow = new Float64Array(this.space.spanCount).fill(NaN);
    this.mover.liftNow = this.liftNow;
    this.collectSecrets();
    this.seen = level.floors.map((f) => new Uint8Array(f.width * f.height));
    this.player = { x: 0, y: 0, z: 0, vz: 0, yaw: 0, pitch: 0, onGround: true, eyeZ: 0 };
    const setup = options.match ?? null;
    this.mode = setup ? setup.mode : 'single';
    const mine = setup?.roster.find((r) => r.slot === setup.localSlot);
    this.me = makeFighter(mine?.slot ?? 0, mine?.name ?? 'Player', mine?.color ?? 0, mine?.team ?? -1, 'local', this.player);
    this.fighters = [this.me];
    if (setup) {
      // The match picks among the classic enemies; library creatures come in in their place (see spawnHordeEnemy).
      const horde = setup.settings.horde.enemies;
      this.hordeCreatures = horde.filter((k) => !Object.hasOwn(ENEMY_DEFS, k) && !!enemyDef(k));
      const classic = horde.filter((k) => Object.hasOwn(ENEMY_DEFS, k));
      this.hordeClassics = classic.length;
      const matchSetup = this.hordeCreatures.length
        ? { ...setup, settings: { ...setup.settings, horde: { ...setup.settings.horde, enemies: classic.length ? classic : (['zombie'] as EnemyId[]) } } }
        : setup;
      this.match = new Match(matchSetup, this.matchHost());
      for (const r of setup.roster) {
        if (r.slot === this.me.slot) continue;
        const bot = r.bot && setup.role === 'host';
        const f = makeFighter(r.slot, r.name, r.color, r.team, bot ? 'bot' : 'remote');
        this.fighters.push(f);
        if (bot) this.bots.set(f.slot, makeBot(r.skill ?? setup.settings.bots.skill, []));
      }
      this.fighters.sort((a, b) => a.slot - b.slot);
      this.joinSpawn = setup.spawn ?? null;
    }
    this.restart();
  }

  /** Make a game for one map. Throws a plain-language Error if it cannot run. */
  static async create(canvas: HTMLCanvasElement, level: Level, options: GameOptions): Promise<Game> {
    if (!findPlayerStart(level)) throw new Error('This map has no player start. Place one with the Player Start tool (P).');
    const renderer = new Renderer(canvas);
    const setup = options.match;
    // Only the creatures and props this map uses (placed, hidden, people's looks, horde waves) are loaded, never the whole library.
    const usedLib = usedPictures(level, setup?.mode === 'horde' ? setup.settings.horde : null);
    const enemyIds = new Set<EnemyId>(usedLib.creatures);
    const propIds = new Set<string>(usedLib.props);
    // Built-in textures: the ones painted on this map, and the defaults the game falls back to.
    const used = new Set<string>(Object.values(DEFAULT_TEXTURES));
    for (const f of level.floors)
      for (const c of f.cells) {
        used.add(c.wall).add(c.floor).add(c.ceiling);
        if (c.door) used.add(c.door.texture);
      }
    const signs: Thing[] = [];
    for (const f of level.floors) for (const t of f.things) if (t.type === 'sign' || t.type === 'sign_post') signs.push(t);
    const colors = setup ? setup.roster.map((r) => (r.team === 0 ? 1 : r.team === 1 ? 0 : r.color)) : [];
    // NET: online, people may join during the map (spec §7.2): every colour one of them could wear.
    if (setup?.online) for (let c = 0; c < PLAYER_CAP[setup.mode]; c++) colors.push(c);
    // People to talk to wear one of the same colours.
    for (const f of level.floors) for (const t of f.things) if (t.type === 'npc' && !(typeof t.props.art === 'string' && t.props.art)) colors.push(npcColor(t));
    // Weapon library weapons: only those this map places, the game starts with, or the player carries in.
    const packIds = usedPackWeapons(level, options.settings?.weapons, [...(options.carry?.owned ?? []), ...(options.settings?.player?.startWeapon ? [options.settings.player.startWeapon] : [])]);
    const placedSprites = mapSprites(level, Object.values(options.settings?.looks ?? {}));
    const [images, enemies, weapons, fighters, props, packSprites] = await Promise.all([
      // Built-in sprites: every kind the game shows by itself (pickups, effects…), and the decorations and documents this map places.
      loadGameImages(used, placedSprites),
      loadEnemyImages(enemyIds),
      loadWeaponImages(handsFor(options.settings?.hands, sleeveColour(setup)), packIds),
      colors.length ? loadFighterImages(colors) : Promise.resolve([]),
      loadPropImages(propIds),
      loadPackWeaponSprites(packIds, placedSprites),
    ]);
    const own = options.images ?? [];
    // Signs: each different look is drawn once and cut into 64 × 64 tiles.
    await loadSignFonts(signs.map((t) => signStyle(t.props).font));
    const ownById = new Map(own.map((i) => [i.id, i.source]));
    const signPrefix = new Map<string, string>();
    const signLooks = new Map<string, string>();
    const signImages: GameImage[] = [];
    for (const t of signs) {
      const st = signStyle(t.props);
      const post = t.type === 'sign_post';
      const key = JSON.stringify([st, post]);
      let prefix = signLooks.get(key);
      if (!prefix) {
        prefix = `sign/${signLooks.size}`;
        signLooks.set(key, prefix);
        const picture = st.image ? ((ownById.get(st.image) as CanvasImageSource | undefined) ?? null) : null;
        signImages.push(...signTiles(prefix, drawSign(st, post, picture)));
      }
      signPrefix.set(t.id, prefix);
    }
    // The creator's own pictures and signs come before the enemy frames, so a very full map never loses them.
    const wet = new Set<WaterColor>();
    for (const f of level.floors) for (const c of f.cells) if (c.kind === 'floor' && c.water) wet.add(c.water.color);
    const others = [
      ...images,
      ...packSprites,
      ...waterImages(wet),
      ...own.map(fitSquare),
      ...signImages,
      ...checkpointImages(
        checkpointsOf(level).map((c) => c.n),
        checkpointStyleOf(level),
      ),
      ...props,
      ...fighters,
    ];
    // Big library creatures take 4 or 9 picture layers a frame. If the map's pictures would not all fit
    // on this graphics card, the biggest are cut as one smaller picture a frame instead (less sharp, never missing).
    // (The renderer spills into further texture arrays when one is full, and shrinks big props before creatures: this is what is left for them.)
    const room = renderer.roomFor(others);
    let creatureImages = enemies;
    const whole = new Set<string>();
    if (creatureImages.length > room) {
      const big = [...enemyIds]
        .filter((id) => getCreature(id) && (enemySheet(id)?.tiles ?? 1) > 1)
        .sort((a, b) => enemySheet(b)!.tiles! - enemySheet(a)!.tiles!);
      for (const id of big) {
        if (creatureImages.length <= room) break;
        whole.add(id);
        creatureImages = [...creatureImages.filter((i) => !i.id.startsWith(`enemy/${id}/`)), ...(await loadEnemyImages([id], whole))];
      }
    }
    renderer.setTextures([...others, ...creatureImages]);
    // Own pictures for weapons in hand are drawn over the view at their own size.
    const hands = new Set(Object.entries(options.settings?.looks ?? {}).flatMap(([k, v]) => (k.startsWith('hand_') && v ? [v] : [])));
    const handImages = own.filter((i) => hands.has(i.id.split('#')[0])).map((i) => ({ id: `own/${i.id}`, source: i.source }));
    renderer.setOverlayImages([...weapons, ...handImages]);
    // The map's own sky picture, if it has one and the picture is there (else the drawn sky).
    const skyPic = level.environment.skyPicture ? options.skies?.find((s) => s.id === level.environment.skyPicture) : undefined;
    renderer.setSkyPicture(skyPic?.source ?? null);
    const game = new Game(canvas, level, renderer, options, signPrefix, packIds);
    for (const id of whole) game.wholeSheets.set(id, { ...enemySheet(id)!, tiles: 1 });
    for (const i of own) {
      const s = i.source as { width: number; height: number };
      game.ownImages.set(i.id, [s.width, s.height]);
    }
    return game;
  }

  private collectDoors(): void {
    this.level.floors.forEach((floor, f) => {
      floor.cells.forEach((c, i) => {
        if (c.kind !== 'floor' || !c.door) return;
        const x = i % floor.width;
        const y = Math.floor(i / floor.width);
        const d: DoorState = {
          x,
          y,
          column: i,
          floor: f,
          bottom: floor.elevation + c.floorHeight,
          top: floor.elevation + c.ceilingHeight,
          key: c.door.key,
          remote: !!c.door.remote,
          texture: c.door.texture,
          axis: doorAxis(floor, { x, y }),
          open: 0,
          target: 0,
          wait: 0,
          held: false,
        };
        this.doors.push(d);
        const list = this.doorsByColumn.get(i) ?? [];
        list.push(d);
        this.doorsByColumn.set(i, list);
      });
    });
    this.updateBlockers();
  }

  /** Secret areas: joined secret cells on one floor count as one secret. */
  private collectSecrets(): void {
    this.level.floors.forEach((floor, f) => {
      floor.cells.forEach((c, i) => {
        if (!c.secret || c.kind !== 'floor' || this.secretOf.has(f * 1048576 + i)) return;
        const group = this.secretCount++;
        const stack = [i];
        this.secretOf.set(f * 1048576 + i, group);
        while (stack.length) {
          const k = stack.pop()!;
          const x = k % floor.width;
          const y = (k - x) / floor.width;
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= floor.width || ny >= floor.height) continue;
            const j = ny * floor.width + nx;
            const key = f * 1048576 + j;
            if (this.secretOf.has(key) || !floor.cells[j].secret || floor.cells[j].kind !== 'floor') continue;
            this.secretOf.set(key, group);
            stack.push(j);
          }
        }
      });
    });
  }

  /** Tell the Mover (and shots) where every lift's floor is now. */
  private syncLifts(): void {
    for (const l of this.lifts) for (const c of l.cells) this.liftNow[c.span] = l.pos;
  }

  /** The floor (index) and cell the player stands in, from the span under their feet. */
  private cellUnder(x: number, y: number, z: number): { f: number; i: number; cell: Level['floors'][number]['cells'][number] } | null {
    const s = spanAt(this.space, Math.floor(x), Math.floor(y), z + 0.01);
    if (s < 0) return null;
    const f = this.space.floorOf[s];
    const floor = this.level.floors[f];
    if (!floor) return null;
    const i = Math.floor(y) * floor.width + Math.floor(x);
    const cell = floor.cells[i];
    return cell ? { f, i, cell } : null;
  }

  /** 1 where (x, y) at height z (steps) is open to the sky or on a rooftop, so the sky lights it; else 0. */
  private outdoorAt(x: number, y: number, z: number): number {
    const s = spanAt(this.space, Math.floor(x), Math.floor(y), z);
    return s >= 0 && (!Number.isFinite(this.space.top[s]) || (this.space.flags[s] & SPAN_ROOF) !== 0) ? 1 : 0;
  }

  private lightAt(x: number, y: number, z: number): number {
    const floor = this.level.floors[bandAt(this.level, z + 1)];
    const cell = floor?.cells[Math.floor(y) * floor.width + Math.floor(x)];
    return cell && cell.kind === 'floor' ? cell.light / 100 : 1;
  }

  /** Put every enemy, pickup, switch, exit, decoration and story object of the map in place, for this difficulty. */
  private collectThings(): void {
    this.pickups = [];
    this.enemies = [];
    this.switches = [];
    this.exits = [];
    this.checkpoints = [];
    this.decorations = [];
    this.wallItems = [];
    this.posts = [];
    this.usables = [];
    this.talkers.clear();
    this.bosses.clear();
    this.barrels = [];
    this.teleporters = [];
    this.dests.clear();
    this.hiddenThings.clear();
    const d = this.difficulty;
    this.thinned = thinnedEnemies(this.level, this.story, d, this.rules.enemyCount);
    const markers: { t: Thing; f: number }[] = [];
    const enemySpots: { x: number; y: number; z: number }[] = [];
    const enemiesHere = this.enemiesInMode();
    this.level.floors.forEach((floor, f) => {
      for (const t of floor.things) {
        if (t.type === 'player_start' || !appearsOn(t, d)) continue;
        if (isMarker(t.type)) {
          markers.push({ t, f });
          continue;
        }
        if (!appearsInMode(t, this.mode)) continue;
        if (t.type !== 'npc' && canTalk(t) && typeof t.props.dialogue === 'string' && t.props.dialogue) this.talkers.set(t.id, this.talkerOf(t));
        if (isEnemy(t.type) && !enemiesHere) {
          enemySpots.push({ x: t.x, y: t.y, z: standHeight(this.space, f, t.x, t.y) });
          continue;
        }
        if (t.props.hidden === true) {
          this.hiddenThings.set(t.id, { thing: t, floor: f });
          continue;
        }
        this.spawn(t, f, false);
      }
    });
    if (this.match) this.collectStarts(markers, enemySpots);
    this.updateBodies();
  }

  private updateBodies(): void {
    const still = [
      ...this.decorations.flatMap((s) => (s.body ? [s.body] : [])),
      ...this.usables.flatMap((u) => (u.body && !u.gone ? [u.body] : [])),
      ...this.barrels.flatMap((b) => (b.gone ? [] : [b.body])),
    ];
    this.bodies = [this.playerBody, ...this.fighters.filter((f) => f !== this.me).map((f) => f.body), ...this.enemies.map((e) => e.body), ...still];
    // The ones that stay put, by column (for the enemies' maps: see navBlocked).
    this.propColumns.clear();
    for (const b of still) {
      const column = columnIndex(this.space, Math.floor(b.x), Math.floor(b.y));
      if (column < 0) continue;
      const list = this.propColumns.get(column);
      if (list) list.push(b);
      else this.propColumns.set(column, [b]);
    }
  }

  /** Put one placed object into the world. `shown`: an event made it appear, so difficulty counts do not apply. */
  private spawn(t: Thing, f: number, shown: boolean): void {
    const z = standHeight(this.space, f, t.x, t.y);
    const light = this.lightAt(t.x, t.y, z);
    const info = thingInfo(t.type);
    // A weapon library weapon left out of this version's library (the map check says why): not in the game.
    if (!info || info.broken) return;
    if (info.enemy) {
      // The difficulty's enemy count (never a boss, an enemy the story names, or every enemy a story waits for).
      if (!shown && this.thinned.has(t.id)) return;
      if (!enemyDef(info.enemy)) return;
      const stats = enemyStats(this.settings, info.enemy, t, this.difficulty);
      const made = makeEnemy(t.id, info.enemy, stats, t.x, t.y, z, t.angle, t.props.ambush === true);
      // Made friendly in its Properties: no attacks, and it counts as no enemy (see isFoe).
      const friend = isFriendly(t);
      if (friend) made.def = friendlyDef(made.def);
      this.outOfDoorway(made);
      this.enemies.push(made);
      // A boss shows a health bar while it fights: the Warlord and library bosses always, any other enemy when marked as a boss.
      if (!friend && (info.enemy === 'boss' || enemyDef(info.enemy)?.boss || t.props.boss === true)) {
        const name = typeof t.props.name === 'string' && t.props.name.trim() ? t.props.name.trim() : info.name.replace(/ \(boss\)$/, '');
        this.bosses.set(t.id, name);
      }
    } else if (t.type === 'switch' || t.type === 'button') {
      this.switches.push(this.makeSwitch(t, f, z, light));
    } else if (t.type === 'exit') {
      this.exits.push({ x: t.x, y: t.y, z, light, lift: liftAt(this.lifts, f, Math.floor(t.x), Math.floor(t.y)) ?? undefined });
    } else if (t.type === 'checkpoint') {
      // Alone and in co-op only (deathmatch, team and horde have no way through a map): checkpointsActive.
      if (!checkpointsActive(this.mode)) return;
      this.checkpointNumbers ??= new Map(checkpointsOf(this.level).map((c) => [c.thing.id, c.n]));
      const n = this.checkpointNumbers.get(t.id);
      if (!n) return;
      const lift = liftAt(this.lifts, f, Math.floor(t.x), Math.floor(t.y)) ?? undefined;
      this.checkpoints.push({ id: t.id, n, x: t.x, y: t.y, z, floor: f, angle: t.angle, light, lift });
    } else if (t.type === 'barrel') {
      const health = this.settings.barrels.health;
      const lift = liftAt(this.lifts, f, Math.floor(t.x), Math.floor(t.y)) ?? undefined;
      this.barrels.push({
        id: t.id,
        x: t.x,
        y: t.y,
        z,
        light,
        health,
        gone: false,
        fuse: -1,
        body: { x: t.x, y: t.y, z, r: BARREL_R, h: BARREL_H, solid: true },
        lift,
      });
    } else if (t.type === 'teleporter') {
      this.teleporters.push({
        id: t.id,
        x: t.x,
        y: t.y,
        z,
        light,
        to: typeof t.props.to === 'string' && t.props.to ? t.props.to : null,
        lift: liftAt(this.lifts, f, Math.floor(t.x), Math.floor(t.y)) ?? undefined,
      });
    } else if (t.type === 'teleport_dest') {
      this.dests.set(t.id, { id: t.id, x: t.x, y: t.y, floor: f, angle: t.angle });
    } else if (t.type === 'decoration') {
      const art = typeof t.props.art === 'string' ? t.props.art : '';
      if (!art) return;
      // A placed effect (a fire, steam, a portal…) runs instead of a picture; a brazier or fire barrel also stands there.
      const stand = this.fx.place(t, z, light);
      if (stand === null) return;
      const prop = getProp(art);
      const size = typeof t.props.size === 'number' ? Math.max(0.1, Math.min(prop ? 8 : 4, t.props.size)) : decorationSize(art);
      const deco: Sprite = { id: t.id, x: t.x, y: t.y, z, texture: stand ?? art, size, light };
      if (prop) deco.prop = this.propLook(prop, t, f, z);
      // Only props standing on the floor can be in the way.
      if (t.props.solid === true && (!prop || prop.mount === 'stand'))
        deco.body = { x: t.x, y: t.y, z, r: Math.min(prop ? Math.max(0.45, size * 0.4) : 0.45, size * 0.3), h: size / UNIT, solid: true };
      this.decorations.push(deco);
    } else if (t.type === 'charger' || t.type === 'medic_station') {
      const { dx, dy } = angleDir(t.angle);
      const medic = t.type === 'medic_station';
      this.wallItems.push({
        id: t.id,
        kind: medic ? 'medic' : 'charger',
        x: Math.floor(t.x),
        y: Math.floor(t.y),
        dx,
        dy,
        floor: f,
        z,
        light,
        tex: medic ? 'wall_medic_on' : 'wall_charger_off',
        w: 0.5,
        h: 0.5,
        base: 0.3,
        doc: null,
        ...(medic ? { charge: MEDIC_CHARGE } : {}),
      });
    } else if (t.type === 'sign' || t.type === 'terminal') {
      const { dx, dy } = angleDir(t.angle);
      const sign = t.type === 'sign';
      const w = sign ? SIGN_SIZES[signStyle(t.props).size] : 0.5;
      this.wallItems.push({
        id: t.id,
        kind: t.type,
        x: Math.floor(t.x),
        y: Math.floor(t.y),
        dx,
        dy,
        floor: f,
        z,
        light,
        tex: sign ? (this.signPrefix.get(t.id) ?? '') : 'wall_terminal',
        w,
        h: sign ? w / 2 : 0.5,
        base: sign ? 0.62 : 0.3,
        doc: sign ? null : typeof t.props.doc === 'string' && t.props.doc ? t.props.doc : null,
      });
    } else if (t.type === 'sign_post') {
      this.posts.push({ id: t.id, x: t.x, y: t.y, z, light, prefix: this.signPrefix.get(t.id) ?? '', size: SIGN_SIZES[signStyle(t.props).size] * 1.3 });
    } else if (t.type === 'npc') {
      const look = npcCreature(t.props.art);
      const own = typeof t.props.art === 'string' && t.props.art && !look ? t.props.art : null;
      this.usables.push({
        id: t.id,
        type: 'npc',
        x: t.x,
        y: t.y,
        z,
        light,
        sprite: own ?? 'npc_person',
        size: own ? decorationSize(own) : look ? look.sheet.size : FIGHTER_SHEET.size,
        doc: null,
        artifact: null,
        gone: false,
        body: { x: t.x, y: t.y, z, r: 0.3, h: 1 / UNIT, solid: true },
        npc: {
          name: typeof t.props.name === 'string' && t.props.name.trim() ? t.props.name.trim().slice(0, 40) : 'Someone',
          dialogue: typeof t.props.dialogue === 'string' && t.props.dialogue ? t.props.dialogue : null,
          color: npcColor(t),
          own,
          yaw: (t.angle * Math.PI) / 180,
          creature: look ? look.id : null,
        },
      });
    } else if (t.type === 'document' || t.type === 'artifact' || t.type === 'computer') {
      const artifact = t.type === 'artifact' ? artifactInfo(t.props) : null;
      const docId = typeof t.props.doc === 'string' && t.props.doc ? t.props.doc : null;
      const doc = docId ? this.story.documents.find((x) => x.id === docId) : undefined;
      const sprite =
        t.type === 'computer'
          ? 'terminal_console'
          : artifact
            ? artifact.art
            : typeof t.props.art === 'string' && t.props.art
              ? t.props.art
              : docKindInfo(doc?.kind ?? 'note').art;
      const u: Usable = {
        id: t.id,
        type: t.type,
        x: t.x,
        y: t.y,
        z,
        light,
        sprite,
        size: t.type === 'computer' ? 1 : SPRITE_UNITS,
        doc: docId,
        artifact,
        gone: false,
      };
      if (t.type === 'computer') u.body = { x: t.x, y: t.y, z, r: 0.32, h: 1 / UNIT, solid: true };
      this.usables.push(u);
    } else if (isItem(t.type)) {
      const resource = t.type.startsWith('pickup_') || t.type.startsWith('ammo_');
      if (!shown && resource && !keptByCount(t, this.rules.pickupCount)) return;
      // NET: deathmatch and team with power-ups off.
      if (isPower(t.type) && this.versusRules()?.powerups === false) return;
      const lift = liftAt(this.lifts, f, Math.floor(t.x), Math.floor(t.y)) ?? undefined;
      // PWR: a power-up with its own duration (generated maps) keeps it.
      const lasts = isPower(t.type) && isDuration(t.props.lasts) ? t.props.lasts : undefined;
      this.pickups.push({ id: t.id, type: t.type, x: t.x, y: t.y, z, sprite: info.sprite, light, taken: false, lift, ...(lasts ? { lasts } : {}) });
    }
  }

  /** Where a placed object is in the map. */
  private findThing(id: string): { thing: Thing; floor: number } | null {
    for (let f = 0; f < this.level.floors.length; f++) {
      const thing = this.level.floors[f].things.find((t) => t.id === id);
      if (thing) return { thing, floor: f };
    }
    return null;
  }

  /** An event shows a hidden object: enemies appear in a burst of fire and come looking. */
  private showThing(id: string): void {
    const h = this.hiddenThings.get(id);
    if (!h) return;
    this.hiddenThings.delete(id);
    if (this.net?.role === 'host') this.net.event({ k: 'show', id });
    // An enemy hidden during play comes back as it was (a body stays a body); one placed hidden appears now.
    if (h.enemy) this.enemies.push(h.enemy);
    else this.spawn(h.thing, h.floor, true);
    const e = this.enemies.find((q) => q.id === id);
    if (e && e.mode !== 'dead') {
      this.effects.push({ kind: 'fire', x: e.x, y: e.y, z: e.z * UNIT + 0.35, age: 0 });
      this.playAt('fireball_hit', e.x, e.y, true, enemyMiddle(e));
      this.brain.wake(e);
    }
    this.updateBodies();
    if (!e) this.nudgeOffShown(id);
  }

  /** An event hides an object (it can be shown again later). */
  private hideThing(id: string): void {
    if (this.hiddenThings.has(id)) return;
    const found = this.findThing(id);
    if (!found) return;
    if (this.net?.role === 'host') this.net.event({ k: 'hide', id });
    const enemy = this.enemies.find((e) => e.id === id);
    this.enemies = this.enemies.filter((e) => e.id !== id);
    this.pickups = this.pickups.filter((p) => p.id !== id);
    this.decorations = this.decorations.filter((d) => d.id !== id);
    this.fx.remove(id);
    this.switches = this.switches.filter((w) => w.id !== id);
    this.wallItems = this.wallItems.filter((w) => w.id !== id);
    this.posts = this.posts.filter((w) => w.id !== id);
    this.usables = this.usables.filter((u) => u.id !== id);
    this.barrels = this.barrels.filter((b) => b.id !== id);
    this.teleporters = this.teleporters.filter((b) => b.id !== id);
    // CKRT (CKP-20, CKP-21): a hidden checkpoint is out of play (no pad, not reached); shown again, it is one pad again.
    this.checkpoints = this.checkpoints.filter((c) => c.id !== id);
    if (this.cpWaiting?.id === id) this.cpWaiting = null;
    this.hiddenThings.set(id, enemy ? { ...found, enemy } : found);
    this.updateBodies();
  }

  private makeSwitch(t: Thing, f: number, z: number, light: number): SwitchState {
    const { dx, dy } = angleDir(t.angle);
    const x = Math.floor(t.x);
    const y = Math.floor(t.y);
    const doors: DoorState[] = [];
    const lifts: LiftState[] = [];
    for (const l of t.links ?? []) {
      const door = this.doors.find((q) => q.floor === f && q.x === l.x && q.y === l.y);
      if (door) doors.push(door);
      const lift = liftAt(this.lifts, f, l.x, l.y);
      if (lift && !lifts.includes(lift)) lifts.push(lift);
    }
    return {
      id: t.id,
      type: t.type as 'switch' | 'button',
      x,
      y,
      dx,
      dy,
      floor: f,
      z,
      on: false,
      pressed: 0,
      doors,
      lifts,
      exit: t.props.exit === true,
      light,
    };
  }

  private updateBlockers(): void {
    this.blockers = this.doors.map((d) => ({ column: d.column, bottom: d.bottom + d.open * (d.top - d.bottom), top: d.top }));
  }

  /** What the player has at the start of this map: brought along, or fresh from the game settings and difficulty. */
  private startKit(): PlayerCarry {
    if (this.carry && this.keep && !(this.keep.health && this.keep.ammo && this.keep.weapons)) {
      // Keep only some of what was brought: the rest starts fresh.
      const fresh = this.freshKit();
      const c = structuredClone(this.carry);
      return {
        health: this.keep.health ? c.health : fresh.health,
        armor: this.keep.health ? c.armor : fresh.armor,
        owned: this.keep.weapons ? c.owned : fresh.owned,
        weapon: this.keep.weapons ? c.weapon : fresh.weapon,
        mags: this.keep.ammo ? c.mags : fresh.mags,
        reserve: this.keep.ammo ? c.reserve : fresh.reserve,
        ...(this.keep.ammo && c.backpack ? { backpack: c.backpack } : {}),
        // PWR: power-ups that last the entire game come along whatever else is kept.
        ...(c.powers?.length ? { powers: c.powers } : {}),
      };
    }
    if (this.carry) return structuredClone(this.carry);
    return this.freshKit();
  }

  /** What a player starts a game with: from the game settings and difficulty. */
  private freshKit(): PlayerCarry {
    // The map's own start weapons (a themed generated map: a sword and a bow on an ancient map), else the game's.
    const own = (this.level.startWeapons ?? []).filter((w) => this.defs[w]);
    const owned = (own.length ? [...own] : startWeapons(this.settings)).filter((w) => this.defs[w]);
    // STARTW: the creator's starting weapon is always carried (on a map with its own start weapons too).
    const pick = this.settings.player.startWeapon && this.defs[this.settings.player.startWeapon] ? this.settings.player.startWeapon : undefined;
    if (pick && !owned.includes(pick)) owned.push(pick);
    if (!owned.length) owned.push('knife');
    const mags = {} as Record<WeaponId, number>;
    for (const w of ALL_WEAPON_IDS) mags[w] = this.defs[w].magazine;
    const reserve = {} as Record<AmmoType, number>;
    for (const a of AMMO_TYPES) reserve[a] = Math.min(AMMO_MAX[a], Math.round((this.settings.player.startAmmo[a] * this.rules.startAmmo) / 100));
    // And ammunition for them: at least two pickups' worth each.
    for (const w of own) {
      const a = WEAPON_AMMO[w];
      if (a) reserve[a] = Math.min(AMMO_MAX[a], Math.max(reserve[a], Math.round(((WEAPON_PICKUP_AMMO[w] ?? 0) * 2 * this.rules.startAmmo) / 100)));
    }
    const weapon = handWeapon(owned, pick);
    return this.matchKit({ health: this.rules.startHealth, armor: 0, owned, mags, reserve, weapon });
  }

  /** NET: deathmatch and team "Start with": the game's starting weapons (as they are), a pistol only, or every weapon with full ammo. */
  private matchKit(kit: PlayerCarry): PlayerCarry {
    const w = this.versusRules()?.startWith;
    if (w === 'pistol') return { ...kit, owned: ['pistol'], weapon: 'pistol', reserve: { ...kit.reserve, bullets: Math.max(kit.reserve.bullets, 50) } };
    if (w === 'all') {
      const reserve = { ...kit.reserve };
      for (const a of AMMO_TYPES) reserve[a] = AMMO_MAX[a];
      return { ...kit, owned: [...WEAPON_IDS], weapon: kit.owned.includes('pistol') ? 'pistol' : kit.weapon, reserve };
    }
    return kit;
  }

  /** NET: this deathmatch's or team game's own rules (null: another mode). */
  private versusRules() {
    if (!this.match || (this.mode !== 'deathmatch' && this.mode !== 'team')) return null;
    return this.mode === 'team' ? this.match.settings.team : this.match.settings.deathmatch;
  }

  /** NET: spawn protection: this fighter cannot be hurt for the game's seconds (firing ends it). */
  private protect(f: Fighter): void {
    const s = this.versusRules()?.spawnProtection ?? 0;
    f.safeUntil = s > 0 ? this.time + s : 0;
  }

  /** What the player has now, to take to the next map. */
  carryOut(): PlayerCarry {
    return {
      health: Math.max(1, this.health),
      armor: this.armor,
      owned: ALL_WEAPON_IDS.filter((w) => this.owned.has(w)),
      mags: { ...this.mags },
      reserve: { ...this.reserve },
      weapon: this.switchTo ?? this.weapon,
      ...(this.backpack > 1 ? { backpack: this.backpack } : {}),
      ...(this.flags.size ? { flags: [...this.flags] } : {}),
      ...(this.handedKeys.size ? { keys: [...this.handedKeys] } : {}),
      ...(this.gamePowers().length ? { powers: this.gamePowers() } : {}),
      ...(this.net?.role === 'host' && this.netTrust.size
        ? {
            guests: Object.fromEntries(
              [...this.netTrust].map(([f, t]) => [f.slot, { owned: [...t.owned], ammo: { ...t.ammo }, ...(t.backpack > 1 ? { backpack: t.backpack } : {}) }]),
            ),
          }
        : {}),
    };
  }

  /** The most spare ammunition of one kind the player can carry now. */
  maxAmmo(a: AmmoType): number {
    return Math.round(AMMO_MAX[a] * this.backpack);
  }

  /** The kinds of ammunition the player can use: the game's own, and the thrown kinds of thrown weapons they have. */
  private usableAmmo(): AmmoType[] {
    return AMMO_TYPES.filter((a) => !THROWN_AMMO.includes(a) || [...this.owned].some((w) => WEAPON_AMMO[w] === a));
  }

  /** The kinds the player's ammunition readouts show: the ones they can use, and any they carry. */
  private shownAmmo<T>(value: (a: AmmoType) => T): Record<AmmoType, T> {
    const usable = this.usableAmmo();
    return Object.fromEntries(AMMO_TYPES.filter((a) => usable.includes(a) || this.reserve[a] > 0).map((a) => [a, value(a)])) as Record<AmmoType, T>;
  }

  /** Back to the start of the map: player at the start, every door closed, every enemy and pickup back. */
  restart(): void {
    const found = findPlayerStart(this.level)!;
    const f = this.level.floors.indexOf(found.floor);
    const p = this.player;
    p.x = found.thing.x;
    p.y = found.thing.y;
    p.z = standHeight(this.space, f, p.x, p.y);
    p.vz = 0;
    p.yaw = (found.thing.angle * Math.PI) / 180;
    p.pitch = 0;
    p.onGround = true;
    p.eyeZ = p.z + EYE_HEIGHT;
    for (const d of this.doors) {
      d.open = 0;
      d.target = 0;
      d.wait = 0;
      d.held = false;
    }
    this.updateBlockers();
    for (const l of this.lifts) {
      l.pos = l.rest;
      l.target = l.rest;
      l.wait = 0;
      l.held = false;
    }
    this.syncLifts();
    p.z = standHeight(this.space, f, p.x, p.y);
    p.eyeZ = p.z + EYE_HEIGHT;
    this.secretsFound.clear();
    this.hazardTimer = 0;
    this.hazardNow = null;
    this.resetTorch();
    this.teleArmed = true;
    this.powers.clear();
    this.powerScope.clear();
    this.mapRevealed = false;
    for (const s of this.seen) s.fill(0);
    this.seenTimer = 0;
    this.rand = seeded(1);
    this.rainCount = 0;
    this.readThings.clear();
    this.collected.clear();
    this.talk.stopAll();
    this.flags.clear();
    for (const f of this.startFlags) this.flags.add(f);
    this.carriedFlags = new Set(this.startFlags);
    this.finishNotified = false;
    this.finishWaiting = false;
    this.leaveTo = null;
    this.walkers.clear();
    this.walkLegs.clear();
    this.ambient = null;
    this.storyStarted = false;
    this.storyRunner?.reset();
    // From the start of the map: no checkpoint reached (nor one waiting to be taken), no objective done.
    this.setCheckpoint(null);
    this.cpWaiting = null;
    this.recordDue = null;
    this.doorsPassed = [];
    this.onObjectives([]);
    // The music calms down (not hurt, no sting, no boss seen yet), and the map's own music comes back if an event changed it.
    this.hurtAt = -99;
    this.duckUntil = 0;
    this.musicLevel = 0;
    this.musicCalm = 0;
    this.hadBoss = false;
    if (this.musicNow !== undefined) {
      const own = this.level.environment.music ?? null;
      if (this.musicNow !== own) void this.setMusicAsset(own);
      this.musicNow = undefined;
    }
    this.updateAudio();
    this.collectThings();
    this.effects = [];
    this.rockets = [];
    this.fireballs = [];
    const kit = this.startKit();
    this.backpack = kit.backpack ?? 1;
    this.health = kit.health;
    this.armor = kit.armor;
    this.dead = false;
    this.owned = new Set(kit.owned.filter((w) => this.defs[w]));
    this.mags = { ...kit.mags };
    this.reserve = { ...noAmmo(), ...kit.reserve };
    this.weapon = this.defs[kit.weapon] ? kit.weapon : (this.owned.values().next().value ?? 'knife');
    this.needWeapons(this.owned);
    // PWR: power-ups that last the entire game, brought along from the last map.
    for (const id of kit.powers ?? [])
      if (POWER_IDS.includes(id) && isTimed(id)) {
        this.powers.set(id, Infinity);
        this.powerScope.set(id, 'game');
      }
    // Keys handed over by the story as the last map ended come along; no others.
    this.keys = new Set((this.carry?.keys ?? []).filter((k) => k === 'red' || k === 'blue' || k === 'yellow'));
    this.handedKeys.clear();
    this.cooldown = 0;
    this.restUntil.clear();
    this.reloadLeft = 0;
    this.dryFired = false;
    this.switchTo = null;
    this.lowered = 0;
    this.anim = null;
    this.spin = 0;
    // Not aiming and no bow drawn (a quick load comes through here too): a drawn bow must not shoot by itself.
    this.aimT = 0;
    this.aimWant = false;
    this.drawing = false;
    this.drawn = 0;
    this.flash = 0;
    this.kills = 0;
    this.itemsTaken = 0;
    this.playTime = 0;
    this.finished = false;
    this.noise = false;
    this.noisesAt = [];
    this.navTimer = 0;
    this.nav.source = -2;
    this.controls.fire = false;
    this.jumpQueued = false;
    this.reloadQueued = false;
    this.useQueued = false;
    this.resetWater();
    this.itemBack.clear();
    this.asked.clear();
    this.enemyGoals.clear();
    this.hordeCount = 0;
    this.exitSent = false;
    this.deadFor = 0;
    this.hurtBy = -1;
    if (this.match) this.placeFighters();
    // SPWN: alone, the map's start is checked like every other spawn (spawnSafety.ts).
    else this.settleStart();
    // NET: joined a map in progress: where the host put this player (spec §7.2).
    if (this.joinSpawn) this.placeAt(this.me, this.joinSpawn, 'late-join');
    this.syncPlayerBody();
    this.updateHud();
  }

  private syncPlayerBody(): void {
    const b = this.playerBody;
    const p = this.player;
    b.x = p.x;
    b.y = p.y;
    // In the air (a jump, or knocked up by a blow), they still take up the floor they will land on:
    // enemies do not walk in under them, to be inside them when they come down. (Not swimming: fish pass below.)
    const floor = p.onGround || (this.hasWater && waterIn(this.space, p.x, p.y, p.z)) ? p.z : this.floorBelow(p.x, p.y, p.z);
    b.z = floor;
    b.h = PLAYER_HEIGHT + (p.z - floor);
    b.solid = !this.dead;
  }

  // ------------------------------------------------------------ control

  start(): void {
    if (this.raf) return;
    this.last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      // GEN-1: the first frame's time can be a moment before start() read the clock: never a step back in time.
      const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      this.onFrame?.(dt);
      // While the graphics card is being reset nothing can be seen, so the game waits.
      if (!this.paused && !this.timeHeld && !this.renderer.lost) {
        this.acc += dt;
        while (this.acc >= TICK) {
          this.tick(TICK);
          this.acc -= TICK;
        }
      }
      this.draw();
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.env?.dispose();
    this.env = null;
    void this.audio?.ctx.close();
    this.audio = null;
    this.sounds = null;
    this.music = null;
    this.renderer.dispose();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.controls.fire = false;
    this.env?.setPaused(paused);
    this.updateAudio();
  }

  setRain(on: boolean): void {
    this.rain = on;
    if (!on) this.rainCount = 0;
    this.updateAudio();
  }

  setPreset(p: Preset): void {
    this.renderer.setPreset(p);
  }

  /** Mouse or touch look, in pixels moved. */
  addLook(dx: number, dy: number): void {
    this.look.x += dx;
    this.look.y += dy;
  }

  use(): void {
    this.useQueued = true;
  }

  jump(): void {
    if (this.allowJump) this.jumpQueued = true;
  }

  reload(): void {
    this.reloadQueued = true;
  }

  /** Switch to a weapon the player has. Returns false if they do not have it. */
  selectWeapon(w: WeaponId): boolean {
    if (!this.owned.has(w) || this.dead) return false;
    if (w === (this.switchTo ?? this.weapon)) return true;
    this.switchTo = w;
    this.reloadLeft = 0;
    this.anim = null;
    this.drawing = false;
    this.drawn = 0;
    this.burstLeft = 0;
    this.swing = null;
    // Nothing of the old weapon's comes out later (a pump or a reload cut short keeps its case).
    this.ejects.length = 0;
    this.cycling = null;
    return true;
  }

  /**
   * A number key: the weapon in that slot. Two or more weapons can share a slot
   * (pistol and magnum, all the bows...): pressing it again goes to the next one.
   */
  selectSlot(slot: number): boolean {
    const inSlot = ALL_WEAPON_IDS.filter((w) => this.owned.has(w) && this.defs[w].slot === slot);
    if (!inSlot.length) return false;
    const cur = inSlot.indexOf(this.switchTo ?? this.weapon);
    return this.selectWeapon(inSlot[(cur + 1) % inSlot.length]);
  }

  /** Next (1) or previous (−1) weapon the player has, in slot order. */
  cycleWeapon(dir: 1 | -1): void {
    const owned = ALL_WEAPON_IDS.filter((w) => this.owned.has(w));
    const cur = owned.indexOf(this.switchTo ?? this.weapon);
    this.selectWeapon(owned[(cur + dir + owned.length) % owned.length]);
  }

  /** Give a weapon with a full magazine and some spare ammunition (tests and the debug panel). */
  giveWeapon(w: WeaponId): void {
    this.needWeapons([w]);
    this.owned.add(w);
    this.mags[w] = this.defs[w].magazine;
    const a = WEAPON_AMMO[w];
    // Up to the most they can carry now (more with a backpack).
    if (a) this.reserve[a] = Math.min(this.maxAmmo(a), this.reserve[a] + Math.max(this.defs[w].magazine * 2, WEAPON_PICKUP_AMMO[w]));
  }

  /** Set spare ammunition directly (tests), up to the most they can carry now (more with a backpack). */
  setReserve(a: AmmoType, n: number): void {
    this.reserve[a] = Math.max(0, Math.min(this.maxAmmo(a), Math.round(n)));
  }

  /** Set health and armor directly (tests and the debug panel). */
  setCondition(health: number, armor?: number): void {
    this.health = Math.max(0, Math.min(200, Math.round(health)));
    if (armor !== undefined) this.armor = Math.max(0, Math.min(100, Math.round(armor)));
    this.dead = this.health <= 0;
  }

  /** Put a test sprite (a lamp) on a floor; proves sprites stand at the right height. */
  addSprite(x: number, y: number, floor: number): void {
    this.sprites.push({ x, y, z: standHeight(this.space, floor, x, y), texture: 'spr_lamp', size: 0.9, light: 1 });
  }

  /** Move the player (for tests and the debug panel). SPWN: exactly there, unchecked on purpose (teleportTo checks real pads). */
  teleport(x: number, y: number, floor: number): void {
    const p = this.player;
    p.x = x;
    p.y = y;
    // On a lift: on its floor wherever it is now (not inside it).
    p.z = this.standAt(floor, x, y);
    p.eyeZ = p.z + EYE_HEIGHT;
    p.vz = 0;
    this.syncPlayerBody();
  }

  /** Wake every enemy (tests). */
  wakeAll(): void {
    for (const e of this.enemies) this.brain.wake(e);
  }

  /** Put an enemy somewhere (tests). */
  moveEnemy(id: string, x: number, y: number, floor = 0): boolean {
    const e = this.enemies.find((q) => q.id === id);
    if (!e) return false;
    e.x = x;
    e.y = y;
    e.z = standHeight(this.space, floor, x, y);
    e.body.x = x;
    e.body.y = y;
    e.body.z = e.z;
    return true;
  }

  // ------------------------------------------------------------ simulation

  /** Run the simulation for `seconds` straight away with fixed controls (tests). */
  simulate(input: Partial<Controls> & Actions, seconds: number): void {
    const { use, jump, reload, weapon, cycle, lookX, lookY, ...held } = input;
    Object.assign(this.controls, { forward: 0, strafe: 0, turn: 0, pitch: 0, run: false, fire: false, aim: false, rise: 0 }, held);
    if (use) this.use();
    if (jump) this.jump();
    if (reload) this.reload();
    if (weapon) this.selectWeapon(weapon);
    if (cycle) this.cycleWeapon(cycle);
    if (lookX || lookY) this.addLook(lookX ?? 0, lookY ?? 0);
    const n = Math.round(seconds / TICK);
    for (let i = 0; i < n; i++) this.tick(TICK);
    Object.assign(this.controls, { forward: 0, strafe: 0, turn: 0, pitch: 0, run: false, fire: false, aim: false });
    this.updateHud();
    this.draw();
  }

  private tick(dt: number): void {
    if (this.finished) return;
    // A dialogue that pauses the game (or waits for a choice) holds everything (never online).
    if (this.talk.holds && !this.net) {
      this.look.x = 0;
      this.look.y = 0;
      this.useQueued = false;
      this.jumpQueued = false;
      return;
    }
    if (this.finishWaiting) {
      // Dying while the goodbye is said: "You died", not "Map complete" (in co-op the others carry on).
      if (this.dead && this.mode === 'single') this.finishWaiting = false;
      else if (!this.talk.active && !this.storyRunner.busy) {
        this.finishWaiting = false;
        this.finish();
        return;
      }
    }
    this.time += dt;
    this.followAction(dt);
    if (!this.storyStarted) {
      this.storyStarted = true;
      this.storyRunner.start();
      // Flags already on as the map starts (carried from an earlier map or episode): their "A flag is turned on" events
      // run now, once, as if turned on here. Turning one on again later is no change: they do not run again for it.
      const carried = [...this.carriedFlags].filter((f) => this.flags.has(f));
      this.carriedFlags.clear();
      for (const f of carried) this.storyRunner.notify('flag', { flag: f });
    }
    // Multiplayer games never stop for a cutscene.
    if (this.match && this.storyRunner.cutscene) this.skipCutscene();
    // During a cutscene the player cannot act and enemies wait (except those walking in it).
    const scene = this.storyRunner.cutscene !== null;
    if (!this.dead) {
      this.hurtBy = -1;
      this.hurtHow = '';
    }
    if (scene) {
      this.storyRunner.tickCutscene(dt);
      this.tickWalkers(dt);
    }
    if (!this.dead && !scene) this.playTime += dt;
    const p = this.player;
    const c = this.controls;
    // Look.
    this.tickAim(dt, !!scene);
    if (!this.dead && !scene) {
      const k = this.lookScale();
      p.yaw += (this.look.x * 0.0026 + c.turn * TURN_SPEED * dt) * k + this.assistYaw;
      p.pitch = Math.max(-1.15, Math.min(1.15, p.pitch + (-this.look.y * 0.0026 + (c.pitch ?? 0) * PITCH_SPEED * dt) * k));
    }
    this.look.x = 0;
    this.look.y = 0;
    this.assistYaw = 0;
    // Water: wading slows the player; in deep water they swim.
    const wet = this.hasWater ? waterIn(this.space, p.x, p.y, p.z) : null;
    const swimming = !!wet?.deep && p.z <= wet.swimTop + 0.05 && p.vz <= LEAP_VZ;
    // Jump (swimming: a kick upwards, or a leap out at the surface).
    if (this.jumpQueued) {
      this.jumpQueued = false;
      if (this.allowJump && !this.dead && !scene) {
        if (swimming) p.vz = p.z >= wet!.swimTop - 0.6 ? JUMP_SPEED : Math.max(p.vz, SWIM_RISE * 1.4);
        else this.mover.jump(p);
      }
    }
    // Move.
    const pl = this.settings.player;
    const aimSlow = 1 - this.aimEase() * (1 - this.settings.aim.slow / 100);
    // Running while looking through a scope holds the breath instead (when that is on).
    const run = c.run && !this.breathHeld();
    let speed = this.dead || scene ? 0 : (run ? pl.runSpeed : pl.walkSpeed) * dt * this.speedFactor() * aimSlow;
    if (swimming) speed *= SWIM_SPEED;
    else if (wet) speed *= 1 - Math.min(0.45, (wet.top - p.z) * 0.1);
    let fx = c.forward;
    let sx = c.strafe;
    const len = Math.hypot(fx, sx);
    if (len > 1) {
      fx /= len;
      sx /= len;
    }
    const cos = Math.cos(p.yaw);
    const sin = Math.sin(p.yaw);
    let dx = (cos * fx - sin * sx) * speed;
    let dy = (sin * fx + cos * sx) * speed;
    // A current pushes whoever is in the water.
    const cur = wet?.water.current;
    if (cur && !scene) {
      const a = (cur.angle * Math.PI) / 180;
      dx += Math.cos(a) * cur.speed * dt;
      dy += Math.sin(a) * cur.speed * dt;
    }
    this.syncPlayerBody();
    if (swimming && wet) {
      const rise = this.dead || scene ? 0 : Math.max(-1, Math.min(1, c.rise ?? 0));
      const atTop = p.z >= wet.swimTop - 0.3;
      // Swimming forward while looking up or down goes that way.
      const tilt = Math.abs(p.pitch) > 0.15 ? Math.sin(p.pitch) : 0;
      let target = rise * SWIM_RISE + (speed > 0 ? fx * tilt * SWIM_RISE * 1.4 : 0);
      if (!target) target = atTop && !this.dead ? 0 : -SWIM_SINK;
      // Up and forward at the top: a leap out onto a ledge (as a jump would).
      if (atTop && rise > 0 && fx > 0.3 && this.allowJump) p.vz = JUMP_SPEED;
      else p.vz += (Math.max(-SWIM_RISE * 1.4, Math.min(SWIM_RISE * 1.4, target)) - p.vz) * Math.min(1, dt * 6);
      if (p.vz > LEAP_VZ) this.mover.move(p, dx, dy, dt, this.playerBody);
      else this.mover.swim(p, dx, dy, dt, wet.swimTop, this.playerBody);
    } else this.walkMover(p).move(p, dx, dy, dt, this.playerBody, wet ? this.climbOut(wet, p.z) : 0);
    this.mover.settleEye(p, dt);
    if (this.dead) p.eyeZ = Math.max(p.z + 1.5, p.eyeZ - dt * 12);
    this.syncPlayerBody();
    // The weapon (and the view) bob while walking: two steps per swing, quicker when moving faster.
    const stride = Math.hypot(dx, dy) / Math.max(dt, 1e-6);
    const walking = p.onGround && stride > 0.05;
    this.bob.amount += ((walking ? Math.min(1, stride / 4.4) : 0) - this.bob.amount) * Math.min(1, dt * 8);
    if (walking) this.bob.phase += dt * Math.max(6, Math.min(13, 4 + stride * 1.25));
    if (this.hasWater) this.tickWater(dt, !!scene, walking);
    this.tickSound(walking, stride);
    // Weapons, rockets, effects, pickups.
    this.assistFire = false;
    if (!this.dead && !scene && (this.assist.aim || this.assist.autoFire)) this.applyAssist(dt);
    if (!this.dead && !scene) this.tickWeapon(dt);
    this.tickFeel(dt);
    if (this.runsWorld) {
      this.tickRockets(dt);
      this.tickFireballs(dt);
    }
    // Effects age and move (debris falls, casings bounce, drops splash); the list is capped.
    this.effects = this.fx.step(this.effects, dt, (k) => this.effectTime(k));
    this.flash = Math.max(0, this.flash - dt * 9);
    if (!this.dead && !scene) this.collect();
    if (!this.dead && !scene) this.tickStuckHelp(dt);
    this.tickTorch(dt, scene);
    // Enemies (online, the host runs them; guests see where they are).
    if (!scene && !this.runsWorld) this.glideEnemies(dt);
    else if (!scene) {
      this.updateNav(dt);
      if (this.noise || this.noisesAt.length) this.hearNoises();
      for (const e of this.enemies) {
        this.enemyMoved = false;
        const x0 = e.x;
        const y0 = e.y;
        this.brain.update(e, dt);
        // Anything that did not walk this step still falls (off a ledge, after a leap, when killed in the air).
        if (!this.enemyMoved) this.settleEnemy(e, dt);
        this.enemyFloor(e, dt);
        this.enemyDot(e, dt);
        // A hunting enemy held up on a lift rides it (rather than waiting on it for good). ENM-15: also a lift that only
        // goes when used, as the player can use any lift by standing on it.
        if (this.lifts.length && e.awake && e.mode === 'chase' && e.onGround && Math.abs(e.x - x0) + Math.abs(e.y - y0) < 1e-3) this.stepOnLift(e.x, e.y, e.z, true);
      }
    }
    // Switches, doors and the exit.
    if (this.useQueued) {
      this.useQueued = false;
      // SPWN (SPW-17): using something ends the comeback's protection.
      this.comebackSafe = 0;
      if (!this.dead && !scene && !this.tryRevive()) this.tryUse();
    }
    for (const s of this.switches) s.pressed = Math.max(0, s.pressed - dt);
    let moved = false;
    if (this.runsWorld)
      for (const d of this.doors) {
        if (d.target === 1 && d.open >= 1 && !d.held) {
          d.wait -= dt;
          if (d.wait <= 0 && !this.someoneUnder(d)) d.target = 0;
        }
        const goal = d.target;
        if (d.open === 0 && goal === 1) this.storyRunner.notify('door', { door: { floor: this.level.floors[d.floor].id, x: d.x, y: d.y } });
        if ((d.open === 0 && goal === 1) || (d.open === 1 && goal === 0)) this.doorSound(d, goal === 1);
        if (d.open !== goal) {
          const step = DOOR_SPEED * dt * (goal ? 1 : -1);
          let next = Math.max(0, Math.min(1, d.open + step));
          // A closing door stops above the player (or an enemy) instead of crushing them.
          if (goal === 0 && this.someoneUnder(d)) next = d.open;
          if (next !== d.open) {
            d.open = next;
            moved = true;
          }
        }
      }
    if (moved) {
      this.doorsMoved = this.time;
      this.updateBlockers();
    }
    if (this.runsWorld) {
      this.tickLifts(dt);
      this.tickBarrels(dt);
    }
    if (!scene) this.tickPowers(dt);
    if (!this.dead && !scene) this.checkFloor(dt);
    this.markSeen(dt);
    if (!this.dead && !scene) this.checkExit();
    if (!scene) {
      this.checkCheckpoints();
      this.keepRecordDue();
    }
    if (!this.dead && !this.match) this.noteDoorway();
    // In a multiplayer game the map's events go on while this player waits to come back (the others play on).
    if ((!this.dead || this.match) && !scene && !this.finished) this.storyRunner.tick(dt);
    if (this.match) this.tickMatch(dt);
    this.stepRain(dt);
    this.stepEffects(dt);
    this.updateHud();
    this.emitCutscene();
  }

  /** On-screen controls help: turn a little towards an enemy near the crosshair, and shoot one under it. */
  private applyAssist(dt: number): void {
    const p = this.player;
    let best: { a: number; d: number } | null = null;
    for (const e of this.enemies) {
      // STY-56: only what counts as an enemy (not a friend, nor an animal, the player only looks at).
      if (e.mode === 'dead' || !e.seesPlayer || !countsAsFoe(e.def)) continue;
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 18 || d < 0.01) continue;
      let a = Math.atan2(dy, dx) - p.yaw;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      if (!best || Math.abs(a) < Math.abs(best.a)) best = { a, d };
    }
    if (!best) return;
    if (this.assist.aim && Math.abs(best.a) < 0.16) p.yaw += Math.max(-1.1 * dt, Math.min(1.1 * dt, best.a * 0.5));
    if (this.assist.autoFire && Math.abs(best.a) < Math.max(0.04, 0.35 / best.d)) this.assistFire = true;
  }

  /**
   * Controller look (gamepad.ts gives it once a frame while playing): slower while aiming down the sights (the player's
   * ADS speed), and aim assist when the game has it and the player has it on. Aim assist only ever slows the player's
   * own turning near an enemy and, when the creator chose it, follows part of a moving enemy while the player moves or
   * turns: it never turns the view by itself and never snaps.
   */
  padLook(dx: number, dy: number, dt: number, o: { ads: number; assist: { on: boolean | null; strength: number | null }; active: boolean }): void {
    const e = this.aimEase();
    const ads = e > 0 ? 1 + e * (o.ads - 1) : 1;
    const c = controllerOf(this.settings);
    const a = assistFor(c, o.assist);
    let scale = 1;
    if (a.on && (dx || dy || o.active) && this.assistOk()) {
      const opts = { strength: a.strength, slowdown: c.slowdown, friction: c.friction, rotation: c.rotation };
      const now = this.assistNow();
      scale = assistScale(now.pick, opts);
      if (now.pick) this.assistYaw += assistFollow(now.view, now.targets[now.pick.index], now.pick, opts, o.active, dt);
    }
    if (dx || dy) this.addLook(dx * ads * scale, dy * ads * scale);
  }

  /** Mouse look: aim assist's slowdown and friction too, only when the creator gave them to the mouse (never the following). */
  mouseLook(dx: number, dy: number, assist: { on: boolean | null; strength: number | null }): void {
    const c = controllerOf(this.settings);
    let scale = 1;
    if (c.mouse) {
      const a = assistFor(c, assist);
      if (a.on && this.assistOk()) scale = assistScale(this.assistNow().pick, { strength: a.strength, slowdown: c.slowdown, friction: c.friction, rotation: false });
    }
    this.addLook(dx * scale, dy * scale);
  }

  /** The enemy aim assist helps with now, if any (tests, the controller check). */
  assistTarget(): { id: string | null; q: number } | null {
    if (!this.assistOk()) return null;
    const now = this.assistNow();
    return now.pick ? { id: (now.targets[now.pick.index] as AssistTarget & { id?: string }).id ?? null, q: now.pick.q } : null;
  }

  private assistOk(): boolean {
    return !this.dead && !this.finished && !this.storyRunner.cutscene;
  }

  /**
   * What aim assist can help with now (once a tick): enemies that count as enemies (not friends, animals, pickups or
   * scenery) and, in a match, players and bots this player can hurt; alive, in front, within ASSIST_RANGE and in sight
   * (walls and closed doors hide them).
   */
  private assistNow(): { view: AssistView; targets: AssistTarget[]; pick: AssistPick | null } {
    const p = this.player;
    const m = this.assistMemo;
    // Once a tick, unless the view moved since (a teleport, a cutscene's end, a test).
    if (m && m.t === this.time && m.view.x === p.x && m.view.y === p.y && m.view.yaw === p.yaw && m.view.pitch === p.pitch && m.view.z === p.eyeZ) return m;
    const vel = (o: object, x: number, y: number) => {
      const was = this.assistSeen.get(o);
      this.assistSeen.set(o, { x, y, t: this.time });
      const span = was ? this.time - was.t : 0;
      return was && span > 0 && span < 0.5 ? { vx: (x - was.x) / span, vy: (y - was.y) / span } : { vx: 0, vy: 0 };
    };
    const view: AssistView = { x: p.x, y: p.y, z: p.eyeZ, yaw: p.yaw, pitch: p.pitch, ...vel(p, p.x, p.y) };
    const eye = { x: p.x, y: p.y, z: p.eyeZ };
    const targets: (AssistTarget & { id?: string })[] = [];
    const consider = (o: object, id: string | undefined, x: number, y: number, z: number, h: number, r: number) => {
      const v = vel(o, x, y);
      const d = Math.hypot(x - p.x, y - p.y);
      if (d > ASSIST_RANGE || d < 0.05) return;
      const a = Math.atan2(y - p.y, x - p.x) - p.yaw;
      if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) > 0.7) return;
      if (!this.inSight(eye, x, y, z, h, r)) return;
      targets.push({ x, y, z, h, r, ...v, ...(id ? { id } : {}) });
    };
    for (const e of this.enemies) if (e.mode !== 'dead' && countsAsFoe(e.def)) consider(e, e.id, e.x, e.y, e.z, e.def.height, shotRadius(e));
    if (this.match)
      for (const f of this.fighters)
        if (f !== this.me && !f.dead && !f.left && this.match.canHurt(this.me, f)) consider(f, undefined, f.p.x, f.p.y, f.p.z, PLAYER_HEIGHT, PLAYER_RADIUS + 0.04);
    this.assistMemo = { t: this.time, view, targets, pick: pickAssistTarget(view, targets) };
    return this.assistMemo;
  }

  /** Tell the shell when the cutscene's fade or caption changes. */
  private emitCutscene(): void {
    const v = this.storyRunner.cutscene;
    const key = v ? `${v.name}|${v.fade.toFixed(2)}|${v.caption ?? ''}` : '';
    if (key === this.cutKey) return;
    this.cutKey = key;
    this.onCutscene(v);
  }

  /** Skip the cutscene playing (Esc, Enter or the Skip button). */
  skipCutscene(): void {
    this.storyRunner.skip();
    this.emitCutscene();
  }

  /** Start a map's cutscene now (the editor's preview, tests). */
  playCutscene(id: string): boolean {
    const ok = this.storyRunner.playById(id);
    this.emitCutscene();
    return ok;
  }

  private tickWalkers(dt: number): void {
    for (const [id, to] of this.walkers) {
      const e = this.enemies.find((q) => q.id === id && q.mode !== 'dead');
      const dx = e ? to.x - e.x : 0;
      const dy = e ? to.y - e.y : 0;
      const d = Math.hypot(dx, dy);
      // There, with more of the walk to go (a walk in legs): on to its next point.
      if (e && d < 0.08 && this.nextLeg(id)) continue;
      if (!e || d < 0.08) {
        this.walkers.delete(id);
        // There: back to standing, unless it was already after the player (walking shows as chasing).
        if (e && !e.awake && e.mode === 'chase') {
          e.mode = 'idle';
          e.walk = 0;
        }
        continue;
      }
      const step = Math.min(d, e.stats.speed * dt);
      e.yaw = Math.atan2(dy, dx);
      e.mode = 'chase';
      e.walk += step;
      // ENM-17: as narrow as it walks in the game, so a big one (the Warlord) goes through a one-cell doorway here too.
      const r = e.body.r;
      e.body.r = Math.min(r, WALK_RADIUS);
      try {
        this.mover.move(e, (dx / d) * step, (dy / d) * step, dt, e.body);
      } finally {
        e.body.r = r;
      }
    }
  }

  private storyHost(): StoryHost {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const game = this;
    return {
      // (Dead in a multiplayer game, the host's body sets nothing off: the others still can.)
      playerAt: () => (game.dead ? { x: NaN, y: NaN, floor: -2 } : { x: game.player.x, y: game.player.y, floor: bandAt(game.level, game.player.z + 1) }),
      // Co-op: the other players (and bots) set off areas too.
      othersAt: () =>
        game.fighters
          .filter((f) => f !== game.me && !f.left && !f.dead)
          // (A guest where the host believes it is, not where it says it is.)
          .map((f) => game.netTrust.get(f) ?? f.p)
          .map((p) => ({ x: p.x, y: p.y, floor: bandAt(game.level, p.z + 1) })),
      floorIndex: (id) => game.level.floors.findIndex((f) => f.id === id),
      // Only creatures that count as enemies: a deer or a friendly bird left alive still counts as "all killed".
      enemiesLeft: () =>
        game.enemies.filter((e) => e.mode !== 'dead' && countsAsFoe(e.def)).length +
        // Hidden ones count until killed (a body an event cleared away does not).
        [...game.hiddenThings.values()].filter((h) => isFoe(h.thing) && h.enemy?.mode !== 'dead').length,
      act: (a) => game.act(a),
      camera: (): Cam => ({ x: game.player.x, y: game.player.y, z: game.player.eyeZ * UNIT, yaw: game.player.yaw, pitch: game.player.pitch }),
      eyeAt: (f, x, y) => (standHeight(game.space, f, x, y) + EYE_HEIGHT) * UNIT,
      // A walk in legs: an enemy still walking goes on to this point once it gets where it is going, so it ends in the
      // same place whether the cutscene is watched or skipped (a walk never cuts a corner the creator went round).
      walk: (thing, x, y) => {
        if (!game.enemies.some((e) => e.id === thing)) return;
        if (!game.walkers.has(thing)) game.walkers.set(thing, { x, y });
        else game.walkLegs.set(thing, [...(game.walkLegs.get(thing) ?? []), { x, y }]);
      },
      talking: () => game.talk.active,
      // (Where dialogues never play, a match other than co-op, a cutscene's dialogue is never said, skipped or not.)
      stopTalk: (id, started) => ((game.match && game.match.mode !== 'coop') || game.isGuest ? 'done' : game.talk.hurry(id, started)),
      walksDone: (skipped) => game.endWalks(skipped),
    };
  }

  /**
   * A cutscene ended (watched or skipped, the same): a walk not finished yet is walked the rest of the way at once
   * (walls still stop it), so the enemy is where the walk leads. Then no walk goes on into the game or a later cutscene.
   */
  private endWalks(_skipped: boolean): void {
    // (Where each walker is and where it is going: a new leg is not "stuck".)
    const at = () => [...this.walkers].flatMap(([id, to]) => this.enemies.filter((e) => e.id === id).flatMap((e) => [e.x, e.y, to.x, to.y]));
    for (let i = 0; this.walkers.size && i < 60 * 60; i++) {
      const before = at();
      this.tickWalkers(TICK);
      const after = at();
      // Stuck against a wall or another body: it stays there.
      if (after.length === before.length && after.every((v, k) => Math.abs(v - before[k]) < 1e-6)) break;
    }
    this.walkers.clear();
    this.walkLegs.clear();
  }

  /** A walker got where it was going: on to the next leg of its walk, if it has one. */
  private nextLeg(id: string): boolean {
    const legs = this.walkLegs.get(id);
    const to = legs?.shift();
    if (!legs?.length) this.walkLegs.delete(id);
    if (!to) return false;
    this.walkers.set(id, to);
    return true;
  }

  /**
   * Turn a flag on or off; turning one on runs the events waiting for it (also when it was on only because an earlier
   * map or episode had turned it on).
   */
  setFlag(name: string, on: boolean): void {
    // However it was typed: one flag (see flagName).
    name = flagName(name);
    if (!name) return;
    const had = this.flags.has(name) && !this.carriedFlags.has(name);
    this.carriedFlags.delete(name);
    if (on) this.flags.add(name);
    else this.flags.delete(name);
    if (on && !had) this.storyRunner.notify('flag', { flag: name });
  }

  /** Start a dialogue by id (events, people, scripts). False if there is no such dialogue, or in a match. */
  startDialogue(id: string): boolean {
    // Online, the host's game runs the story; other players see its dialogues.
    if ((this.match && this.match.mode !== 'coop') || this.isGuest) return false;
    // Who is talking is set again by useThing when the player started it by talking to someone.
    this.talkingTo = null;
    return this.talk.start(id);
  }

  /** Do one event or cutscene action. */
  private act(a: EventAction): void {
    // Online co-op: the host runs the map's events; the other players see, hear and get what they do.
    const host = this.net?.role === 'host' ? this.net : null;
    switch (a.do) {
      case 'message':
        if (a.text) this.onMessage(a.text);
        if (a.text) host?.event({ k: 'note', text: a.text });
        return;
      case 'sequence':
        if (a.id) this.onStory(a.id);
        if (a.id) host?.event({ k: 'seq', id: a.id });
        return;
      case 'document':
        if (a.id) this.onRead(a.id, null, false);
        if (a.id) host?.event({ k: 'doc', id: a.id });
        return;
      case 'cutscene':
        this.storyRunner.playById(a.id);
        return;
      case 'sound':
        this.eventSound(a.sound);
        host?.event({ k: 'sound', sound: a.sound });
        return;
      case 'music':
        void this.setMusicAsset(a.asset);
        host?.event({ k: 'music', asset: a.asset ?? null });
        return;
      case 'door': {
        const f = this.level.floors.findIndex((fl) => fl.id === a.floor);
        for (const d of this.doors) {
          if (d.floor !== f || d.x !== a.x || d.y !== a.y) continue;
          if (a.open) {
            d.target = 1;
            d.held = true;
          } else {
            d.held = false;
            d.wait = 0;
            d.target = 0;
          }
        }
        return;
      }
      case 'show':
        // Only the host (or a game alone) shows and hides things; guests are told.
        if (!this.isGuest) this.showThing(a.thing);
        return;
      case 'hide':
        if (!this.isGuest) this.hideThing(a.thing);
        return;
      case 'light':
        this.ambient = a.level;
        host?.event({ k: 'light', level: a.level });
        return;
      case 'give':
        this.give(a.item);
        return;
      case 'dialogue':
        if (a.id) this.startDialogue(a.id);
        return;
      case 'flag':
        this.setFlag(a.flag, a.on);
        return;
      case 'end':
        this.finish();
        return;
      case 'goto':
        // Alone or the co-op host (whose next map every player goes to); a deathmatch's story never runs this.
        if ((this.match && this.match.mode !== 'coop') || this.isGuest || (!a.episode && !a.level)) return;
        this.leaveTo = { episode: a.episode, level: a.level, transition: a.transition };
        this.finish();
        return;
    }
  }

  /**
   * The map is ending: what a story "give" just put at the player's feet (an answer that gives something and goes to
   * another map, an event that gives and ends the map) is theirs first, so it goes on with them; keys too.
   */
  private takeGiven(): void {
    if (this.isGuest) return;
    for (const pk of this.pickups) {
      if (pk.taken || !pk.dropped || !pk.id.startsWith('give-') || !this.takePickup(pk, false)) continue;
      if (this.match) this.pickupGone(pk);
      else pk.taken = true;
      const key = thingInfo(pk.type).key;
      if (key) this.handedKeys.add(key);
    }
  }

  /** Hand the player an item: it lands at their feet and is picked up as usual. */
  private give(item: GiveItem): void {
    const type = (item === 'health' ? 'pickup_health' : item === 'armor' ? 'pickup_armor' : item) as ThingType;
    const p = this.player;
    this.pickups.push({ id: `give-${++this.giveCount}`, type, x: p.x, y: p.y, z: p.z, sprite: thingInfo(type).sprite, light: 1, taken: false, dropped: true });
    // Online co-op: every other player gets one too, at their feet.
    const net = this.net;
    if (net?.role !== 'host') return;
    for (const f of this.fighters) {
      if (f.kind !== 'remote' || f.left || f.dead) continue;
      const at = f.goal ?? f.p;
      const id = `give-${++this.giveCount}`;
      this.pickups.push({ id, type, x: at.x, y: at.y, z: at.z, sprite: thingInfo(type).sprite, light: 1, taken: false, dropped: true });
      net.event({ k: 'addpk', id, type, x: r3(at.x), y: r3(at.y), z: r2(at.z) });
    }
  }

  /** A map event's sound: one of the game's, or the creator's own. */
  private eventSound(sound: string): void {
    const g = gameSoundOf(sound);
    if (g) this.play(g);
    else this.playAsset(sound);
  }

  private effectTime(kind: Effect['kind']): number {
    return kind === 'puff' || kind === 'splinter'
      ? PUFF_TIME
      : kind === 'zap'
        ? ZAP_TIME
        : kind === 'boom'
          ? BOOM_TIME
          : kind === 'fire'
            ? FIRE_TIME
            : kind === 'tele'
              ? TELE_TIME
              : kind === 'splash' || kind === 'ripple'
                ? SPLASH_TIME
                : kind === 'bubble'
                  ? BUBBLE_TIME
                  : BLOOD_TIME;
  }

  // ------------------------------------------------------------ lifts, secrets, floors that hurt, teleporters

  /** Move the lifts, and everything standing on them. */
  private tickLifts(dt: number): void {
    if (!this.lifts.length) return;
    const before = this.lifts.map((l) => l.pos);
    const changed = stepLifts(this.lifts, dt, (l, next) => this.liftSqueezes(l, next));
    for (const l of changed) if (l.pos !== l.target) this.playAt('lift', l.cells[0].x + 0.5, l.cells[0].y + 0.5);
    this.carryRiders(before);
  }

  /** Lifts that moved (from `before`) carry whoever stands on them, and push aside whoever only touches their edge. */
  private carryRiders(before: readonly number[]): void {
    let any = false;
    this.lifts.forEach((l, i) => {
      const old = before[i];
      if (old === l.pos) return;
      any = true;
      const p = this.player;
      const pm = this.liftMeets(l, old, l.pos, p.x, p.y, p.z, PLAYER_RADIUS);
      if (pm && pm !== 'blocked' && (!pm.ride || p.onGround || l.pos > p.z)) {
        p.x = pm.x;
        p.y = pm.y;
        if (pm.ride) {
          p.eyeZ += l.pos - p.z;
          p.z = l.pos;
          p.vz = Math.min(p.vz, 0);
          p.onGround = true;
        }
      }
      for (const e of this.enemies) {
        if (e.mode === 'dead') {
          // A body lying on it rides along.
          if (Math.abs(e.z - old) < 0.4 && this.onLift(l, e.x, e.y)) e.z = e.body.z = l.pos;
          continue;
        }
        const m = this.liftMeets(l, old, l.pos, e.x, e.y, e.z, e.body.r);
        if (!m || m === 'blocked') continue;
        e.x = e.body.x = m.x;
        e.y = e.body.y = m.y;
        if (m.ride) e.z = e.body.z = l.pos;
      }
      for (const f of this.fighters) {
        if (f.kind !== 'bot') continue;
        const m = this.liftMeets(l, old, l.pos, f.p.x, f.p.y, f.p.z, PLAYER_RADIUS);
        if (!m || m === 'blocked') continue;
        f.p.x = f.body.x = m.x;
        f.p.y = f.body.y = m.y;
        if (m.ride) {
          f.p.eyeZ += l.pos - f.p.z;
          f.p.z = f.body.z = l.pos;
        }
      }
      for (const pk of this.pickups) if (pk.lift === l) pk.z = l.pos;
      // Exit and teleporter pads on a lift go up and down with it (and work wherever it is).
      for (const x of this.exits) if (x.lift === l) x.z = l.pos;
      for (const t of this.teleporters) if (t.lift === l) t.z = l.pos;
      for (const b of this.barrels)
        if (b.lift === l) {
          b.z = l.pos;
          b.body.z = l.pos;
        }
    });
    if (any) {
      this.liftsMoved = this.time;
      this.syncLifts();
      this.syncPlayerBody();
    }
  }

  private onLift(l: LiftState, x: number, y: number): boolean {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    return l.cells.some((c) => c.x === cx && c.y === cy);
  }

  /** The lift whose floor is under (x, y) at height z, if any: something lying there rides it. */
  private liftUnder(x: number, y: number, z: number): LiftState | undefined {
    return this.lifts.find((l) => this.onLift(l, x, y) && Math.abs(l.pos - z) < 0.4);
  }

  /** Would raising the lift to `next` squeeze someone against a ceiling or into a wall? */
  private liftSqueezes(l: LiftState, next: number): boolean {
    const p = this.player;
    if (!this.dead && this.liftMeets(l, l.pos, next, p.x, p.y, p.z, PLAYER_RADIUS) === 'blocked') return true;
    for (const e of this.enemies) if (e.mode !== 'dead' && this.liftMeets(l, l.pos, next, e.x, e.y, e.z, e.body.r) === 'blocked') return true;
    for (const f of this.fighters)
      if (f.kind === 'bot' && !f.dead && this.liftMeets(l, l.pos, next, f.p.x, f.p.y, f.p.z, PLAYER_RADIUS) === 'blocked') return true;
    return false;
  }

  /**
   * Lift l moving from `from` to `to`, and a body (feet at z, radius r) at (x, y). Null: the lift does not move it.
   * 'blocked': there is no room for it (the lift turns back). Otherwise where it goes, and whether it rides along.
   * Someone only touching the lift's edge (centre off it) never rides: they are pushed clear of it (at most their own
   * radius), or the lift turns back and they stay on their own floor. Someone standing on it rides, pulled wholly onto
   * it (its cells are one platform) when part of them would hit a ceiling or a wall beside it. Nobody is carried into a
   * wall or a ceiling, or left in the air.
   */
  private liftMeets(
    l: LiftState,
    from: number,
    to: number,
    x: number,
    y: number,
    z: number,
    r: number,
  ): { x: number; y: number; ride: boolean } | 'blocked' | null {
    if (z < Math.min(from, to) - 0.4 || z > Math.max(from, to) + 0.4 || !this.overLift(l, x, y, r)) return null;
    const up = to > from;
    const isLift = (cx: number, cy: number) => l.cells.some((c) => c.x === cx && c.y === cy);
    if (!this.onLift(l, x, y)) {
      // Going down, the floor they stand on holds them.
      if (!up) return null;
      for (const q of this.clearOf(x, y, r, isLift)) if (this.fitsWithLift(l, to, q.x, q.y, z, r)) return { ...q, ride: false };
      return 'blocked';
    }
    if (this.fitsWithLift(l, to, x, y, to, r)) return { x, y, ride: true };
    for (const q of this.clearOf(x, y, r, (cx, cy) => !isLift(cx, cy))) if (this.fitsWithLift(l, to, q.x, q.y, to, r)) return { ...q, ride: true };
    return up ? 'blocked' : null;
  }

  /**
   * Places near (x, y), nearest first and each at most r away along either axis, where a body of radius r overlaps
   * no cell for which `bad` is true.
   */
  private clearOf(x: number, y: number, r: number, bad: (cx: number, cy: number) => boolean): { x: number; y: number }[] {
    const e = 0.002;
    const reach = r + e;
    const xs = [x];
    const ys = [y];
    for (let cy = Math.floor(y - r - reach); cy <= Math.floor(y + r + reach); cy++)
      for (let cx = Math.floor(x - r - reach); cx <= Math.floor(x + r + reach); cx++)
        if (bad(cx, cy)) {
          xs.push(cx - r - e, cx + 1 + r + e);
          ys.push(cy - r - e, cy + 1 + r + e);
        }
    const hits = (px: number, py: number) => {
      for (let cy = Math.floor(py - r); cy <= Math.floor(py + r - 1e-4); cy++)
        for (let cx = Math.floor(px - r); cx <= Math.floor(px + r - 1e-4); cx++) if (bad(cx, cy)) return true;
      return false;
    };
    const out: { x: number; y: number; d: number }[] = [];
    for (const nx of xs)
      if (Math.abs(nx - x) <= reach)
        for (const ny of ys) if (Math.abs(ny - y) <= reach && !hits(nx, ny)) out.push({ x: nx, y: ny, d: Math.hypot(nx - x, ny - y) });
    return out.sort((a, b) => a.d - b.d).map(({ x, y }) => ({ x, y }));
  }

  /** Does a body of radius r at (x, y) reach over any cell of lift l? */
  private overLift(l: LiftState, x: number, y: number, r: number): boolean {
    const x0 = Math.floor(x - r);
    const x1 = Math.floor(x + r - 1e-4);
    const y0 = Math.floor(y - r);
    const y1 = Math.floor(y + r - 1e-4);
    return l.cells.some((c) => c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1);
  }

  /** Can a body of radius r stand at (x, y) with its feet at z (not on anything higher), with lift l's floor at h? */
  private fitsWithLift(l: LiftState, h: number, x: number, y: number, z: number, r: number): boolean {
    const now = this.liftNow;
    const was = l.cells.map((c) => now[c.span]);
    for (const c of l.cells) now[c.span] = h;
    const pr = this.mover.probe(x, y, z, r);
    l.cells.forEach((c, i) => (now[c.span] = was[i]));
    return !!pr && pr.floor <= z + 1e-3;
  }

  /** The lift with a cell at (x, y), on any floor, whose travel reaches height z (and whose shaft is open there). */
  private liftReaching(x: number, y: number, z: number): LiftState | null {
    let best: LiftState | null = null;
    let bestOff = Infinity;
    for (const l of this.lifts) {
      const c = l.cells.find((q) => q.x === x && q.y === y);
      if (!c || z + 1 > this.space.top[c.span]) continue;
      const off = z < l.low ? l.low - z : z > l.high ? z - l.high : 0;
      if (off <= 1 && off < bestOff) {
        best = l;
        bestOff = off;
      }
    }
    return best;
  }

  /** The lift the player stands on, or the one just in front of them (called from either end of its travel, whichever floor it belongs to). */
  private liftNear(p: PlayerState = this.player): LiftState | null {
    if (!this.lifts.length) return null;
    const under = this.liftReaching(Math.floor(p.x), Math.floor(p.y), p.z);
    if (under) return under;
    for (const d of [0.6, 1.0, 1.4]) {
      const x = p.x + Math.cos(p.yaw) * d;
      const y = p.y + Math.sin(p.yaw) * d;
      const l = this.liftReaching(Math.floor(x), Math.floor(y), p.z);
      if (l) return l;
    }
    return null;
  }

  /** The height something put at (x, y) on floor f stands at: on a lift, where the lift's floor is now. */
  private standAt(f: number, x: number, y: number): number {
    const z = standHeight(this.space, f, x, y);
    const s = spanAt(this.space, Math.floor(x), Math.floor(y), z);
    const lift = s >= 0 ? this.liftNow[s] : NaN;
    return Number.isNaN(lift) ? z : Math.max(z, lift);
  }

  private useLift(p: PlayerState = this.player): boolean {
    const l = this.liftNear(p);
    if (!l) return false;
    if (startLift(l, (q, next) => this.liftSqueezes(q, next))) this.playAt('lift', l.cells[0].x + 0.5, l.cells[0].y + 0.5);
    return true;
  }

  // ------------------------------------------------------------ water

  private resetWater(): void {
    this.air = AIR_TIME;
    this.drownIn = DROWN_EVERY;
    this.bubbleIn = 1;
    this.strokeIn = 0;
    this.wetNow = null;
    this.swimNow = false;
    this.underNow = null;
    this.setMuffled(false);
  }

  /** The player and water: splashing in and out, wading steps, strokes, breath, bubbles and drowning. */
  private tickWater(dt: number, scene: boolean, walking: boolean): void {
    const p = this.player;
    const wet = waterIn(this.space, p.x, p.y, p.z);
    const swimming = !!wet?.deep && p.z <= wet.swimTop + 0.05 && p.vz <= LEAP_VZ;
    const was = this.wetNow;
    if (wet && !was) {
      // In: a big splash into deep water (or falling into shallow water), a step into shallow water.
      if (wet.deep || p.vz < -30) {
        this.play('water_in');
        this.splash(p.x, p.y, wet, 'splash');
      } else this.play('wade');
    } else if (!wet && was && (this.swimNow || was.deep)) {
      this.play('water_out');
      this.splash(p.x, p.y, was, 'ripple');
    } else if (wet && swimming && !this.swimNow && p.vz < -12) {
      // Back in after a leap.
      this.play('water_in');
      this.splash(p.x, p.y, wet, 'splash');
    }
    if (swimming && !this.toldSwim && !scene) {
      this.toldSwim = true;
      this.onMessage('Swimming: hold Jump to swim up (C swims down). Come up for air!');
    }
    // Wading: every step splashes.
    if (wet && !swimming && walking) {
      const step = Math.floor(this.bob.phase / Math.PI);
      if (step !== this.wadeStep) {
        this.wadeStep = step;
        this.play('wade');
        this.splash(p.x + Math.cos(p.yaw) * 0.3, p.y + Math.sin(p.yaw) * 0.3, wet, 'ripple');
      }
    }
    // Swimming strokes.
    const c = this.controls;
    if (swimming && wet && !this.dead && !scene && (c.forward || c.strafe || c.rise)) {
      this.strokeIn -= dt;
      if (this.strokeIn <= 0) {
        this.strokeIn = 0.8;
        this.play('swim');
        if (p.z >= wet.swimTop - 0.3) this.splash(p.x + Math.cos(p.yaw) * 0.4, p.y + Math.sin(p.yaw) * 0.4, wet, 'ripple');
      }
    } else this.strokeIn = Math.min(this.strokeIn, 0.2);
    // Breath: it runs out with the head underwater, then the player drowns.
    const under = this.dead ? null : underWater(this.space, p.x, p.y, p.eyeZ);
    if (under && !scene) {
      this.air = Math.max(0, this.air - dt);
      this.bubbleIn -= dt;
      if (this.bubbleIn <= 0) {
        this.bubbleIn = 2.5;
        this.play('bubbles');
        this.effects.push({
          kind: 'bubble',
          x: p.x + Math.cos(p.yaw) * 0.45,
          y: p.y + Math.sin(p.yaw) * 0.45,
          z: (p.eyeZ - 0.8) * UNIT,
          age: 0,
          top: under.top * UNIT,
        });
      }
      if (this.air <= 0) {
        this.drownIn -= dt;
        if (this.drownIn <= 0) {
          this.drownIn += DROWN_EVERY;
          this.hurtHow = 'drowned';
          this.damage(DROWN_DAMAGE);
          this.play('drown');
        }
      }
    } else if (!under) {
      if (this.underNow && this.air < AIR_TIME * 0.5 && !this.dead) this.play('gasp');
      this.air = Math.min(AIR_TIME, this.air + dt * 4);
      this.drownIn = DROWN_EVERY * 0.5;
    }
    this.wetNow = wet;
    this.swimNow = swimming;
    this.underNow = under;
    this.setMuffled(!!under);
  }

  private splash(x: number, y: number, w: WaterHere, kind: 'splash' | 'ripple'): void {
    this.effects.push({ kind, x, y, z: w.top * UNIT, age: 0, c: w.water.color });
  }

  /** Underwater, every sound is muffled. */
  private setMuffled(on: boolean): void {
    if (on === this.muffled) return;
    this.muffled = on;
    const a = this.audio;
    if (a) a.muffle.frequency.setTargetAtTime(on ? 650 : 20000, a.ctx.currentTime, 0.06);
  }

  /** Items and bodies in deep water float at the top (unless it is water things sink in): the height to draw them at. */
  private floatZ(x: number, y: number, z: number): number {
    if (!this.hasWater) return z;
    const w = waterIn(this.space, x, y, z);
    if (!w?.deep || w.water.sink) return z;
    return Math.max(z, w.top - 1.4 + Math.sin(this.time * 1.7 + x * 3.1 + y * 1.7) * 0.25);
  }

  /** Is there deep water under (x, y), on the level of z (stepping there would mean swimming)? */
  private deepAt(x: number, y: number, z: number): boolean {
    const s = spanAt(this.space, Math.floor(x), Math.floor(y), z + 0.01);
    return s >= 0 && !Number.isNaN(this.space.swimTop[s]);
  }

  /**
   * An enemy placed in a doorway (an old map, or a door put on it afterwards)
   * would be shut in by the closed door until the player opened it: it starts
   * on the open floor beside the door instead. It goes the way it could walk
   * (never through a wall) to the nearest such spot, on the side it faces when
   * both are as near; with no way out of the doorway it stays (the map check warns).
   * Fliers and things that never move (a turret) too: they start there, on the floor.
   */
  private outOfDoorway(e: Enemy): void {
    const sp = this.space;
    const doorIn = (t: number) => this.doorsByColumn.get(sp.column[t])?.some((d) => d.bottom < sp.top[t] && d.top > sp.bottom[t]);
    const start = spanAt(sp, Math.floor(e.x), Math.floor(e.y), e.z + 0.01);
    if (start < 0 || !doorIn(start)) return;
    const r = Math.min(e.body.r, WALK_RADIUS);
    const ahead = { x: e.x + Math.cos(e.yaw), y: e.y + Math.sin(e.yaw) };
    const seen = new Set([start]);
    let ring = [start];
    for (let step = 0; step < 8 && ring.length; step++) {
      const next: number[] = [];
      let best: { x: number; y: number; z: number; d: number } | null = null;
      for (const s of ring) {
        const x = sp.column[s] % sp.width;
        const y = (sp.column[s] - x) / sp.width;
        for (let k = 0; k < 4; k++) {
          const dx = k < 2 ? 1 - 2 * k : 0;
          const dy = k < 2 ? 0 : 5 - 2 * k;
          const c = columnIndex(sp, x + dx, y + dy);
          if (c < 0) continue;
          for (let t = sp.first[c]; t < sp.first[c] + sp.count[c]; t++) {
            if (seen.has(t) || !canStepSpans(sp, s, t)) continue;
            seen.add(t);
            next.push(t);
            if (doorIn(t)) continue;
            const pr = this.mover.probe(x + dx + 0.5, y + dy + 0.5, sp.bottom[t], r);
            const d = Math.hypot(x + dx + 0.5 - ahead.x, y + dy + 0.5 - ahead.y);
            if (pr && (!best || d < best.d)) best = { x: x + dx + 0.5, y: y + dy + 0.5, z: pr.floor, d };
          }
        }
      }
      if (best) {
        e.x = e.homeX = e.body.x = best.x;
        e.y = e.homeY = e.body.y = best.y;
        e.z = e.homeZ = e.ground = e.body.z = best.z;
        return;
      }
      ring = next;
    }
  }

  /** An enemy standing still: it falls, a flier hovers, or a swimmer treads water. */
  private settleEnemy(e: Enemy, dt: number): void {
    if (e.def.moves === 'fly' && e.mode !== 'dead') {
      this.flyEnemy(e, 0, 0, dt);
      return;
    }
    if (this.hasWater && e.mode !== 'dead' && e.def.swims) {
      const w = waterIn(this.space, e.x, e.y, e.z);
      if (w?.deep && e.z <= w.swimTop + 0.05) {
        e.vz *= Math.max(0, 1 - dt * 4);
        this.mover.swim(e, 0, 0, dt, w.swimTop, e.body);
        return;
      }
    }
    if (!e.onGround || e.vz !== 0) {
      // As narrow as it walks (a big one in a doorway still falls).
      const r = e.body.r;
      e.body.r = Math.min(r, WALK_RADIUS);
      this.mover.move(e, 0, 0, dt, e.body);
      e.body.r = r;
    }
  }

  /**
   * Walking for enemies and bots. Shallow water slows them; swimmers swim
   * through deep water, up or down towards `goalZ`; the others will not step into it.
   */
  private moveWet(m: Moving, dx: number, dy: number, dt: number, body: Body, swims: boolean, goalZ: number): boolean {
    if (!this.hasWater) return this.mover.move(m, dx, dy, dt, body);
    const w = waterIn(this.space, m.x, m.y, m.z);
    if (swims && w?.deep && m.z <= w.swimTop + 0.05) {
      const target = Math.max(-SWIM_RISE, Math.min(SWIM_RISE, (Math.min(goalZ, w.swimTop) - m.z) * 3));
      m.vz += (target - m.vz) * Math.min(1, dt * 4);
      return this.mover.swim(m, dx, dy, dt, w.swimTop, body);
    }
    if (!swims && !w?.deep && (dx || dy)) {
      const d = Math.hypot(dx, dy);
      if (this.deepAt(m.x + (dx / d) * (body.r + 0.15), m.y + (dy / d) * (body.r + 0.15), m.z)) {
        // Will not step in: still falls if in the air.
        if (!m.onGround || m.vz !== 0) this.mover.move(m, 0, 0, dt, body);
        return false;
      }
    }
    const k = w && !w.deep ? 1 - Math.min(0.4, (w.top - m.z) * 0.1) : 1;
    return this.mover.move(m, dx * k, dy * k, dt, body, w ? this.climbOut(w, m.z) : 0);
  }

  /**
   * A library creature moving: fliers fly, swimmers keep to deep water, and big ones walk
   * as if narrower so a one-cell doorway never holds them up for good.
   */
  private moveCreature(e: Enemy, dx: number, dy: number, dt: number, goalZ: number): boolean {
    const r = e.body.r;
    if (r > WALK_RADIUS) e.body.r = WALK_RADIUS;
    try {
      if (e.def.moves === 'fly') return this.flyEnemy(e, dx, dy, dt);
      if (e.def.moves === 'swim') {
        // Never out of deep water.
        const d = Math.hypot(dx, dy);
        if (!this.hasWater || (d > 0 && !this.deepAt(e.x + (dx / d) * (e.body.r + 0.15), e.y + (dy / d) * (e.body.r + 0.15), e.z))) {
          this.settleEnemy(e, dt);
          return false;
        }
      }
      return this.moveWet(e, dx, dy, dt, e.body, !!e.def.swims, goalZ);
    } finally {
      e.body.r = r;
    }
  }

  /**
   * A flier: moves without falling, and rises or sinks towards its height over the floor
   * below (lower when the room is low, down to the floor when it swoops to bite).
   */
  private flyEnemy(e: Enemy, dx: number, dy: number, dt: number): boolean {
    const r = Math.min(WALK_RADIUS, e.body.r);
    e.vz = 0;
    // No time passes for gravity: only the sideways move (over gaps and water, at its height).
    const moved = dx || dy ? this.mover.move(e, dx, dy, 0, e.body) : false;
    const pr = this.mover.probe(e.x, e.y, e.z, r);
    if (!pr) return moved;
    e.ground = pr.floor;
    const height = e.swoop ? 0 : (e.def.flyHeight ?? 4);
    // It flies at a height over the player it is after (or over where it started, when calm), never lower
    // than over the floor below, so it keeps its height across a pit rather than sinking into it.
    const ref = e.awake ? this.enemyTarget(e).p.z : e.homeZ;
    // No higher than it can shoot the player from (see EnemyBrain.hover).
    const target = Math.max(pr.floor, Math.min(Math.max(pr.floor, ref) + height, pr.ceil - PLAYER_HEIGHT, e.hoverMax));
    const rate = (e.swoop ? 22 : 9) * dt;
    e.z += Math.max(-rate, Math.min(rate, target - e.z));
    if (e.z < pr.floor) e.z = pr.floor;
    e.onGround = e.z <= pr.floor + 1e-3;
    return moved;
  }

  /** Wading: how much higher than usual they can step, to haul themselves out of the water. */
  private climbOut(w: WaterHere, z: number): number {
    const up = this.space.climbTop[w.span];
    return Number.isNaN(up) ? 0 : Math.max(0, up - z);
  }

  /** Where the player stands: secrets, floors that hurt, teleporters, lifts that go when stepped on. */
  private checkFloor(dt: number): void {
    const p = this.player;
    const under = this.cellUnder(p.x, p.y, p.z);
    if (under) {
      const g = this.secretOf.get(under.f * 1048576 + under.i);
      if (g !== undefined && !this.secretsFound.has(g)) {
        this.secretsFound.add(g);
        this.onMessage('You found a secret!');
        this.play('secret');
        this.sting('secret');
      }
    }
    // A floor that hurts: while standing on it, and while hopping on it (in the air above it after touching it),
    // but not when jumping clean over it from a safe floor. Water that burns: while in it.
    const cell = under?.cell;
    const overHz = under && !liftAt(this.lifts, under.f, Math.floor(p.x), Math.floor(p.y)) ? floorHazard(cell) : null;
    const floorHz = overHz && (p.onGround || this.hazardNow === overHz) ? overHz : null;
    const waterHz = this.wetNow?.water.hazard ?? null;
    const hz = floorHz ?? waterHz;
    if (hz) {
      if (this.hazardNow !== hz) {
        this.hazardNow = hz;
        this.hazardTimer = HAZARD_EVERY * 0.5;
        this.play('splash');
      }
      this.hazardTimer -= dt;
      if (this.hazardTimer <= 0) {
        this.hazardTimer += HAZARD_EVERY;
        if (!this.powers.has('suit')) {
          this.hurtHow = floorHz ? `fell into the ${hz}` : `swam in the ${hz}`;
          this.damage(this.settings.hazards[hz]);
        }
      }
    } else this.hazardNow = null;
    // Teleporters: step on the pad. After arriving, step off before one works again.
    let pad: Teleporter | null = null;
    for (const t of this.teleporters) if (Math.hypot(t.x - p.x, t.y - p.y) < TELEPORT_REACH && Math.abs(t.z - p.z) <= 1.5) pad = t;
    if (!pad) this.teleArmed = true;
    else if (this.teleArmed) {
      const dest = pad.to ? this.dests.get(pad.to) : undefined;
      this.teleArmed = false;
      if (dest) this.teleportTo(dest);
      else this.onMessage('This teleporter does not go anywhere yet.');
    }
    // A lift that goes when someone steps on it (online, the host runs the lifts: it sees guests step on them).
    if (under && p.onGround && this.runsWorld) {
      const l = liftAt(this.lifts, under.f, Math.floor(p.x), Math.floor(p.y));
      // Not when it cannot get up (someone in the way, or no room for the player at the top): it stays down, quietly.
      if (l && l.touch && l.pos === l.rest && l.target === l.rest && startLift(l, (q, next) => this.liftSqueezes(q, next))) this.playAt('lift', p.x, p.y);
    }
  }

  private teleportTo(dest: TeleportDest): void {
    const p = this.player;
    // SPWN: the landing checked like every spawn (enemies there are crushed as ever, so they do not count); blocked by a
    // wall or a solid object, or stuck: the nearest safe floor by walking; nowhere: the player stays. A floor that hurts
    // or deep water there is the map author's choice (a trap, a swim): the player lands in it as ever, and the log says so.
    const land = this.safeSpot('teleporter', { floor: dest.floor, x: dest.x, y: dest.y }, this.me, {
      maxSteps: 4,
      ignoreEnemies: true,
      keep: ['hazard', 'deep_water'],
    });
    if (!land) {
      this.onMessage('This teleporter cannot be used: the place it leads to is blocked.');
      return;
    }
    this.effects.push({ kind: 'tele', x: p.x, y: p.y, z: p.z * UNIT, age: 0 });
    this.teleport(land.x, land.y, land.floor);
    p.yaw = (dest.angle * Math.PI) / 180;
    p.pitch = 0;
    p.onGround = true;
    // Anything standing where the player arrives is crushed (a "telefrag").
    for (const e of this.enemies)
      if (e.mode !== 'dead' && Math.hypot(e.x - p.x, e.y - p.y) < e.def.radius + PLAYER_RADIUS && Math.abs(e.z - p.z) < PLAYER_HEIGHT)
        this.hurtEnemy(e, 100000);
    this.effects.push({ kind: 'tele', x: p.x, y: p.y, z: p.z * UNIT, age: 0 });
    this.play('teleport');
    this.flash = Math.max(this.flash, 0.8);
    this.teleArmed = false;
  }

  /** Remember the cells the player can see, for the automap: cheap rays across the player's floor. */
  private markSeen(dt: number): void {
    this.seenTimer -= dt;
    if (this.seenTimer > 0) return;
    this.seenTimer = 0.2;
    const p = this.player;
    const f = bandAt(this.level, p.z + 1);
    const floor = this.level.floors[f];
    const seen = this.seen[f];
    if (!floor || !seen) return;
    const RAYS = 96;
    for (let r = 0; r < RAYS; r++) {
      const a = (r / RAYS) * Math.PI * 2;
      const dx = Math.cos(a) * 0.35;
      const dy = Math.sin(a) * 0.35;
      let x = p.x;
      let y = p.y;
      for (let k = 0; k < 70; k++) {
        const cx = Math.floor(x);
        const cy = Math.floor(y);
        if (cx < 0 || cy < 0 || cx >= floor.width || cy >= floor.height) break;
        const i = cy * floor.width + cx;
        seen[i] = 1;
        const c = floor.cells[i];
        if (c.kind !== 'floor') break;
        if (c.door) {
          const d = this.doors.find((q) => q.floor === f && q.x === cx && q.y === cy);
          if (d && d.open < 0.5) break;
        }
        x += dx;
        y += dy;
      }
    }
  }

  // ------------------------------------------------------------ barrels

  private tickBarrels(dt: number): void {
    for (const b of this.barrels) {
      if (b.gone || b.fuse < 0) continue;
      b.fuse -= dt;
      if (b.fuse < 0) this.blowBarrel(b);
    }
  }

  /** Hurt a barrel. `chain`: caught in another blast, so it goes off a moment later. */
  private hurtBarrel(b: Barrel, amount: number, chain = false, owner = -1): void {
    if (b.gone || b.fuse >= 0 || !(amount > 0)) return;
    b.health -= amount;
    if (owner >= 0) b.owner = owner;
    if (b.health <= 0) b.fuse = chain ? 0.12 + this.rand() * 0.15 : 0.05;
  }

  private blowBarrel(b: Barrel): void {
    b.gone = true;
    this.updateBodies();
    const s = this.settings.barrels;
    if (this.net?.role === 'host') this.net.event({ k: 'barrel', id: b.id });
    this.blast(b.x, b.y, b.z + BARREL_H * 0.5, s.damage, s.radius, { enemies: true, self: s.damage, owner: b.owner ?? -1, how: 'barrel' });
  }

  // ------------------------------------------------------------ power-ups

  private tickPowers(dt: number): void {
    for (const [id, left] of this.powers) {
      if (left === Infinity) continue;
      const next = left - dt;
      if (next > 0) {
        this.powers.set(id, next);
        continue;
      }
      this.powers.delete(id);
      this.onMessage(`${powerInfo(id).name} has worn off.`);
    }
  }

  /** PWR: the power-ups working that last the entire game. */
  private gamePowers(): PowerId[] {
    return [...this.powerScope].filter(([id, s]) => s === 'game' && this.powers.has(id)).map(([id]) => id);
  }

  /** PWR: every power-up ends, except (keepGame) those that last the entire game. */
  private dropPowers(keepGame: boolean): void {
    for (const id of [...this.powers.keys()])
      if (!keepGame || this.powerScope.get(id) !== 'game') {
        this.powers.delete(id);
        this.powerScope.delete(id);
      }
  }

  /** PWR: the round ended (Horde: a wave was beaten): power-ups that last until the end of the round wear off. */
  endRoundPowers(): void {
    for (const [id, s] of [...this.powerScope])
      if (s === 'round') {
        this.powerScope.delete(id);
        if (this.powers.delete(id)) this.onMessage(`${powerInfo(id).name} has worn off.`);
      }
  }

  /** PWR: what "the round" is in this mode, in words: the wave (Horde), the match (deathmatch, team), else the map. */
  private roundWord(): 'map' | 'wave' | 'match' {
    return this.mode === 'horde' ? 'wave' : this.mode === 'deathmatch' || this.mode === 'team' ? 'match' : 'map';
  }

  /** PWR: a timed power-up starts (or goes on longer): never shorter than one already working. */
  private startPower(id: PowerId, span: PowerSpan): void {
    if (span === 'round' || span === 'game') {
      const was = this.powers.get(id) === Infinity ? this.powerScope.get(id) : undefined;
      this.powers.set(id, Infinity);
      this.powerScope.set(id, was === 'game' || span === 'game' ? 'game' : 'round');
      return;
    }
    if (this.powers.get(id) === Infinity) return;
    this.powers.set(id, Math.max(1, span));
  }

  private speedFactor(): number {
    return this.powers.has('speed') ? this.settings.powerups.speed.amount : 1;
  }

  /** How many times harder the player's weapon hits now (damage boost, and berserk for the knife). */
  private damageBoost(w: WeaponId): number {
    let k = 1;
    if (this.powers.has('damage')) k *= this.settings.powerups.damage.amount;
    if (isMelee(w) && this.powers.has('berserk')) k *= this.settings.powerups.berserk.amount;
    return k;
  }

  /**
   * ADROP (owner, 2026-12-11): the small ammo pack (half an ammo pickup, before the difficulty's ammo pickup size) an
   * enemy with no drop of its own leaves, for the difficulty's share of enemies (fixed by the enemy's id), or null. It is
   * ammunition for the weapon in hand, else the kind the player has least of (for what they carry); none when all are full.
   */
  private ammoDrop(id: string): { type: string; amount: number } | null {
    const chance = this.rules.enemyAmmoDrops ?? 0;
    if (chance <= 0 || percentOf(id) >= chance) return null;
    const usable = this.usableAmmo().filter((a) => AMMO_THING.has(a) && this.reserve[a] < this.maxAmmo(a));
    const held = WEAPON_AMMO[this.switchTo ?? this.weapon];
    const a = held && usable.includes(held) ? held : usable.sort((x, y) => this.reserve[x] / this.maxAmmo(x) - this.reserve[y] / this.maxAmmo(y))[0];
    return a ? { type: AMMO_THING.get(a)!, amount: Math.max(1, Math.round(AMMO_PICKUP[a] / 2)) } : null;
  }

  /** Pick up a power-up. False when it would do nothing (it stays for later). */
  private takePower(id: PowerId, own?: PowerDuration): boolean {
    const s = this.settings.powerups[id];
    // PWR: how long it lasts: the power-up's own duration, else the game settings'.
    const span = powerSpan(s, own);
    const info = powerInfo(id);
    const ammoScale = this.rules.ammoPickups / 100;
    switch (id) {
      case 'mega':
      case 'health_bonus': {
        if (id === 'mega' && this.health >= s.max) return false;
        const before = this.health;
        this.health = Math.max(this.health, Math.min(s.max, this.health + s.amount));
        this.onMessage(`${info.name}: +${this.health - before} health.`);
        break;
      }
      case 'armor_bonus': {
        const before = this.armor;
        this.armor = Math.max(this.armor, Math.min(s.max, this.armor + s.amount));
        this.onMessage(`${info.name}: +${this.armor - before} armor.`);
        break;
      }
      case 'backpack':
        this.backpack = Math.max(this.backpack, s.amount);
        for (const a of this.usableAmmo()) this.reserve[a] = Math.min(this.maxAmmo(a), this.reserve[a] + Math.max(1, Math.round(AMMO_PICKUP[a] * ammoScale)));
        this.onMessage(`Backpack: you can carry ${s.amount}× more ammunition.`);
        break;
      case 'map':
        this.mapRevealed = true;
        this.onMessage('Computer map: the whole map shows on the automap (Tab).');
        break;
      case 'berserk':
        this.health = Math.max(this.health, s.max);
        this.startPower(id, span);
        if (this.owned.has('knife')) this.selectWeapon('knife');
        else if (this.owned.has('axe')) this.selectWeapon('axe');
        this.onMessage(`Berserk! The knife hits ${s.amount}× harder ${spanWords(span, this.roundWord())}.`);
        break;
      default:
        this.startPower(id, span);
        this.onMessage(`${info.name} ${spanWords(span, this.roundWord())}!`);
    }
    this.play('powerup');
    return true;
  }

  /** Power-ups working now, for the HUD: seconds left (null: until the end of the map). */
  private powerList(): Hud['powers'] {
    const out: Hud['powers'] = [];
    for (const info of POWERS) {
      const left = this.powers.get(info.id);
      if (left === undefined) continue;
      const scope = left === Infinity ? this.powerScope.get(info.id) : undefined;
      const word = this.roundWord();
      const until = scope === 'game' ? 'game' : left === Infinity && word !== 'map' ? word : undefined;
      out.push({ id: info.id, name: info.short ?? info.name, left: left === Infinity ? null : Math.ceil(left), ...(until ? { until } : {}) });
    }
    return out;
  }

  /** The screen tint: the first power-up (in POWERS order) that has one. It blinks in its last 3 seconds. */
  private powerTint(): string | null {
    for (const info of POWERS) {
      const left = this.powers.get(info.id);
      if (left === undefined || !info.tint) continue;
      if (left < 3 && Math.floor(left * 4) % 2 === 0) return null;
      return info.tint;
    }
    return null;
  }

  /** The nearest boss that is awake and alive, for the health bar. */
  private bossBar(): Hud['boss'] {
    const p = this.player;
    let best: Enemy | null = null;
    let bestD = Infinity;
    for (const e of this.enemies) {
      if (e.mode === 'dead' || !e.awake || !this.bosses.has(e.id)) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < bestD) {
        best = e;
        bestD = d;
      }
    }
    if (!best) return null;
    return { name: this.bosses.get(best.id)!, health: Math.round(Math.max(0, Math.min(1, best.health / Math.max(1, best.stats.health))) * 100) / 100 };
  }

  /** Keep the enemies' distance map up to date with where the player is. */
  private updateNav(dt: number, always = false): void {
    if (!this.enemies.length && !always) return;
    this.navTimer -= dt;
    const spanOf = (p: PlayerState) => spanAt(this.space, Math.floor(p.x), Math.floor(p.y), p.z + 0.01);
    let src: number | number[];
    if (this.fighters.length > 1) {
      src = this.fighters
        .filter((f) => !f.dead && !f.left)
        .map((f) => spanOf(f.p))
        .sort((a, b) => a - b);
      if (src.join(',') === this.nav.source && this.navTimer > 0) return;
    } else {
      src = spanOf(this.player);
      if (src === this.nav.source && this.navTimer > 0) return;
    }
    this.navTimer = 0.5;
    const blocked = this.navBlocked;
    // With "around": a player on a ledge enemies cannot climb draws them to its foot.
    this.nav.build(src, blocked, 400, true);
    // Library creatures that fly have their own map, over pits and water.
    if (this.enemies.some((e) => e.def.moves === 'fly' && e.mode !== 'dead')) {
      this.flyNav ??= new Nav(this.space, true);
      this.flyNav.build(src, blocked);
    }
    // Creatures that do not swim have one round deep water (the shared one goes through it).
    if (this.hasWater && this.enemies.some((e) => !e.def.swims && e.def.moves !== 'fly' && e.mode !== 'dead')) {
      this.dryNav ??= new Nav(this.space, 'dry');
      this.dryNav.build(src, blocked, 400, true);
    }
    for (const e of this.enemies) e.span = spanAt(this.space, Math.floor(e.x), Math.floor(e.y), e.z + 0.01);
  }

  /** Locked doors and doors worked only by a switch are in the way (for the distance maps) until they are open. */
  private doorBlocked = (column: number, k: number): boolean => {
    const list = this.doorsByColumn.get(column);
    if (!list) return false;
    for (const d of list) if ((d.key || d.remote) && d.open < 0.99 && Math.abs(this.space.bottom[k] - d.bottom) < 0.5) return true;
    return false;
  };

  /** Walking enemies' maps also go round cells a solid prop (or a barrel, a computer) stands in: they cannot walk through its middle. */
  private navBlocked = (column: number, k: number): boolean => {
    if (this.doorBlocked(column, k)) return true;
    const props = this.propColumns.get(column);
    if (!props) return false;
    const b = this.space.bottom[k];
    for (const p of props) if (p.solid && p.z < b + PLAYER_HEIGHT && p.z + p.h > b + 0.01) return true;
    return false;
  };

  /**
   * Gunfire and explosions wake enemies that hear them: within HEARING steps of where the
   * noise was (the players' spots for gunfire), counted like a flier's way there, so
   * ledges and drops do not muffle it. Ambushers wait until they see someone.
   */
  private hearNoises(): void {
    const src: number[] = [];
    const add = (x: number, y: number, z: number) => {
      const s = spanAt(this.space, Math.floor(x), Math.floor(y), z + 0.01);
      if (s >= 0) src.push(s);
    };
    if (this.noise) for (const f of this.fighters.length > 1 ? this.fighters : [this.me]) if (!f.dead && !f.left) add(f.p.x, f.p.y, f.p.z);
    for (const n of this.noisesAt) add(n.x, n.y, n.z);
    this.noise = false;
    this.noisesAt = [];
    if (!src.length) return;
    this.hearNav ??= new Nav(this.space, true);
    this.hearNav.build(src, this.doorBlocked, HEARING);
    const dist = this.hearNav.dist;
    for (const e of this.enemies) {
      if (e.awake || e.mode === 'dead') continue;
      const s = spanAt(this.space, Math.floor(e.x), Math.floor(e.y), e.z + 0.01);
      if (s >= 0 && dist[s] <= HEARING) this.brain.wake(e, true);
    }
  }

  private enemyHost(): EnemyHost {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const game = this;
    return {
      target: (e) => game.enemyTarget(e),
      get nav() {
        return game.nav;
      },
      get flyNav() {
        return game.flyNav;
      },
      get dryNav() {
        return game.dryNav;
      },
      ceilingOf: (e) => game.ceilingOver(e.x, e.y, e.z),
      rand: () => game.rand(),
      lineClear: (ax, ay, az, bx, by, bz) => game.lineClear(ax, ay, az, bx, by, bz),
      moveEnemy: (e, dx, dy, dt, squeeze) => {
        game.enemyMoved = true;
        const goalZ = (game.enemyTarget(e) as Fighter).p.z;
        // Squeezing past the others in a jammed crowd: their bodies give way for this step (players' never do).
        const others = squeeze ? game.enemies.filter((q) => q !== e && q.body.solid) : [];
        for (const q of others) q.body.solid = false;
        // A big enemy (the Warlord) walks as if narrower, so a one-cell doorway never holds it up; shots and bodies still meet its full size.
        const r = e.body.r;
        if (!e.def.moves && r > WALK_RADIUS) e.body.r = WALK_RADIUS;
        try {
          // Library creatures: fliers, swimmers, and walkers (big ones walk as if narrower there too).
          if (e.def.moves) return game.moveCreature(e, dx, dy, dt, goalZ);
          return game.moveWet(e, dx, dy, dt, e.body, !!e.def.swims, goalZ);
        } finally {
          e.body.r = r;
          for (const q of others) q.body.solid = true;
        }
      },
      crowded: (e, dx, dy) => {
        // Another enemy, or a prop, a barrel: just ahead and touching (players are not stepped round).
        const r = Math.min(e.body.r, WALK_RADIUS) + 0.15;
        const near = (b: Body) =>
          b !== e.body &&
          b.solid &&
          b.z < e.z + PLAYER_HEIGHT &&
          b.z + b.h > e.z &&
          Math.hypot(b.x - e.x, b.y - e.y) < r + b.r &&
          (b.x - e.x) * dx + (b.y - e.y) * dy > 0;
        if (game.enemies.some((q) => near(q.body))) return true;
        const cx = Math.floor(e.x);
        const cy = Math.floor(e.y);
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (game.propColumns.get(columnIndex(game.space, cx + i, cy + j))?.some(near)) return true;
        return false;
      },
      // As wide as it walks (see moveEnemy), against the map only.
      walkable: (e, dx, dy) => game.mover.probe(e.x + dx, e.y + dy, e.z, Math.min(e.body.r, WALK_RADIUS)) !== null,
      spanOf: (e) => spanAt(game.space, Math.floor(e.x), Math.floor(e.y), e.z + 0.01),
      openDoorFor: (column) => {
        for (const d of game.doorsByColumn.get(column) ?? []) {
          if (d.key || d.remote || d.target === 1) continue;
          d.target = 1;
          d.wait = DOOR_WAIT;
        }
      },
      columnAt: (x, y) => columnIndex(game.space, Math.floor(x), Math.floor(y)),
      hurtTarget: (e, t, amount) => game.hurtFighter(t as Fighter, amount, null, `was killed by ${aName(e.def.name)}`),
      bullet: (e, t, hit) => game.enemyBullet(e, (t as Fighter).p, hit),
      throwFireball: (e, t, spread, missile) => game.throwFireball(e, (t as Fighter).p, spread, missile),
      missChance: (t) => (t === game.me && game.powers.has('invis') ? game.settings.powerups.invis.amount / 100 : 0),
      sound: (id, x, y, z) => game.playAt(id as SoundId, x, y, true, z),
      voice: (e, kind) => game.creatureVoice(e, kind),
    };
  }

  /** A library creature's voice from where it is: quieter further off, and from its side. */
  private creatureVoice(e: Enemy, kind: VoiceKind): void {
    const v = e.def.voice;
    if (v) {
      this.creatureVoices.push(`${e.def.id}:${kind}`);
      if (this.creatureVoices.length > 24) this.creatureVoices.shift();
    }
    const a = this.audio;
    if (!v || !a || !this.sounds || a.ctx.state === 'closed') return;
    const p = this.player;
    const dx = e.x - p.x;
    const dy = e.y - p.y;
    const dist = Math.hypot(dx, dy);
    const vol = Math.pow(Math.max(0, 1 - dist / 24), 1.6);
    if (vol < 0.02) return;
    if (this.env) {
      // Made at its distance's level as before; the environment adds walls in the way, the room and its direction.
      const lp = e.leap;
      const place = this.env.place({ x: e.x, y: e.y, z: enemyMiddle(e) + 1, vx: lp?.vx, vy: lp?.vy }, `${e.def.id}_${kind}`, {
        category: kind === 'step' ? 'footstep' : 'voice',
        prescaled: vol,
      });
      if (!place) return;
      if (a.ctx.state === 'suspended') void a.ctx.resume();
      playCreatureVoice(a.ctx, this.sounds.placed(place, 3), v.preset, kind, v.pitch, vol);
      return;
    }
    if (a.ctx.state === 'suspended') void a.ctx.resume();
    const pan = a.ctx.createStereoPanner();
    pan.pan.value = dist > 0.01 ? ((dx * -Math.sin(p.yaw) + dy * Math.cos(p.yaw)) / dist) * 0.8 : 0;
    pan.connect(this.sounds.out);
    playCreatureVoice(a.ctx, pan, v.preset, kind, v.pitch, vol);
    // Let go of the panner once the voice is over.
    setTimeout(() => pan.disconnect(), 3000);
  }

  /** The ceiling over someone with feet at z at (x, y) (height steps; Infinity under the sky). */
  private ceilingOver(x: number, y: number, z: number): number {
    const s = spanAt(this.space, Math.floor(x), Math.floor(y), z + 0.01);
    return s >= 0 ? this.space.top[s] : Infinity;
  }

  /** The floor under a point at height z at (x, y): where something dropped there lands (on a lift, where the lift is now). */
  private floorBelow(x: number, y: number, z: number): number {
    const s = spanAt(this.space, Math.floor(x), Math.floor(y), z + 0.01);
    if (s < 0) return z;
    const lift = this.mover.liftNow?.[s] ?? NaN;
    return Math.min(z, lift > this.space.bottom[s] ? lift : this.space.bottom[s]);
  }

  /** Where an enemy looks (k 0.85) or shoots (0.75, 0.7) from: kept under the ceiling over it (see enemyEye). */
  private enemyEyeZ(e: Enemy, k: number): number {
    return enemyEye(e, k, this.ceilingOver(e.x, e.y, e.z));
  }

  /** Nothing solid on the straight line between two points (z in height steps). */
  lineClear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const len = Math.hypot(bx - ax, by - ay, (bz - az) * UNIT);
    const n = Math.max(1, Math.ceil(len / 0.1));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (this.pointAt(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t) === 'solid') return false;
    }
    return true;
  }

  /** Open air straight up or down from (x, y) at height `from` to height `to` (steps): a shot's aim help does not reach through floors. */
  private readonly openBetween = (x: number, y: number, from: number, to: number): boolean => {
    const n = Math.max(1, Math.ceil(Math.abs(to - from) / 0.25));
    for (let i = 1; i < n; i++) if (this.pointAt(x, y, from + ((to - from) * i) / n) === 'solid') return false;
    return true;
  };

  /**
   * A flying shot at (x, y, z) beside a body from height `bottom` to `top`: it reaches the body when it is level with it,
   * or just above or below it (aim help) in open air with no floor or ceiling between.
   */
  private helpReaches(x: number, y: number, z: number, bottom: number, top: number): boolean {
    if (z >= bottom && z <= top) return true;
    return this.pointAt(x, y, z) !== 'solid' && this.openBetween(x, y, z, z < bottom ? bottom : top);
  }

  private someoneUnder(d: DoorState): boolean {
    const inside = (x: number, y: number, z: number, h: number, r: number) =>
      x + r > d.x && x - r < d.x + 1 && y + r > d.y && y - r < d.y + 1 && z < d.top && z + h > d.bottom;
    const p = this.player;
    if (inside(p.x, p.y, p.z, PLAYER_HEIGHT, 0.26)) return true;
    for (const e of this.enemies) if (e.mode !== 'dead' && inside(e.x, e.y, e.z, Math.min(e.def.height, PLAYER_HEIGHT), e.def.radius)) return true;
    for (const f of this.fighters) if (f !== this.me && !f.dead && !f.left && inside(f.p.x, f.p.y, f.p.z, PLAYER_HEIGHT, 0.26)) return true;
    return false;
  }

  /** The door in front of the player within reach, if any, and how far. */
  private doorAhead(p: PlayerState = this.player): { door: DoorState; dist: number } | null {
    for (let t = 0.2; t <= USE_REACH; t += 0.1) {
      const x = Math.floor(p.x + Math.cos(p.yaw) * t);
      const y = Math.floor(p.y + Math.sin(p.yaw) * t);
      const d = this.doors.find((q) => q.x === x && q.y === y && q.bottom <= p.z + MAX_STEP_UP && q.top >= p.z + PLAYER_HEIGHT - 1);
      if (d) return { door: d, dist: t };
      const c = columnIndex(this.space, x, y);
      if (c < 0 || spanAt(this.space, x, y, p.z + 1) < 0) return null;
    }
    return null;
  }

  /** The switch or button the player is looking at within reach, if any, and how far. */
  private switchAhead(p: PlayerState = this.player): { sw: SwitchState; dist: number } | null {
    const fx = Math.cos(p.yaw);
    const fy = Math.sin(p.yaw);
    let best: { sw: SwitchState; dist: number } | null = null;
    for (const s of this.switches) {
      if (Math.abs(s.z - p.z) > MAX_STEP_UP + 1) continue;
      const px = s.x + 0.5 + s.dx * 0.5;
      const py = s.y + 0.5 + s.dy * 0.5;
      const vx = px - p.x;
      const vy = py - p.y;
      const dist = Math.hypot(vx, vy);
      if (dist > USE_REACH || dist < 1e-3) continue;
      // In front of the wall it is on, and looking at it.
      if (vx * s.dx + vy * s.dy <= 0) continue;
      if ((vx * fx + vy * fy) / dist < 0.6) continue;
      if (!best || dist < best.dist) best = { sw: s, dist };
    }
    return best;
  }

  /** A document, artifact or computer the player is looking at within reach, or a computer screen on a wall. */
  private usableAhead(p: PlayerState = this.player): { u: Usable | WallItem; dist: number } | null {
    const fx = Math.cos(p.yaw);
    const fy = Math.sin(p.yaw);
    let best: { u: Usable | WallItem; dist: number } | null = null;
    const look = (u: Usable | WallItem, px: number, py: number, z: number, reach: number, minDot: number) => {
      if (Math.abs(z - p.z) > MAX_STEP_UP + 1) return;
      const vx = px - p.x;
      const vy = py - p.y;
      const dist = Math.hypot(vx, vy);
      if (dist > reach || (dist > 0.05 && (vx * fx + vy * fy) / dist < minDot)) return;
      if (!best || dist < best.dist) best = { u, dist };
    };
    // A person is talked to from as far as a friendly creature: USE_REACH from the edge of their body (STY-41 :590).
    for (const u of this.usables) if (!u.gone) look(u, u.x, u.y, u.z, USE_REACH + (u.npc && u.body ? u.body.r : 0), 0.55);
    // Friendly creatures with something to say, where they have walked to.
    if (this.talkers.size)
      for (const e of this.enemies) {
        const u = this.talkers.get(e.id);
        if (!u || e.mode === 'dead' || e.health <= 0) continue;
        u.x = e.x;
        u.y = e.y;
        u.z = e.z;
        look(u, e.x, e.y, e.z, USE_REACH + e.def.radius, 0.55);
      }
    for (const w of this.wallItems) {
      if (w.kind === 'sign') continue;
      const px = w.x + 0.5 + w.dx * 0.5;
      const py = w.y + 0.5 + w.dy * 0.5;
      if ((px - p.x) * w.dx + (py - p.y) * w.dy <= 0) continue;
      look(w, px, py, w.z, USE_REACH, 0.6);
    }
    return best;
  }

  /** Someone from the creature library to talk to: what the "Talk to …" prompt and the E key use. */
  private talkerOf(t: Thing): Usable {
    const dialogue = typeof t.props.dialogue === 'string' && t.props.dialogue ? t.props.dialogue : null;
    const npc = { name: talkerName(t), dialogue, color: 0, own: null, yaw: 0, creature: null };
    return { id: t.id, type: 'npc', x: t.x, y: t.y, z: 0, light: 1, sprite: '', size: 0, doc: null, artifact: null, gone: false, npc };
  }

  /** Is this a computer (a screen on a wall or a console)? */
  private isComputer(u: Usable | WallItem): boolean {
    return ('kind' in u && u.kind === 'terminal') || ('type' in u && u.type === 'computer');
  }

  /** Use a document, artifact, computer, recharge station or health station. */
  private useThing(u: Usable | WallItem): void {
    this.storyNotify('use', u.id);
    if ('npc' in u && u.npc) {
      const n = u.npc;
      // They turn to face the player while they talk (a friendly creature also stops walking about).
      n.yaw = Math.atan2(this.player.y - u.y, this.player.x - u.x);
      const e = this.talkers.get(u.id) === u ? this.enemies.find((x) => x.id === u.id) : undefined;
      if (e && e.mode !== 'dead') {
        e.yaw = n.yaw;
        e.mode = 'idle';
        e.modeTime = 0;
        e.walk = 0;
        e.restFor = Math.max(e.restFor, 8);
      }
      if (!n.dialogue || !this.startDialogue(n.dialogue)) this.onMessage(`${n.name} has nothing to say.`);
      else this.talkingTo = u.id;
      return;
    }
    if ('kind' in u && (u.kind === 'charger' || u.kind === 'medic')) {
      this.useStation(u);
      return;
    }
    if ('artifact' in u && u.artifact) {
      this.play('switch');
      this.onInspect(u.id, u.artifact);
      return;
    }
    const doc = u.doc;
    const computer = this.isComputer(u);
    if (!doc || !this.story.documents.some((d) => d.id === doc)) {
      this.onMessage(computer ? 'The screen is blank.' : 'Nothing is written here.');
      return;
    }
    this.play(computer ? 'button' : 'pickup');
    this.readThings.add(u.id);
    this.storyNotify('read', u.id);
    this.onRead(doc, u.id, computer);
  }

  /** The map's events for something this player used, read or took (online, a guest tells the host, which runs them). */
  private storyNotify(how: 'use' | 'read' | 'artifact', id: string): void {
    if (this.isGuest) this.net!.event({ k: 'story', id, how });
    else this.storyRunner.notify(how, { thing: id });
  }

  /** A recharge station fills the flashlight battery while the player stays close; a health station heals from what it holds. */
  private useStation(w: WallItem): void {
    if (w.kind === 'charger') {
      const fl = this.settings.flashlight;
      if (!fl.enabled || !fl.battery) {
        this.play('empty');
        this.onMessage(fl.enabled ? 'The flashlight never runs down in this game.' : 'The station hums. Nothing to charge.');
        return;
      }
      if (this.torch.battery >= 1) {
        this.onMessage('Flashlight battery full.');
        return;
      }
      this.charging = { x: w.x + 0.5 + w.dx * 0.5, y: w.y + 0.5 + w.dy * 0.5 };
      this.play('charge');
      this.onMessage('Charging the flashlight... stay close.');
      return;
    }
    const left = w.charge ?? 0;
    if (left <= 0) {
      this.play('empty');
      this.onMessage('The health station is empty.');
      return;
    }
    if (this.health >= MAX_HEALTH) {
      this.onMessage(`Health is full. The station holds ${Math.round(left)} more.`);
      return;
    }
    // Online, the host keeps what each station holds (one station for everyone): ask it.
    if (this.isGuest) {
      this.net!.event({ k: 'heal', id: w.id, need: MAX_HEALTH - this.health });
      return;
    }
    const gain = Math.min(left, MAX_HEALTH - this.health);
    this.stationUsed(w, gain);
    this.healFrom(w, gain);
  }

  /** A health station gave `gain` health: it holds less. The host tells everyone (`to`: the guest who got it). */
  private stationUsed(w: WallItem, gain: number, to = -1): void {
    w.charge = Math.max(0, (w.charge ?? 0) - gain);
    if (w.charge <= 0) w.tex = 'wall_medic_off';
    const net = this.net;
    if (net?.role !== 'host') return;
    for (const o of this.fighters)
      if (o.kind === 'remote' && !o.left) net.event({ k: 'charge', id: w.id, left: w.charge, ...(o.slot === to ? { a: gain } : {}) }, o.slot);
  }

  /** This player got health from a health station. */
  private healFrom(w: WallItem, gain: number): void {
    const left = w.charge ?? 0;
    this.health += Math.max(0, gain);
    this.play('medic');
    this.onMessage(`+${gain} health${left > 0 ? ` (${Math.round(left)} left in the station)` : '. The station is empty now'}.`);
  }

  /** The player takes an artifact they are looking at (after inspecting it). */
  takeArtifact(id: string): boolean {
    const u = this.usables.find((x) => x.id === id && x.type === 'artifact' && !x.gone);
    if (!u?.artifact || !u.artifact.collect) return false;
    u.gone = true;
    this.collected.add(id);
    this.itemsTaken++;
    if (u.artifact.key) {
      // A key works for everyone in a multiplayer game (a guest's goes to the host with the "artifact" news below).
      this.shareKey(u.artifact.key);
      this.onMessage(`${u.artifact.name}: it opens the ${u.artifact.key} doors.`);
    } else this.onMessage(`You took the ${u.artifact.name.toLowerCase()}.`);
    if (u.artifact.sound) this.playAsset(u.artifact.sound);
    else this.play('key');
    this.onFlash('pickup');
    this.updateBodies();
    this.storyNotify('artifact', id);
    if (u.artifact.sequence) this.onStory(u.artifact.sequence);
    this.hudKey = '';
    this.updateHud();
    return true;
  }

  /**
   * Press Use. `p`: where from (the host does it for guests). `personal`: notes,
   * computers and artifacts count (they open for this player only).
   */
  private tryUse(p: PlayerState = this.player, say: (text: string) => void = this.onMessage, personal = true): void {
    const sw = this.switchAhead(p);
    const door = this.doorAhead(p);
    const thing = personal ? this.usableAhead(p) : null;
    if (thing && (!sw || thing.dist <= sw.dist) && (!door || thing.dist <= door.dist + 0.2)) {
      this.useThing(thing.u);
      return;
    }
    // Online: doors, switches and lifts are worked by the host.
    if (this.isGuest) {
      this.net!.event({ k: 'use', x: p.x, y: p.y, z: p.z, yaw: p.yaw });
      return;
    }
    if (sw && (!door || sw.dist <= door.dist + 0.2)) {
      const ran = this.storyRunner.count;
      this.storyRunner.notify('use', { thing: sw.sw.id });
      // A switch that started an event did something: no "nothing seems to happen" over the event's own message.
      this.useSwitch(sw.sw, say, this.storyRunner.count > ran);
      return;
    }
    if (!door) {
      this.useLift(p);
      return;
    }
    const d = door.door;
    if (d.remote) {
      this.playAt('locked', d.x + 0.5, d.y + 0.5);
      say('This door opens with a switch or button somewhere else.');
      return;
    }
    if (d.key && !this.keys.has(d.key)) {
      this.playAt('locked', d.x + 0.5, d.y + 0.5);
      say(`This door is locked. It needs the ${d.key} key.`);
      return;
    }
    if (d.key && d.target === 0 && d.open === 0) say(`Opened with the ${d.key} key.`);
    d.target = 1;
    d.wait = DOOR_WAIT;
  }

  private useSwitch(s: SwitchState, say: (text: string) => void = this.onMessage, startedEvent = false): void {
    if (s.type === 'button') {
      if (s.pressed > 0) return;
      s.pressed = 1;
      this.play('button');
      for (const d of s.doors) {
        d.target = 1;
        d.wait = Math.max(d.wait, BUTTON_WAIT);
      }
      for (const l of s.lifts) startLift(l, (q, next) => this.liftSqueezes(q, next));
    } else {
      s.on = !s.on;
      this.play('lever');
      for (const d of s.doors) {
        d.held = s.on;
        if (s.on) d.target = 1;
        else {
          d.wait = 0;
          if (!this.switches.some((o) => o.on && o.doors.includes(d))) d.target = 0;
          else d.held = true;
        }
      }
      for (const l of s.lifts) {
        l.held = s.on || this.switches.some((o) => o.on && o.lifts.includes(l));
        if (s.on) startLift(l, (q, next) => this.liftSqueezes(q, next));
        else if (!l.held) l.wait = 0;
      }
    }
    // Online: the lever shows on (the button pressed) for everyone.
    if (this.net?.role === 'host') this.net.event({ k: 'sw', id: s.id, on: s.on, pressed: s.pressed });
    // The lift sound only for a lift that goes (one kept down by someone in the way stays quiet; one let go sounds as it starts).
    if (s.lifts.some((l) => l.pos !== l.target)) this.playAt('lift', s.lifts[0].cells[0].x + 0.5, s.lifts[0].cells[0].y + 0.5);
    if (s.exit && (this.mode === 'single' || this.mode === 'coop')) {
      this.finish();
      return;
    }
    if (!s.doors.length && !s.lifts.length && !startedEvent)
      say(s.type === 'button' ? 'Click. Nothing seems to happen.' : 'The switch clicks. Nothing seems to happen.');
  }

  private checkExit(): void {
    if (this.mode !== 'single' && this.mode !== 'coop') return;
    const p = this.player;
    for (const x of this.exits)
      if (Math.hypot(x.x - p.x, x.y - p.y) < EXIT_REACH && Math.abs(x.z - p.z) <= 1) {
        if (this.isGuest) {
          if (!this.exitSent) this.net!.event({ k: 'exit' });
          this.exitSent = true;
        } else this.finish();
        return;
      }
  }

  /** The map is done: stop the game and report the score. */
  finish(): void {
    if (this.finished || this.finishWaiting) return;
    // A dead player gets "You died", not "Map complete".
    if (this.dead && this.mode === 'single') return;
    // Events for reaching the exit run first; a dialogue or cutscene they start (or one playing now) plays out before the map ends.
    if (!this.finishNotified) {
      this.finishNotified = true;
      this.storyRunner.notify('finish', {});
      // One of them ended the map itself ("Finish the map", "Go to…"): it is over already.
      if (this.finished) return;
    }
    // (A skipped cutscene's rest waiting for an answer counts as playing: `busy`.)
    if (this.talk.active || this.storyRunner.busy) {
      this.finishWaiting = true;
      return;
    }
    this.takeGiven();
    this.finished = true;
    this.controls.fire = false;
    if (this.net?.role === 'host' && this.mode === 'coop') this.net.event({ k: 'finish' });
    this.play('exit');
    this.sting('victory');
    // The game stops here, so the music comes back up by itself once the sting is over.
    const dip = this.duckUntil - this.time;
    if (dip > 0)
      setTimeout(() => {
        if (!this.finished || !this.duckUntil) return;
        this.duckUntil = 0;
        this.updateAudio();
      }, dip * 1000);
    this.updateHud();
    this.onFinish(this.stats());
  }

  /**
   * Items on the map the player can take (the score's total): pickups (not enemy drops) and artifacts that can be
   * taken. Batteries do not count when the flashlight never runs down (they cannot be picked up then).
   */
  private itemsToFind(): number {
    const fl = this.settings.flashlight;
    const batteries = fl.enabled && fl.battery;
    const pickups = this.pickups.filter((pk) => !pk.dropped && (pk.type !== 'pickup_battery' || batteries)).length;
    return pickups + this.usables.filter((u) => u.type === 'artifact' && u.artifact?.collect).length;
  }

  stats(): LevelStats {
    return {
      kills: this.kills,
      enemies: this.enemies.filter((e) => countsAsFoe(e.def)).length,
      items: this.itemsTaken,
      itemsTotal: this.itemsToFind(),
      secrets: this.secretsFound.size,
      secretsTotal: this.secretCount,
      time: Math.round(this.playTime * 10) / 10,
    };
  }

  private updateHud(): void {
    const p = this.player;
    const floor = this.level.floors[bandAt(this.level, p.z + 1)];
    let prompt: string | null = null;
    // No "Talk to …" or "Read" under a dialogue box that is waiting for the player.
    if (!this.dead && !this.finished && !this.storyRunner.cutscene && !this.talk.holds) {
      const sw = this.switchAhead();
      const door = this.doorAhead();
      const thing = this.usableAhead();
      if (thing && (!sw || thing.dist <= sw.dist) && (!door || thing.dist <= door.dist + 0.2)) {
        const u = thing.u;
        const doc = u.doc ? this.story.documents.find((d) => d.id === u.doc) : undefined;
        if ('kind' in u && u.kind === 'charger') prompt = 'Charge the flashlight';
        else if ('kind' in u && u.kind === 'medic') prompt = (u.charge ?? 0) > 0 ? `Heal (${Math.round(u.charge ?? 0)} left)` : 'Health station (empty)';
        else if ('npc' in u && u.npc) prompt = `Talk to ${u.npc.name}`;
        else if ('artifact' in u && u.artifact) prompt = `Look at: ${u.artifact.name}`;
        else if (this.isComputer(u)) prompt = doc ? `Use the computer: ${doc.title || doc.name}` : 'Use the computer';
        else prompt = doc ? `Read: ${doc.title || doc.name}` : 'Read';
      } else if (sw && (!door || sw.dist <= door.dist + 0.2))
        prompt = sw.sw.type === 'button' ? 'Press the button' : sw.sw.on ? 'Switch it off' : 'Flip the switch';
      else if (door && door.door.open < 0.5) {
        const d = door.door;
        prompt = d.remote
          ? 'Opens with a switch'
          : d.key && !this.keys.has(d.key)
            ? `Locked: needs the ${d.key} key`
            : d.key
              ? `Open the door (${d.key} key)`
              : 'Open the door';
      } else if (!door) {
        const l = this.liftNear();
        if (l && l.pos === l.rest && l.target === l.rest) prompt = 'Use the lift';
      }
    }
    // NET: a downed team mate close by (co-op): Use revives them (spec §7.5).
    if (this.mode === 'coop' && !this.dead && !this.finished) {
      const mate = this.downedNear();
      if (mate) prompt = `Revive ${mate.name}`;
    }
    const def = this.defs[this.weapon];
    const ammoType = WEAPON_AMMO[this.weapon];
    // The weapon in hand may not aim (a knife just switched to, or after a quick load): then there is no aim to show.
    const wa = this.weaponAim();
    const hud: Hud = {
      floorName: floor.name,
      prompt,
      health: this.health,
      armor: this.armor,
      weapon: this.weapon,
      weaponName: def.name,
      ammo: def.magazine ? this.mags[this.weapon] : null,
      magazine: def.magazine,
      reserve: ammoType ? this.reserve[ammoType] : null,
      reloading: this.reloadLeft > 0,
      owned: ALL_WEAPON_IDS.filter((w) => this.owned.has(w)),
      keys: (['red', 'blue', 'yellow'] as KeyColor[]).filter((k) => this.keys.has(k)),
      dead: this.dead,
      powers: this.powerList(),
      tint: this.powerTint(),
      boss: this.bossBar(),
      torch: this.settings.flashlight.enabled
        ? {
            on: this.torch.on,
            battery: this.settings.flashlight.battery ? Math.round(this.torch.battery * 100) / 100 : null,
            charging: this.charging !== null,
          }
        : null,
      aim: this.aimT > 0 && wa ? { t: Math.round(this.aimT * 10) / 10, style: wa.style, scope: isScope(wa.style) } : null,
      canAim: this.canAim(),
      draw: this.drawing ? Math.round(this.drawn * 10) / 10 : null,
      breath: this.underNow || this.air < AIR_TIME ? Math.round((this.air / AIR_TIME) * 20) / 20 : null,
      checkpoint: this.checkpoint?.save ? this.checkpoint.n : 0,
    };
    const key = JSON.stringify(hud);
    if (key !== this.hudKey) {
      this.hudKey = key;
      this.onHud(hud);
    }
  }

  /** Send the HUD again even if nothing changed (after onHud is set). */
  refreshHud(): void {
    this.hudKey = '';
    this.updateHud();
  }

  // ------------------------------------------------------------ weapons

  private tickWeapon(dt: number): void {
    const c = this.assistFire && !this.controls.fire ? { ...this.controls, fire: true } : this.controls;
    // While fire is held the wait may run below 0, so the part of a tick past the moment the weapon was ready
    // counts towards the next shot (automatic weapons keep their full shots per second). Let go, it stops at 0.
    this.cooldown = c.fire ? this.cooldown - dt : Math.max(0, this.cooldown - dt);
    // A melee swing lands part way through (pack weapons): on the weapon still in hand.
    if (this.swing) {
      this.swing.left -= dt;
      if (this.swing.left <= 1e-9) {
        const { def: d, more } = this.swing;
        this.swing = more.length ? { left: more[0], def: d, more: more.slice(1) } : null;
        if (d.id === this.weapon && !this.switchTo && !this.dead) this.strike(d);
      }
    }
    if (this.ejects.length) this.tickEjects(dt);
    if (this.anim) {
      this.anim.t += dt;
      // WPN-20: the same rounding allowance as the swing's own countdown (1e-9), so a hit due exactly on a tick
      // (6 ticks of 1/60 add up to 0.0999…) lands on its hit picture, not on the one before it.
      while (this.anim && this.anim.t >= this.anim.frames[this.anim.i][1] - 1e-9) {
        this.anim.t -= this.anim.frames[this.anim.i][1];
        this.anim.i++;
        if (this.anim.i >= this.anim.frames.length) this.anim = null;
      }
    }
    // Switching: lower the old weapon, then raise the new one.
    if (this.switchTo) {
      this.lowered = Math.min(1, this.lowered + dt / SWITCH_TIME);
      if (this.lowered >= 1) {
        // Each weapon keeps what is left of its wait between shots, counting down while it is put away:
        // switching away and straight back never makes it fire sooner. One that has rested is ready once raised.
        if (this.cooldown > 0) this.restUntil.set(this.weapon, this.time + this.cooldown);
        this.weapon = this.switchTo;
        this.switchTo = null;
        this.spin = 0;
        // The new weapon comes up at rest (the view's kick keeps settling: it is the player's view).
        feelSettleWeapon(this.kick);
        this.cooldown = Math.max(0, (this.restUntil.get(this.weapon) ?? 0) - this.time);
        this.restUntil.delete(this.weapon);
        // It comes up lowered: not aimed (and a knife or axe cannot aim at all).
        this.aimT = 0;
        if (!this.weaponAim()) this.aimWant = false;
        this.play('switch');
      }
      return;
    }
    if (this.lowered > 0) {
      this.lowered = Math.max(0, this.lowered - dt / SWITCH_TIME);
      if (this.lowered > 0) return;
    }
    const w = this.weapon;
    const def = this.defs[w];
    const ammoType = WEAPON_AMMO[w];
    if (this.reloadLeft > 0) {
      this.reloadLeft -= dt;
      this.reloadQueued = false;
      if (this.reloadLeft > 1e-9) return;
      // Done part way through this tick: it may fire in it (FXC-3, see reloaded).
      this.reloaded(w, def, dt);
    }
    if (this.reloadQueued) {
      this.reloadQueued = false;
      // Reload while drawing a bow: the string is let down without shooting (the arrow stays on it).
      if (this.drawing) {
        this.drawing = false;
        this.drawn = 0;
        this.drawCancelled = true;
        return;
      }
      this.startReload();
      if (this.reloadLeft > 0) return;
    }
    if (!c.fire) this.dryFired = false;
    if (!c.fire) this.semiHeld = false;
    if (def.magazine && this.mags[w] === 0) this.burstLeft = 0;
    if (def.magazine && this.mags[w] === 0 && this.cooldown <= 1e-9) {
      // An empty magazine reloads by itself once the last shot is done: from that moment, part way through this tick
      // (FXC-3: so one round a magazine fires once every 1 ÷ Shots/s + Reload seconds, as Game settings says).
      if (ammoType && this.reserve[ammoType] > 0) {
        this.startReload(Math.max(-dt, Math.min(0, this.cooldown)));
        if (this.reloadLeft > 1e-9) return;
        this.reloaded(w, def, dt);
      } else {
        // Nothing left: click, say so, and take out something that still has ammunition.
        if (c.fire && !this.dryFired) {
          this.dryFired = true;
          this.cooldown = 0.35;
          this.play('empty');
          this.onMessage(`Out of ${AMMO_NAMES[ammoType!].toLowerCase()}.`);
          const next = this.bestWeapon();
          if (next && next !== w) this.selectWeapon(next);
        }
        return;
      }
    }
    const ar = def.archery;
    if (ar && ar.draw > 0) {
      // A bow: hold fire to draw (stronger and steadier the longer), let go to shoot.
      // With aim help on a phone, it lets go by itself once fully drawn.
      const assisted = this.assistFire && !this.controls.fire;
      if (!c.fire) this.drawCancelled = false;
      const hold = c.fire && !(assisted && this.drawn >= 1) && !this.drawCancelled;
      if (hold && this.cooldown <= 1e-9 && this.mags[w] > 0) {
        if (!this.drawing) {
          this.drawing = true;
          this.drawn = 0;
          if (!def.thrown) this.play('bow_draw');
        }
        this.drawn = Math.min(1, this.drawn + dt / ar.draw);
      } else if (this.drawing) {
        this.drawing = false;
        this.fire(def, this.drawn);
        this.drawn = 0;
      }
      return;
    }
    // A melee weapon's heavy attack (weapon library): the aim control (right mouse button).
    const hv = def.heavy;
    if (hv && c.aim && this.cooldown <= 1e-9 && !this.swing) {
      this.fire({ ...def, frames: hv.frames, damage: hv.damage, rate: hv.rate, hitAt: hv.hitAt, moreHits: hv.moreHits });
      return;
    }
    if (def.spinUp) {
      if (c.fire && this.spin === 0) this.play('spin');
      this.spin = c.fire ? Math.min(1, this.spin + dt / def.spinUp) : Math.max(0, this.spin - dt / (def.spinUp * 2));
      if (this.spin < 1) return;
    }
    // A semi-automatic weapon (Weapon Studio) fires once a press: held fire waits to be let go (not with aim help, which holds it).
    if (def.semi && this.semiHeld && this.burstLeft === 0 && !(this.assistFire && !this.controls.fire)) return;
    // A burst goes on by itself once started (weapon library weapons that fire bursts).
    if ((c.fire || this.burstLeft > 0) && this.cooldown <= 1e-9) {
      // Carry over only the part of this tick past the moment it was ready (not a longer wait, such as a reload).
      const over = this.cooldown > -dt ? Math.min(0, this.cooldown) : 0;
      this.fire(def);
      this.cooldown += over;
      if (def.semi && c.fire) this.semiHeld = true;
    }
  }

  /** The best weapon that can still shoot (never the rocket launcher: its blast is too risky to switch to unasked). */
  private bestWeapon(): WeaponId | null {
    const order: WeaponId[] = ['rifle', 'smg', 'shotgun', 'double', 'plasma', 'magnum', 'minigun', 'pistol', 'sniper'];
    for (const w of WEAPON_IDS) if (this.defs[w].archery && !order.includes(w)) order.push(w);
    // Weapon library weapons after the game's own (never one that works like the rocket or grenade launcher).
    for (const w of ALL_WEAPON_IDS) {
      const base = this.defs[w].base;
      if (base && !isMelee(w) && base !== 'rocket' && base !== 'grenade') order.push(w);
    }
    for (const w of [...order, ...ALL_WEAPON_IDS.filter((x) => isMelee(x) && x !== 'knife'), 'knife'] as WeaponId[]) {
      if (!this.owned.has(w)) continue;
      const a = WEAPON_AMMO[w];
      if (!a || this.mags[w] > 0 || this.reserve[a] > 0) return w;
    }
    return null;
  }

  /**
   * The reload is done (`reloadLeft` at or below 0: by that much of this tick, FXC-3): the magazine is filled, and the
   * rest of the tick counts towards the next shot, so it may fire in this same tick.
   */
  private reloaded(w: WeaponId, def: WeaponDef, dt: number): void {
    const ammoType = WEAPON_AMMO[w];
    if (this.cooldown <= 0) this.cooldown = Math.max(-dt, Math.min(0, this.reloadLeft));
    this.reloadLeft = 0;
    if (ammoType) {
      const take = Math.min(def.magazine - this.mags[w], this.reserve[ammoType]);
      this.mags[w] += take;
      this.reserve[ammoType] -= take;
    }
  }

  /** `from`: when the last shot was done (0 or less: that much before the end of this tick), for an empty magazine. */
  private startReload(from?: number): void {
    const def = this.defs[this.weapon];
    const a = WEAPON_AMMO[this.weapon];
    if (!def.magazine || !a || this.mags[this.weapon] >= def.magazine || this.reserve[a] <= 0) return;
    // An empty magazine takes the weapon's empty reload (chambering a round as well) when it has one; a tactical
    // reload (rounds still in it) the normal one.
    this.reloadEmpty = this.mags[this.weapon] <= 0;
    const time = this.reloadEmpty && def.reloadEmpty && def.reloadEmpty > 0 ? def.reloadEmpty : def.reload;
    this.reloadTotal = time;
    this.reloadLeft = from === undefined ? Math.max(TICK, time) : time + from;
    this.anim = null;
    // A weapon that keeps its spent cases (a revolver, a break action) throws them out part way in; an energy weapon its spent cell.
    const cs = def.feel?.casing;
    const spent = this.spent[this.weapon] ?? 0;
    if (cs && cs.kind !== 'none' && cs.when === 'reload' && spent > 0) {
      const n = cs.kind === 'cell' || cs.kind === 'core' ? 1 : Math.min(spent, Math.max(1, def.magazine));
      this.ejects.push({ left: Math.min(cs.delay, this.reloadLeft * 0.9), w: this.weapon, n, reload: true });
    }
    // A bow just nocks the next arrow, quietly; a crossbow winds and loads; a thrown weapon takes the next one in hand.
    if (def.archery?.draw || (def.thrown && def.reload < 0.3)) return;
    // Its sound fitted to the weapon and to the time this reload takes (over before the reload is).
    this.play(def.archery ? 'crossbow_reload' : 'reload', { reload: reloadCue(def, this.reloadLeft, Math.min(def.magazine - this.mags[this.weapon], this.reserve[a]), this.reloadEmpty) });
  }

  /** Fire once. `drawn`: how far a bow was drawn (0 to 1; everything else fires at full strength). */
  private fire(def: WeaponDef, drawn = 1): void {
    // A Weapon Studio weapon may use several rounds a shot (the last ones still fire), or never run out.
    if (def.magazine && !def.infinite) this.mags[def.id] = Math.max(0, this.mags[def.id] - (def.ammoPerShot ?? 1));
    this.cooldown = def.rate;
    if (def.burst) {
      this.burstLeft = this.burstLeft > 0 ? this.burstLeft - 1 : def.burst - 1;
      // After the last shot of a burst, a short pause before the next.
      if (this.burstLeft === 0) this.cooldown += BURST_PAUSE;
    }
    this.anim = { frames: def.frames, i: 0, t: 0 };
    this.flash = Math.max(this.flash, def.flash);
    this.shots++;
    if (this.me) this.me.safeUntil = 0;
    this.comebackSafe = 0;
    this.playShot(def.id);
    if (!isMelee(def.id) && !def.quiet) this.noise = true;
    // A pack melee weapon's swing lands on its hit picture, a moment later.
    if ((def.hitAt || def.moreHits) && isMelee(def.id)) {
      const at = def.moreHits ?? [];
      this.swing = { left: def.hitAt ?? 0, def, more: at.map((t, i) => t - (i ? at[i - 1] : (def.hitAt ?? 0))) };
      return;
    }
    const p = this.player;
    const eye = { x: p.x, y: p.y, z: p.eyeZ };
    if (def.projectile) {
      // Arrows and bolts wander a little (a full draw halves it); rockets, grenades and plasma go straight.
      const wander = def.archery ? def.spread * (def.archery.draw > 0 ? 1 - 0.5 * drawn : 1) * this.aimSpread() * this.moveSpread(def) : 0;
      const sway = this.sway();
      const d = this.aim(p.yaw + sway.yaw + (this.rand() * 2 - 1) * wander, p.pitch + sway.pitch + (this.rand() * 2 - 1) * wander * 0.6);
      const shot = this.makeShot(def, this.me.slot, eye, d, drawn, this.damageBoost(def.id));
      // Online, the host flies everyone's shots (with this player's damage boost).
      if (this.isGuest) {
        const b = shot.boost ? { b: shot.boost } : {};
        this.net!.event({
          k: 'rocket',
          x: shot.x,
          y: shot.y,
          z: shot.z,
          vx: shot.vx,
          vy: shot.vy,
          vz: shot.vz,
          w: def.id,
          p: Math.round(drawn * 100) / 100,
          ...b,
        });
      } else this.rockets.push(shot);
      this.shotFeel(def, drawn);
      return;
    }
    const sway = this.sway();
    const tight = this.aimSpread() * this.moveSpread(def);
    const before = this.lastHit;
    for (let i = 0; i < def.pellets; i++) {
      const yaw = p.yaw + sway.yaw + (this.rand() * 2 - 1) * def.spread * tight;
      const pitch = p.pitch + sway.pitch + (this.rand() * 2 - 1) * def.spread * 0.6 * tight;
      this.resolveShot(this.me, def, eye, this.aim(yaw, pitch));
    }
    // A spent case flies out of the gun (when its feel says); some shots show a tracer to where they went.
    if (!isMelee(def.id)) {
      if (def.feel) this.fx.shot();
      else this.fx.fired(def.fx ?? def.id, WEAPON_AMMO[def.id], !!this.settings.hands?.left);
      this.fx.tracer(def.fx ?? def.id, this.lastHit !== before ? this.lastHit : null);
    }
    this.shotFeel(def, drawn);
  }

  /**
   * After a shot (src/project/feel.ts): the view and the weapon kick, its case comes out now or when the action is
   * worked (or stays in a revolver until the reload), and it gives off what it gives off (sparks, steam…). The first
   * shot of a string goes exactly where aimed; the kick moves the next.
   */
  private shotFeel(def: WeaponDef, drawn: number): void {
    const f = def.feel;
    if (!f || isMelee(def.id)) return;
    const wa = this.weaponAim();
    const bow = !!def.archery && def.archery.draw > 0;
    this.kick.seed = feelSeed(def.id);
    const motion = this.motionScale();
    feelShot(this.kick, f, {
      aim: this.aimEase(),
      scoped: !!wa && isScope(wa.style) && this.aimT > 0.5,
      camera: this.viewKickScale(),
      motion,
      ...(bow ? { power: Math.max(0.3, drawn) } : {}),
    });
    if (def.archery) feelRelease(this.kick, f, bow ? drawn : 1, motion);
    const a = f.action;
    if (a.cycle > 0 && a.action !== 'none') this.cycling = { at: this.time + (f.casing.when === 'cycle' ? f.casing.delay : 0), len: a.cycle, kind: a.action };
    const c = f.casing;
    const left = !!this.settings.hands?.left;
    if (c.kind !== 'none') {
      if (c.when === 'shot' || (c.when === 'cycle' && c.delay <= 0)) this.fx.eject(c, left, def.id);
      else if (c.when === 'cycle') this.ejects.push({ left: c.delay, w: def.id, n: 1, reload: false });
      else this.spent[def.id] = Math.min(99, (this.spent[def.id] ?? 0) + 1);
    }
    if (c.discharge !== 'none') this.fx.discharge(c.discharge, left);
  }

  /** Cases due out: each comes out on time, from the weapon still in hand (a switch or a death drops them). */
  private tickEjects(dt: number): void {
    const left = !!this.settings.hands?.left;
    this.ejects = this.ejects.filter((e) => {
      e.left -= dt;
      if (e.left > 1e-9) return true;
      const c = this.defs[e.w]?.feel?.casing;
      if (c && e.w === this.weapon && !this.switchTo && !this.dead) {
        this.fx.eject(c, left, e.w, e.n);
        if (e.reload) this.spent[e.w] = 0;
      }
      return false;
    });
  }

  private recoilInfo(): GameState['recoil'] {
    const k = feelKickDegrees(this.kick);
    const r = (v: number) => Math.round(v * 1000) / 1000;
    return {
      up: r(k.up),
      side: r(k.side),
      string: this.kick.string,
      pending: this.ejects.length,
      spent: this.spent[this.weapon] ?? 0,
      view: this.viewKickScale(),
    };
  }

  /**
   * Shots stray more while moving and in the air, as the weapon's feel says (recoil.move and recoil.air, in percent of
   * its spread; 0, as every weapon comes, changes nothing).
   */
  private moveSpread(def: WeaponDef): number {
    const r = def.feel?.recoil;
    if (!r || (!r.move && !r.air)) return 1;
    return 1 + (r.move / 100) * this.bob.amount + (this.player.onGround ? 0 : r.air / 100);
  }

  /** How much shots may kick the view: none when the game or the player turned it off (Calm screen), half without head bob. */
  private viewKickScale(): number {
    if (this.settings.viewKick === false || this.calmOn) return 0;
    return this.viewBobOn ? 1 : 0.5;
  }

  /** How much the weapon picture may move: less for a player who asked for a calm screen. */
  private motionScale(): number {
    return this.calmOn ? 0.5 : 1;
  }

  /** Each tick: the kick settles, the weapon springs back, it dips on landing and lags behind a turn. */
  private tickFeel(dt: number): void {
    if (this.dead) {
      this.ejects.length = 0;
      this.cycling = null;
    }
    const f = this.defs[this.weapon]?.feel;
    if (!f) return;
    const p = this.player;
    const h = f.handling;
    const motion = this.motionScale();
    const heavy = Math.sqrt(h.weight / 100);
    // Landing: a dip as hard as the fall (heavier weapons dip further).
    if (!p.onGround) this.fallSpeed = Math.max(this.fallSpeed, -p.vz);
    else if (this.fallSpeed > 0) {
      if (this.fallSpeed > 4 && !this.dead) this.kick.vel[1] += Math.min(260, this.fallSpeed * 9) * (h.land / 100) * heavy * motion;
      this.fallSpeed = 0;
    }
    // Turning: the weapon lags a little behind (more for a heavy one), and catches up.
    let turn = 0;
    if (this.lastYaw !== null) {
      turn = p.yaw - this.lastYaw;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn)) / dt;
    }
    this.lastYaw = p.yaw;
    const lag = Math.max(-14, Math.min(14, -turn * 2.2 * (h.turn / 100) * heavy * motion));
    this.turnLag += (lag - this.turnLag) * Math.min(1, dt * 9);
    if (Math.abs(this.turnLag) < 0.01) this.turnLag = 0;
    // A bow held at full draw: how long (it shakes more after its hold time).
    this.drawnFor = this.drawing && this.drawn >= 1 ? this.drawnFor + dt : 0;
    if (this.cycling && this.time > this.cycling.at + this.cycling.len) this.cycling = null;
    feelStep(this.kick, f, dt, this.aimEase());
  }

  /** A melee swing lands now (see fire): what is in reach in front of the player is hit. */
  private strike(def: WeaponDef): void {
    const p = this.player;
    const eye = { x: p.x, y: p.y, z: p.eyeZ };
    const sway = this.sway();
    for (let i = 0; i < def.pellets; i++) {
      const yaw = p.yaw + sway.yaw + (this.rand() * 2 - 1) * def.spread;
      const pitch = p.pitch + sway.pitch + (this.rand() * 2 - 1) * def.spread * 0.6;
      this.resolveShot(this.me, def, eye, this.aim(yaw, pitch));
    }
  }

  /**
   * A weapon's shot sound: a weapon library weapon's sound preset at its pitch (its base's sound when the
   * preset is not one the game has), else the weapon's own. `at`: from there (another player's shot).
   */
  private playShot(w: WeaponId, at?: { x: number; y: number; z?: number; eyeZ?: number }): void {
    const def = this.defs[w];
    const s = def?.sound;
    // The weapon's own sound tweak (Game settings → Weapons → Sound): reverb, volume, reach…
    const tweak = this.settings.weapons[w]?.sound;
    const muzzle = at?.eyeZ !== undefined ? at.eyeZ - 0.5 : at?.z;
    if (!s || !isWeaponSound(s.preset)) {
      const own = (s && isSoundPreset(s.preset) ? s.preset : (def?.base ?? w)) as SoundId;
      if (at) this.playAt(own, at.x, at.y, false, muzzle, tweak);
      else this.play(own, undefined, tweak);
      return;
    }
    this.shotSounds.push(s.preset);
    if (this.shotSounds.length > 8) this.shotSounds.shift();
    const a = this.audio;
    if (!a || !this.sounds || a.ctx.state === 'closed') return;
    let place: SoundPlace | undefined;
    if (this.env) {
      if (at) {
        const pl = this.env.place({ x: at.x, y: at.y, z: muzzle }, s.preset, { tweak });
        if (!pl) return;
        place = pl;
      } else place = this.env.near(s.preset, undefined, tweak);
    } else if (at) {
      const p = this.player;
      const dx = at.x - p.x;
      const dy = at.y - p.y;
      const dist = Math.hypot(dx, dy);
      const vol = Math.pow(Math.max(0, 1 - dist / 24), 1.6);
      if (vol < 0.02) return;
      place = { vol, pan: (dist > 0.01 ? (dx * -Math.sin(p.yaw) + dy * Math.cos(p.yaw)) / dist : 0) * 0.8 };
    }
    if (a.ctx.state === 'suspended') void a.ctx.resume();
    this.sounds.weapon(s.preset, { pitch: s.pitch, place, recording: s.recording });
  }

  /** The picture a thrown weapon's shot shows now (it turns through them), when it has one loaded. */
  private thrownPicture(r: Rocket): string | null {
    const th = r.weapon ? this.defs[r.weapon]?.thrown : undefined;
    const tex = th ? th.flying[Math.floor(this.time * 12) % th.flying.length] : '';
    return tex && this.renderer.hasLayer(tex) ? tex : null;
  }

  /** Load a weapon library weapon's pictures (given during play, carried in, or in a saved game) if this game has not yet. */
  private needWeapons(ids: Iterable<WeaponId>): void {
    const fresh = [...ids].filter((w) => getPackWeapon(w) && !this.packLoaded.has(w));
    if (!fresh.length) return;
    for (const w of fresh) this.packLoaded.add(w);
    this.picturesLoading++;
    void Promise.all([
      loadWeaponImages(
        handsFor(this.settings.hands, this.mode === 'deathmatch' || this.mode === 'team' ? PLAYER_COLORS[fighterColor(this.me)] : null),
        fresh,
        true,
      ),
      loadPackWeaponSprites(fresh),
    ])
      .then(([overlay, world]) => {
        this.renderer.addOverlayImages(overlay);
        this.renderer.addTextures(world);
      })
      .catch(() => undefined)
      .finally(() => this.picturesLoading--);
  }

  /** Where one shot (one pellet) goes and what it hurts: the nearest player, barrel, enemy or wall in its way. */
  private resolveShot(shooter: Fighter, def: WeaponDef, eye: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }): void {
    const mine = shooter === this.me;
    if (mine) this.firedWith = def.id;
    // Paintball Mode: a gun's shot is a paint ball (blue and green in turn), and it splats paint where it hits.
    const paint: Paint | null = this.paintballOn && !isMelee(def.id) ? PAINTS[this.paintNext++ % 2] : null;
    {
      const wall = this.trace(eye, d, def.range);
      const reach = wall ? wall.dist : def.range;
      // The nearest enemy in the way, if it is nearer than the wall.
      let target: Enemy | null = null;
      let at = reach;
      for (const e of this.enemies) {
        const t = rayHitsEnemy(e, eye, d, at, isMelee(def.id) ? 4 : AIM_HELP, this.openBetween);
        if (t !== null && t < at) {
          at = t;
          target = e;
        }
      }
      // A barrel nearer than the enemy (or the wall) takes the shot.
      let barrel: Barrel | null = null;
      for (const b of this.barrels) {
        if (b.gone) continue;
        const t = rayHitsBody(b.x, b.y, b.z, BARREL_R, BARREL_H, eye, d, at, isMelee(def.id) ? 4 : AIM_HELP, this.openBetween);
        if (t !== null && t < at) {
          at = t;
          barrel = b;
        }
      }
      // Another player or bot nearer still.
      let foe: Fighter | null = null;
      if (this.fighters.length > 1)
        for (const f of this.fighters) {
          if (f === shooter || f.dead || f.left) continue;
          const t = rayHitsBody(f.p.x, f.p.y, f.p.z, PLAYER_RADIUS + 0.04, PLAYER_HEIGHT, eye, d, at, isMelee(def.id) ? 3 : 1.5, this.openBetween);
          if (t !== null && t < at) {
            at = t;
            foe = f;
          }
        }
      const amount = Math.round(def.damage * (0.85 + this.rand() * 0.3) * (mine ? this.damageBoost(def.id) : 1));
      if (foe) {
        const hz = Math.max(foe.p.z + 0.5, Math.min(foe.p.z + PLAYER_HEIGHT - 0.5, eye.z + d.z * at));
        const hit = { x: eye.x + d.x * at, y: eye.y + d.y * at, z: hz };
        if (mine) this.lastHit = { ...hit, dist: at, sky: false };
        if (paint) this.paintShot(shooter, eye, hit, paint);
        this.effects.push({ kind: paint ?? 'blood', x: hit.x - d.x * 0.1, y: hit.y - d.y * 0.1, z: hit.z * UNIT, age: 0 });
        const h = this.studioHit(def, amount, at, eye.z + d.z * at, foe.p.z + PLAYER_HEIGHT, PLAYER_HEIGHT, mine);
        this.hurtFighter(foe, h, shooter, this.defs[def.id].name.toLowerCase());
        return;
      }
      if (barrel) {
        const hit = { x: eye.x + d.x * at, y: eye.y + d.y * at, z: eye.z + d.z * at, dist: at, sky: false };
        if (mine) this.lastHit = hit;
        if (paint) this.paintShot(shooter, eye, hit, paint);
        this.addPuff(hit, d, paint);
        const h = this.studioHit(def, amount, at, 0, null, 0, mine);
        if (this.isGuest) this.net!.event({ k: 'hit', what: 'barrel', id: barrel.id, a: h, how: '', w: def.id, s: this.shots });
        else this.hurtBarrel(barrel, h, false, shooter.slot);
        return;
      }
      if (target) {
        const hit = { x: eye.x + d.x * at, y: eye.y + d.y * at, z: Math.max(target.z + 0.5, Math.min(target.z + target.def.height - 0.5, eye.z + d.z * at)) };
        if (mine) this.lastHit = { ...hit, dist: at, sky: false, enemy: target.id };
        if (paint) this.paintShot(shooter, eye, hit, paint);
        if (paint || target.def.blood !== 'none')
          this.effects.push({ kind: paint ?? target.def.blood, x: hit.x - d.x * 0.1, y: hit.y - d.y * 0.1, z: hit.z * UNIT, age: 0 });
        const h = this.studioHit(def, amount, at, eye.z + d.z * at, target.z + target.def.height, target.def.height, mine);
        if (this.isGuest) this.net!.event({ k: 'hit', what: 'enemy', id: target.id, a: h, how: '', w: def.id, s: this.shots });
        else {
          this.hurtEnemy(target, h, shooter);
          this.studioImpact(def, target, d.x, d.y, shooter);
        }
        return;
      }
      if (!wall) {
        if (paint) this.paintShot(shooter, eye, { x: eye.x + d.x * reach, y: eye.y + d.y * reach, z: eye.z + d.z * reach }, paint);
        return;
      }
      if (mine) this.lastHit = wall;
      if (paint) this.paintShot(shooter, eye, wall, paint);
      if (!wall.sky) this.addPuff(wall, d, paint);
    }
  }

  /** Paintball Mode: a shot's paint ball, from the shooter's gun (another's: their eye) to `to` (height in height steps). */
  private paintShot(shooter: Fighter, eye: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, paint: Paint): void {
    this.fx.paintball(ballOf(paint), to, shooter === this.me ? undefined : { x: eye.x, y: eye.y, h: eye.z * UNIT - 0.1 });
  }

  /**
   * Paintball Mode: a flying shot's paint colour, or null (off; rockets and grenades: they explode as they do). Arrows, bolts,
   * plasma and thrown weapons; the same all its flight (from the way it flies), so its splat matches its ball.
   */
  private shotPaint(r: Rocket): Paint | null {
    if (!this.paintballOn || !(r.kind === 'arrow' || r.kind === 'quarrel' || r.kind === 'plasma')) return null;
    return PAINTS[Math.floor(Math.abs(Math.atan2(r.vy, r.vx)) * 1000) % 2];
  }

  /**
   * A Weapon Studio weapon's hit (def.hit): less damage far away (falloff), more on the head and on a critical hit. `z`:
   * where the shot crossed the body; `top` and `height`: the body's (null: a barrel, no head). Other weapons: as it was.
   */
  private studioHit(def: WeaponDef, amount: number, dist: number, z: number, top: number | null, height: number, mine: boolean): number {
    const h = def.hit;
    if (!h) return amount;
    let a = amount;
    const f = h.falloff;
    if (f && f.end > f.start && dist > f.start) a *= 1 - (1 - f.min / 100) * Math.min(1, (dist - f.start) / (f.end - f.start));
    // A shot just over the head (aim help) hits the body, not the head.
    const head = top !== null && h.headshot > 1 && z >= top - height * HEAD_SHARE && z <= top;
    if (head) a *= h.headshot;
    const crit = h.crit > 0 && this.rand() * 100 < h.crit;
    if (crit) a *= h.critMult;
    if (mine) this.noteShot(head, crit);
    return amount > 0 ? Math.max(1, Math.round(a)) : 0;
  }

  /**
   * A Weapon Studio weapon's hit on an enemy still standing (host): it may flinch (Stagger) and is pushed back along
   * (dx, dy) (Knockback), both shared between the pellets of one shot. Other weapons: nothing (and no chance rolled).
   */
  private studioImpact(def: WeaponDef | undefined, e: Enemy, dx: number, dy: number, by: Fighter | null = this.me): void {
    const h = def?.hit;
    if (!h || e.mode === 'dead') return;
    // Set burning, poisoned or shocked: a new hit starts it again (the stronger of the two keeps going).
    if (h.dot && h.dot.dps > 0 && h.dot.seconds > 0) {
      const bites = Math.max(1, Math.round(h.dot.seconds / DOT_EVERY));
      const was = e.dot;
      if (!was || was.dps <= h.dot.dps) e.dot = { dps: h.dot.dps, bites, next: was?.next ?? DOT_EVERY, kind: h.dot.kind, by: by?.slot ?? -1 };
      else was.bites = Math.max(was.bites, bites);
    }
    const n = Math.max(1, def!.pellets);
    if (h.stagger && h.stagger > 0 && this.rand() * 100 < h.stagger / n) this.brain.flinch(e);
    if (h.knockback && h.knockback > 0) this.brain.knock(e, dx, dy, h.knockback / n);
  }

  /** "Headshot!", "Critical hit!": what the player's own shot did. */
  private noteShot(head: boolean, crit: boolean): void {
    if (!head && !crit) return;
    this.onMessage(head && crit ? 'Critical headshot!' : head ? 'Headshot!' : 'Critical hit!');
    this.lastShotNote = head ? 'head' : 'crit';
  }

  private hurtEnemy(e: Enemy, amount: number, by: Fighter | null = this.me): void {
    if (this.brain.hurt(e, amount)) {
      // Only enemies count on the score screen: shooting a deer is no kill.
      const foe = countsAsFoe(e.def);
      // Alone, every enemy that dies counts (also one a floor that hurts or a blast killed); in a match, only the player's own kills.
      if (foe && (by === this.me || (!this.match && !this.net))) this.kills++;
      // A bloater bursts: it hurts everything close, enemies too, and sets off barrels.
      if (e.def.burst) {
        const dmg = Math.round(e.stats.damage * e.def.burst.damage);
        if (e.def.blood !== 'none') this.effects.push({ kind: e.def.blood, x: e.x, y: e.y, z: (e.z + e.def.height * 0.5) * UNIT, age: 0 });
        this.blast(e.x, e.y, e.z + e.def.height * 0.4, dmg, e.def.burst.radius, {
          enemies: true,
          self: dmg,
          how: `was caught when ${aName(e.def.name)} burst`,
        });
      }
      if (foe) this.match?.killedEnemy(by);
      this.storyRunner.notify('kill', { thing: e.id });
      const own = e.def.drop && isThingType(e.def.drop.type) ? e.def.drop : null;
      // ADROP (owner, 2026-12-11): an enemy with no drop of its own sometimes leaves a small ammo pack (ammoDrop).
      const drop = own ?? this.ammoDrop(e.id);
      const dropType = drop?.type;
      if (drop && isThingType(dropType)) {
        const info = thingInfo(dropType);
        // Killed in mid-air: what it drops lands on the floor below. Ammo is as generous as the difficulty's ammo pickups.
        const z = e.onGround ? e.z : this.floorBelow(e.x, e.y, e.z);
        const amount = dropType.startsWith('ammo_') ? Math.max(1, Math.round((drop.amount * this.rules.ammoPickups) / 100)) : drop.amount;
        if (this.net?.role === 'host') this.net.event({ k: 'addpk', id: `drop-${e.id}`, type: dropType, x: e.x, y: e.y, z, amount });
        this.pickups.push({
          id: `drop-${e.id}`,
          type: dropType,
          x: e.x,
          y: e.y,
          z,
          sprite: info.sprite,
          light: this.lightAt(e.x, e.y, z),
          taken: false,
          amount,
          dropped: true,
          lift: this.liftUnder(e.x, e.y, z),
        });
      }
    }
  }

  /** Direction for a yaw and pitch, per map unit travelled (z in height steps). */
  private aim(yaw: number, pitch: number): { x: number; y: number; z: number } {
    const cp = Math.cos(pitch);
    return { x: Math.cos(yaw) * cp, y: Math.sin(yaw) * cp, z: Math.sin(pitch) / UNIT };
  }

  private addPuff(hit: Hit, d: { x: number; y: number; z: number }, paint: Paint | null = null): void {
    // Step back towards the shooter so the puff sits in front of the surface.
    const back = 0.06;
    const x = hit.x - d.x * back;
    const y = hit.y - d.y * back;
    const z = hit.z - d.z * back;
    // Into water: a splash where the shot went in.
    const wet = this.hasWater ? waterIn(this.space, x, y, z) : null;
    if (wet && d.z < -0.05) {
      const k = (wet.top - z) / -d.z;
      if (k < 40) {
        this.effects.push({ kind: 'ripple', x: x - d.x * k, y: y - d.y * k, z: wet.top * UNIT, age: 0, c: wet.water.color });
        this.fx.note('ripple');
        return;
      }
    }
    // What it struck: sparks off metal, dust off stone, chips off wood, earth, glass, snow, ice…
    // (Paintball Mode: paint, whatever it struck.)
    const kind = (paint ?? impactKind(surfaceHit(this.space, hit.x, hit.y, hit.z, d))) as Effect['kind'];
    this.effects.push({ kind, x, y, z: z * UNIT, age: 0 });
    this.fx.note(kind);
    if (kind === 'sparks' && Math.random() < 0.3) {
      // A ricochet: a whine and a couple of sparks flying back out.
      this.presetAt(['bullet-ricochet'], x, y, 0.7);
      for (let i = 0; i < 2; i++)
        this.effects.push({
          kind: 'spark',
          x,
          y,
          z: z * UNIT,
          age: 0,
          vx: -d.x * 2 + (Math.random() - 0.5) * 1.5,
          vz: -d.y * 2 + (Math.random() - 0.5) * 1.5,
          vy: 1 + Math.random(),
          r: Math.random(),
        });
    }
  }

  /**
   * What is at a point: open air, solid (wall, floor, ceiling, door) or the open
   * sky above the top of the map. Height z in height steps.
   */
  private pointAt(x: number, y: number, z: number): 'open' | 'solid' | 'sky' {
    const s = this.space;
    const c = columnIndex(s, Math.floor(x), Math.floor(y));
    if (c < 0) return 'solid';
    const end = s.first[c] + s.count[c];
    for (let k = s.first[c]; k < end; k++) {
      if (z < s.bottom[k]) return 'solid';
      if (z < s.top[k]) {
        // A lift is solid below where its floor is now.
        if (z < this.liftNow[k]) return 'solid';
        for (const bl of this.blockers) if (bl.column === c && z >= bl.bottom && z < bl.top) return 'solid';
        return 'open';
      }
    }
    const last = end - 1;
    return last >= s.first[c] && s.flags[last] & SPAN_SKY ? 'sky' : 'solid';
  }

  /** Follow a straight line until it hits something. Distances in map units. */
  trace(from: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, range: number): Hit | null {
    const STEP = 0.03;
    const at = (t: number) => this.pointAt(from.x + d.x * t, from.y + d.y * t, from.z + d.z * t);
    let prev = 0;
    for (let t = STEP; t <= range; t += STEP) {
      const what = at(t);
      if (what === 'open') {
        prev = t;
        continue;
      }
      // Narrow down the exact surface between the last open point and here.
      let lo = prev;
      let hi = t;
      for (let i = 0; i < 10; i++) {
        const mid = (lo + hi) / 2;
        if (at(mid) === 'open') lo = mid;
        else hi = mid;
      }
      return { x: from.x + d.x * lo, y: from.y + d.y * lo, z: from.z + d.z * lo, dist: lo, sky: what === 'sky' };
    }
    return null;
  }

  /** A shot that flies (rocket, grenade, plasma, arrow or crossbow bolt), leaving from just in front of `eye` along `d`. */
  private makeShot(
    def: WeaponDef,
    owner: number,
    eye: { x: number; y: number; z: number },
    d: { x: number; y: number; z: number },
    drawn: number,
    boost: number,
  ): Rocket {
    const kind: ShotKind = def.projectile?.kind ?? 'rocket';
    const ar = def.archery;
    // A bow drawn only part way shoots slower and weaker (unless its weakest shot is set to 100%).
    const power = ar && ar.draw > 0 ? ar.minPower / 100 + (1 - ar.minPower / 100) * drawn : 1;
    const speed = (def.projectile?.speed ?? 13) * (ar && ar.draw > 0 ? 0.55 + 0.45 * power : 1);
    // It starts just in front of the shooter's gun; pressed against a wall, just in front of the wall (never inside it).
    const gun = { x: eye.x, y: eye.y, z: eye.z - 0.6 };
    const wall = this.trace(gun, d, 0.3);
    const ahead = wall ? Math.max(0, wall.dist - 0.05) : 0.3;
    const shot: Rocket = {
      x: gun.x + d.x * ahead,
      y: gun.y + d.y * ahead,
      z: gun.z + d.z * ahead,
      vx: d.x * speed,
      vy: d.y * speed,
      vz: d.z * speed,
      age: 0,
      flown: 0,
      owner,
    };
    if (boost !== 1) shot.boost = boost;
    if (kind === 'rocket') {
      if (def.base) shot.weapon = def.id;
      return shot;
    }
    shot.kind = kind;
    shot.weapon = def.id;
    if (kind === 'grenade') shot.gravity = GRENADE_GRAVITY;
    else {
      // Set to 0 damage, it does none.
      shot.damage = def.damage > 0 ? Math.max(1, Math.round(def.damage * power * boost * (0.9 + this.rand() * 0.2))) : 0;
      if (ar) {
        shot.gravity = (ARROW_GRAVITY * ar.drop) / 100;
        shot.pierce = ar.pierce;
        shot.through = [];
      }
    }
    return shot;
  }

  /** What a flying shot runs into at (x, y, z): an enemy, a barrel or another player (not the shooter, nor bodies it already went through). */
  private shotStrikes(r: Rocket, x: number, y: number, z: number): { enemy?: Enemy; barrel?: Barrel; fighter?: Fighter } | null {
    const pad = r.kind === 'arrow' || r.kind === 'quarrel' || r.kind === 'plasma' ? 0.06 : 0.1;
    const enemy = this.enemies.find(
      (e) =>
        e.mode !== 'dead' &&
        Math.hypot(x - e.x, y - e.y) < shotRadius(e) + pad &&
        z >= e.z - SHOT_HELP &&
        z <= e.z + e.def.height + SHOT_HELP &&
        this.helpReaches(x, y, z, e.z, e.z + e.def.height) &&
        !r.through?.includes(e.id),
    );
    if (enemy) return { enemy };
    const barrel = this.barrels.find(
      (b) => !b.gone && Math.hypot(x - b.x, y - b.y) < BARREL_R + pad && z >= b.z && z <= b.z + BARREL_REACH && this.helpReaches(x, y, z, b.z, b.z + BARREL_H),
    );
    if (barrel) return { barrel };
    if (this.fighters.length > 1) {
      const fighter = this.fighters.find(
        (f) =>
          f.slot !== r.owner &&
          !f.dead &&
          !f.left &&
          !r.through?.includes(`f${f.slot}`) &&
          Math.hypot(x - f.p.x, y - f.p.y) < PLAYER_RADIUS + 0.12 &&
          z >= f.p.z &&
          z <= f.p.z + PLAYER_HEIGHT,
      );
      if (fighter) return { fighter };
    }
    return null;
  }

  private tickRockets(dt: number): void {
    const keep: Rocket[] = [];
    for (const r of this.rockets) {
      r.age += dt;
      const kind = r.kind ?? 'rocket';
      const def = this.defs[r.weapon ?? 'rocket'];
      // Water slows shots down.
      const mdt = this.hasWater && underWater(this.space, r.x, r.y, r.z) ? dt * WATER_DRAG : dt;
      if (r.gravity) r.vz -= r.gravity * mdt;
      const dist = Math.hypot(r.vx, r.vy, r.vz * UNIT) * mdt;
      const steps = Math.max(1, Math.ceil(dist / 0.05));
      let gone = false;
      for (let i = 0; i < steps && !gone; i++) {
        const nx = r.x + (r.vx * mdt) / steps;
        const ny = r.y + (r.vy * mdt) / steps;
        const nz = r.z + (r.vz * mdt) / steps;
        const what = this.pointAt(nx, ny, nz);
        const struck = this.shotStrikes(r, nx, ny, nz);
        if (what === 'open' && !struck) {
          r.x = nx;
          r.y = ny;
          r.z = nz;
          r.flown += dist / steps;
          if (r.flown >= def.range && kind !== 'grenade') {
            gone = true;
            // A rocket goes off at the end of its range; the others just fall away.
            if (kind === 'rocket') this.explode(r.x, r.y, r.z, def, r.owner, r.boost);
          }
          continue;
        }
        if (kind === 'grenade') {
          // A grenade goes off when it hits someone, and bounces off walls and floors.
          if (struck) {
            gone = true;
            this.explode(r.x, r.y, r.z, def, r.owner, r.boost);
          } else if (what === 'sky') {
            // Up into the open sky: it flies on, and comes down again or goes off when its fuse runs out.
            r.x = nx;
            r.y = ny;
            r.z = nz;
          } else this.bounce(r, nx, ny, nz);
          continue;
        }
        if (kind === 'rocket') {
          gone = true;
          if (what === 'solid' || struck) this.explode(r.x, r.y, r.z, def, r.owner, r.boost);
          continue;
        }
        if (struck) {
          this.shotHits(r, def, struck, nx, ny, nz);
          // Arrows and bolts that pierce go on through the body, a little slower.
          const body = struck.enemy?.id ?? (struck.fighter ? `f${struck.fighter.slot}` : null);
          if (body && r.pierce && r.through) {
            r.pierce--;
            r.through.push(body);
            r.vx *= 0.8;
            r.vy *= 0.8;
            r.vz *= 0.8;
            continue;
          }
          gone = true;
          continue;
        }
        gone = true;
        if (what === 'solid') this.shotLands(r, def);
      }
      if (!gone && kind === 'grenade' && r.age >= GRENADE_FUSE) {
        gone = true;
        this.explode(r.x, r.y, r.z, def, r.owner, r.boost);
      }
      // A shot flies to the end of its range, however long that takes (a slow rocket with a long range too).
      // This only clears away shots that never get there; a rocket still goes off.
      if (!gone && r.age >= Math.max(8, (2 * def.range) / Math.max(1, def.projectile?.speed ?? 13) + 1)) {
        gone = true;
        if (kind === 'rocket') this.explode(r.x, r.y, r.z, def, r.owner, r.boost);
      }
      if (!gone) keep.push(r);
    }
    this.rockets = keep;
  }

  /** A grenade bounces off what it hit: the blocked direction turns round, and it loses speed. */
  private bounce(r: Rocket, nx: number, ny: number, nz: number): void {
    // Open sky is not something to bounce off (it flies on into it).
    const xBlocked = this.pointAt(nx, r.y, r.z) === 'solid';
    const yBlocked = this.pointAt(r.x, ny, r.z) === 'solid';
    const zBlocked = this.pointAt(r.x, r.y, nz) === 'solid';
    if (xBlocked) r.vx = -r.vx * GRENADE_BOUNCE;
    if (yBlocked) r.vy = -r.vy * GRENADE_BOUNCE;
    if (zBlocked || (!xBlocked && !yBlocked)) {
      r.vz = -r.vz * GRENADE_BOUNCE;
      // Rolling on the floor slows it down.
      r.vx *= 0.7;
      r.vy *= 0.7;
    }
    if (Math.hypot(r.vx, r.vy, r.vz * UNIT) > 1.2) this.playAt('arrow_hit', r.x, r.y, true, r.z);
  }

  /** An arrow, bolt or plasma shot hits a body or a barrel. Arrows and bolts can hit the head, and hit critically. */
  private shotHits(r: Rocket, def: WeaponDef, s: { enemy?: Enemy; barrel?: Barrel; fighter?: Fighter }, x: number, y: number, z: number): void {
    const ar = def.archery ?? (def.hit ? { headshot: def.hit.headshot, crit: def.hit.crit, critMult: def.hit.critMult } : undefined);
    let amount = r.damage ?? def.damage;
    let head = false;
    let crit = false;
    if (ar) {
      const top = s.enemy ? s.enemy.z + s.enemy.def.height : s.fighter ? s.fighter.p.z + PLAYER_HEIGHT : null;
      const height = s.enemy ? s.enemy.def.height : PLAYER_HEIGHT;
      // A shot just over the head (aim help) hits the body, not the head.
      if (top !== null && z >= top - height * HEAD_SHARE && z <= top && ar.headshot > 1) {
        head = true;
        amount *= ar.headshot;
      }
      if (ar.crit > 0 && this.rand() * 100 < ar.crit) {
        crit = true;
        amount *= ar.critMult;
      }
    }
    amount = Math.round(amount);
    const owner = this.fighter(r.owner);
    const plasma = r.kind === 'plasma';
    const paint = this.shotPaint(r);
    if (s.enemy) {
      const blood = s.enemy.def.blood;
      if (paint || plasma || blood !== 'none') this.effects.push({ kind: paint ?? (plasma ? 'zap' : blood), x, y, z: z * UNIT, age: 0 });
      this.hurtEnemy(s.enemy, amount, owner);
      this.studioImpact(def, s.enemy, r.vx, r.vy, owner);
    } else if (s.barrel) {
      this.effects.push({ kind: paint ?? (plasma ? 'zap' : 'splinter'), x, y, z: z * UNIT, age: 0 });
      this.hurtBarrel(s.barrel, amount, false, r.owner);
    } else if (s.fighter) {
      this.effects.push({ kind: paint ?? (plasma ? 'zap' : 'blood'), x, y, z: z * UNIT, age: 0 });
      this.hurtFighter(s.fighter, amount, owner, def.name.toLowerCase());
    }
    this.playAt(plasma ? 'zap' : 'arrow_hit', x, y, true, z);
    if (owner === this.me) this.noteShot(head, crit);
  }

  /** An arrow, bolt or plasma shot hits a wall, floor or ceiling. Arrows and bolts may fall where they hit, to be picked up again. */
  private shotLands(r: Rocket, def: WeaponDef): void {
    const plasma = r.kind === 'plasma';
    const sp = Math.max(1e-3, Math.hypot(r.vx, r.vy, r.vz * UNIT));
    // Step back out of the wall, towards where it came from.
    const x = r.x - (r.vx / sp) * 0.08;
    const y = r.y - (r.vy / sp) * 0.08;
    this.effects.push({ kind: this.shotPaint(r) ?? (plasma ? 'zap' : 'splinter'), x, y, z: r.z * UNIT, age: 0 });
    this.playAt(plasma ? 'zap' : 'arrow_hit', x, y, true, r.z);
    const ar = def.archery;
    if (!ar || ar.recover <= 0 || this.rand() * 100 >= ar.recover || !this.runsWorld) return;
    const s = spanAt(this.space, Math.floor(x), Math.floor(y), r.z);
    if (s < 0) return;
    const quarrel = r.kind === 'quarrel';
    // A thrown weapon (weapon library) leaves what it threw: a javelin stuck, a rock on the floor; picking it up gives one back.
    const th = def.thrown;
    const thrownAmmo = th ? WEAPON_AMMO[def.id] : null;
    if (th && !thrownAmmo) return;
    const type: ThingType = thrownAmmo ? `ammo_${thrownAmmo}` : quarrel ? 'ammo_bolts' : 'ammo_arrows';
    // WPN-21: a sling's stone (no landing picture of its own) lies as its ammunition's pick-up, as a thrown rock does.
    const stuck = th ? (th.stuck ?? th.rest ?? null) : quarrel ? 'fx_quarrel_stuck' : 'fx_arrow_stuck';
    const sprite = stuck && this.renderer.hasLayer(stuck) ? stuck : thingInfo(type).sprite;
    // It falls to the floor below it: on a lift, where the lift is now (and rides it from then on).
    const z = this.floorBelow(x, y, r.z);
    const id = `shaft-${++this.shafts}`;
    if (this.net?.role === 'host') this.net.event({ k: 'addpk', id, type, x, y, z, amount: 1, s: sprite });
    this.pickups.push({ id, type, x, y, z, sprite, light: this.lightAt(x, y, z), taken: false, amount: 1, dropped: true, lift: this.liftUnder(x, y, z) });
  }

  /** A rocket or grenade goes off. `boost`: the shooter's damage boost when it was fired (a guest's too, online). */
  private explode(x: number, y: number, z: number, def: WeaponDef, owner: number, boost = 1): void {
    // Your own rockets hurt you at half strength (and are not made stronger by a damage boost).
    const radius = def.projectile?.radius ?? 0;
    this.blast(x, y, z, Math.round(def.damage * boost), radius, { enemies: true, self: def.damage * 0.5, owner, how: def.name.toLowerCase() });
  }

  /**
   * An explosion at (x, y, z): hurts what is near (not through walls), less
   * further out, sets off barrels, and throws the player upwards.
   * `self`: the most it can hurt the player. `enemies`: whether it hurts enemies.
   */
  private blast(x: number, y: number, z: number, damage: number, r: number, opts: { enemies: boolean; self: number; owner?: number; how?: string }): void {
    const owner = opts.owner !== undefined && opts.owner >= 0 ? this.fighter(opts.owner) : null;
    this.effects.push({ kind: 'boom', x, y, z: z * UNIT, age: 0 });
    // Debris, embers and smoke (a big blast also a second, larger fireball).
    this.fx.explosion(x, y, z, r);
    this.lastHit = { x, y, z, dist: 0, sky: false };
    // With environmental audio, an explosion comes from where it is (and carries far); without, as it always was.
    // Either way it sounds as big as its blast (sound polish: SoundCue size).
    const cue: SoundCue = { size: blastSize(damage, r) };
    if (this.env?.on) this.playAt('explosion', x, y, false, z, undefined, cue);
    else this.play('explosion', cue);
    // Enemies near the blast hear it (not those near the player, if it went off far away).
    if (this.runsWorld && this.noisesAt.length < 16) this.noisesAt.push({ x, y, z });
    const p = this.player;
    if (opts.enemies)
      for (const e of this.enemies) {
        if (e.mode === 'dead') continue;
        const d = Math.max(0, Math.hypot(e.x - x, e.y - y, (enemyMiddle(e) - z) * UNIT) - e.def.radius);
        if (d >= r || !this.lineClear(x, y, z, e.x, e.y, enemyMiddle(e))) continue;
        this.hurtEnemy(e, Math.round(damage * (1 - d / r)), owner ?? this.me);
      }
    for (const b of this.barrels) {
      if (b.gone) continue;
      const mid = b.z + BARREL_H / 2;
      const d = Math.max(0, Math.hypot(b.x - x, b.y - y, (mid - z) * UNIT) - BARREL_R);
      if (d >= r || !this.lineClear(x, y, z, b.x, b.y, mid)) continue;
      this.hurtBarrel(b, Math.round(damage * (1 - d / r)), true, opts.owner ?? -1);
    }
    // Other players and bots (the host's game decides; their own games take the damage).
    if (this.fighters.length > 1 && this.runsWorld)
      for (const f of this.fighters) {
        if (f === this.me || f.dead || f.left) continue;
        const fm = f.p.z + PLAYER_HEIGHT / 2;
        const fd = Math.hypot(f.p.x - x, f.p.y - y, (fm - z) * UNIT);
        if (fd >= r || !(fd < 0.6 || this.lineClear(x, y, z, f.p.x, f.p.y, fm))) continue;
        const k = 1 - fd / r;
        this.hurtFighter(f, Math.round((owner === f ? opts.self : damage) * k), owner, opts.how ?? 'explosion', 46 * k);
      }
    // Distance to the middle of the player's body, in map units.
    const mid = p.z + PLAYER_HEIGHT / 2;
    const d = Math.hypot(p.x - x, p.y - y, (mid - z) * UNIT);
    this.flash = Math.max(this.flash, 1.4 * Math.max(0, 1 - d / 8));
    // SPWN (SPW-17): a blast nobody fired (a boss rocket, a barrel) does not hurt the player just back in Persistent World Respawn.
    const sheltered = !owner && this.comebackOn();
    if (!sheltered && d < r && (d < 0.6 || this.lineClear(x, y, z, p.x, p.y, mid)) && (!owner || !this.match || this.match.canHurt(owner, this.me))) {
      const k = 1 - d / r;
      this.hurtBy = owner ? owner.slot : -1;
      this.hurtHow = opts.how ?? 'explosion';
      this.damage(Math.round((owner && owner !== this.me ? damage : opts.self) * k));
      if (!this.dead) {
        p.vz = Math.max(p.vz, 46 * k);
        p.onGround = false;
      }
    }
  }

  /** A soldier fires one bullet: it hits, or kicks up a puff near the player. */
  private enemyBullet(e: Enemy, p: PlayerState, hit: boolean): void {
    if (hit) return;
    // From its gun, or the part of it with a clear line (a tall one behind a window shoots through it).
    const from = { x: e.x, y: e.y, z: this.brain.shootFrom(e, p, 0.75, p.z + PLAYER_HEIGHT * 0.6)?.from ?? this.enemyEyeZ(e, 0.75) };
    const tz = p.z + PLAYER_HEIGHT * (0.2 + this.rand() * 0.8);
    const yaw = Math.atan2(p.y - e.y, p.x - e.x) + (this.rand() * 2 - 1) * 0.12;
    const flat = Math.hypot(p.x - e.x, p.y - e.y);
    const pitch = Math.atan2((tz - from.z) * UNIT, flat);
    const d = this.aim(yaw, pitch);
    const wall = this.trace(from, d, flat + 6);
    if (wall && !wall.sky) this.addPuff(wall, d);
  }

  private throwFireball(e: Enemy, p: PlayerState, spread = 0, missile: 'fire' | 'rocket' | 'bolt' = 'fire'): void {
    const rocket = missile === 'rocket';
    const bolt = missile === 'bolt';
    // Along a clear line (through a window, over its sill: see EnemyBrain.shootFrom), at the chest or else the head.
    const line = this.brain.shootFrom(e, p, 0.7, p.z + PLAYER_HEIGHT * 0.55);
    const from = { x: e.x, y: e.y, z: line?.from ?? this.enemyEyeZ(e, 0.7) };
    const to = { x: p.x, y: p.y, z: line?.to ?? p.z + PLAYER_HEIGHT * 0.55 };
    const flat = Math.max(0.01, Math.hypot(to.x - from.x, to.y - from.y));
    const yaw = Math.atan2(to.y - from.y, to.x - from.x) + spread;
    const pitch = Math.atan2((to.z - from.z) * UNIT, flat);
    const d = this.aim(yaw, pitch);
    // Start just in front of the demon's hand.
    const start = { x: from.x + d.x * (e.def.radius + 0.15), y: from.y + d.y * (e.def.radius + 0.15), z: from.z + d.z * (e.def.radius + 0.15) };
    if (this.pointAt(start.x, start.y, start.z) !== 'open') return;
    const speed = rocket ? FIREBALL_SPEED * 1.35 : bolt ? FIREBALL_SPEED * 1.7 : FIREBALL_SPEED;
    this.fireballs.push({
      ...start,
      vx: d.x * speed,
      vy: d.y * speed,
      vz: d.z * speed,
      age: 0,
      damage: Math.round(e.stats.damage * (0.8 + this.rand() * 0.4)),
      ...(rocket ? { rocket: true } : {}),
      ...(bolt ? { bolt: true } : {}),
    });
  }

  private tickFireballs(dt: number): void {
    const keep: Fireball[] = [];
    const p = this.player;
    for (const f of this.fireballs) {
      f.age += dt;
      const mdt = this.hasWater && underWater(this.space, f.x, f.y, f.z) ? dt * WATER_DRAG : dt;
      const dist = Math.hypot(f.vx, f.vy, f.vz * UNIT) * mdt;
      const steps = Math.max(1, Math.ceil(dist / 0.05));
      let gone = false;
      for (let i = 0; i < steps && !gone; i++) {
        const nx = f.x + (f.vx * mdt) / steps;
        const ny = f.y + (f.vy * mdt) / steps;
        const nz = f.z + (f.vz * mdt) / steps;
        const hitsPlayer = !this.dead && Math.hypot(nx - p.x, ny - p.y) < PLAYER_RADIUS + 0.14 && nz >= p.z - 0.5 && nz <= p.z + PLAYER_HEIGHT + 0.5;
        const hitsOther =
          this.fighters.length > 1
            ? this.fighters.find(
                (o) =>
                  o !== this.me &&
                  !o.dead &&
                  !o.left &&
                  Math.hypot(nx - o.p.x, ny - o.p.y) < PLAYER_RADIUS + 0.14 &&
                  nz >= o.p.z - 0.5 &&
                  nz <= o.p.z + PLAYER_HEIGHT + 0.5,
              )
            : undefined;
        const barrel = this.barrels.find((b) => !b.gone && Math.hypot(nx - b.x, ny - b.y) < BARREL_R + 0.1 && nz >= b.z && nz <= b.z + BARREL_REACH);
        const what = this.pointAt(nx, ny, nz);
        if (hitsPlayer || hitsOther || barrel || what !== 'open') {
          gone = true;
          if (f.rocket) {
            // A boss rocket bursts: it hurts the player and sets off barrels nearby, but not other enemies.
            if (what !== 'sky') this.blast(f.x, f.y, f.z, f.damage, 1.6, { enemies: false, self: f.damage, how: 'was blown up by a rocket' });
            continue;
          }
          const how = f.bolt ? 'was shot by an energy bolt' : 'was burned by a fireball';
          if (hitsPlayer) this.hurtFighter(this.me, f.damage, null, how);
          if (hitsOther) this.hurtFighter(hitsOther, f.damage, null, how);
          if (barrel) this.hurtBarrel(barrel, f.damage);
          if (what !== 'sky') {
            this.effects.push({ kind: f.bolt ? 'zap' : 'fire', x: f.x, y: f.y, z: f.z * UNIT, age: 0 });
            this.playAt(f.bolt ? 'zap' : 'fireball_hit', f.x, f.y, true, f.z);
          }
        } else {
          f.x = nx;
          f.y = ny;
          f.z = nz;
        }
      }
      if (!gone && f.age < 6) keep.push(f);
    }
    this.fireballs = keep;
  }

  /** Hurt the player. Armor soaks up a third of the damage while it lasts. */
  damage(amount: number): void {
    // Not a number (or not more than nothing): no damage.
    if (this.dead || !(amount > 0) || this.finished) return;
    // NET: just came back (spawn protection, deathmatch and team).
    if (this.me?.safeUntil && this.time < this.me.safeUntil) return;
    if (this.powers.has('invuln')) return;
    const scaled = Math.max(1, Math.round((amount * this.rules.playerDamage) / 100));
    if (this.rules.playerDamage <= 0) return;
    const soaked = Math.min(this.armor, Math.round(scaled / 3));
    this.armor -= soaked;
    this.health = Math.max(0, this.health - (scaled - soaked));
    this.hurtAt = this.time;
    this.play('hurt');
    this.onFlash('hurt');
    if (this.health <= 0) {
      this.dead = true;
      this.controls.fire = false;
      this.play('death');
      this.sting('death');
      this.syncPlayerBody();
      if (this.match) this.reportOwnDeath();
    }
  }

  // ------------------------------------------------------------ pickups

  private collect(): void {
    const p = this.player;
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      if (Math.hypot(pk.x - p.x, pk.y - p.y) > PICKUP_REACH) continue;
      const pz = this.floatZ(pk.x, pk.y, pk.z);
      if (pz < p.z - MAX_STEP_UP - 0.01 || pz > p.z + PLAYER_HEIGHT) continue;
      if (this.isGuest) {
        // Online: ask the host (someone else may get there first).
        if (this.time - (this.asked.get(pk.id) ?? -9) < 1.5 || !this.takePickup(pk, true)) continue;
        this.asked.set(pk.id, this.time);
        this.net!.event({ k: 'take', id: pk.id });
        continue;
      }
      if (!this.takePickup(pk, false)) continue;
      if (this.match) {
        const key = thingInfo(pk.type).key;
        if (key) this.shareKey(key);
        this.pickupGone(pk);
      } else pk.taken = true;
      if (!pk.dropped) this.itemsTaken++;
      this.onFlash('pickup');
      this.storyRunner.notify('pickup', { thing: pk.id });
    }
  }

  /** The player takes one item. With `dry`, only: would they (do they need it)? */
  private takePickup(pk: Pickup, dry: boolean): boolean {
    const healthGain = Math.max(1, Math.round((HEALTH_PACK * this.rules.healthPickups) / 100));
    const ammoScale = this.rules.ammoPickups / 100;
    {
      const info = thingInfo(pk.type);
      if (info.weapon) {
        const w = info.weapon;
        const a = WEAPON_AMMO[w];
        const isNew = !this.owned.has(w);
        const extra = a ? Math.max(1, Math.round(WEAPON_PICKUP_AMMO[w] * ammoScale)) : 0;
        if (!isNew && (!a || this.reserve[a] >= this.maxAmmo(a))) return false; // nothing to gain: leave it
        // Deathmatch weapons that stay: each player takes each one once.
        if (!isNew && this.versus && this.match?.settings[this.mode as 'deathmatch' | 'team'].weaponsStay) return false;
        if (dry) return true;
        this.owned.add(w);
        if (isNew) this.mags[w] = this.defs[w].magazine;
        // What it really adds (near the most they can carry, less than it holds).
        const had = a ? this.reserve[a] : 0;
        if (a) this.reserve[a] = Math.max(had, Math.min(this.maxAmmo(a), had + extra));
        const added = a ? this.reserve[a] - had : 0;
        if (isNew) this.selectWeapon(w);
        this.onMessage(
          isNew
            ? `You got the ${this.defs[w].name.toLowerCase()}! Key ${this.defs[w].slot} selects it.`
            : `${this.defs[w].name}: +${added} ${AMMO_NAMES[a!].toLowerCase()}.`,
        );
        this.play('pickup');
      } else if (info.ammo) {
        const a = info.ammo;
        if (this.reserve[a] >= this.maxAmmo(a)) return false;
        if (dry) return true;
        const gain = Math.min(this.maxAmmo(a) - this.reserve[a], pk.amount ?? Math.max(1, Math.round(AMMO_PICKUP[a] * ammoScale)));
        this.reserve[a] += gain;
        this.onMessage(`+${gain} ${AMMO_NAMES[a].toLowerCase()}.`);
        this.play('ammo');
      } else if (pk.type === 'ammo_all') {
        // Every kind of ammunition to the most the player can carry, and every weapon they carry reloaded.
        const owned = [...this.owned].filter((w) => this.defs[w].magazine > 0 && WEAPON_AMMO[w]);
        // Rocks, javelins… only for the thrown weapons the player has.
        const kinds = AMMO_TYPES.filter((t) => !THROWN_AMMO.includes(t) || owned.some((w) => WEAPON_AMMO[w] === t));
        const short = kinds.some((t) => this.reserve[t] < this.maxAmmo(t)) || owned.some((w) => this.mags[w] < this.defs[w].magazine);
        if (!short) return false; // all full: leave it for later
        if (dry) return true;
        for (const t of kinds) this.reserve[t] = Math.max(this.reserve[t], this.maxAmmo(t));
        for (const w of owned) this.mags[w] = this.defs[w].magazine;
        this.onMessage('Max ammo: every weapon is full.');
        this.play('ammo');
        this.sting('item');
      } else if (pk.type === 'ammo_pack') {
        // AMMOPACK: half of what each kind of ammunition is missing, rounded up (the same kinds as the Max ammo box:
        // rocks, javelins… only for the thrown weapons the player has). Magazines are not touched: reload as usual.
        const owned = [...this.owned].filter((w) => this.defs[w].magazine > 0 && WEAPON_AMMO[w]);
        const kinds = AMMO_TYPES.filter((t) => !THROWN_AMMO.includes(t) || owned.some((w) => WEAPON_AMMO[w] === t));
        const short = kinds.filter((t) => this.reserve[t] < this.maxAmmo(t));
        if (!short.length) return false; // all full: leave it for later
        if (dry) return true;
        for (const t of short) this.reserve[t] += Math.ceil((this.maxAmmo(t) - this.reserve[t]) / 2);
        this.onMessage('Ammo pack: half of the missing ammo for every weapon.');
        this.play('ammo');
      } else if (info.key) {
        if (dry) return true;
        this.keys.add(info.key);
        this.onMessage(`You got the ${info.key} key.`);
        this.play('key');
        this.sting('item');
      } else if (pk.type === 'pickup_health') {
        if (this.health >= MAX_HEALTH) return false; // left for later
        if (dry) return true;
        const gain = Math.min(healthGain, MAX_HEALTH - this.health);
        this.health += gain;
        this.onMessage(`Health pack: +${gain} health.`);
        this.play('health');
      } else if (pk.type === 'pickup_vial' || pk.type === 'pickup_medkit') {
        if (this.health >= MAX_HEALTH) return false;
        if (dry) return true;
        const size = pk.type === 'pickup_vial' ? VIAL : MEDKIT;
        const gain = Math.min(Math.max(1, Math.round((size * this.rules.healthPickups) / 100)), MAX_HEALTH - this.health);
        this.health += gain;
        this.onMessage(`${pk.type === 'pickup_vial' ? 'Health vial' : 'Medkit'}: +${gain} health.`);
        this.play('health');
      } else if (pk.type === 'pickup_armor') {
        if (this.armor >= ARMOR_VEST) return false;
        if (dry) return true;
        this.armor = ARMOR_VEST;
        this.onMessage('Armor: 100.');
        this.play('armor');
      } else if (pk.type === 'pickup_helmet') {
        if (this.armor >= ARMOR_VEST) return false;
        if (dry) return true;
        const gain = Math.min(HELMET, ARMOR_VEST - this.armor);
        this.armor += gain;
        this.onMessage(`Helmet: +${gain} armor.`);
        this.play('armor');
      } else if (pk.type === 'pickup_battery') {
        // Only useful when the flashlight runs on a battery that is not full: otherwise it stays for later.
        const fl = this.settings.flashlight;
        if (!fl.enabled || !fl.battery || this.torch.battery >= 1) return false;
        if (dry) return true;
        this.torch.battery = Math.min(1, this.torch.battery + fl.pickup / 100);
        this.onMessage(`Battery: flashlight at ${Math.round(this.torch.battery * 100)}%.`);
        this.play('charge');
      } else if (powerOfThing(pk.type)) {
        const id = powerOfThing(pk.type)!.id;
        if (dry) return id !== 'mega' || this.health < this.settings.powerups.mega.max;
        if (!this.takePower(id, pk.lasts)) return false;
      } else return false;
      return true;
    }
  }

  // ------------------------------------------------------------ rain

  /** Height (world units) where rain stops in a column: the bottom of its open-sky span. */
  private rainFloor(x: number, z: number): number | null {
    const c = columnIndex(this.space, Math.floor(x), Math.floor(z));
    if (c < 0 || !this.space.count[c]) return null;
    const s = this.space.first[c] + this.space.count[c] - 1;
    if (!(this.space.flags[s] & SPAN_SKY)) return null;
    return this.space.bottom[s] * UNIT;
  }

  private spawnDrop(i: number, eye: number, anywhere: boolean): boolean {
    const p = this.player;
    for (let tries = 0; tries < 4; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 9;
      const x = p.x + Math.cos(a) * r;
      const z = p.y + Math.sin(a) * r;
      const ground = this.rainFloor(x, z);
      if (ground === null || ground > eye + 6) continue;
      const lo = Math.max(ground, eye - 4);
      const y = anywhere ? lo + Math.random() * 10 : eye + 5 + Math.random() * 4;
      const o = i * 4;
      this.rainPos[o] = x;
      this.rainPos[o + 1] = Math.max(y, ground + 0.05);
      this.rainPos[o + 2] = z;
      this.rainPos[o + 3] = 11 + Math.random() * 4;
      return true;
    }
    this.rainPos[i * 4 + 3] = 0; // nowhere to fall near here
    return false;
  }

  private stepRain(dt: number): void {
    if (!this.rain) return;
    const eye = this.player.eyeZ * UNIT;
    if (this.rainCount === 0) {
      for (let i = 0; i < RAIN_DROPS; i++) this.spawnDrop(i, eye, true);
      this.rainCount = RAIN_DROPS;
    }
    const pos = this.rainPos;
    for (let i = 0; i < RAIN_DROPS; i++) {
      const o = i * 4;
      if (pos[o + 3] === 0) {
        if (Math.random() < 0.05) this.spawnDrop(i, eye, false);
        continue;
      }
      pos[o + 1] -= pos[o + 3] * dt;
      // A storm's wind blows the rain sideways (no weather: no wind, as it always was).
      pos[o] += (0.6 + this.weather.windX * 0.6) * dt;
      pos[o + 2] += this.weather.windY * 0.6 * dt;
      const ground = this.rainFloor(pos[o], pos[o + 2]);
      const far = Math.hypot(pos[o] - this.player.x, pos[o + 2] - this.player.y) > 10;
      if (ground === null || pos[o + 1] < ground || pos[o + 1] < eye - 5 || far) this.spawnDrop(i, eye, false);
    }
  }

  private buildRainVerts(): number {
    const pos = this.rainPos;
    const v = this.rainVerts;
    let n = 0;
    for (let i = 0; i < RAIN_DROPS; i++) {
      const o = i * 4;
      if (pos[o + 3] === 0) continue;
      const k = n * 8;
      v[k] = pos[o];
      v[k + 1] = pos[o + 1];
      v[k + 2] = pos[o + 2];
      v[k + 3] = 0.55;
      v[k + 4] = pos[o] - 0.03 - this.weather.windX * 0.035;
      v[k + 5] = pos[o + 1] + 0.32;
      v[k + 6] = pos[o + 2] - this.weather.windY * 0.035;
      v[k + 7] = 0.05;
      n++;
    }
    return n;
  }

  // ------------------------------------------------------------ effects and weather (effects.ts, weather.ts)

  /** Placed effects, the weather, and trails behind rockets, plasma and fireballs. */
  private stepEffects(dt: number): void {
    this.weather.step(dt);
    this.fx.tick(dt);
    for (const r of this.rockets)
      if (!r.kind || r.kind === 'rocket' || r.kind === 'grenade') this.fx.trail('rocket', r.x, r.y, r.z, dt);
      else if (r.kind === 'plasma' && !this.shotPaint(r)) this.fx.trail('plasma', r.x, r.y, r.z, dt);
    for (const f of this.fireballs) this.fx.trail(f.rocket ? 'rocket' : f.bolt ? 'bolt' : 'fire', f.x, f.y, f.z, dt);
  }

  private fxHost(): FxHost {
    const game = this;
    // Effects face the camera: in a cutscene, the cutscene camera.
    const eye = () => {
      const cam = game.storyRunner.cutscene?.cam;
      return cam ? { x: cam.x, y: cam.y, z: cam.z, yaw: cam.yaw } : { x: game.player.x, y: game.player.y, z: game.player.eyeZ * UNIT, yaw: game.player.yaw };
    };
    return {
      space: this.space,
      time: () => game.time,
      eye,
      push: (e) => game.effects.push(e as Effect),
      count: () => game.effects.length,
      billboard: (x, y, y0, size, texture, light, flip) => game.billboard(x, y, y0, size, texture, light, flip),
      flat: (x, y, h, r, angle, texture, light) => {
        const ca = Math.cos(angle) * r;
        const sa = Math.sin(angle) * r;
        game.dynamic.quad(
          [
            [x - ca + sa, h, y - sa - ca, 0, 0],
            [x + ca + sa, h, y + sa - ca, 1, 0],
            [x + ca - sa, h, y + sa + ca, 1, 1],
            [x - ca - sa, h, y - sa + ca, 0, 1],
          ],
          game.renderer.layerOf(texture),
          light,
          game.outdoorAt(x, y, h / UNIT + 1),
        );
      },
      panel: (x, y, angle, b, w, h, texture, light) => {
        const ax = -Math.sin(angle) * (w / 2);
        const ay = Math.cos(angle) * (w / 2);
        game.dynamic.quad(
          [
            [x - ax, b + h, y - ay, 0, 0],
            [x + ax, b + h, y + ay, 1, 0],
            [x + ax, b, y + ay, 1, 1],
            [x - ax, b, y - ay, 0, 1],
          ],
          game.renderer.layerOf(texture),
          light,
          game.outdoorAt(x, y, b / UNIT + 1),
        );
      },
      hasLayer: (id) => game.renderer.hasLayer(id),
      sound: (ids, x, y, gain, category, z) => game.presetAt(ids, x, y, gain, 0, category, z),
      decorationsNear: (x, y, r) => game.decorations.filter((d) => Math.hypot(d.x - x, d.y - y) <= r),
      heal: (n) => {
        if (game.dead || game.health >= MAX_HEALTH) return false;
        game.health = Math.min(MAX_HEALTH, game.health + n);
        return true;
      },
      fear: (s, k) => game.fx.fear(s, k),
    };
  }

  private weatherHost(): WeatherHost {
    const game = this;
    return {
      space: this.space,
      eye: () => ({ x: game.player.x, y: game.player.y, z: game.player.eyeZ * UNIT, yaw: game.player.yaw }),
      push: (e) => game.effects.push(e as Effect),
      count: () => game.effects.length,
      sound: (ids, gain, delay) => game.presetAt(ids, 0, null, gain, delay, 'ambience'),
    };
  }

  /** A sound preset (the first of `ids` the game has) from a place in the world, or from nowhere when `y` is null. */
  private presetAt(ids: string[], x: number, y: number | null, gain = 1, delay = 0, category?: SoundCategory, z?: number): void {
    const a = this.audio;
    if (!a || !this.sounds || a.ctx.state === 'closed') return;
    const id = ids.find(isSoundPreset);
    if (!id) return;
    let place: SoundPlace | undefined;
    if (this.env) {
      // Environmental audio: from its place through what is in the way (category: casings, doors…), or near the player.
      if (y !== null) {
        const pl = this.env.place({ x, y, z }, id, { range: 20, category });
        if (!pl) return;
        place = pl;
      } else place = this.env.near(id, category);
    } else if (y !== null) {
      const p = this.player;
      const dx = x - p.x;
      const dy = y - p.y;
      const dist = Math.hypot(dx, dy);
      const vol = Math.pow(Math.max(0, 1 - dist / 20), 1.6);
      if (vol < 0.02) return;
      place = { vol, pan: dist > 0.01 ? ((dx * -Math.sin(p.yaw) + dy * Math.cos(p.yaw)) / dist) * 0.8 : 0 };
    }
    if (a.ctx.state === 'suspended') void a.ctx.resume();
    this.sounds.preset(id, { gain, place, delay });
  }

  /** Change the weather while playing (strength 0 … 100; see WEATHER_KINDS). A storm also brings rain. */
  setWeather(kind: WeatherKind, strength?: number): void {
    this.weather.set(kind, strength);
    // A storm brings its rain, and takes it away again when the weather changes.
    if (kind === 'storm' && !this.rain) {
      this.setRain(true);
      this.stormRain = true;
    } else if (kind !== 'storm' && this.stormRain) {
      this.stormRain = false;
      if (this.rain) this.setRain(false);
    }
  }
  /** The rain was turned on by setWeather('storm'). */
  private stormRain = false;

  /** The fear screen effect for a few seconds (strength 0 … 1). */
  fear(seconds = 3, strength = 1): void {
    this.fx.fear(seconds, strength);
  }

  /**
   * Make an effect at a map position (height in height steps above the floor there; absent: about
   * chest high). Any kind the game draws ('sparks', 'smoke', 'blast', 'blood'…), or 'explosion'
   * (a fireball with debris and smoke). False for an unknown kind.
   */
  spawnEffect(kind: string, x: number, y: number, height?: number): boolean {
    const s = spanAt(this.space, Math.floor(x), Math.floor(y), this.player.z + 1);
    const floor = s >= 0 ? this.space.bottom[s] : this.player.z;
    const z = floor + (height ?? 3);
    if (kind === 'explosion') {
      this.effects.push({ kind: 'boom', x, y, z: z * UNIT, age: 0 });
      this.fx.explosion(x, y, z, 2);
      this.playAt('explosion', x, y, true, z);
      return true;
    }
    const classic = ['puff', 'boom', 'blood', 'ichor', 'oil', 'fire', 'tele', 'splinter', 'zap', 'splash', 'ripple', 'bubble'];
    if (!FX_LOOKS[kind] && !classic.includes(kind)) return false;
    const look = FX_LOOKS[kind];
    const e: Effect = { kind: kind as Effect['kind'], x, y, z: z * UNIT, age: 0, r: Math.random() };
    // Things that fly or fall get thrown up and out.
    if (look?.gravity || look?.drag) {
      const a = Math.random() * Math.PI * 2;
      e.vx = Math.cos(a) * 0.8;
      e.vz = Math.sin(a) * 0.8;
      e.vy = kind === 'smoke' || kind === 'steam' || kind === 'ember' ? 0.5 : 1.5;
    }
    this.effects.push(e);
    this.fx.note(kind);
    return true;
  }

  // ------------------------------------------------------------ sound

  /** Start sound: rain and effects (browsers only allow sound after a click or key press). */
  enableAudio(): void {
    if (this.audio || typeof AudioContext === 'undefined') return;
    try {
      const ctx = new AudioContext();
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        last = (last + 0.035 * (Math.random() * 2 - 1)) / 1.035; // soft brown noise
        data[i] = last * 3.2 + (Math.random() * 2 - 1) * 0.04;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1800;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const muffle = ctx.createBiquadFilter();
      muffle.type = 'lowpass';
      muffle.frequency.value = this.muffled ? 650 : 20000;
      muffle.connect(ctx.destination);
      src.connect(lp).connect(gain).connect(muffle);
      src.start();
      this.audio = { ctx, gain, muffle, rain: lp };
      this.sounds = new Sounds(ctx, muffle);
      this.startEnv(ctx);
      this.updateAudio();
      void this.loadAudio(ctx);
    } catch {
      this.audio = null;
    }
  }

  /** Environmental audio for this map (once the sound has started): the room, walls and doors, the player's choices. */
  private startEnv(ctx: AudioContext): void {
    if (!this.sounds) return;
    try {
      const env = new GameAudioEnv(
        ctx,
        this.sounds.out,
        this.space,
        this.level.environment.acoustics,
        this.settings.audio,
        this.textureNames,
        () => this.blockers,
      );
      env.setPrefs(this.envPrefs);
      this.env = env;
      this.sounds.env = env.sink;
      const p = this.player;
      env.listen(p.x, p.y, p.z, p.eyeZ, p.yaw, this.muffled);
      this.underRoof = !env.room.outdoor;
    } catch (err) {
      // Sounds play as they always did.
      console.warn(`Simple FPS Maker - Retro: environmental audio is off (${String(err)}).`);
      this.env = null;
    }
  }

  /** The player's environmental audio choices (Options → Sound), while playing. */
  setAudioPrefs(p: Partial<EnvPrefs>): void {
    this.envPrefs = { ...this.envPrefs, ...p };
    if (!this.env) return;
    this.env.setPrefs(this.envPrefs);
    if (this.sounds) this.sounds.env = this.env.sink;
    this.updateAudio();
  }

  /** How a sound at (x, y) would reach the player now (`z` its height in steps; absent: chest high on the floor there). */
  hearAt(x: number, y: number, z?: number): { vol: number; occlusion: number; lowpass: number; via: string; path: number } | null {
    const env = this.env;
    if (!env) return null;
    const p = this.player;
    const h = z ?? this.floorBelow(x, y, p.z + 3) + 3;
    const r = env.map.hear({ x, y, z: h }, { x: p.x, y: p.y, z: p.eyeZ, feet: p.z }, (d) => Math.pow(Math.max(0, 1 - d / 24), 1.6));
    return { vol: r.vol, occlusion: r.occlusion, lowpass: Math.round(r.lowpass), via: r.via, path: Math.round(r.path * 100) / 100 };
  }

  /** The room the player is in, as the environmental audio hears it (null: no sound yet). */
  acoustics(): ReturnType<GameAudioEnv['probe']> | null {
    return this.env ? this.env.probe() : null;
  }

  /**
   * Every frame: the environmental audio follows the player; footsteps on the floor's surface, a landing after a
   * fall (Game settings → Sounds → Footsteps); rain duller under a roof.
   */
  private tickSound(walking: boolean, stride: number): void {
    const env = this.env;
    if (!env || !this.sounds || !this.audio || this.audio.ctx.state === 'closed') return;
    const p = this.player;
    env.listen(p.x, p.y, p.z, p.eyeZ, p.yaw, this.muffled);
    const roof = !env.room.outdoor;
    if (roof !== this.underRoof) {
      this.underRoof = roof;
      this.updateAudio();
    }
    if (!env.settings.footsteps || this.dead || this.paused) return;
    if (!p.onGround) {
      this.stepFall = Math.min(this.stepFall, p.vz);
      return;
    }
    const fell = this.stepFall;
    this.stepFall = 0;
    // In water the wading splashes are the steps.
    if (this.wetNow) return;
    const surface = () => env.map.stepSurface(env.map.floorTexture(p.x, p.y, p.z));
    if (fell < -24) {
      const s = surface();
      this.sounds.step(s, { land: true, gain: Math.min(1, 0.5 + (-fell - 24) / 60), place: env.near(`step-${s}`, 'footstep') });
      this.footStep = Math.floor(this.bob.phase / Math.PI);
      return;
    }
    const step = Math.floor(this.bob.phase / Math.PI);
    if (!walking || step === this.footStep) return;
    this.footStep = step;
    const s = surface();
    const run = stride > 5.5;
    this.sounds.step(s, { run, gain: run ? 0.75 : 0.55, place: env.near(`step-${s}`, 'footstep') });
  }

  /** A door starts to open or close: its sound, by what it is made of (Game settings → Sounds → Doors). */
  private doorSound(d: DoorState, opening: boolean): void {
    const env = this.env;
    if (!env?.settings.doors) return;
    const m = env.map.material(d.texture);
    const words = d.texture.toLowerCase();
    const kind = /scifi|security|lab|airlock|slide|hatch|blast/.test(words) ? 'slide' : m === 'metal' || m === 'grate' ? 'metal' : 'plain';
    const ids =
      kind === 'slide'
        ? [opening ? 'door-slide-open' : 'door-slide-close']
        : kind === 'metal'
          ? [opening ? 'door-metal-open' : 'door-metal-close', opening ? 'door-open' : 'door-close']
          : [opening ? 'door-open' : 'door-close'];
    this.presetAt(ids, d.x + 0.5, d.y + 0.5, 0.8, 0, 'door', d.bottom + 3);
  }

  /** `cue`: what the sound needs to know (an explosion's size, a reload's weapon and time; sound.ts SoundCue). */
  private play(id: SoundId, cue?: SoundCue, tweak?: SoundTweak): void {
    const a = this.audio;
    if (!a || !this.sounds) return;
    if (a.ctx.state === 'suspended') void a.ctx.resume();
    // The player's own sound: the room answers it (environmental audio), otherwise as it always was.
    if (a.ctx.state !== 'closed') this.sounds.play(id, 0, this.env?.near(id, undefined, tweak), cue);
  }

  /** A sound from a place in the world: quieter further off, and from its side. `z`: its height (steps), when known. */
  private playAt(id: SoundId, x: number, y: number, share = true, z?: number, tweak?: SoundTweak, cue?: SoundCue): void {
    if (share && this.net?.role === 'host' && this.netSounds.length < 60) this.netSounds.push([id, r2(x), r2(y)]);
    const a = this.audio;
    if (!a || !this.sounds || a.ctx.state === 'closed') return;
    if (this.env) {
      // Environmental audio: through walls, doors and openings, the room's reverb and reflections, its direction.
      const place = this.env.place({ x, y, z }, id, { tweak });
      if (!place) return;
      if (a.ctx.state === 'suspended') void a.ctx.resume();
      this.sounds.play(id, 0, place, cue);
      return;
    }
    const p = this.player;
    const dx = x - p.x;
    const dy = y - p.y;
    const dist = Math.hypot(dx, dy);
    const vol = Math.pow(Math.max(0, 1 - dist / 24), 1.6);
    if (vol < 0.02) return;
    // The player's right is the facing direction turned a quarter clockwise.
    const pan = dist > 0.01 ? (dx * -Math.sin(p.yaw) + dy * Math.cos(p.yaw)) / dist : 0;
    if (a.ctx.state === 'suspended') void a.ctx.resume();
    this.sounds.play(id, 0, { vol, pan: pan * 0.8 }, cue);
  }

  private updateAudio(): void {
    if (!this.audio) return;
    const on = this.rain && !this.paused;
    // Environmental audio: rain is quieter and duller under a roof, and follows the ambience volume.
    const roof = this.underRoof && !!this.env?.on;
    const rain = 0.22 * (this.env ? this.env.ambience : 1) * (roof ? 0.55 : 1);
    this.audio.gain.gain.setTargetAtTime(on ? rain : 0, this.audio.ctx.currentTime, 0.3);
    this.audio.rain?.frequency.setTargetAtTime(roof ? 650 : 1800, this.audio.ctx.currentTime, 0.4);
    // Music keeps playing quietly in the pause menu, and dips under a sting.
    if (this.music) {
      const now = this.audio.ctx.currentTime;
      const vol = (this.musicOn ? (this.paused ? 0.12 : 0.42) * this.volumes.music : 0) * (this.duckUntil ? 0.3 : 1);
      const tune = this.music.tune;
      // A made tune crossfades to the layer the action calls for (once its layers are made).
      const level = tune && tune.layers.length === 2 ? this.musicLevel : 0;
      this.music.gain.gain.setTargetAtTime(level === 0 ? vol : 0, now, tune ? 0.7 : 0.25);
      tune?.layers.forEach((l, i) => l.gain.gain.setTargetAtTime(level === i + 1 ? vol : 0, now, 0.7));
    }
    if (this.sounds) this.sounds.out.gain.setTargetAtTime(0.5 * this.volumes.sfx, this.audio.ctx.currentTime, 0.05);
  }

  /** The player's music and sound-effect volume, 0 to 1. */
  setVolumes(v: { music: number; sfx: number }): void {
    this.volumes = { music: Math.max(0, Math.min(1, v.music)), sfx: Math.max(0, Math.min(1, v.sfx)) };
    this.updateAudio();
  }

  /** Decode one of the creator's sound files (once). */
  private decodeAsset(ctx: AudioContext, assetId: string | null | undefined): Promise<AudioBuffer | null> {
    if (!assetId) return Promise.resolve(null);
    let job = this.decoded.get(assetId);
    if (!job) {
      const bytes = this.audioFiles.get(assetId);
      const tune = this.tunes.get(assetId);
      job = tune
        ? renderLayer(tune, 'full')
            .then((t) => toBuffer(ctx, t))
            .catch(() => null)
        : bytes
          ? ctx.decodeAudioData(bytes.slice().buffer).catch(() => null)
          : Promise.resolve(null);
      this.decoded.set(assetId, job);
    }
    return job;
  }

  /** Play one of the creator's sounds once (events, artifacts). */
  private playAsset(assetId: string): void {
    const a = this.audio;
    if (!a || !this.sounds || a.ctx.state === 'closed') return;
    if (a.ctx.state === 'suspended') void a.ctx.resume();
    const ctx = a.ctx;
    void this.decodeAsset(ctx, assetId).then((buf) => {
      if (buf && this.audio?.ctx === ctx && this.sounds) this.sounds.playBuffer(buf);
    });
  }

  /** Change the music (an event): another of the creator's sounds, or none. */
  private async setMusicAsset(assetId: string | null): Promise<void> {
    const a = this.audio;
    this.musicNow = assetId;
    if (this.music) {
      const old = this.music;
      this.music = null;
      for (const part of [old, ...(old.tune?.layers ?? [])])
        try {
          part.gain.gain.setTargetAtTime(0, a?.ctx.currentTime ?? 0, 0.3);
          setTimeout(() => part.src.stop(), 1200);
        } catch {
          /* already stopped */
        }
    }
    this.musicState = 'none';
    const want = ++this.musicWant;
    if (!a || !assetId) return;
    const tune = this.tunes.get(assetId);
    if (tune) {
      void this.startTune(a.ctx, tune, want);
      return;
    }
    this.musicState = 'loading';
    const buf = await this.decodeAsset(a.ctx, assetId);
    if (want !== this.musicWant) return;
    if (!buf || this.audio !== a) {
      this.musicState = 'none';
      return;
    }
    this.startMusic(a.ctx, buf);
  }

  private startMusic(ctx: AudioContext, buf: AudioBuffer): void {
    // Never two musics at once: what still plays stops.
    const old = this.music;
    if (old)
      for (const part of [old, ...(old.tune?.layers ?? [])])
        try {
          part.src.stop();
          part.src.disconnect();
          part.gain.disconnect();
        } catch {
          /* already stopped */
        }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(this.audio?.muffle ?? ctx.destination);
    src.start();
    this.music = { src, gain };
    this.musicState = 'playing';
    this.updateAudio();
  }

  /**
   * A made tune as the map's music: the calm layer starts as soon as it is made, then the
   * tension and fight layers join in step with it (silent until the action calls for them).
   * The stings are made last, ready for when they are needed.
   */
  private async startTune(ctx: AudioContext, recipe: MusicRecipe, want: number): Promise<void> {
    this.musicState = 'loading';
    let base;
    try {
      base = await renderLayer(recipe, 'base');
    } catch {
      base = null;
    }
    if (want !== this.musicWant) return;
    if (!base || this.audio?.ctx !== ctx) {
      this.musicState = 'none';
      return;
    }
    this.startMusic(ctx, toBuffer(ctx, base));
    const music = this.music!;
    const tune: NonNullable<typeof music.tune> = { recipe, start: ctx.currentTime, layers: [] };
    music.tune = tune;
    const length = base.left.length / base.sampleRate;
    for (const layer of ['tension', 'combat'] as const) {
      let t;
      try {
        t = await renderLayer(recipe, layer);
      } catch {
        return;
      }
      if (this.music !== music || this.audio?.ctx !== ctx) return;
      const src = ctx.createBufferSource();
      src.buffer = toBuffer(ctx, t);
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain).connect(this.audio.muffle ?? ctx.destination);
      // In step with the calm layer: start where it is now in its loop.
      src.start(ctx.currentTime, (((ctx.currentTime - tune.start) % length) + length) % length);
      tune.layers.push({ src, gain });
    }
    this.updateAudio();
    for (const id of ['secret', 'item', 'boss', 'victory', 'death'] as const) {
      await new Promise((r) => setTimeout(r, 0));
      if (this.music !== music) return;
      try {
        renderSting(recipe, id);
      } catch {
        /* made when needed instead */
      }
    }
  }

  /** A short sting in the map's made tune (none with other music, or with music off). The music dips under it. */
  private sting(id: StingerId): void {
    const a = this.audio;
    const tune = this.music?.tune;
    if (!a || !tune || !this.musicOn || this.volumes.music <= 0 || a.ctx.state === 'closed') return;
    let t;
    try {
      t = renderSting(tune.recipe, id);
    } catch {
      return;
    }
    const src = a.ctx.createBufferSource();
    src.buffer = toBuffer(a.ctx, t);
    const gain = a.ctx.createGain();
    gain.gain.value = 0.55 * this.volumes.music;
    src.connect(gain).connect(a.muffle ?? a.ctx.destination);
    src.start();
    this.stingsPlayed.push(id);
    this.duckUntil = this.time + t.seconds;
    this.updateAudio();
  }

  /** Every quarter second: which layer of a made tune fits what is happening. Up at once, down a step after 6 calm seconds. */
  private followAction(dt: number): void {
    const tune = this.music?.tune;
    const boss = !!this.bossBar();
    if (tune && boss && !this.hadBoss) this.sting('boss');
    this.hadBoss = boss;
    if (this.duckUntil && this.time >= this.duckUntil) {
      this.duckUntil = 0;
      this.updateAudio();
    }
    this.musicCheck += dt;
    if (!tune || this.musicCheck < 0.25) return;
    const step = this.musicCheck;
    this.musicCheck = 0;
    const p = this.player;
    let want: 0 | 1 | 2 = boss || this.time - this.hurtAt < 4 ? 2 : 0;
    for (const e of this.enemies) {
      if (want === 2) break;
      if (e.mode === 'dead' || !e.awake || !countsAsFoe(e.def)) continue;
      want = Math.hypot(e.x - p.x, e.y - p.y) < 12 ? 2 : 1;
    }
    let next = this.musicLevel;
    if (want >= this.musicLevel) {
      next = want;
      this.musicCalm = 0;
    } else if ((this.musicCalm += step) > 6) {
      next = (this.musicLevel - 1) as 0 | 1;
      this.musicCalm = 0;
    }
    if (next !== this.musicLevel) {
      this.musicLevel = next;
      this.updateAudio();
    }
  }

  /** Decode the creator's sounds for this game: replacements for game sounds, and the map's music (looped). */
  private async loadAudio(ctx: AudioContext): Promise<void> {
    const decode = (assetId: string | null | undefined) => this.decodeAsset(ctx, assetId);
    // The music is asked for first: an event that changes it while the sounds load (at the map's start) wins.
    const musicId = this.musicNow !== undefined ? this.musicNow : this.level.environment.music;
    const want = ++this.musicWant;
    for (const [id, assetId] of Object.entries(this.settings.sounds) as [SoundId, string][]) {
      const buf = await decode(assetId);
      if (buf && this.sounds && this.audio?.ctx === ctx) this.sounds.custom.set(id, buf);
    }
    if (!musicId || want !== this.musicWant) return;
    const tune = this.tunes.get(musicId);
    if (tune) return this.startTune(ctx, tune, want);
    this.musicState = 'loading';
    const buf = await decode(musicId);
    if (want !== this.musicWant) return;
    if (!buf || this.audio?.ctx !== ctx) {
      this.musicState = 'none';
      return;
    }
    this.startMusic(ctx, buf);
  }

  /** The player's Music switch in the pause menu. */
  setMusic(on: boolean): void {
    this.musicOn = on;
    this.updateAudio();
  }

  // ------------------------------------------------------------ drawing

  private draw(): void {
    const p = this.player;
    const dyn = this.dynamic;
    dyn.reset();
    // Where the picture is seen from: the player's eyes, or a cutscene's camera. Sprites face it, and
    // enemies, people and props show the side of them it sees.
    const scene = this.storyRunner.cutscene;
    const bob = this.viewBob();
    const sw = this.sway();
    const cam = scene ? scene.cam : { x: p.x + bob.x, y: p.y + bob.y, z: (p.eyeZ + bob.z) * UNIT, yaw: p.yaw + sw.yaw, pitch: p.pitch + sw.pitch };
    this.view.x = cam.x;
    this.view.y = cam.y;
    this.view.yaw = cam.yaw;
    for (const d of this.doors) {
      if (d.open >= 1) continue;
      const b = (d.bottom + d.open * (d.top - d.bottom)) * UNIT;
      const t = d.top * UNIT;
      const layer = this.renderer.layerOf(d.texture);
      const light = (this.level.floors[d.floor].cells[d.column].light / 100) * 0.95;
      // Faces towards the open sides; the sides against walls are hidden anyway.
      const sides: [number, number][] =
        d.axis === 'y'
          ? [
              [0, 1],
              [0, -1],
            ]
          : d.axis === 'x'
            ? [
                [1, 0],
                [-1, 0],
              ]
            : [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
              ];
      for (const [sx, sy] of sides) this.doorFace(d, sx, sy, b, t, layer, light);
      dyn.flat(d.x, d.y, b, layer, light * 0.7);
    }
    for (const l of this.lifts) this.drawLift(l);
    for (const x of this.exits) this.exitPad(x);
    for (const t of this.teleporters) this.teleportPad(t);
    for (const c of this.checkpoints) this.checkpointPad(c);
    for (const b of this.barrels) if (!b.gone) this.billboard(b.x, b.y, b.z * UNIT, 1, this.lookOf('barrel') ?? 'barrel', Math.max(b.light, 0.35));
    for (const s of this.switches) this.switchPlate(s);
    for (const w of this.wallItems) this.wallItem(w);
    for (const s of this.posts) this.tiledBillboard(s.x, s.y, s.z * UNIT, s.size, s.prefix, s.light);
    for (const u of this.usables)
      if (u.npc) this.drawNpc(u);
      else if (!u.gone)
        this.billboard(
          u.x,
          u.y,
          u.z * UNIT,
          u.size,
          this.ownFrame(u.sprite, IDLE, this.time) ?? u.sprite,
          Math.max(u.light, u.type === 'computer' ? 0.6 : 0.4),
        );
    for (const s of this.sprites) this.billboard(s.x, s.y, s.z * UNIT, s.size, s.texture, s.light);
    for (const s of this.decorations)
      if (s.prop) {
        // Disable Gore: blood and gore props (decals, stains) are not drawn; one that is in the way still is (it blocks).
        if (this.noGoreOn && !s.body && GORE_TAGS.some((g) => s.prop!.def.tags.includes(g))) this.fx.note('gore-hidden');
        else this.drawProp(s, s.prop);
      } else this.billboard(s.x, s.y, s.z * UNIT, s.size, this.ownFrame(s.texture, IDLE, this.time) ?? s.texture, s.light);
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      const own = this.lookOf(pk.type);
      this.billboard(pk.x, pk.y, this.floatZ(pk.x, pk.y, pk.z) * UNIT, SPRITE_UNITS, (own && this.ownFrame(own, IDLE, this.time)) ?? pk.sprite, pk.light);
    }
    for (const e of this.enemies) this.drawEnemy(e);
    if (this.fighters.length > 1) this.drawFighters();
    // Placed effects (fires, portals, bleeding walls…), then every effect in flight.
    this.fx.drawEmitters(this.noGoreOn);
    for (const made of this.effects) {
      // Disable Gore: blood shows as a puff, falling blood as water (the same effect, another look).
      const shown = shownKind(made.kind, this.noGoreOn) as Effect['kind'];
      if (shown !== made.kind) this.fx.note('gore-hidden');
      const e = shown === made.kind ? made : { ...made, kind: shown };
      if (FX_LOOKS[e.kind]) this.fx.draw(e, this.lightAt(e.x, e.y, e.z / UNIT));
      else if (e.kind === 'puff') {
        const f = Math.min(3, Math.floor((e.age / PUFF_TIME) * 4));
        this.billboard(e.x, e.y, e.z - 0.14, 0.28, `fx_puff${f}`, 1.1);
      } else if (e.kind === 'boom') {
        const f = Math.min(5, Math.floor((e.age / BOOM_TIME) * 6));
        this.billboard(e.x, e.y, e.z - 0.8, 1.6, `fx_boom${f}`, 2.2);
      } else if (e.kind === 'fire') {
        const f = Math.min(5, Math.floor((e.age / FIRE_TIME) * 6));
        this.billboard(e.x, e.y, e.z - 0.35, 0.7, `fx_boom${f}`, 2.2);
      } else if (e.kind === 'tele') {
        // A burst of bright sparks rising from the pad.
        const f = Math.min(3, Math.floor((e.age / TELE_TIME) * 4));
        if (this.renderer.hasLayer(`fx_tele${f}`)) this.billboard(e.x, e.y, e.z + e.age * 0.3 - 0.05, 1, `fx_tele${f}`, 2.6);
        else this.billboard(e.x, e.y, e.z + e.age * 0.6, 0.9, `fx_puff${f}`, 2.6);
      } else if (e.kind === 'splinter') {
        const f = Math.min(2, Math.floor((e.age / PUFF_TIME) * 3));
        const tex = this.renderer.hasLayer(`fx_splinter${f}`) ? `fx_splinter${f}` : `fx_puff${f}`;
        this.billboard(e.x, e.y, e.z - 0.16, 0.32, tex, 1.1);
      } else if (e.kind === 'zap') {
        const f = Math.min(2, Math.floor((e.age / ZAP_TIME) * 3));
        const tex = this.renderer.hasLayer(`fx_zap${f}`) ? `fx_zap${f}` : `fx_puff${f}`;
        this.billboard(e.x, e.y, e.z - 0.25, 0.5, tex, 2.8);
      } else if (e.kind === 'splash' || e.kind === 'ripple') {
        const f = Math.min(2, Math.floor((e.age / SPLASH_TIME) * 3));
        const tex = `fx_splash_${e.c ?? 'clear'}${f}`;
        const size = e.kind === 'splash' ? 0.8 : 0.36;
        this.billboard(e.x, e.y, e.z - size * 0.12, size, this.renderer.hasLayer(tex) ? tex : `fx_puff${f}`, 1.2);
      } else if (e.kind === 'bubble') {
        const f = Math.floor(e.age * 6) % 3;
        const z = Math.min(e.z + e.age * 0.55, (e.top ?? Infinity) - 0.2);
        if (this.renderer.hasLayer(`fx_bubble${f}`)) this.billboard(e.x, e.y, z, 0.3, `fx_bubble${f}`, 1.3);
      } else if (e.kind === 'pballb' || e.kind === 'pballg') {
        // Paintball Mode: a ball in flight, where it is now.
        const tex = `fx_${e.kind}`;
        const t = e.age;
        if (this.renderer.hasLayer(tex)) this.billboard(e.x + (e.vx ?? 0) * t, e.y + (e.vz ?? 0) * t, e.z + (e.vy ?? 0) * t - 0.04, 0.08, tex, 1.8);
      } else if (e.kind === 'paintb' || e.kind === 'paintg') {
        // Paintball Mode: a paint splat (brighter than blood: paint does not sit in the dark).
        const f = Math.min(2, Math.floor((e.age / BLOOD_TIME) * 3));
        const tex = this.renderer.hasLayer(`fx_${e.kind}${f}`) ? `fx_${e.kind}${f}` : `fx_puff${f}`;
        this.billboard(e.x, e.y, e.z - 0.2, 0.4, tex, 1.3);
      } else {
        const f = Math.min(2, Math.floor((e.age / BLOOD_TIME) * 3));
        this.billboard(e.x, e.y, e.z - 0.18, 0.36, `fx_${e.kind}${f}`, 1);
      }
    }
    for (const r of this.rockets) {
      // Paintball Mode: arrows, bolts, plasma and thrown weapons fly as paint balls (rockets and grenades as they are).
      const paint = this.shotPaint(r);
      if (paint && this.renderer.hasLayer(`fx_${ballOf(paint)}`)) {
        this.billboard(r.x, r.y, r.z * UNIT - 0.05, 0.1, `fx_${ballOf(paint)}`, 1.8);
        continue;
      }
      const look = SHOT_LOOKS[r.kind ?? 'rocket'];
      // What a thrown weapon (weapon library) throws: a shaft (javelins, darts) or turning as it flies (rocks, stars).
      const th = r.weapon ? this.defs[r.weapon]?.thrown : undefined;
      const thTex = this.thrownPicture(r);
      if (th && thTex) {
        if (th.shaft) this.shaft(r, th.size, thTex, look.light);
        else this.billboard(r.x, r.y, r.z * UNIT - th.size / 2, th.size, thTex, look.light);
        continue;
      }
      const frame = look.frames > 1 ? `${look.tex}${Math.floor(this.time * 12) % look.frames}` : look.tex;
      const tex = this.renderer.hasLayer(frame) ? frame : 'fx_rocket';
      // Arrows and bolts are a shaft pointing the way they fly (seen from behind, the fletching).
      if ((r.kind === 'arrow' || r.kind === 'quarrel') && this.renderer.hasLayer(tex)) this.shaft(r, look.size, tex, look.light);
      else this.billboard(r.x, r.y, r.z * UNIT - look.size / 2, look.size, tex, look.light);
    }
    for (const f of this.fireballs)
      if (f.rocket) this.billboard(f.x, f.y, f.z * UNIT - 0.18, 0.36, 'fx_rocket', 2.4);
      else if (f.bolt && this.renderer.hasLayer('fx_bolt0')) this.billboard(f.x, f.y, f.z * UNIT - 0.2, 0.4, `fx_bolt${Math.floor(this.time * 12) % 2}`, 2.8);
      else this.billboard(f.x, f.y, f.z * UNIT - 0.2, 0.4, `fx_fireball${Math.floor(this.time * 12) % 2}`, 2.4);
    const rainCount = this.rain ? this.buildRainVerts() : 0;
    const overlay = this.weaponOverlay();
    const torch = this.torchLight(!!scene);
    const wetEye = this.hasWater ? underWater(this.space, cam.x, cam.y, cam.z / UNIT) : null;
    const look = wetEye ? WATER_LOOKS[wetEye.water.color] : null;
    // The weather: its specks and streaks lit by the sky, its fog, the lightning.
    const base = this.environment();
    const sky = skyLook(base.sky, this.rain || this.weather.overcast()).light;
    const skyLight = Math.max((base.ambientLight / 100) * 0.75, sky[0] * 0.3 + sky[1] * 0.55 + sky[2] * 0.15);
    const env = this.weather.env(base, skyLight);
    this.weather.build(skyLight);
    const wx = this.weather;
    this.renderer.render({
      underwater: look ? { color: look.under, thick: look.thick } : null,
      camera: { eye: [cam.x, cam.z, cam.y], yaw: cam.yaw, pitch: cam.pitch },
      env,
      dim: this.dim(),
      time: this.time,
      rain: this.rain ? this.rainVerts : null,
      rainCount,
      points: wetEye ? [this.fx.points] : [wx.points, this.fx.points],
      streaks: [
        { data: wx.streaks.data, count: wx.streaks.count, color: wx.streakColor(skyLight) },
        { data: wx.bolt.data, count: wx.bolt.count, color: [0.86, 0.9, 1], glow: true },
        { data: this.fx.tracers.data, count: this.fx.tracers.count, color: [1, 0.86, 0.48] },
      ],
      overcast: wx.overcast(),
      skyFlash: wx.flash,
      skyTint: wx.skyTint(skyLight),
      screen: { ...this.fx.screen(), heat: wx.heat() },
      dynamic: dyn,
      flash: this.flash,
      torch,
      zoom: scene ? 1 : this.zoomNow(),
      lights: this.glowLights(cam.x, cam.y, cam.z),
      overlay:
        overlay && !scene ? { items: overlay, light: Math.min(1.9, this.viewLight() + (torch ? 0.35 * torch.strength : 0)), base: VIEW_BASE } : undefined,
    });
    this.frames++;
  }

  // ------------------------------------------------------------ glowing lamps and shots

  /**
   * The lights near the camera: lamps (decorations whose picture glows) and
   * glowing shots (rockets, plasma, fireballs). The 16 nearest are used.
   */
  private glowLights(cx: number, cy: number, cz: number): NonNullable<FrameInput['lights']> {
    const out: { pos: [number, number, number]; radius: number; color: [number, number, number]; d: number }[] = [];
    const add = (x: number, y: number, z: number, radius: number, color: [number, number, number], k: number) => {
      const d = Math.hypot(x - cx, y - cy, z - cz) - radius;
      if (d < 18) out.push({ pos: [x, z, y], radius, color: [color[0] * k, color[1] * k, color[2] * k], d });
    };
    for (const s of this.decorations) {
      const pl = s.prop?.def.light;
      if (pl) {
        const lp = this.propLightAt(s, s.prop!);
        add(lp.x, lp.y, this.inOwnRoom(s, lp.z), pl.radius, hexToRgb(pl.color), 0.9 * this.flicker(s));
        continue;
      }
      const g = GLOWS.get(s.texture);
      if (!g) continue;
      add(s.x, s.y, this.inOwnRoom(s, s.z * UNIT + s.size * 0.8), g.radius * Math.max(0.5, s.size), g.rgb, g.strength * 0.6);
    }
    for (const r of this.rockets) {
      if (r.kind === 'plasma') add(r.x, r.y, r.z * UNIT, 2.2, [0.35, 0.9, 1], 0.8);
      else if (!r.kind || r.kind === 'rocket') add(r.x, r.y, r.z * UNIT, 2.6, [1, 0.6, 0.25], 0.7);
    }
    for (const f of this.fireballs) add(f.x, f.y, f.z * UNIT, 2.4, f.bolt ? [0.5, 1, 0.6] : [1, 0.5, 0.2], 0.7);
    // Placed effects that glow (fires, portals, spell lights) and big explosions.
    const fxLights: FxLight[] = [];
    this.fx.lights(cx, cy, fxLights);
    for (const l of fxLights) add(l.x, l.y, l.h, l.radius, l.color, l.strength);
    for (const e of this.effects) if (e.kind === 'blast' && e.age < 0.5) add(e.x, e.y, e.z + 0.5, 5, [1, 0.6, 0.3], 1.4 * (1 - e.age / 0.5));
    out.sort((a, b) => a.d - b.d);
    // Each light only reaches the open space round it: not through walls, or the floor of the storey above.
    // RND-17: closed doors stop the light; when one opens or closes, the kept windows are forgotten.
    const reach = (this.lightReach ??= new LightReach(this.space, (s) => this.closedDoorIn(s)));
    let sig = 0;
    for (const d of this.doors) if (d.open < DOOR_LIGHT_GAP) sig = (Math.imul(sig, 31) + d.column + 7) | 0;
    if (sig !== this.lightDoorSig) {
      this.lightDoorSig = sig;
      reach.invalidate();
    }
    return out.slice(0, 16).map(({ pos, radius, color }) => ({ pos, radius, color, reach: reach.at(pos[0], pos[2], pos[1], radius) }));
  }
  private lightReach: LightReach | null = null;
  /** RND-17: which doors were closed when the light windows were last worked out. */
  private lightDoorSig = 0;
  /** RND-17: whether a closed door fills a span of the space model. */
  private closedDoorIn(s: number): boolean {
    const sp = this.space;
    const list = this.doorsByColumn.get(sp.column[s]);
    return !!list?.some((d) => d.open < DOOR_LIGHT_GAP && d.bottom < sp.top[s] && d.top > sp.bottom[s]);
  }

  /**
   * A lamp's light height (world units) kept inside the open space it stands in: a lamp taller
   * than its room shines from just under the ceiling, not from the storey above or the roof.
   */
  private inOwnRoom(s: Sprite, z: number): number {
    const span = spanAt(this.space, Math.floor(s.x), Math.floor(s.y), s.z + 0.05);
    if (span < 0) return z;
    const bottom = this.space.bottom[span];
    const top = this.space.top[span];
    const lo = Number.isFinite(bottom) ? bottom * UNIT + 0.05 : -Infinity;
    const hi = Number.isFinite(top) ? top * UNIT - 0.05 : Infinity;
    return Math.max(lo, Math.min(hi, z));
  }
  /** Where the frame being drawn is seen from (the player's eyes or a cutscene camera): map x, y and facing. */
  private readonly view = { x: 0, y: 0, yaw: 0 };

  // ------------------------------------------------------------ aiming down the sights

  /** The weapon in hand's aiming, when the game has aiming on and this weapon can aim. */
  private weaponAim() {
    if (this.settings.aim.mode === 'off') return null;
    const wa = weaponSettingsOf(this.settings, this.weapon).aim;
    return wa?.on ? wa : null;
  }

  private canAim(): boolean {
    return !!this.weaponAim() && !this.dead && !this.finished;
  }

  /** Raise or lower the weapon towards where the player wants it. Switching, reloading and cutscenes lower it. */
  private tickAim(dt: number, scene: boolean): void {
    const s = this.settings.aim;
    const held = !!this.controls.aim;
    if (s.mode === 'toggle') {
      if (held && !this.aimHeldBefore) this.aimWant = !this.aimWant;
    } else this.aimWant = held;
    this.aimHeldBefore = held;
    const can = this.canAim() && !scene && !this.switchTo && this.lowered === 0 && this.reloadLeft <= 0;
    if (!this.canAim() || this.switchTo) this.aimWant = this.aimWant && s.mode === 'toggle' && this.canAim() && !this.switchTo;
    const target = can && this.aimWant ? 1 : 0;
    const step = dt / Math.max(0.02, s.speed);
    this.aimT = target > this.aimT ? Math.min(target, this.aimT + step) : Math.max(target, this.aimT - step);
    // Holding the breath steadies a scope for a while; it comes back slowly.
    if (this.breathHeld()) this.breath = Math.max(0, this.breath - dt);
    else this.breath = Math.min(BREATH_TIME, this.breath + dt * 0.5);
  }

  /** Smooth 0 to 1 of how far the weapon is raised. */
  private aimEase(): number {
    const t = this.aimT;
    return t * t * (3 - 2 * t);
  }

  /** How many times closer the view is now. */
  private zoomNow(): number {
    const wa = this.weaponAim();
    return wa ? 1 + (wa.zoom - 1) * this.aimEase() : 1;
  }

  /** Turning speed while aiming: slower the closer the view, times the creator's aiming sensitivity. */
  private lookScale(): number {
    const e = this.aimEase();
    if (e <= 0) return 1;
    return (1 + e * (this.settings.aim.sensitivity / 100 - 1)) / this.zoomNow();
  }

  /** How far shots stray while aiming, as a share of hip-fire. */
  private aimSpread(): number {
    return 1 - this.aimEase() * (1 - this.settings.aim.spread / 100);
  }

  private breathHeld(): boolean {
    const wa = this.weaponAim();
    return !!wa && isScope(wa.style) && this.aimT > 0.9 && this.settings.aim.breath && this.controls.run && this.breath > 0;
  }

  /**
   * A scope drifts a little (a held breath steadies it), and shots kick the view (recoil, src/project/feel.ts).
   * Applies to the view and to shots alike, so the crosshair always shows where the next shot goes.
   */
  private sway(): { yaw: number; pitch: number } {
    const kick = feelView(this.kick);
    const wa = this.weaponAim();
    if (!wa || !isScope(wa.style) || this.aimT <= 0) return kick;
    const k = ((this.settings.aim.sway / 100) * this.aimEase() * (this.breathHeld() ? 0.1 : 1) * 0.012) / Math.sqrt(wa.zoom);
    return {
      yaw: Math.sin(this.time * 0.9) * k + Math.sin(this.time * 2.3) * k * 0.3 + kick.yaw,
      pitch: Math.sin(this.time * 1.3 + 1) * k * 0.7 + kick.pitch,
    };
  }

  /** Back to the start of a map: the flashlight as the creator set it, with a full battery. */
  private resetTorch(): void {
    const s = this.settings.flashlight;
    this.torch.on = s.enabled && s.startOn;
    this.torch.battery = 1;
    this.charging = null;
  }

  /** F (or the flashlight button): turn the flashlight on or off. */
  toggleFlashlight(): void {
    const s = this.settings.flashlight;
    if (!s.enabled || this.finished || (this.dead && !s.onDeath)) return;
    if (!this.torch.on && s.battery && this.torch.battery <= 0) {
      this.onMessage('The flashlight battery is flat. Find a battery or a recharge station.');
      if (s.sound) this.play('empty');
      return;
    }
    this.torch.on = !this.torch.on;
    if (s.sound) this.play('flashlight');
    this.updateHud();
  }

  /** Battery use, charging at a station, and going out on death. */
  private tickTorch(dt: number, scene: boolean): void {
    const s = this.settings.flashlight;
    const t = this.torch;
    if (!s.enabled) {
      t.on = false;
      return;
    }
    if (this.dead && !s.onDeath) t.on = false;
    if (t.on && s.battery && !scene && !this.dead) {
      t.battery = Math.max(0, t.battery - dt / s.capacity);
      if (t.battery <= 0) {
        t.on = false;
        this.onMessage('The flashlight battery ran out.');
        if (s.sound) this.play('flashlight');
      }
    }
    const c = this.charging;
    if (c) {
      const p = this.player;
      if (this.dead || Math.hypot(c.x - p.x, c.y - p.y) > USE_REACH + 0.6) {
        this.charging = null;
        this.onMessage(`Charging stopped at ${Math.round(t.battery * 100)}%.`);
      } else {
        t.battery = Math.min(1, t.battery + (s.recharge / 100) * dt);
        if (t.battery >= 1) {
          this.charging = null;
          this.onMessage('Flashlight battery full.');
        }
      }
    }
  }

  /** The flashlight's light for the renderer this frame (undefined: off). */
  private torchLight(scene: boolean): { color: [number, number, number]; angle: number; soft: number; range: number; strength: number } | undefined {
    const s = this.settings.flashlight;
    if (!s.enabled || !this.torch.on || (scene && !s.inCutscenes)) return undefined;
    let k = s.brightness / 100;
    // Flicker: now and then the light dips or cuts out; more often the higher the setting, and when the battery is nearly flat.
    let fl = s.flicker / 100;
    if (s.battery && this.torch.battery < 0.15) fl = Math.max(fl, 0.25 + 0.6 * (1 - this.torch.battery / 0.15));
    if (fl > 0) {
      const slot = Math.floor(this.time * 15);
      const h = hash01(slot * 12.9898 + 0.37);
      if (h < fl * 0.22) k *= 0.08 + 0.3 * hash01(slot * 3.17 + 1.1);
      else if (h < fl * 0.4) k *= 0.6;
    }
    const [r, g, b] = hexToRgb(s.color);
    const gain = 1.5 * k;
    return {
      color: [r * gain, g * gain, b * gain],
      angle: (Math.max(5, s.width / 2) * Math.PI) / 180,
      soft: 0.1 + (s.softness / 100) * 0.8,
      range: s.range,
      strength: k,
    };
  }

  /** How far the view is moved by walking now: up and down twice per stride, a little side to side once (z in height steps). */
  private viewBob(): { x: number; y: number; z: number } {
    const amount = this.dead || !this.viewBobOn ? 0 : (this.bob.amount * this.settings.player.viewBob) / 100;
    if (amount <= 0) return { x: 0, y: 0, z: 0 };
    const ph = this.bob.phase;
    const up = (Math.abs(Math.sin(ph)) - 0.64) * 0.55 * amount;
    const side = Math.sin(ph) * 0.035 * amount;
    const yaw = this.player.yaw;
    return { x: -Math.sin(yaw) * side, y: Math.cos(yaw) * side, z: up };
  }

  /** The creator's picture chosen in Game settings, Looks, for something (if the game has it). */
  private lookOf(id: string): string | null {
    const a = (this.settings.looks as Record<string, string | undefined>)[id];
    return a && this.ownImages.has(a) ? a : null;
  }

  /**
   * The picture to show for one of the creator's pictures: itself, or for a
   * sprite sheet the frame of the first of `names` it has, `t` seconds in.
   * `once`: the animation stops on its last frame even if it is set to loop.
   */
  private ownFrame(assetId: string, names: readonly string[], t: number, once = false): string | null {
    const sheet = this.sheets[assetId];
    if (!sheet) return this.ownImages.has(assetId) ? assetId : null;
    // None of the names: the sheet's first animation, never the whole sheet as one picture.
    const anim = pickAnimation(sheet, names) ?? sheet.animations[0];
    if (!anim) return assetId;
    const n = frameAt(once ? { ...anim, loop: false } : anim, t);
    const id = frameId(assetId, n);
    return this.ownImages.has(id) ? id : assetId;
  }

  /** Like ownFrame, for an enemy seen from one side (see pickViewAnimation). */
  private ownViewFrame(
    assetId: string,
    names: readonly string[],
    view: number,
    otherSide: boolean,
    t: number,
    once = false,
  ): { tex: string | null; flip: boolean } {
    const sheet = this.sheets[assetId];
    if (!sheet) return { tex: this.ownImages.has(assetId) ? assetId : null, flip: false };
    const pick = pickViewAnimation(sheet, names, view, otherSide);
    if (!pick) return { tex: this.ownFrame(assetId, names, t, once), flip: false };
    const id = frameId(assetId, frameAt(once ? { ...pick.anim, loop: false } : pick.anim, t));
    return { tex: this.ownImages.has(id) ? id : assetId, flip: pick.mirror };
  }

  private drawEnemy(e: Enemy): void {
    const own = this.lookOf(`enemy_${e.def.id}`);
    if (own) {
      // Which side of the enemy the camera sees; side views are mirrored for the other side.
      const { view, otherSide } = viewOf(e.yaw, e.x, e.y, this.view.x, this.view.y);
      let f: { tex: string | null; flip: boolean };
      const sheet = this.sheets[own];
      if (e.mode === 'dead' && sheet && !pickViewAnimation(sheet, ['death', 'pain'], view, otherSide)) {
        // Nothing drawn for dying: the body is gone.
        this.drawnLooks.set(e.id, '');
        return;
      }
      if (e.mode === 'dead') f = this.ownViewFrame(own, ['death', 'pain'], view, otherSide, e.modeTime, true);
      else if (e.mode === 'pain') f = this.ownViewFrame(own, ['pain', 'idle', 'walk'], view, otherSide, e.modeTime, true);
      else if (e.mode === 'attack') f = this.ownViewFrame(own, ['attack', 'idle', 'walk'], view, otherSide, e.modeTime, true);
      else if (e.mode === 'chase' && e.walk > 0) f = this.ownViewFrame(own, ['walk', 'idle'], view, otherSide, this.time);
      else f = this.ownViewFrame(own, ['idle', 'walk'], view, otherSide, this.time);
      const light = Math.min(1.6, this.lightAt(e.x, e.y, e.z));
      this.drawnLooks.set(e.id, f.tex ?? own);
      if (f.flip) this.drawnFlips.add(e.id);
      else this.drawnFlips.delete(e.id);
      this.billboard(e.x, e.y, (e.mode === 'dead' ? this.floatZ(e.x, e.y, e.z) : e.z) * UNIT, this.sheetOf(e).size, f.tex ?? own, light, f.flip);
      return;
    }
    const { frame, flip } = enemyFrame(e, this.view.x, this.view.y, this.time);
    const sheet = this.sheetOf(e);
    const i = sheet.frames.indexOf(frame);
    const ground = i >= 0 ? sheet.ground[i] : 1.5;
    const flashLit = e.mode === 'attack' && frame === 'attack1' && (e.def.id === 'soldier' || e.def.id === 'boss') ? 0.5 : 0;
    const light = Math.min(1.6, this.lightAt(e.x, e.y, e.z) + flashLit);
    const y0 = (e.mode === 'dead' ? this.floatZ(e.x, e.y, e.z) : e.z) * UNIT - (sheet.size * ground) / TEX_SIZE;
    const n = sheet.tiles ?? 1;
    if (n > 1) this.tiledBillboard(e.x, e.y, y0, sheet.size, `enemy/${e.def.id}/${frame}`, light, flip, 0, n);
    else this.billboard(e.x, e.y, y0, sheet.size, `enemy/${e.def.id}/${frame}`, light, flip);
  }

  private sheetOf(e: Enemy): EnemySheet {
    return this.wholeSheets.get(e.def.id) ?? enemySheet(e.def.id) ?? ENEMY_SHEETS.zombie;
  }

  /** A flat picture standing at (x, y) with its bottom at height y0 (world units), always facing the camera. */
  private billboard(x: number, y: number, y0: number, size: number, texture: string, light: number, flip = false): void {
    const outdoor = this.outdoorAt(x, y, y0 / UNIT + 1);
    // Square to the camera's view (in a cutscene, the cutscene camera's, not the player's).
    const yaw = this.view.yaw;
    const rx = -Math.sin(yaw) * (size / 2);
    const rz = Math.cos(yaw) * (size / 2);
    const u0 = flip ? 1 : 0;
    const u1 = flip ? 0 : 1;
    this.dynamic.quad(
      [
        [x - rx, y0 + size, y - rz, u0, 0],
        [x + rx, y0 + size, y + rz, u1, 0],
        [x + rx, y0, y + rz, u1, 1],
        [x - rx, y0, y - rz, u0, 1],
      ],
      this.renderer.layerOf(texture),
      light,
      outdoor,
    );
  }

  /**
   * An arrow or a crossbow bolt in flight: two crossed planes along the way it flies, both
   * carrying its side-on picture (tail at the left, tip at the right), so it points where it
   * goes from every side: across the screen side-on, and away from the player tail-first.
   */
  private shaft(r: Rocket, size: number, texture: string, light: number): void {
    // Mesh space: x east, y up (world units), z south.
    let dx = r.vx;
    let dy = r.vz * UNIT;
    let dz = r.vy;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) {
      this.billboard(r.x, r.y, r.z * UNIT - size / 2, size, texture, light);
      return;
    }
    dx /= len;
    dy /= len;
    dz /= len;
    // Across the flight, level with the ground (up × d), then the second plane at right angles to both.
    let ax = dz;
    let az = -dx;
    const al = Math.hypot(ax, az);
    if (al < 1e-4) {
      ax = 1;
      az = 0;
    } else {
      ax /= al;
      az /= al;
    }
    const bx = dy * az;
    const by = dz * ax - dx * az;
    const bz = -dy * ax;
    const h = size / 2;
    const cx = r.x;
    const cy = r.z * UNIT;
    const cz = r.y;
    const layer = this.renderer.layerOf(texture);
    const outdoor = this.outdoorAt(r.x, r.y, r.z + 1);
    for (const [wx, wy, wz] of [
      [ax, 0, az],
      [bx, by, bz],
    ]) {
      this.dynamic.quad(
        [
          [cx - dx * h + wx * h, cy - dy * h + wy * h, cz - dz * h + wz * h, 0, 0],
          [cx + dx * h + wx * h, cy + dy * h + wy * h, cz + dz * h + wz * h, 1, 0],
          [cx + dx * h - wx * h, cy + dy * h - wy * h, cz + dz * h - wz * h, 1, 1],
          [cx - dx * h - wx * h, cy - dy * h - wy * h, cz - dz * h - wz * h, 0, 1],
        ],
        layer,
        light,
        outdoor,
      );
    }
  }

  /** A switch or button: a plate on the wall it hangs on, a little in front of it. */
  private switchPlate(s: SwitchState): void {
    const w = 0.5;
    const cx = s.x + 0.5 + s.dx * (0.5 - 0.012);
    const cy = s.y + 0.5 + s.dy * (0.5 - 0.012);
    // The viewer's right when facing the wall.
    const rx = -s.dy * (w / 2);
    const ry = s.dx * (w / 2);
    const b = s.z * UNIT + 0.28;
    const t = b + w;
    const tex = s.type === 'button' ? (s.pressed > 0 ? 'wall_button_on' : 'wall_button_off') : s.on ? 'wall_switch_on' : 'wall_switch_off';
    this.dynamic.quad(
      [
        [cx - rx, t, cy - ry, 0, 0],
        [cx + rx, t, cy + ry, 1, 0],
        [cx + rx, b, cy + ry, 1, 1],
        [cx - rx, b, cy - ry, 0, 1],
      ],
      this.renderer.layerOf(tex),
      Math.max(0.35, s.light),
      this.outdoorAt(s.x + 0.5, s.y + 0.5, s.z + 1),
    );
  }

  /** The map's atmosphere; light goggles light everything, even in the dark. */
  private environment(): Level['environment'] {
    const env = this.level.environment;
    const ambient = this.powers.has('goggles') ? 135 : null;
    if (ambient === null) return env;
    const c = this.envCache;
    if (c && c.from === env && c.ambient === ambient) return c.env;
    const next = { ...env, ambientLight: ambient };
    this.envCache = { from: env, ambient, env: next };
    return next;
  }

  /**
   * How much of the map's own light is left: a story's "Change the darkness" to N% dark leaves 100 − N % of it
   * (the editor shows the same "N% dark"); 1 when no event changed it, or with light goggles on.
   */
  private dim(): number {
    if (this.ambient === null || this.powers.has('goggles')) return 1;
    return 1 - Math.max(0, Math.min(100, this.ambient)) / 100;
  }

  /** A sign or computer screen flat on its wall. */
  private wallItem(w: WallItem): void {
    const cx = w.x + 0.5 + w.dx * (0.5 - 0.014);
    const cy = w.y + 0.5 + w.dy * (0.5 - 0.014);
    const b = w.z * UNIT + w.base;
    const light = Math.max(w.kind === 'sign' ? 0.35 : 0.7, w.light);
    const outdoor = this.outdoorAt(w.x + 0.5, w.y + 0.5, w.z + 1);
    // The viewer's right when facing the wall.
    const ux = -w.dy;
    const uy = w.dx;
    if (w.kind !== 'sign') {
      const r = w.w / 2;
      // A recharge station lights up while it charges.
      const tex =
        w.kind === 'charger' && this.charging && Math.hypot(this.charging.x - (w.x + 0.5 + w.dx * 0.5), this.charging.y - (w.y + 0.5 + w.dy * 0.5)) < 0.01
          ? 'wall_charger_on'
          : w.tex;
      this.dynamic.quad(
        [
          [cx - ux * r, b + w.h, cy - uy * r, 0, 0],
          [cx + ux * r, b + w.h, cy + uy * r, 1, 0],
          [cx + ux * r, b, cy + uy * r, 1, 1],
          [cx - ux * r, b, cy - uy * r, 0, 1],
        ],
        this.renderer.layerOf(this.renderer.hasLayer(tex) ? tex : 'wall_terminal'),
        light,
        outdoor,
      );
      return;
    }
    // A sign: two tiles side by side.
    const half = w.w / 2;
    for (let i = 0; i < 2; i++) {
      const l = -half + i * half;
      const r = l + half;
      this.dynamic.quad(
        [
          [cx + ux * l, b + w.h, cy + uy * l, 0, 0],
          [cx + ux * r, b + w.h, cy + uy * r, 1, 0],
          [cx + ux * r, b, cy + uy * r, 1, 1],
          [cx + ux * l, b, cy + uy * l, 0, 1],
        ],
        this.renderer.layerOf(`${w.tex}#${i},0`),
        light,
        outdoor,
      );
    }
  }

  /** A picture made of n × n tiles (2 unless said) standing on the floor and facing the camera (signs on posts, big creatures). */
  private tiledBillboard(x: number, y: number, y0: number, size: number, prefix: string, light: number, flip = false, minLight = 0.35, n = 2): void {
    const outdoor = this.outdoorAt(x, y, y0 / UNIT + 1);
    const yaw = this.view.yaw;
    const rx = -Math.sin(yaw);
    const rz = Math.cos(yaw);
    const half = size / 2;
    const part = size / n;
    const u0 = flip ? 1 : 0;
    const u1 = flip ? 0 : 1;
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n; col++) {
        const l = -half + col * part;
        const r = l + part;
        const top = y0 + size - row * part;
        const bottom = top - part;
        // Mirrored: the left half of the screen shows the right-hand tile, flipped.
        const tile = flip ? n - 1 - col : col;
        this.dynamic.quad(
          [
            [x + rx * l, top, y + rz * l, u0, 0],
            [x + rx * r, top, y + rz * r, u1, 0],
            [x + rx * r, bottom, y + rz * r, u1, 1],
            [x + rx * l, bottom, y + rz * l, u0, 1],
          ],
          this.renderer.layerOf(`${prefix}#${tile},${row}`),
          Math.max(minLight, light),
          outdoor,
        );
      }
  }

  /** A lift: its floor where it is now, and its sides down to where it rests lowest. */
  private drawLift(l: LiftState): void {
    const top = l.pos * UNIT;
    const floor = this.level.floors[l.floor];
    const layer = this.renderer.layerOf(l.floorTexture);
    const side = this.renderer.layerOf(l.wallTexture);
    for (const c of l.cells) {
      const outdoor = this.outdoorAt(c.x + 0.5, c.y + 0.5, l.pos + 1);
      this.dynamic.flat(c.x, c.y, top, layer, l.light, outdoor);
      if (l.pos <= l.low) continue;
      // Sides towards cells that are not part of this lift (seen from those cells).
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = c.x + dx;
        const ny = c.y + dy;
        if (l.cells.some((q) => q.x === nx && q.y === ny)) continue;
        if (nx < 0 || ny < 0 || nx >= floor.width || ny >= floor.height) continue;
        this.dynamic.face(nx, ny, -dx, -dy, l.low * UNIT, top, side, l.light * (dx !== 0 ? 0.84 : 1), outdoor);
      }
    }
  }

  /** A teleporter: a swirling pad on the floor. */
  private teleportPad(t: Teleporter): void {
    const h = t.z * UNIT + 0.014;
    const r = 0.48;
    const glow = 1.3 + Math.sin(this.time * 5 + t.x) * 0.3;
    // It slowly turns.
    const a = this.time * 1.4;
    const ca = Math.cos(a) * r;
    const sa = Math.sin(a) * r;
    this.dynamic.quad(
      [
        [t.x - ca + sa, h, t.y - sa - ca, 0, 0],
        [t.x + ca + sa, h, t.y + sa - ca, 1, 0],
        [t.x + ca - sa, h, t.y + sa + ca, 1, 1],
        [t.x - ca - sa, h, t.y - sa + ca, 0, 1],
      ],
      this.renderer.layerOf(this.lookOf('teleporter') ?? 'floor_teleport'),
      Math.max(t.light, glow),
    );
  }

  // ------------------------------------------------------------ library props

  /** How a library prop sits: its facing, the wall a wall prop hangs on, the ceiling a hanging one hangs from. */
  private propLook(def: Prop, t: Thing, f: number, z: number): PropLook {
    const look: PropLook = { def, yaw: (t.angle * Math.PI) / 180, wall: null, ceil: z + 8 };
    const cx = Math.floor(t.x);
    const cy = Math.floor(t.y);
    if (def.mount === 'wall') {
      // The wall it faces, or else the wall it is placed closest to.
      const facing = angleDir(t.angle);
      const sides = [facing, { dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 0, dy: -1 }];
      const gap = (s: { dx: number; dy: number }) =>
        s === facing ? -1 : Math.abs((s.dx ? (s.dx > 0 ? cx + 1 : cx) - t.x : 0) + (s.dy ? (s.dy > 0 ? cy + 1 : cy) - t.y : 0));
      const wall = sides
        .sort((a, b) => gap(a) - gap(b))
        .find((s) => this.pointAt(cx + 0.5 + s.dx, cy + 0.5 + s.dy, z + Math.min(4, Math.max(1, def.size * 4))) === 'solid');
      if (wall) look.wall = { x: cx, y: cy, dx: wall.dx, dy: wall.dy };
    } else if (def.mount === 'ceiling' || def.mount === 'ceiling_flat') {
      const k = spanAt(this.space, cx, cy, z + 0.01);
      const top = k >= 0 ? this.space.top[k] : Infinity;
      // Under the open sky it hangs one wall high.
      look.ceil = Number.isFinite(top) ? top : z + 8;
      if (!Number.isFinite(top)) look.open = true;
    }
    void f;
    return look;
  }

  /** The picture of a prop seen from where the player is: one of five views (side views mirrored for the other side). */
  private propView(s: Sprite, look: PropLook): { tex: string; flip: boolean } {
    if (look.def.views === 1) return { tex: `prop/${look.def.id}/v0`, flip: false };
    const { view, otherSide } = viewOf(look.yaw, s.x, s.y, this.view.x, this.view.y);
    return { tex: `prop/${look.def.id}/v${view}`, flip: otherSide && view > 0 && view < 4 };
  }

  /** A gently flickering light (0.55 to 1), different for each prop. */
  private flicker(s: Sprite): number {
    if (!s.prop?.def.light?.flicker) return 1;
    const t = this.time * 9 + (s.x * 13.7 + s.y * 7.3);
    const n = Math.sin(t) * 0.5 + Math.sin(t * 2.3 + 1.7) * 0.3 + Math.sin(t * 5.9 + 0.4) * 0.2;
    return 0.78 + n * 0.22;
  }

  /** Where a prop's light shines from (world units: x, y and height). */
  private propLightAt(s: Sprite, look: PropLook): { x: number; y: number; z: number } {
    if (look.wall)
      return { x: look.wall.x + 0.5 + look.wall.dx * 0.35, y: look.wall.y + 0.5 + look.wall.dy * 0.35, z: s.z * UNIT + this.wallPropBase(s) + s.size * 0.6 };
    if (look.def.mount === 'ceiling') return { x: s.x, y: s.y, z: look.ceil * UNIT - s.size * 0.7 };
    if (look.def.mount === 'floor') return { x: s.x, y: s.y, z: s.z * UNIT + 0.15 };
    if (look.def.mount === 'ceiling_flat') return { x: s.x, y: s.y, z: look.ceil * UNIT - 0.15 };
    return { x: s.x, y: s.y, z: s.z * UNIT + s.size * 0.8 };
  }

  /** How high above the floor a wall prop's bottom edge is: centred at a person's chest, never below the floor. */
  private wallPropBase(s: Sprite): number {
    return Math.max(0.02, 0.55 - s.size / 2);
  }

  /** A library prop: standing (facing the player, from one of its views), flat on a wall or the floor, or hanging from the ceiling. */
  private drawProp(s: Sprite, look: PropLook): void {
    const def = look.def;
    const lit = def.light ? Math.max(1.15, s.light) * (0.75 + 0.25 * this.flicker(s)) : s.light;
    const { tex, flip } = this.propView(s, look);
    // A big prop on a very full map on a small graphics card is one smaller picture, not tiles (renderer packLayers).
    const n = def.tiles > 1 && this.renderer.hasLayer(tex) ? 1 : def.tiles;
    if (def.mount === 'wall' && look.wall) {
      const w = look.wall;
      const cx = w.x + 0.5 + w.dx * (0.5 - 0.016);
      const cy = w.y + 0.5 + w.dy * (0.5 - 0.016);
      const b = s.z * UNIT + this.wallPropBase(s);
      this.flatQuad(cx, cy, b, -w.dy, w.dx, s.size, tex, n, Math.max(lit, 0.3), this.outdoorAt(w.x + 0.5, w.y + 0.5, s.z + 1), false);
      return;
    }
    if (def.mount === 'floor') {
      this.floorQuad(s.x, s.y, s.z * UNIT + 0.01 + (s.id ? (s.id.charCodeAt(s.id.length - 1) % 7) * 0.0004 : 0), look.yaw, s.size, tex, n, lit);
      return;
    }
    if (def.mount === 'ceiling_flat') {
      // Flat on the ceiling, face down; nothing to stick to under the open sky.
      if (!look.open)
        this.floorQuad(s.x, s.y, look.ceil * UNIT - 0.01 - (s.id ? (s.id.charCodeAt(s.id.length - 1) % 7) * 0.0004 : 0), look.yaw, s.size, tex, n, lit, true);
      return;
    }
    const y0 = def.mount === 'ceiling' ? look.ceil * UNIT - s.size : s.z * UNIT;
    if (n > 1) this.tiledBillboard(s.x, s.y, y0, s.size, tex, lit, flip, 0, n);
    else this.billboard(s.x, s.y, y0, s.size, tex, lit, flip);
  }

  /** An upright picture flat against a wall, `size` wide and tall, its bottom at height b; (ux, uy) is the viewer's right. */
  private flatQuad(
    cx: number,
    cy: number,
    b: number,
    ux: number,
    uy: number,
    size: number,
    tex: string,
    n: number,
    light: number,
    outdoor: number,
    flip: boolean,
  ): void {
    const half = size / 2;
    const part = size / n;
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n; col++) {
        const l = -half + col * part;
        const r = l + part;
        const top = b + size - row * part;
        const bottom = top - part;
        const tile = flip ? n - 1 - col : col;
        this.dynamic.quad(
          [
            [cx + ux * l, top, cy + uy * l, flip ? 1 : 0, 0],
            [cx + ux * r, top, cy + uy * r, flip ? 0 : 1, 0],
            [cx + ux * r, bottom, cy + uy * r, flip ? 0 : 1, 1],
            [cx + ux * l, bottom, cy + uy * l, flip ? 1 : 0, 1],
          ],
          this.renderer.layerOf(n > 1 ? `${tex}#${tile},${row}` : tex),
          light,
          outdoor,
        );
      }
  }

  /**
   * A picture lying flat on the floor at height h, turned to `yaw` (the top of the picture points the way it faces).
   * `below`: flat on a ceiling instead, mirrored so it reads the right way round from underneath.
   */
  private floorQuad(x: number, y: number, h: number, yaw: number, size: number, tex: string, n: number, light: number, below = false): void {
    const fx = Math.cos(yaw);
    const fy = Math.sin(yaw);
    // Picture up is the facing; picture right is the facing turned a quarter clockwise (seen from above).
    const rx = below ? fy : -fy;
    const ry = below ? -fx : fx;
    const half = size / 2;
    const part = size / n;
    const outdoor = this.outdoorAt(x, y, h / UNIT + (below ? -1 : 1));
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n; col++) {
        const l = -half + col * part;
        const r = l + part;
        const far = half - row * part;
        const near = far - part;
        const at = (side: number, depth: number): [number, number, number] => [x + rx * side + fx * depth, h, y + ry * side + fy * depth];
        const [ax, ay, az] = at(l, far);
        const [bx, by, bz] = at(r, far);
        const [cx2, cy2, cz2] = at(r, near);
        const [dx2, dy2, dz2] = at(l, near);
        this.dynamic.quad(
          [
            [ax, ay, az, 0, 0],
            [bx, by, bz, 1, 0],
            [cx2, cy2, cz2, 1, 1],
            [dx2, dy2, dz2, 0, 1],
          ],
          this.renderer.layerOf(n > 1 ? `${tex}#${col},${row}` : tex),
          light,
          outdoor,
        );
      }
  }

  /** The level exit: a glowing pad on the floor. */
  private exitPad(x: ExitPad): void {
    const h = x.z * UNIT + 0.012;
    const r = 0.45;
    const glow = 1.4 + Math.sin(this.time * 4) * 0.25;
    this.dynamic.quad(
      [
        [x.x - r, h, x.y - r, 0, 0],
        [x.x + r, h, x.y - r, 1, 0],
        [x.x + r, h, x.y + r, 1, 1],
        [x.x - r, h, x.y + r, 0, 1],
      ],
      this.renderer.layerOf('floor_exit'),
      Math.max(x.light, glow),
    );
  }

  /** The weapon picture for this frame, moved by walking, switching and reloading; mirrored for a left-handed player. */
  private weaponOverlay(): OverlayItem[] | null {
    const items = this.weaponPicture();
    if (!items || !this.settings.hands?.left) return items;
    return items.map((it) => ({ ...it, x: VIEW_BASE.w - it.x - it.w, flip: true }));
  }

  /** How big the weapon and hands are on screen (Game settings, Hands). */
  private handScale(): number {
    return (this.settings.hands?.size ?? 100) / 100;
  }

  private weaponPicture(): OverlayItem[] | null {
    this.viewFrame = null;
    if (this.dead) return null;
    // Through a scope the weapon is out of sight.
    const scoped = this.weaponAim();
    if (this.aimEase() > 0.75 && scoped && isScope(scoped.style)) {
      this.viewFrame = 'scope';
      return null;
    }
    const own = this.lookOf(`hand_${this.weapon}`);
    if (own) return this.ownWeaponOverlay(own);
    const frames = WEAPON_FRAMES[this.weapon];
    if (!frames) return null;
    let name = 'idle';
    const def = this.defs[this.weapon];
    // Weapons with their own reload pictures (reload1, reload2, …) play them over the reload time instead of dipping out of sight.
    // An empty reload plays its own pictures (reloadempty1, …) when the weapon has them.
    let emptyCount = 0;
    if (this.reloadEmpty) while (frames[`reloadempty${emptyCount + 1}`]) emptyCount++;
    const reloadName = emptyCount > 0 ? 'reloadempty' : 'reload';
    let reloadCount = emptyCount;
    if (!emptyCount) while (frames[`reload${reloadCount + 1}`]) reloadCount++;
    const reloadFrames = reloadCount > 0;
    const reloadTime = this.reloadTotal > 0 ? this.reloadTotal : def.reload;
    const reloadT = this.reloadLeft > 0 && reloadTime > 0 ? 1 - this.reloadLeft / reloadTime : -1;
    if (this.anim) name = this.anim.frames[this.anim.i][0];
    else if (this.drawing) name = this.drawn < 0.55 ? 'draw1' : 'draw2';
    else if (reloadT >= 0 && reloadFrames) name = `${reloadName}${Math.min(reloadCount, Math.floor(reloadT * reloadCount) + 1)}`;
    else if (def.spinUp && this.spin > 0 && this.spin < 1) name = Math.floor(this.time * 24) % 2 ? 'fire2' : 'idle';
    // Aiming: the weapon's aim picture, or the weapon moved towards the middle.
    const aimE = this.aimEase();
    const aimPic = aimE >= 0.5 && !!frames.aim && !this.drawing;
    if (aimPic) name = this.anim && frames.aimfire ? 'aimfire' : 'aim';
    if (!frames[name]) name = 'idle';
    const f = frames[name];
    const b = this.bob;
    const hands = this.settings.hands;
    // How the weapon moves in the hands (its feel's handling: 100 % is the game's usual movement; heavier swings further).
    const m = this.handling(def);
    // How much the hands sway (Game settings → Hands), less when aiming.
    const steady = (1 - aimE * m.adsKeep) * ((hands?.sway ?? 100) / 100);
    let dx = Math.sin(b.phase) * 9 * b.amount * steady * m.walk + (hands?.x ?? 0) * (1 - aimE);
    let dy = Math.abs(Math.cos(b.phase)) * 7 * b.amount * steady * m.walk + this.lowered * 300 + (hands?.y ?? 0) * (1 - aimE);
    let rot = 0;
    let grow = 1;
    // Standing still, the hands breathe a little; running, they carry the weapon lower and to the side.
    const rest = Math.max(0, 1 - b.amount * 3) * steady * m.idle;
    dx += Math.sin(this.time * 1.25) * 1.8 * rest;
    dy += (1 + Math.sin(this.time * 2.5)) * 1.6 * rest;
    if (this.controls.run && !this.anim && reloadT < 0 && !this.drawing) {
      dx -= 14 * b.amount * m.run;
      dy += 20 * b.amount * m.run;
    }
    if (!aimPic && aimE > 0) dx += (VIEW_BASE.w / 2 - (f.x + f.w / 2)) * aimE * (this.settings.aim.centre / 100);
    if (reloadT >= 0) {
      const dip = reloadFrames || def.archery?.draw ? 36 : 190;
      const r = this.reloadMove(def, reloadT, dip);
      dx += r.dx;
      dy += r.dy;
      rot += r.rot;
      grow *= r.grow;
    }
    // A bow comes back as it is drawn; fully drawn it trembles a little (more once held past its hold time).
    if (this.drawing) {
      const bw = def.feel?.bow;
      if (bw?.pull) {
        dy += bw.pull * this.drawn * 0.5 * m.motion;
        grow *= 1 + bw.pull * this.drawn * 0.003 * m.motion;
      }
      if (this.drawn >= 1) {
        const tr = this.tremble(def) * m.motion;
        dx += Math.sin(this.time * 23) * 1.5 * tr;
        dy += Math.sin(this.time * 17) * 1.2 * tr;
      }
    }
    dy += Math.max(-10, Math.min(16, this.player.vz * 0.35)) * m.jump;
    // The kick of the last shots, the action being worked, the lag behind a turn (weapon feel).
    const kick = this.kickOffset(def, aimPic);
    dx += kick.dx;
    dy += kick.dy;
    rot += kick.rot;
    if (!aimPic) grow *= kick.grow;
    this.viewFrame = `${this.weapon}/${name}`;
    const bw = VIEW_BASE.w;
    const bh = VIEW_BASE.h;
    // An aim picture is drawn at full size with its sights on the crosshair.
    if (aimPic && f.aim) {
      dx += bw / 2 - f.aim[0];
      dy += bh / 2 - f.aim[1];
      return [this.turned({ id: this.viewFrame, x: f.x + dx, y: f.y + dy, w: f.w, h: f.h }, rot * 0.3)];
    }
    // Shrink towards the bottom centre of the screen, where the arms come in.
    const k = (def.viewScale ?? 1) * this.handScale() * grow;
    return [this.turned({ id: this.viewFrame, x: bw / 2 + (f.x - bw / 2) * k + dx, y: bh - (bh - f.y) * k + dy, w: f.w * k, h: f.h * k }, rot)];
  }

  /** The weapon's handling (its feel) as multipliers of the game's usual weapon movement, less for a calm screen. */
  private handling(def: WeaponDef): { walk: number; idle: number; run: number; jump: number; adsKeep: number; motion: number } {
    const h = def.feel?.handling;
    const motion = this.motionScale();
    if (!h) return { walk: motion, idle: motion, run: motion, jump: motion, adsKeep: 0.8, motion };
    const heavy = Math.sqrt(h.weight / 100);
    return {
      walk: (h.walk / 100) * heavy * motion,
      idle: (h.idle / 100) * heavy * motion,
      run: (h.run / 100) * motion,
      jump: (h.jump / 100) * heavy * motion,
      adsKeep: 1 - h.ads / 100,
      motion,
    };
  }

  /** How much a fully drawn bow trembles: its tension, growing once held past its hold time. */
  private tremble(def: WeaponDef): number {
    const bw = def.feel?.bow;
    if (!bw) return 1;
    const grow = bw.hold > 0 ? 1 + Math.min(2, Math.max(0, this.drawnFor - bw.hold) * 0.8) : 1;
    return (bw.tension / 100) * grow;
  }

  /** How a reload moves the weapon (its feel's reload movement): dipped out of view, tilted to load, cranked, pulled back. `t`: 0 … 1 through it. */
  private reloadMove(def: WeaponDef, t: number, dip: number): { dx: number; dy: number; rot: number; grow: number } {
    const arc = Math.sin(t * Math.PI);
    switch (def.feel?.action.reload ?? 'dip') {
      case 'tilt':
        return { dx: arc * (dip / 10), dy: arc * dip * 0.55, rot: arc * 0.32, grow: 1 };
      case 'crank': {
        const turn = Math.sin(t * Math.PI * 8);
        return { dx: arc * turn * 7, dy: arc * dip * 0.35, rot: arc * turn * 0.06, grow: 1 };
      }
      case 'pull':
        return { dx: arc * (dip / 12), dy: arc * dip * 0.45, rot: -arc * 0.1, grow: 1 + arc * 0.06 };
      default:
        return { dx: arc * (dip / 6), dy: arc * dip, rot: 0, grow: 1 };
    }
  }

  /**
   * The weapon picture's kick now (weapon feel): the last shots' jump, push back and tilt, its vibration (a spinning
   * minigun's grows with the spin), the action being worked, and the lag behind a turn. It never rises far: the
   * weapon must not cover the crosshair (an aim picture hardly rises at all).
   */
  private kickOffset(def: WeaponDef, aimPic: boolean): { dx: number; dy: number; rot: number; grow: number } {
    const f = def.feel;
    if (!f) return { dx: 0, dy: 0, rot: 0, grow: 1 };
    const fp = feelPicture(this.kick, this.time);
    let dx = fp.dx + this.turnLag;
    let dy = Math.max(aimPic ? -3 : -12, fp.dy);
    let rot = fp.rot;
    const motion = this.motionScale();
    if (def.spinUp && this.spin > 0 && f.recoil.shake > 0) {
      const j = f.recoil.shake * 0.45 * this.spin * motion;
      dx += Math.sin(this.time * 67) * j;
      dy += Math.sin(this.time * 53 + 1) * j;
    }
    const cy = this.cycling;
    if (cy && cy.len > 0) {
      const u = (this.time - cy.at) / cy.len;
      if (u >= 0 && u < 1) {
        const bump = Math.sin(u * Math.PI) * motion;
        if (cy.kind === 'pump') {
          dy += 7 * bump;
          dx -= 4 * bump;
        } else if (cy.kind === 'bolt') {
          dx += 6 * bump;
          rot += 0.07 * bump;
        } else if (cy.kind === 'lever') {
          dy += 6 * bump;
          rot -= 0.06 * bump;
        } else if (cy.kind === 'cylinder') rot += 0.03 * bump;
      }
    }
    return { dx, dy, rot, grow: fp.scale };
  }

  /** A weapon picture turned by `rot` (radians, clockwise) about the bottom middle of the picture, where the hands hold it. */
  private turned(it: OverlayItem, rot: number): OverlayItem {
    if (Math.abs(rot) < 1e-4) return it;
    return { ...it, rot, pivot: [it.x + it.w / 2, it.y + it.h] };
  }

  /** The creator's own picture for the weapon in hand: idle, or its fire animation while firing. */
  private ownWeaponOverlay(assetId: string): OverlayItem[] {
    const sheet = this.sheets[assetId];
    let tex: string = assetId;
    const def = this.defs[this.weapon];
    const reloadTime = this.reloadTotal > 0 ? this.reloadTotal : def.reload;
    // An empty reload plays the sheet's 'reloadempty' animation when it has one, else its 'reload'.
    const reloadAnim =
      sheet && this.reloadLeft > 0 && reloadTime > 0
        ? ((this.reloadEmpty ? sheet.animations.find((a) => a.name === 'reloadempty' && a.frames.length) : undefined) ??
          sheet.animations.find((a) => a.name === 'reload' && a.frames.length))
        : undefined;
    if (sheet && reloadAnim) {
      // A reload animation is spread over the weapon's reload time.
      const progress = 1 - this.reloadLeft / reloadTime;
      const id = frameId(assetId, reloadAnim.frames[Math.min(reloadAnim.frames.length - 1, Math.floor(progress * reloadAnim.frames.length))]);
      if (this.ownImages.has(id)) tex = id;
    } else if (sheet) {
      const fire = this.anim ? sheet.animations.find((a) => a.name === 'fire' && a.frames.length) : null;
      if (fire && this.anim) {
        // Spread the fire animation over the weapon's own firing time.
        const progress = (this.anim.i + Math.min(1, this.anim.t / Math.max(1e-3, this.anim.frames[this.anim.i][1]))) / this.anim.frames.length;
        const id = frameId(assetId, fire.frames[Math.min(fire.frames.length - 1, Math.floor(progress * fire.frames.length))]);
        if (this.ownImages.has(id)) tex = id;
      } else tex = this.ownFrame(assetId, IDLE, this.time) ?? assetId;
    }
    const [w, h] = this.ownImages.get(tex) ?? [64, 64];
    const b = this.bob;
    const m = this.handling(def);
    let dx = Math.sin(b.phase) * 9 * b.amount * m.walk;
    let dy = Math.abs(Math.cos(b.phase)) * 7 * b.amount * m.walk + this.lowered * 300;
    let rot = 0;
    if (this.reloadLeft > 0 && reloadTime > 0 && !reloadAnim) {
      const t = 1 - this.reloadLeft / reloadTime;
      const r = this.reloadMove(def, t, 190);
      dy += r.dy;
      dx += (r.dx * 30) / (190 / 6);
      rot += r.rot;
    }
    // A kick while firing when there is no fire animation (the weapon's own kick, when its feel has one).
    const kick = this.kickOffset(def, false);
    const own = !!def.feel && def.feel.recoil.kick + def.feel.recoil.back > 0;
    if (this.anim && !own && !sheet?.animations.some((a) => a.name === 'fire')) dy += this.anim.i === 0 ? 10 : 0;
    dx += kick.dx;
    dy += kick.dy;
    rot += kick.rot;
    dy += Math.max(-10, Math.min(16, this.player.vz * 0.35)) * m.jump;
    const bw = VIEW_BASE.w;
    const bh = VIEW_BASE.h;
    // As big as fits in the lower middle of the screen, keeping its shape.
    const k = Math.min((bw * 0.4) / w, (bh * 0.5) / h) * (def.viewScale ?? 1) * this.handScale() * kick.grow;
    this.viewFrame = `own/${tex}`;
    return [this.turned({ id: this.viewFrame, x: bw / 2 - (w * k) / 2 + dx, y: bh - h * k + dy, w: w * k, h: h * k }, rot)];
  }

  /** How bright the weapon looks: the light where the player stands, plus muzzle flash. */
  private viewLight(): number {
    const p = this.player;
    const floor = this.level.floors[bandAt(this.level, p.z + 1)];
    const cell = floor.cells[Math.floor(p.y) * floor.width + Math.floor(p.x)];
    let cellLight = cell ? cell.light / 100 : 1;
    if (this.outdoorAt(p.x, p.y, p.z + 1)) {
      // Outdoors the sky's light counts too: bright in the sun, dark at night.
      const l = skyLook(this.level.environment.sky, this.rain || this.weather.overcast()).light;
      cellLight *= l[0] * 0.3 + l[1] * 0.55 + l[2] * 0.15;
    }
    const ambient = (this.environment().ambientLight / 100) * 0.75;
    return Math.min(1.7, Math.max(ambient, cellLight) * this.dim() + this.flash * 0.6);
  }

  /** A door panel face on the cell edge towards (sx, sy), facing out of the door cell. */
  private doorFace(d: DoorState, sx: number, sy: number, b: number, t: number, layer: number, light: number): void {
    const x = d.x;
    const y = d.y;
    let ax: number, az: number, bx: number, bz: number;
    if (sx === 1) [ax, az, bx, bz] = [x + 1, y + 1, x + 1, y];
    else if (sx === -1) [ax, az, bx, bz] = [x, y, x, y + 1];
    else if (sy === 1) [ax, az, bx, bz] = [x, y + 1, x + 1, y + 1];
    else [ax, az, bx, bz] = [x + 1, y, x, y];
    // The picture rides up with the door: its bottom edge stays on the door's bottom.
    const vb = 1;
    const vt = 1 - (t - b);
    this.dynamic.quad(
      [
        [ax, t, az, 0, vt],
        [bx, t, bz, 1, vt],
        [bx, b, bz, 1, vb],
        [ax, b, az, 0, vb],
      ],
      layer,
      light * (sx !== 0 ? 0.84 : 1),
    );
  }

  // ------------------------------------------------------------ multiplayer

  /** A fighter by slot. */
  fighter(slot: number): Fighter | null {
    return this.fighters.find((f) => f.slot === slot) ?? null;
  }

  private get isGuest(): boolean {
    return this.guest && this.net !== null;
  }

  /** Runs the shared world: enemies, doors, lifts, items (offline, or hosting an online game). */
  private get runsWorld(): boolean {
    return !this.guest;
  }

  /** Seconds this player waits after dying (Infinity: until the horde wave ends). */
  respawnWait(): number {
    return this.match ? this.match.respawnDelay(this.me) : Infinity;
  }

  /** Seconds this player has been dead. */
  get deadTime(): number {
    return this.deadFor;
  }

  /** Guests: enemies glide to where the host last saw them. */
  private glideEnemies(dt: number): void {
    const k = Math.min(1, dt * 12);
    for (const [e, g] of this.enemyGoals) {
      e.x += (g.x - e.x) * k;
      e.y += (g.y - e.y) * k;
      e.z += (g.z - e.z) * k;
      e.yaw += Math.atan2(Math.sin(g.yaw - e.yaw), Math.cos(g.yaw - e.yaw)) * k;
      e.modeTime += dt;
      e.body.x = e.x;
      e.body.y = e.y;
      e.body.z = e.z;
    }
  }

  /** Deathmatch or team deathmatch. */
  private get versus(): boolean {
    return this.mode === 'deathmatch' || this.mode === 'team';
  }

  /** Are the map's enemies in this mode? */
  private enemiesInMode(): boolean {
    const m = this.match?.settings;
    if (this.mode === 'deathmatch') return !!m?.deathmatch.enemies;
    if (this.mode === 'team') return !!m?.team.enemies;
    return this.mode !== 'horde';
  }

  /** Who an enemy goes after: the nearest player it can see (or the nearest one at all). */
  private enemyTarget(e: Enemy): Fighter {
    if (this.fighters.length <= 1) return this.me;
    const cur = e.foe as Fighter | null | undefined;
    if (cur && !cur.dead && !cur.left && this.time < (e.foeCheck ?? 0)) return cur;
    e.foeCheck = this.time + 0.6 + this.rand() * 0.5;
    let best: Fighter | null = null;
    let bestD = Infinity;
    let bestSeen = false;
    for (const f of this.fighters) {
      if (f.dead || f.left) continue;
      const d = Math.hypot(f.p.x - e.x, f.p.y - e.y);
      const seen = d < e.stats.sight && this.brain.sees(e, f.p);
      if ((seen && !bestSeen) || (seen === bestSeen && d < bestD)) {
        best = f;
        bestD = d;
        bestSeen = seen;
      }
    }
    e.foe = best ?? cur ?? this.me;
    return e.foe as Fighter;
  }

  /**
   * Hurt a player or bot. `by`: the player or bot responsible (null: an enemy
   * or the map). `how`: the weapon, or what happened ("was killed by a zombie").
   */
  hurtFighter(f: Fighter, amount: number, by: Fighter | null, how: string, kick = 0): void {
    if (!(amount > 0) || f.dead || f.left) return;
    if (by && this.match && by !== f && !this.match.canHurt(by, f)) return;
    if (f === this.me) {
      // SPWN (SPW-17): just back in Persistent World Respawn: enemies cannot hurt the player yet.
      if (!by && this.comebackOn()) return;
      this.hurtBy = by ? by.slot : -1;
      this.hurtHow = how;
      this.damage(amount);
      if (kick && !this.dead) {
        this.player.vz = Math.max(this.player.vz, kick);
        this.player.onGround = false;
      }
      return;
    }
    f.painAge = 0;
    if (f.kind === 'bot') {
      if (f.safeUntil && this.time < f.safeUntil) return;
      const soaked = Math.min(f.armor, Math.round(amount / 3));
      f.armor -= soaked;
      f.health -= amount - soaked;
      f.lastHurtBy = by ? by.slot : -1;
      if (f.health <= 0) this.fighterDown(f, by, how);
      return;
    }
    // Someone at another computer: their game takes the damage (the host remembers who hurt them, for their "I died").
    if (!this.net) return;
    if (this.net.role === 'host') {
      f.lastHurtBy = by ? by.slot : -1;
      this.trustOf(f).hurtAt = this.time;
      this.net.event({ k: 'hurt', a: amount, by: by ? by.slot : -1, how, ...(kick ? { kick } : {}) }, f.slot);
    } else if (by === this.me) this.net.event({ k: 'hit', what: 'fighter', id: String(f.slot), a: amount, how, w: this.firedWith, s: this.shots });
  }

  /** A bot is down: score it. */
  private fighterDown(f: Fighter, by: Fighter | null, how: string): void {
    f.dead = true;
    f.health = 0;
    f.deadTime = 0;
    f.body.solid = false;
    this.playAt('death', f.p.x, f.p.y, true, f.p.eyeZ - 1);
    this.match?.died(f, by, by === f ? 'blew themselves up' : how);
  }

  /** This player died in a multiplayer game: tell the match (or the host). */
  private reportOwnDeath(): void {
    this.deadFor = 0;
    const by = this.hurtBy >= 0 ? this.fighter(this.hurtBy) : null;
    const how = by === this.me ? 'blew themselves up' : this.hurtHow;
    if (this.isGuest) this.net!.event({ k: 'died', by: this.hurtBy, how });
    else this.match?.died(this.me, by, how);
  }

  /** The starts players use in this mode, from the map's markers (or made up when it has none). */
  private collectStarts(markers: { t: Thing; f: number }[], enemySpots: { x: number; y: number; z: number }[]): void {
    this.starts = [];
    this.hordeSpots = [];
    const at = (t: Thing, f: number, team = -1) => ({ x: t.x, y: t.y, z: standHeight(this.space, f, t.x, t.y), floor: f, angle: t.angle, team });
    const found = findPlayerStart(this.level);
    const main = found ? at(found.thing, this.level.floors.indexOf(found.floor)) : null;
    const of = (type: ThingType, team = -1) => markers.filter((m) => m.t.type === type).map((m) => at(m.t, m.f, team));
    if (this.mode === 'coop' || this.mode === 'horde') this.starts = [...(main ? [main] : []), ...of('start_coop')];
    else if (this.mode === 'deathmatch') this.starts = of('start_dm');
    else if (this.mode === 'team') {
      this.starts = [...of('start_red', 0), ...of('start_blue', 1)];
      if (!this.starts.length) this.starts = of('start_dm');
    }
    if (this.versus && !this.starts.length) this.starts = [...of('start_coop'), ...of('start_red'), ...of('start_blue'), ...(main ? [main] : [])];
    // Not enough starts for everyone: add open floor spread around the map (or around the start, in co-op).
    const need = Math.max(this.versus ? 6 : 1, this.fighters.length);
    if (this.starts.length < need && main) this.starts.push(...this.openSpots(need - this.starts.length, this.versus ? null : main, main.floor));
    // MPH: deathmatch and team: open floor spread round the map, used only when every start is in a foe's sight.
    this.spareStarts = [];
    this.spawnLog = [];
    if (this.versus) this.spareStarts = this.openSpots(10, null, main?.floor ?? this.starts[0]?.floor ?? 0);
    // MPH: an entry may open from a later wave (props.wave) and belong to a side of the map (props.side).
    this.hordeSpots = markers
      .filter((m) => m.t.type === 'horde_spawn')
      .map((m) => {
        const a = at(m.t, m.f);
        const from = Math.max(1, Math.round(Number(m.t.props?.wave) || 1));
        const side = typeof m.t.props?.side === 'string' && m.t.props.side ? m.t.props.side : undefined;
        return { x: a.x, y: a.y, z: a.z, from, ...(side ? { side } : {}), ...(m.t.props?.boss === true ? { boss: true } : {}) };
      });
    if (!this.hordeSpots.length) this.hordeSpots = enemySpots;
    // MPH: team objectives: the hill, the control points or the flags from their markers (or fair spots when missing).
    if (this.match?.isHost && this.mode === 'team' && this.match.goal !== 'kills') {
      const spot = (t: { t: Thing; f: number }): ObjSpot => {
        const a = at(t.t, t.f);
        return { x: a.x, y: a.y, z: a.z };
      };
      const pick = (type: ThingType) => markers.filter((m) => m.t.type === type).map(spot);
      const goal = this.match.goal;
      // Worked out only when a marker is missing.
      let made: { hill: ObjSpot | null; points: ObjSpot[]; flags: [ObjSpot | null, ObjSpot | null] } | null = null;
      const fair = () => (made ??= this.fairObjectiveSpots(main?.floor ?? this.starts[0]?.floor ?? 0));
      const hill = goal === 'hill' ? (pick('mp_hill')[0] ?? fair().hill) : null;
      const placed = pick('mp_point');
      const points = goal === 'points' ? (placed.length >= 2 ? placed : fair().points) : [];
      const red = goal === 'flag' ? (pick('flag_red')[0] ?? fair().flags[0]) : null;
      const blue = goal === 'flag' ? (pick('flag_blue')[0] ?? fair().flags[1]) : null;
      const st = makeObjectives(goal, { hill, points, flags: red && blue ? [red, blue] : null });
      // Nowhere to put them (a map with almost no open floor): plain team deathmatch, and everyone is told.
      if (st.zones.length || st.flags.length) this.match.setObjectives(st);
      else this.noObjectives = true;
    }
    if (!this.hordeSpots.length && main) this.hordeSpots = this.openSpots(8, null, main.floor).map(({ x, y, z }) => ({ x, y, z }));
  }

  /** Open floor to stand on: near `around` (closest first), or spread as far apart as possible. */
  private openSpots(n: number, around: { x: number; y: number } | null, floorIndex: number) {
    const floor = this.level.floors[floorIndex];
    let cells: { x: number; y: number; z: number }[] = [];
    for (let y = 0; y < floor.height; y++)
      for (let x = 0; x < floor.width; x++) {
        const c = floor.cells[y * floor.width + x];
        if (c.kind !== 'floor' || floorHazard(c) || c.window || c.door) continue;
        const z = standHeight(this.space, floorIndex, x + 0.5, y + 0.5);
        if (!Number.isFinite(z)) continue;
        cells.push({ x: x + 0.5, y: y + 0.5, z });
      }
    const used = this.starts.map((s) => ({ x: s.x, y: s.y }));
    // Only where players can walk from the map's starts (not behind a locked door or one only a lever opens), unless
    // there is too little room there (the map check warns of it).
    const reach = this.walkableFromStarts();
    const walkable = cells.filter((c) => reach[spanAt(this.space, Math.floor(c.x), Math.floor(c.y), c.z + 0.01)] === 1);
    if (walkable.filter((c) => used.every((u) => Math.hypot(u.x - c.x, u.y - c.y) >= 0.9)).length >= n) cells = walkable;
    const out: { x: number; y: number; z: number; floor: number; angle: number; team: number }[] = [];
    for (let i = 0; i < n && cells.length; i++) {
      let best = cells[0];
      let bestScore = around ? Infinity : -Infinity;
      for (const c of cells) {
        const near = used.reduce((m, u) => Math.min(m, Math.hypot(u.x - c.x, u.y - c.y)), Infinity);
        if (around) {
          // Close to the start, but not on top of anyone.
          if (near < 0.9) continue;
          const d = Math.hypot(c.x - around.x, c.y - around.y);
          if (d < bestScore) {
            bestScore = d;
            best = c;
          }
        } else if (near > bestScore) {
          bestScore = near;
          best = c;
        }
      }
      used.push(best);
      out.push({ ...best, floor: floorIndex, angle: around ? 0 : Math.round(this.rand() * 3) * 90, team: -1 });
    }
    return out;
  }

  /** Spans players can walk to from the map's starts, opening doors by hand: not past a locked door or one a switch works. */
  private walkableFromStarts(): Uint8Array {
    const shut = new Uint8Array(this.space.spanCount);
    for (const d of this.doors)
      if (d.key || d.remote) {
        const k = spanAt(this.space, d.x, d.y, d.bottom + 0.01);
        if (k >= 0) shut[k] = 1;
      }
    const found = findPlayerStart(this.level);
    const from = this.starts.map((s) => spanAt(this.space, Math.floor(s.x), Math.floor(s.y), s.z + 0.01));
    if (found) {
      const f = this.level.floors.indexOf(found.floor);
      from.push(spanAt(this.space, Math.floor(found.thing.x), Math.floor(found.thing.y), standHeight(this.space, f, found.thing.x, found.thing.y) + 0.01));
    }
    return reachableSpans(this.space, from, shut);
  }

  /** Where a fighter comes in: its team's starts, away from its foes. */
  private pickStart(f: Fighter): { x: number; y: number; z: number; floor: number; angle: number } {
    // Co-op: back at the furthest checkpoint the team reached (beside it when someone stands on it).
    const cp = this.mode === 'coop' ? (this.checkpointSpot(f) ?? (this.checkpoint ? this.spotNearMate(f) : null)) : null;
    if (cp) return cp;
    // Team deathmatch: the team's own starts (red or blue); only a team with none uses the shared ones (MODES, owner's request).
    let list = this.mode === 'team' ? this.starts.filter((s) => s.team === f.team) : this.starts;
    if (!list.length) list = this.starts.filter((s) => s.team === -1);
    if (!list.length) list = this.starts;
    // Who stands where: not those still to be placed at the start of a map (SPLIT: where a guest's own player stood
    // before the match made its game place everyone differently from the host's, and a guest started inside another).
    const standing = (o: Fighter) => o !== f && !o.dead && !o.left && !this.unplaced.has(o);
    // More players than the team has starts, all taken: the shared spots too, so nobody starts inside a team mate.
    const taken = (s: { x: number; y: number }) => this.fighters.some((o) => standing(o) && Math.hypot(o.p.x - s.x, o.p.y - s.y) < 0.6);
    if (this.mode === 'team' && list.every(taken)) list = [...list, ...this.starts.filter((s) => s.team === -1)];
    if (!list.length) {
      const found = findPlayerStart(this.level)!;
      const fl = this.level.floors.indexOf(found.floor);
      return { x: found.thing.x, y: found.thing.y, z: standHeight(this.space, fl, found.thing.x, found.thing.y), floor: fl, angle: found.thing.angle };
    }
    if (this.mode === 'coop' || this.mode === 'horde') {
      // Each player their own start, in slot order; anyone else beside them.
      const order = this.fighters.indexOf(f);
      const s = list[Math.max(0, order) % list.length];
      if (!taken(s)) return s;
      // COOP-1: co-op, every start taken (a map with one player start): beside it, not inside the player standing there.
      // (Not horde: its players joining later have their own place, lateSpawn, and its online count of players with it.)
      if (this.mode === 'coop' && list.every(taken)) {
        const beside = this.besideStart(s, standing);
        if (beside) return beside;
      }
    }
    // MPH: deathmatch and team: a fair start (out of foes' sight, away from fights, not the same one again). Not at the
    // start of an online match: the host and every guest place everyone themselves and must agree (the old rule does).
    if (this.versus && !(this.online() && this.unplaced.has(f))) {
      const fair = this.fairStart(f, list);
      if (fair) return fair;
    }
    // Furthest from everyone else alive (a little randomness so it is not always the same one).
    let best = list[0];
    let bestScore = -Infinity;
    for (const s of list) {
      let near = Infinity;
      for (const o of this.fighters) if (standing(o)) near = Math.min(near, Math.hypot(o.p.x - s.x, o.p.y - s.y));
      const score = Math.min(near, 40) + this.rand() * 3;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }

  /**
   * MPH: where the hill, the control points and the flags go on a map without their markers: the hill on open floor as
   * far from each team's starts as from the other's (and not far from both), two more points half-way to each base,
   * each flag at its team's starts.
   */
  private fairObjectiveSpots(floor: number): { hill: ObjSpot | null; points: ObjSpot[]; flags: [ObjSpot | null, ObjSpot | null] } {
    // Open floor players can walk to (no random numbers: guests must not fall out of step with the host).
    const lv = this.level.floors[floor];
    const reach = this.walkableFromStarts();
    const spots: ObjSpot[] = [];
    for (let y = 1; y < lv.height - 1; y++)
      for (let x = 1; x < lv.width - 1; x++) {
        const c = lv.cells[y * lv.width + x];
        if (c.kind !== 'floor' || floorHazard(c) || c.window || c.door) continue;
        const z = standHeight(this.space, floor, x + 0.5, y + 0.5);
        if (!Number.isFinite(z) || reach[spanAt(this.space, x, y, z + 0.01)] !== 1) continue;
        if (this.starts.some((s) => Math.hypot(s.x - x - 0.5, s.y - y - 0.5) < 1.5)) continue;
        spots.push({ x: x + 0.5, y: y + 0.5, z });
      }
    const mid = (team: number) => {
      const l = this.starts.filter((s) => s.team === team);
      return l.length ? { x: l.reduce((a, s) => a + s.x, 0) / l.length, y: l.reduce((a, s) => a + s.y, 0) / l.length } : null;
    };
    const red = mid(0) ?? { x: this.level.width * 0.25, y: this.level.height / 2 };
    const blue = mid(1) ?? { x: this.level.width * 0.75, y: this.level.height / 2 };
    const d = (s: { x: number; y: number }, c: { x: number; y: number }) => Math.hypot(s.x - c.x, s.y - c.y);
    const best = (score: (s: ObjSpot) => number, not: ObjSpot[] = []) => {
      let out: ObjSpot | null = null;
      let top = Infinity;
      for (const s of spots) {
        if (not.some((n) => d(n, s) < 6)) continue;
        const v = score(s);
        if (v < top) ((top = v), (out = { x: s.x, y: s.y, z: s.z }));
      }
      return out;
    };
    const hill = best((s) => Math.abs(d(s, red) - d(s, blue)) * 2 + (d(s, red) + d(s, blue)) * 0.1);
    const half = (c: { x: number; y: number }) => (hill ? { x: (hill.x + c.x) / 2, y: (hill.y + c.y) / 2 } : c);
    const a = best((s) => d(s, half(red)), hill ? [hill] : []);
    const b = best((s) => d(s, half(blue)), [...(hill ? [hill] : []), ...(a ? [a] : [])]);
    const flagAt = (c: { x: number; y: number }) => best((s) => d(s, c));
    return { hill, points: [a, hill, b].filter((s): s is ObjSpot => !!s), flags: [flagAt(red), flagAt(blue)] };
  }

  /** MPH: the team goal could not be set up on this map (told once the match runs). */
  private noObjectives = false;

  /** MPH: the hill, the control points and the flags shown in the world: a glow (red, blue or gold) where each one is. */
  private objectiveFx = new Map<string, string>();
  private syncObjectiveFx(): void {
    if (this.noObjectives) {
      this.noObjectives = false;
      const text = 'No room on this map for the hill, points or flags: playing for kills.';
      this.onAnnounce(text);
      this.net?.event({ k: 'msg', text });
    }
    const st = this.match ? (this.match.objectives ?? this.match.remote?.objectives) : null;
    if (!st) return;
    const want = new Map<string, { art: string; x: number; y: number; z: number; size: number }>();
    for (const z of st.zones) want.set(`obj-${z.id}`, { art: z.owner === 0 ? 'emit_summon' : z.owner === 1 ? 'emit_runes' : 'emit_magic', x: z.x, y: z.y, z: z.z, size: z.r / 1.4 });
    for (const f of st.flags) {
      // A carried flag goes with its carrier (guests hear where it is only twice a second; the carrier moves smoothly).
      const c = f.state === 'carried' ? this.fighter(f.carrier) : null;
      const at = c ? { x: c.p.x, y: c.p.y, z: c.p.z } : f;
      want.set(`obj-flag-${f.team}`, { art: f.team === 0 ? 'emit_orbfire' : 'emit_orbice', x: at.x, y: at.y, z: at.z, size: c ? 0.6 : 1 });
    }
    for (const [id, w] of want) {
      const em = this.fx.emitters.find((e) => e.id === id);
      if (em && this.objectiveFx.get(id) === `${w.art}|${w.size}`) {
        em.x = w.x;
        em.y = w.y;
        // A carried flag goes up and down stairs with its carrier (PT2-7).
        const floor = w.z * UNIT;
        if (Math.abs(em.floor - floor) > 0.01) {
          em.ceil += floor - em.floor;
          em.floor = floor;
        }
        continue;
      }
      this.fx.place({ id, type: 'decoration', x: w.x, y: w.y, angle: 0, props: { art: w.art, size: w.size } } as unknown as Thing, w.z, 1);
      this.objectiveFx.set(id, `${w.art}|${w.size}`);
    }
  }

  /** MPH: an online game (a link to the others, or people on other computers in it; the link comes after the start). */
  private online(): boolean {
    return !!this.net || this.fighters.some((o) => o.kind === 'remote');
  }

  /**
   * MPH: deathmatch and team: the fairest of `list` (spawnPick.ts), or open floor when every start is in a foe's sight.
   * Team games use only open floor on their own side (nearer their starts than the other team's); open floor only for
   * players coming back, never at the start of a match.
   */
  private fairStart(f: Fighter, list: SpawnSpot[]): SpawnSpot | null {
    const people = [];
    for (const o of this.fighters) {
      if (o === f || o.dead || o.left || this.unplaced.has(o)) continue;
      const foe = this.match ? this.match.isFoe(f, o) : true;
      people.push({ x: o.p.x, y: o.p.y, eyeZ: o.p.eyeZ || o.p.z + EYE_HEIGHT, foe, fighting: o.shotAge < 2 || o.painAge < 2 });
    }
    // Open floor only when coming back: at the start of a match everyone appears at the creator's starts. Online, people
    // come back only at starts (the host believes a player back only at a start); bots may use open floor.
    let spare = this.unplaced.has(f) || (this.online() && f.kind !== 'bot') ? [] : this.spareStarts;
    if (this.mode === 'team') {
      const near = (s: SpawnSpot, team: number) =>
        this.starts.reduce((m, q) => (q.team === team ? Math.min(m, Math.hypot(q.x - s.x, q.y - s.y)) : m), Infinity);
      spare = spare.filter((s) => near(s, f.team) < near(s, 1 - f.team));
    }
    const now = this.time;
    this.spawnLog = this.spawnLog.filter((u) => now - u.at <= SPAWN_MEMORY);
    const got = pickSpawn({
      spots: list,
      spare,
      people,
      enemies: this.enemies.filter((e) => e.mode !== 'dead'),
      history: this.spawnLog,
      now,
      slot: f.slot,
      teams: this.mode === 'team',
      eye: EYE_HEIGHT,
      lineClear: (ax, ay, az, bx, by, bz) => this.lineClear(ax, ay, az, bx, by, bz),
      rand: () => this.rand(),
    });
    if (!got) return null;
    this.spawnLog.push({ x: got.spot.x, y: got.spot.y, at: now, slot: f.slot });
    this.match?.noteSpawn(f);
    // Open floor: facing the middle of the map (not a wall).
    if (!list.includes(got.spot)) {
      const yaw = Math.atan2(this.level.height / 2 - got.spot.y, this.level.width / 2 - got.spot.x);
      return { ...got.spot, angle: Math.round(((yaw * 180) / Math.PI + 360) % 360) };
    }
    return got.spot;
  }

  // ------------------------------------------------------------ SPWN: spawn safety (spawnSafety.ts)

  /** SPWN: the latest spawn checks, oldest first (tests, DEVQA, the debug panel). */
  spawnChecks(): readonly SpawnRecord[] {
    return this.spawnRecords;
  }

  /** SPWN: how many spawn checks each pathway made since the game began. */
  spawnCheckCounts(): Record<string, number> {
    return Object.fromEntries(this.spawnCounts);
  }

  /** SPWN: the world as it is now, for spawnSafety.ts: doors and lifts as they are, every solid body but `self`'s. */
  private spawnWorldNow(self: Fighter | null): SpawnWorld {
    const bodies: SpawnBody[] = [];
    for (const e of this.enemies) if (e.mode !== 'dead' && e.body.solid) bodies.push({ ...e.body, kind: this.bosses.has(e.id) ? 'boss' : 'enemy', id: e.id });
    for (const f of this.fighters) {
      // Where each player stands (the local one's fighter shares this.player); not one still being placed.
      if (f === self || f.left || this.unplaced.has(f) || (f === this.me ? this.dead : f.dead)) continue;
      bodies.push({ x: f.p.x, y: f.p.y, z: f.p.z, r: PLAYER_RADIUS, h: PLAYER_HEIGHT, solid: true, fighter: true, kind: 'player' });
    }
    for (const d of this.decorations) if (d.body?.solid) bodies.push({ ...d.body, kind: 'prop', id: d.id });
    for (const u of this.usables) if (u.body?.solid && !u.gone) bodies.push({ ...u.body, kind: u.type === 'npc' ? 'person' : 'computer', id: u.id });
    for (const b of this.barrels) if (!b.gone && b.body.solid) bodies.push({ ...b.body, kind: 'barrel', id: b.id });
    // The game's own collision, with these bodies (the same list everywhere, so host and guests agree).
    const mover = new Mover(
      this.space,
      () => this.blockers,
      () => bodies,
    );
    mover.liftNow = this.liftNow;
    const lifts = this.lifts;
    return {
      level: this.level,
      space: this.space,
      mover,
      bodies: () => bodies,
      liftMoving: (span) => lifts.some((l) => l.pos !== l.target && l.cells.some((c) => c.span === span)),
    };
  }

  /**
   * SPWN: the one gate for putting a player somewhere (spawnSafety.ts): the spot asked for when it is safe, else the
   * nearest safe spot by walking, checked once more right before it is used. Null: nothing safe within reach. Every
   * check is logged (spawnChecks). `note`: a fallback place (another start, a checkpoint, the map's start). `keep`: what
   * the map's author chose for this spot (a teleporter landing on lava): kept as it is when nothing else is wrong, logged.
   */
  private safeSpot(
    pathway: SpawnPathway,
    at: SpawnAt,
    who: Fighter | null,
    o: SpawnSearchOptions & { keep?: readonly SpawnReason[] } = {},
    note?: string,
  ): SpawnFound | null {
    const t0 = performance.now();
    const world = this.spawnWorldNow(who);
    const { keep, ...rest } = o;
    const opts: SpawnSearchOptions = { self: who === this.me ? this.playerBody : (who?.body ?? null), ...rest };
    const asked = validateSpawn(world, at, opts);
    const fits = (v: SpawnVerdict) => v.ok && (!o.accept || o.accept(v.x, v.y, v.z));
    let found: SpawnFound | null = fits(asked) ? { ...asked, steps: 0, tried: 1, moved: false } : null;
    let kept = '';
    const chosen = asked.reasons.filter((r) => keep?.includes(r.code)).map((r) => r.code);
    if (!found && chosen.length) {
      const v = validateSpawn(world, at, { ...opts, ignore: [...(opts.ignore ?? []), ...chosen] });
      if (fits(v)) {
        found = { ...v, steps: 0, tried: 1, moved: false };
        kept = `${chosen.join(', ')}, kept (author's choice)`;
      }
    }
    if (!found) found = findSafeSpot(world, at, opts);
    // Checked once more right before the player is put there.
    if (found?.moved && !validateSpawn(world, found, opts).ok) found = null;
    note ??= kept || undefined;
    this.noteSpawn({
      pathway,
      time: this.time,
      asked: { floor: at.floor, x: at.x, y: at.y },
      reasons: asked.reasons.map((r) => r.code),
      result: !found ? 'none' : note && !kept ? 'fallback' : found.moved ? 'moved' : 'safe',
      to: found ? { floor: found.floor, x: found.x, y: found.y, z: found.z } : null,
      steps: found?.steps ?? 0,
      tried: found?.tried ?? 0,
      ms: performance.now() - t0,
      ...(note ? { note } : {}),
    });
    return found;
  }

  private noteSpawn(r: SpawnRecord): void {
    this.spawnRecords.push(r);
    if (this.spawnRecords.length > SPAWN_LOG_MAX) this.spawnRecords.splice(0, this.spawnRecords.length - SPAWN_LOG_MAX);
    this.spawnCounts.set(r.pathway, (this.spawnCounts.get(r.pathway) ?? 0) + 1);
  }

  /** SPWN: stand the player at `s` (feet on its floor), facing as they were. */
  private standPlayerAt(s: { x: number; y: number; z: number }): void {
    const p = this.player;
    p.x = s.x;
    p.y = s.y;
    p.z = s.z;
    p.vz = 0;
    p.onGround = true;
    p.eyeZ = s.z + EYE_HEIGHT;
    this.syncPlayerBody();
  }

  /** SPWN: alone, the map's start, checked like every spawn: blocked (a wall, a solid object, an enemy...), the nearest safe floor by walking. */
  private settleStart(): void {
    const found = findPlayerStart(this.level);
    if (!found) return;
    const p = this.player;
    const f = this.level.floors.indexOf(found.floor);
    const s = this.safeSpot('start', { floor: f, x: p.x, y: p.y }, this.me, { ignoreThingId: found.thing.id });
    if (!s) {
      this.onMessage('The player start is blocked and there is no open floor near it: move the player start in the editor.');
      return;
    }
    if (!s.moved) return;
    this.standPlayerAt(s);
    this.onMessage('The player start is blocked, so the game starts on the nearest open floor.');
  }

  /**
   * SPWN (Phase 8): a quick load puts the player back where the save says, but only where they can still stand (the map
   * may have changed since). A spot still safe comes back exactly as saved; else the nearest safe floor by walking, else
   * the checkpoint reached, else the map's start, with everything else the save holds kept; nowhere: said plainly.
   */
  private settleRestored(): void {
    const p = this.player;
    const at = { floor: bandAt(this.level, p.z + 1), x: p.x, y: p.y, z: p.z };
    let s = this.safeSpot('quickload', at, this.me, { ignore: KEPT_SPOT_OK });
    if (s && !s.moved) return;
    let where = 'the nearest open floor';
    const cp = this.checkpoint ? this.checkpoints.find((c) => c.id === this.checkpoint!.id) : undefined;
    if (!s && cp) {
      s = this.safeSpot('quickload', { floor: cp.floor, x: cp.x, y: cp.y, z: cp.lift ? cp.lift.pos : cp.z }, this.me, {}, `checkpoint ${cp.n}`);
      if (s) where = `checkpoint ${cp.n}`;
    }
    const st = s ? null : this.startPad();
    if (st) {
      s = this.safeSpot('quickload', { floor: st.floor, x: st.x, y: st.y }, this.me, { ignoreThingId: st.id }, 'the start of the map');
      if (s) where = 'the start of the map';
    }
    if (!s) {
      this.onMessage('The saved spot is blocked now and there is nowhere safe near it: choose Restart in the pause menu.');
      return;
    }
    this.standPlayerAt(s);
    this.onMessage(`The saved spot is blocked now, so you are at ${where}.`);
  }

  /** SPWN: revived where they lie: room there still (something may have moved onto them)? Else the nearest safe floor, a step away. */
  private settleRevived(f: Fighter): void {
    this.settleFighter(f, 'revive', { maxSteps: 2, maxDistance: 1.8, ignore: KEPT_SPOT_OK });
  }

  /**
   * SPWN (SPW-8): an event showed a solid thing (a rock, a crate, a barrel) where a player or a bot stands, say a
   * checkpoint's own events run again on coming back to it: they are moved to the nearest safe floor beside it, never left
   * inside it. Players on other computers move themselves (their own game does this).
   */
  private nudgeOffShown(id: string): void {
    for (const f of this.fighters) {
      if (f.left || this.unplaced.has(f) || (f === this.me ? this.dead : f.dead)) continue;
      if (f !== this.me && (f.kind !== 'bot' || !this.runsWorld)) continue;
      const p = f.p;
      const on = this.spawnWorldNow(f)
        .bodies()
        .some(
          (b) =>
            b.id === id && b.z < p.z + PLAYER_HEIGHT && b.z + b.h > p.z && Math.hypot(b.x - p.x, b.y - p.y) < Math.max(b.r, b.full ?? 0) + PLAYER_RADIUS - 0.02,
        );
      if (on) this.settleFighter(f, 'event', { maxSteps: 3, maxDistance: 2.5, ignore: KEPT_SPOT_OK });
    }
  }

  /** SPWN: fighter `f` where they are now, checked: moved to the nearest safe floor when something is wrong there. */
  private settleFighter(f: Fighter, pathway: SpawnPathway, o: SpawnSearchOptions): void {
    const p = f.p;
    const s = this.safeSpot(pathway, { floor: bandAt(this.level, p.z + 1), x: p.x, y: p.y, z: p.z }, f, o);
    if (!s?.moved) return;
    p.x = s.x;
    p.y = s.y;
    p.z = s.z;
    p.vz = 0;
    p.onGround = true;
    p.eyeZ = s.z + EYE_HEIGHT;
    if (f !== this.me) {
      f.body.x = p.x;
      f.body.y = p.y;
      f.body.z = p.z;
    } else this.syncPlayerBody();
  }

  /** SPWN: a safe place for fighter `f` at or near start `s` (placeAt). Null: nothing safe found (logged). */
  private safeStart(f: Fighter, s: { x: number; y: number; z: number }, pathway: SpawnPathway): { x: number; y: number; z: number } | null {
    const online = this.online();
    // Team games: a spot found nearby stays on the player's own side (the fair-start rule).
    const team =
      this.mode === 'team' && f.team >= 0 ? { own: this.starts.filter((q) => q.team === f.team), other: this.starts.filter((q) => q.team === 1 - f.team) } : null;
    const o: SpawnSearchOptions = { maxSteps: online ? 4 : 12, team, ...(online ? { maxDistance: 2.5 } : {}) };
    const got = this.safeSpot(pathway, { floor: bandAt(this.level, s.z + 1), x: s.x, y: s.y, z: s.z }, f, o);
    if (got) return got;
    // Another start, nearest first, checked the same way.
    const others = this.starts
      .filter((q) => (q.x !== s.x || q.y !== s.y) && (!team || q.team === f.team || q.team === -1))
      .sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y));
    for (const q of others) {
      const alt = this.safeSpot(pathway, { floor: q.floor, x: q.x, y: q.y, z: q.z }, f, o, 'another start');
      if (alt) return alt;
    }
    return null;
  }

  /**
   * SPWN (Phase 6): where to come back at checkpoint pad `c`: on it, else the nearest safe floor by walking from it (first
   * in sight of it within 3 cells, as before; then up to 10 cells of its own area, never through a door); else an
   * earlier checkpoint's pad that can still walk to this one's area as the world is now (only WHERE the player stands
   * changes: keys, the world and the checkpoint number stay); `withStart` (Persistent World Respawn, SPW-16): then the
   * map's start the same way. Null: nowhere (the caller starts the map again, said plainly).
   */
  private checkpointLanding(c: CheckpointPad, pathway: SpawnPathway, withStart = false): { spot: SpawnFound; pad: CheckpointPad; start?: true } | null {
    const land = (q: CheckpointPad, note?: string) => {
      const z0 = q.lift ? q.lift.pos : q.z;
      const at = { floor: q.floor, x: q.x, y: q.y, z: z0 };
      const inSight = (x: number, y: number, z: number) => this.lineClear(q.x, q.y, z0 + EYE_HEIGHT, x, y, z + EYE_HEIGHT);
      return this.safeSpot(pathway, at, this.me, { maxSteps: 3, accept: inSight }, note) ?? this.safeSpot(pathway, at, this.me, { maxSteps: 10 }, note);
    };
    const here = land(c);
    if (here) return { spot: here, pad: c };
    const earlier: CheckpointPad[] = this.checkpoints.filter((q) => q.n < c.n && q.id !== c.id).sort((a, b) => b.n - a.n);
    const st = withStart ? this.startPad() : null;
    if (st && st.id !== c.id) earlier.push(st);
    for (const q of earlier) {
      const s = land(q, q === st ? 'the start of the map' : `earlier checkpoint ${q.n}`);
      // Only one the player can walk back to this checkpoint from, as the world is now (CKRT's warning).
      if (!s || !this.wayBackTo(c, s)) continue;
      return q === st ? { spot: s, pad: q, start: true } : { spot: s, pad: q };
    }
    return null;
  }

  /**
   * SPWN (CKRT's warning): can the player walk from `from` back to checkpoint pad `c` (the open floor round it) with the
   * world as it is now? Never past a door they cannot open themselves (a key they do not have, or switch only) unless
   * it is held open now (an event or a switch that is on: a door a button opened for a while will shut again); a lift
   * they cannot call themselves (switch only, or held by a switch) only where it is now or rests.
   */
  private wayBackTo(c: CheckpointPad, from: SpawnAt): boolean {
    const z0 = c.lift ? c.lift.pos : c.z;
    const area: number[] = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const col = columnIndex(this.space, Math.floor(c.x) + dx, Math.floor(c.y) + dy);
        if (col < 0) continue;
        for (let k = this.space.first[col]; k < this.space.first[col] + this.space.count[col]; k++)
          if (Math.abs(this.space.bottom[k] - z0) <= MAX_STEP_UP + 0.5) area.push(k);
      }
    if (!area.length) return false;
    const open = (f: number, x: number, y: number) => this.doors.some((d) => d.floor === f && d.x === x && d.y === y && d.held && d.target === 1);
    const fixed = this.liftsFixed();
    const reach = walkRegion(this.spawnWorldNow(this.me), [from], { keys: this.keys, open, lift: (span) => fixed.get(span) ?? null });
    return area.some((k) => reach[k]);
  }

  /** SPWN: the lifts nobody can call themselves (switch only, or held by a switch): where each can be (by span). */
  private liftsFixed(): Map<number, readonly number[]> {
    const fixed = new Map<number, readonly number[]>();
    for (const l of this.lifts) {
      if (l.touch && !l.held) continue;
      const at = l.held ? [l.target] : l.pos === l.rest ? [l.rest] : [l.rest, l.pos];
      for (const cell of l.cells) fixed.set(cell.span, at);
    }
    return fixed;
  }

  /**
   * Put a fighter at a start, standing. SPWN: checked like every spawn just before (safeStart): blocked (a solid object,
   * a player or an enemy there, a wall), the nearest safe floor by walking (online within 2.5 cells: the host believes a
   * comeback only near a start), else another start; nothing safe anywhere: as asked, and the spawn log says so.
   */
  private placeAt(f: Fighter, s: { x: number; y: number; z: number; angle: number }, pathway: SpawnPathway = 'respawn'): void {
    const at = this.safeStart(f, s, pathway) ?? s;
    const p = f.p;
    p.x = at.x;
    p.y = at.y;
    p.z = at.z;
    p.vz = 0;
    p.yaw = (s.angle * Math.PI) / 180;
    p.pitch = 0;
    p.onGround = true;
    p.eyeZ = p.z + EYE_HEIGHT;
    f.body.x = p.x;
    f.body.y = p.y;
    f.body.z = p.z;
    f.goal = null;
  }

  /** Everyone to their starts (the start of a multiplayer map). */
  private placeFighters(): void {
    // MPH: where the others stood before the match does not count when choosing fair starts.
    this.unplaced = new Set(this.fighters);
    for (const f of this.fighters) {
      f.dead = false;
      f.deadTime = 0;
      f.body.solid = f.kind !== 'local' && !f.left;
      this.placeAt(f, this.pickStart(f), 'match-start');
      this.unplaced.delete(f);
      if (f.kind === 'bot') this.kitBot(f);
      this.protect(f);
    }
  }

  private kitBot(f: Fighter): void {
    f.health = 100;
    f.armor = 0;
    // respawnIn is also the clock for floors that hurt; after a horde death it was Infinity (no hurting ever again).
    f.respawnIn = 0;
    const b = this.bots.get(f.slot);
    if (b) {
      // Bots fight with the game's own weapons: a weapon library weapon as the one it works like.
      b.owned = new Set(startWeapons(this.settings).map((w) => this.defs[w].base ?? w));
      // NET: "Start with" (deathmatch and team).
      const w = this.versusRules()?.startWith;
      if (w === 'pistol') b.owned = new Set(['pistol']);
      else if (w === 'all') b.owned = new Set([...WEAPON_IDS]);
      if (!b.owned.size) b.owned.add('pistol');
      b.foe = null;
      b.goal = null;
    }
  }

  /**
   * COOP-1: the nearest open floor beside start `s` (within 3 cells, in sight of it, about level with it) that no one
   * already placed stands on and no enemy, barrel or other solid thing is in. The host and every guest place everyone
   * themselves and must agree (MPH): no random numbers, and only players already placed count (never where a player
   * stood before the map). Null: nowhere (the start itself is used, as before).
   */
  private besideStart(
    s: { x: number; y: number; z: number; floor: number; angle: number },
    placed: (o: Fighter) => boolean,
  ): { x: number; y: number; z: number; floor: number; angle: number } | null {
    const floor = this.level.floors[s.floor];
    if (!floor) return null;
    const cx = Math.floor(s.x);
    const cy = Math.floor(s.y);
    for (let r = 1; r <= 3; r++) {
      let best: { x: number; y: number; z: number; floor: number; angle: number } | null = null;
      let bestD = Infinity;
      for (let ty = cy - r; ty <= cy + r; ty++)
        for (let tx = cx - r; tx <= cx + r; tx++) {
          if (Math.max(Math.abs(tx - cx), Math.abs(ty - cy)) !== r || tx < 0 || ty < 0 || tx >= floor.width || ty >= floor.height) continue;
          const c = floor.cells[ty * floor.width + tx];
          if (c.kind !== 'floor' || floorHazard(c) || c.window || c.door) continue;
          const sx = tx + 0.5;
          const sy = ty + 0.5;
          const z = standHeight(this.space, s.floor, sx, sy);
          if (!Number.isFinite(z) || Math.abs(z - s.z) > 1 || !this.mover.probe(sx, sy, z)) continue;
          const blocked = this.bodies.some(
            (b) => b.solid && !b.fighter && Math.hypot(b.x - sx, b.y - sy) < b.r + PLAYER_RADIUS && b.z < z + PLAYER_HEIGHT && b.z + b.h > z,
          );
          if (blocked || this.fighters.some((o) => placed(o) && Math.hypot(o.p.x - sx, o.p.y - sy) < 0.6)) continue;
          if (!this.lineClear(s.x, s.y, s.z + EYE_HEIGHT, sx, sy, z + EYE_HEIGHT)) continue;
          const d = Math.hypot(sx - s.x, sy - s.y);
          if (d < bestD) {
            bestD = d;
            best = { x: sx, y: sy, z, floor: s.floor, angle: s.angle };
          }
        }
      if (best) return best;
    }
    return null;
  }

  /** Bring a fighter back after dying. */
  private revive(f: Fighter): void {
    if (f === this.me) {
      this.respawnLocal();
      return;
    }
    if (f.kind === 'remote') {
      this.trustOf(f).revived = true;
      this.net?.event({ k: 'revive' }, f.slot);
      return;
    }
    f.dead = false;
    f.deadTime = 0;
    f.body.solid = true;
    this.placeAt(f, this.pickStart(f));
    this.kitBot(f);
    this.protect(f);
    this.effects.push({ kind: 'tele', x: f.p.x, y: f.p.y, z: f.p.z * UNIT, age: 0 });
  }

  /** This player comes back after dying (in a multiplayer game). */
  respawnLocal(): void {
    if (!this.dead || !this.match) return;
    const keep = this.mode === 'coop' && this.match.settings.coop.keepWeapons;
    const kit = this.freshKit();
    const p = this.player;
    this.placeAt(this.me, this.respawnSpot(this.me));
    this.protect(this.me);
    this.dead = false;
    this.deadFor = 0;
    this.health = kit.health;
    this.armor = 0;
    // PWR: dying ends every power-up (in co-op and Horde, one that lasts the entire game stays).
    this.dropPowers(this.mode === 'coop' || this.mode === 'horde');
    if (!keep) {
      this.owned = new Set(kit.owned);
      this.mags = { ...kit.mags };
      this.reserve = { ...kit.reserve };
      this.weapon = kit.weapon;
      this.backpack = 1;
    } else for (const a of AMMO_TYPES) this.reserve[a] = Math.max(this.reserve[a], kit.reserve[a]);
    this.switchTo = null;
    this.lowered = 0;
    this.anim = null;
    this.reloadLeft = 0;
    this.cooldown = 0.3;
    this.restUntil.clear();
    // A bow drawn (or a minigun spun) when they died does not shoot by itself; not aiming.
    this.drawing = false;
    this.drawn = 0;
    this.spin = 0;
    this.aimT = 0;
    this.aimWant = false;
    this.controls.fire = false;
    this.useQueued = false;
    this.hurtBy = -1;
    this.effects.push({ kind: 'tele', x: p.x, y: p.y, z: p.z * UNIT, age: 0 });
    this.play('teleport');
    this.syncPlayerBody();
    this.hudKey = '';
    this.updateHud();
  }

  /** A shot from a bot (the host works out what it hits). */
  private botFire(f: Fighter, w: WeaponId, yaw: number, pitch: number): void {
    const def = this.defs[w];
    f.shotAge = 0;
    f.shots++;
    f.safeUntil = 0;
    this.playShot(def.id, f.p);
    if (!isMelee(def.id) && !def.quiet) this.noise = true;
    const eye = { x: f.p.x, y: f.p.y, z: f.p.eyeZ };
    if (def.projectile) {
      this.rockets.push(this.makeShot(def, f.slot, eye, this.aim(yaw, pitch), 1, 1));
      return;
    }
    for (let i = 0; i < def.pellets; i++) {
      const d = this.aim(yaw + (this.rand() * 2 - 1) * def.spread, pitch + (this.rand() * 2 - 1) * def.spread * 0.6);
      this.resolveShot(f, def, eye, d);
    }
  }

  /** Items, rockets and starts as bots see them. */
  private botHost(): BotHost {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const game = this;
    const blocked = (column: number, k: number) => {
      for (const d of game.doorsByColumn.get(column) ?? [])
        if ((d.key && !game.keys.has(d.key)) || (d.remote && d.open < 0.99)) if (Math.abs(game.space.bottom[k] - d.bottom) < 0.5) return true;
      // MPH (MPH-7, PT2-5): bots find their way round solid props as walking enemies do (they cannot walk through them).
      const props = game.propColumns.get(column);
      if (props) {
        const b = game.space.bottom[k];
        for (const p of props) if (p.solid && p.z < b + PLAYER_HEIGHT && p.z + p.h > b + 0.01) return true;
      }
      return false;
    };
    return {
      space: this.space,
      mode: this.mode as MatchMode,
      get time() {
        return game.time;
      },
      rand: () => game.rand(),
      fighters: () => game.fighters,
      enemies: () => game.enemies,
      isFoe: (a, b) => !!game.match?.isFoe(a, b),
      lineClear: (ax, ay, az, bx, by, bz) => game.lineClear(ax, ay, az, bx, by, bz),
      move: (f, dx, dy, dt) => {
        game.moveWet(f.p, dx, dy, dt, f.body, false, f.p.z);
        game.mover.settleEye(f.p, dt);
        f.body.x = f.p.x;
        f.body.y = f.p.y;
        f.body.z = f.p.z;
      },
      jump: (f) => {
        if (game.allowJump) game.mover.jump(f.p);
      },
      spanAt: (x, y, z) => spanAt(game.space, Math.floor(x), Math.floor(y), z),
      blocked,
      // SPWN (MPH open item): a solid prop between the bot and where it steps (not one it is moving away from).
      solidOnWay: (ax, ay, bx, by, z) => {
        const vx = bx - ax;
        const vy = by - ay;
        const len2 = vx * vx + vy * vy || 1;
        const cx = Math.floor(ax);
        const cy = Math.floor(ay);
        for (let j = -2; j <= 2; j++)
          for (let i = -2; i <= 2; i++)
            for (const b of game.propColumns.get(columnIndex(game.space, cx + i, cy + j)) ?? []) {
              if (!b.solid || b.z >= z + PLAYER_HEIGHT || b.z + b.h <= z) continue;
              const t = Math.max(0, Math.min(1, ((b.x - ax) * vx + (b.y - ay) * vy) / len2));
              if (t <= 0.01) continue;
              if (Math.hypot(ax + vx * t - b.x, ay + vy * t - b.y) < b.r + PLAYER_RADIUS) return true;
            }
        return false;
      },
      openDoorAt: (x, y) => {
        for (const d of game.doorsByColumn.get(columnIndex(game.space, Math.floor(x), Math.floor(y))) ?? []) {
          if (d.remote || (d.key && !game.keys.has(d.key)) || d.target === 1) continue;
          d.target = 1;
          d.wait = DOOR_WAIT;
        }
      },
      items: () => {
        const out: BotItem[] = [];
        for (const pk of game.pickups) {
          if (pk.taken) continue;
          const info = thingInfo(pk.type);
          const kind: BotItem['kind'] = info.weapon
            ? 'weapon'
            : pk.type === 'pickup_health'
              ? 'health'
              : pk.type === 'pickup_armor'
                ? 'armor'
                : isPower(pk.type)
                  ? 'power'
                  : info.ammo
                    ? 'ammo'
                    : 'other';
          // QGN-3: a pack weapon as a bot owns it once taken (its base: see the bots' pickups), else the bot goes back to one it
          // already has and stands on it for good.
          const weapon = info.weapon ? (game.defs[info.weapon]?.base ?? info.weapon) : null;
          out.push({ id: pk.id, x: pk.x, y: pk.y, z: pk.z, kind, ...(weapon ? { weapon } : {}) });
        }
        return out;
      },
      fire: (f, w, yaw, pitch) => game.botFire(f, w, yaw, pitch),
      rate: (w) => game.defs[w].rate,
      roamSpots: () => [...game.starts, ...game.pickups.filter((pk) => !pk.taken)],
      catchUp: (f, to) => {
        const spot = game.openSpots(1, to.p, bandAt(game.level, to.p.z + 1))[0];
        if (!spot || Math.hypot(spot.x - to.p.x, spot.y - to.p.y) > 6) return false;
        game.placeAt(f, { ...spot, angle: (to.p.yaw * 180) / Math.PI }, 'catch-up');
        game.effects.push({ kind: 'tele', x: f.p.x, y: f.p.y, z: f.p.z * UNIT, age: 0 });
        return true;
      },
      // MPH: team objectives: where the bot should be (the hill, a point, a flag or home with one).
      objective: (f) => {
        const st = game.match?.objectives;
        if (!st) return null;
        // Its part in the team (0 … 1 by slot among the team's bots): the first attacks, the next defends, and so on.
        const mates = game.fighters.filter((o) => o.kind === 'bot' && o.team === f.team).sort((a, b) => a.slot - b.slot);
        const role = mates.length ? Math.max(0, mates.indexOf(f)) / mates.length : 0;
        return botObjective(st, { slot: f.slot, team: f.team, x: f.p.x, y: f.p.y }, role);
      },
      // NET: down, not out (co-op and horde): bots revive team mates too.
      downed: () => game.downedMates(),
      revive: (f, mate) => game.reviveMate(mate, f),
    };
  }

  /** What the match needs from the game. */
  private matchHost(): MatchHost {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const game = this;
    return {
      get time() {
        return game.time;
      },
      rand: () => game.rand(),
      fighters: () => game.fighters,
      enemiesAlive: () => game.enemies.filter((e) => e.mode !== 'dead').length,
      spawnEnemy: (kind, hint) => game.spawnHordeEnemy(kind, hint),
      // MPH: the horde director's facts.
      difficulty: () => game.difficulty,
      hordeRoles: () => new Set([...(game.match?.settings.horde.enemies ?? []), ...game.hordeCreatures].filter((k) => k !== 'boss').map((k) => game.roleOf(k))),
      entryCount: () => game.hordeSpots.length,
      revive: (f) => game.revive(f),
      // PWR: a wave was beaten: power-ups that last until the end of the round wear off, here and for every guest.
      roundOver: () => {
        game.endRoundPowers();
        game.net?.event({ k: 'round' });
      },
      restoreItems: () => {
        for (const pk of game.pickups)
          if (pk.taken && !pk.dropped) {
            pk.taken = false;
            game.net?.event({ k: 'pk', id: pk.id, taken: false });
          }
      },
      announce: (text) => {
        game.onAnnounce(text);
        game.net?.event({ k: 'msg', text });
      },
      over: () => game.matchOver(),
      refill: (what) => game.refill(what),
    };
  }

  /** NET: horde, between waves: this player's ammo (and health) back, the bots' health, and each guest's (they refill themselves). */
  private refill(what: 'ammo' | 'all'): void {
    if (!this.dead) this.refillSelf(what);
    for (const f of this.fighters) if (f.kind === 'bot' && !f.dead && what === 'all') f.health = Math.max(f.health, 100);
    this.net?.event({ k: 'refill', all: what === 'all' });
  }

  private refillSelf(what: 'ammo' | 'all'): void {
    for (const a of AMMO_TYPES) this.reserve[a] = Math.max(this.reserve[a], AMMO_MAX[a]);
    if (what === 'all') this.health = Math.max(this.health, MAX_HEALTH);
    this.onMessage(what === 'all' ? 'Ammo and health refilled.' : 'Ammo refilled.');
    this.hudKey = '';
    this.updateHud();
  }

  /** MPH: a horde enemy's role: classic ones by kind, library creatures by their speed, health and attack. */
  private roleOf(kind: EnemyId): Role {
    if (kind in CLASSIC_ROLE) return CLASSIC_ROLE[kind as keyof typeof CLASSIC_ROLE];
    const st = enemyStats(this.settings, kind, null, this.difficulty);
    const def = enemyDef(kind);
    const ranged = !!def?.attacks?.some((a) => a.kind !== 'melee' && a.kind !== 'leap');
    return roleFrom({ speed: st.speed, health: st.health, ranged });
  }

  /**
   * Horde: one enemy comes in. MPH: at the entry the horde director's wave wants (spread round by turns, from behind the
   * players, or mostly one side; entries opening in later waves wait), out of the players' sight where it can.
   */
  private spawnHordeEnemy(kind: EnemyId, hint?: SpawnHint): boolean {
    const spots = this.hordeSpots;
    if (!spots.length) return false;
    // Library creatures the creator chose come in instead of the classic ones, as often as their share of the list;
    // MPH: one of the role the wave asked for when there is one.
    const extra = this.hordeCreatures.length;
    if (kind !== 'boss' && extra && (!this.hordeClassics || this.rand() < extra / (extra + this.hordeClassics))) {
      const fit = hint ? this.hordeCreatures.filter((k) => this.roleOf(k) === hint.role) : [];
      const pool = fit.length ? fit : this.hordeCreatures;
      kind = pool[Math.min(pool.length - 1, Math.floor(this.rand() * pool.length))];
    }
    const alive = this.fighters.filter((f) => !f.dead && !f.left);
    const wave = hint?.wave ?? this.match?.wave ?? 1;
    if (this.entryWave !== wave || this.entryUsed.length !== spots.length) {
      this.entryWave = wave;
      this.entryUsed = spots.map(() => 0);
    }
    const pick = pickEntry({
      spots,
      wave,
      style: hint?.entries ?? 'spread',
      main: hint?.main ?? 0,
      players: alive.map((f) => ({ x: f.p.x, y: f.p.y, yaw: f.p.yaw })),
      seen: (s) => alive.some((f) => this.lineClear(s.x, s.y, s.z + 4, f.p.x, f.p.y, f.p.eyeZ)),
      used: this.entryUsed,
      rand: () => this.rand(),
      boss: kind === 'boss' || !!enemyDef(kind)?.boss,
    });
    if (pick < 0) return false;
    this.entryUsed[pick]++;
    const best = spots[pick];
    // A little spread so several from one entry do not stand inside each other.
    const a = this.rand() * Math.PI * 2;
    const r = this.rand() * 0.45;
    let x = best.x + Math.cos(a) * r;
    let y = best.y + Math.sin(a) * r;
    // QGN-2: never partly in a wall (an entry beside one): a body that starts in a wall never moves, and the wave never ends.
    if (!this.mover.probe(x, y, best.z, Math.min(enemyDef(kind)?.radius ?? 0.3, WALK_RADIUS))) {
      x = best.x;
      y = best.y;
    }
    const id = `horde-${++this.hordeCount}`;
    let stats = enemyStats(this.settings, kind, null, this.difficulty);
    // NET: "Enemies get tougher each wave".
    const tough = this.match ? 1 + ((this.match.settings.horde.toughen ?? 0) * Math.max(0, this.match.wave - 1)) / 100 : 1;
    if (tough !== 1) stats = { ...stats, health: Math.max(1, Math.round(stats.health * tough)) };
    const e = makeEnemy(id, kind, stats, x, y, best.z, (a * 180) / Math.PI, false);
    this.enemies.push(e);
    if (kind === 'boss' || e.def.boss) this.bosses.set(id, e.def.name);
    this.brain.wake(e);
    this.updateBodies();
    this.effects.push({ kind: 'tele', x, y, z: best.z * UNIT, age: 0 });
    this.net?.event({ k: 'enemy', id, kind, x, y, z: best.z, yaw: e.yaw });
    return true;
  }

  /**
   * MPH: horde: an enemy that has not moved for 12 seconds with no player near it or in its sight is stuck (caught on
   * the map): it comes back in at the nearest entry the players cannot see, so a wave never hangs on it. Counted.
   */
  private tickStuck(): void {
    const m = this.match;
    if (this.mode !== 'horde' || !m || m.phase !== 'playing') {
      if (this.stuckWatch.size) this.stuckWatch.clear();
      return;
    }
    const alive = this.fighters.filter((f) => !f.dead && !f.left);
    for (const e of this.enemies) {
      if (e.mode === 'dead' || !e.id.startsWith('horde-')) {
        this.stuckWatch.delete(e);
        continue;
      }
      const w = this.stuckWatch.get(e);
      if (!w || Math.hypot(e.x - w.x, e.y - w.y) > 0.75) {
        this.stuckWatch.set(e, { x: e.x, y: e.y, t: this.time });
        continue;
      }
      if (this.time - w.t < 12) continue;
      w.t = this.time;
      if (alive.some((f) => Math.hypot(f.p.x - e.x, f.p.y - e.y) < 4 || this.lineClear(e.x, e.y, e.z + 4, f.p.x, f.p.y, f.p.eyeZ))) continue;
      let to: EntrySpot | null = null;
      let toD = Infinity;
      for (const s of this.hordeSpots) {
        if ((s.from ?? 1) > m.wave || Math.hypot(s.x - e.x, s.y - e.y) < 2) continue;
        const d = alive.reduce((a, f) => Math.min(a, Math.hypot(f.p.x - s.x, f.p.y - s.y)), Infinity);
        if (d < 6 || alive.some((f) => this.lineClear(s.x, s.y, s.z + 4, f.p.x, f.p.y, f.p.eyeZ))) continue;
        if (d < toD) {
          toD = d;
          to = s;
        }
      }
      if (!to) continue;
      e.x = to.x;
      e.y = to.y;
      e.z = to.z;
      e.vz = 0;
      e.body.x = to.x;
      e.body.y = to.y;
      e.body.z = to.z;
      this.brain.wake(e);
      this.stuckWatch.set(e, { x: e.x, y: e.y, t: this.time });
      this.effects.push({ kind: 'tele', x: to.x, y: to.y, z: to.z * UNIT, age: 0 });
      m.play.stuck = (m.play.stuck ?? 0) + 1;
    }
  }

  /** The match is over (a kill limit, the clock, the horde): stop and show the scores. */
  private matchOver(): void {
    if (this.finished) return;
    if (this.net?.role === 'host' && this.match) this.net.event({ k: 'over', status: this.match.status() });
    this.finish();
  }

  /** Host: a lift that goes when stepped on, for a bot or another player standing at (x, y, z). */
  private stepOnLift(x: number, y: number, z: number, uses = false): void {
    if (!this.lifts.length) return;
    const under = this.cellUnder(x, y, z);
    if (!under) return;
    const l = liftAt(this.lifts, under.f, Math.floor(x), Math.floor(y));
    // `uses`: a hunting enemy held up on it uses it as the player can (any lift); otherwise only one set to go when stepped on.
    if (!l || (!l.touch && !uses) || l.pos !== l.rest || l.target !== l.rest || Math.abs(z - l.pos) >= 0.4) return;
    if (startLift(l, (q, next) => this.liftSqueezes(q, next))) this.playAt('lift', x, y);
  }

  /**
   * Host: is (x, y) within `reach` cells of where the host believes this guest is (not where it says it is), with
   * nothing solid between (`z`: the height there, in steps)?
   */
  private nearFighter(f: Fighter, x: number, y: number, reach: number, z?: number): boolean {
    const t = this.netTrust.get(f);
    const at = t ?? f.goal ?? f.p;
    if (Math.hypot(at.x - x, at.y - y) > reach) return false;
    if (!t || z === undefined) return true;
    return this.lineClear(t.x, t.y, t.z + EYE_HEIGHT, x, y, z) || this.lineClear(t.x, t.y, t.z + 2, x, y, z);
  }

  /**
   * Host: is a guest's event near the guest, and in its sight? If not, the guest may still be on its way (its state is
   * late, or the host's idea of where it is catches up at a run): the event waits for its next states (see holdEvent).
   */
  private guestNear(f: Fighter, ev: NetEvent, heldAt: number, x: number, y: number, reach: number, z?: number): boolean {
    if (this.nearFighter(f, x, y, reach, z)) return true;
    this.holdEvent(f, ev, heldAt);
    return false;
  }

  /** Host: a guest's event tried again on its next states, for NET_HOLD seconds at most (`heldAt`: when it first came); NET_HELD_MAX of each guest's. */
  private holdEvent(f: Fighter, ev: NetEvent, heldAt: number): void {
    const since = heldAt < 0 ? this.time : heldAt;
    if (this.time - since >= NET_HOLD) return;
    let mine = 0;
    for (const h of this.heldEvents) if (h.f === f) mine++;
    if (mine < NET_HELD_MAX) this.heldEvents.push({ f, ev, at: since });
  }

  /**
   * What a guest starts this map with, as far as shooting goes: a fresh kit, or (the next map of a campaign) what the
   * host saw it carry at the end of the last one. Ammunition: all of a kind, spare and in its weapons.
   */
  private guestKit(slot: number, fresh = false): { owned: WeaponId[]; ammo: Record<AmmoType, number>; backpack: number } {
    const kit = this.freshKit();
    const ammo = {} as Record<AmmoType, number>;
    for (const a of AMMO_TYPES) ammo[a] = kit.reserve[a] + kit.owned.filter((w) => WEAPON_AMMO[w] === a).reduce((n, w) => n + kit.mags[w], 0);
    const c = fresh ? undefined : this.carry?.guests?.[slot];
    if (!c) return { owned: kit.owned, ammo, backpack: 1 };
    const keepAmmo = !this.keep || this.keep.ammo;
    return { owned: this.keep && !this.keep.weapons ? kit.owned : c.owned, ammo: keepAmmo ? { ...ammo, ...c.ammo } : ammo, backpack: (keepAmmo && c.backpack) || 1 };
  }

  /** Host: what it believes of a guest, from where the host put it and what it starts with. */
  private trustOf(f: Fighter): NetTrust {
    let t = this.netTrust.get(f);
    if (!t) {
      const kit = this.guestKit(f.slot);
      t = {
        x: f.p.x,
        y: f.p.y,
        z: f.p.z,
        at: this.netNow(),
        room: 0,
        dead: f.dead,
        deadAt: -Infinity,
        revived: false,
        hurtAt: -Infinity,
        owned: new Set(kit.owned),
        ammo: kit.ammo,
        powers: new Map(),
        fired: new Map(),
        shot: { w: null, at: this.netNow(), early: NET_FIRE_SLACK },
        shotOf: new Map(),
        said: { x: f.p.x, y: f.p.y },
        vz: 0,
        backpack: kit.backpack,
      };
      this.netTrust.set(f, t);
    }
    return t;
  }

  /**
   * Host: the clock for guests' moves, shots and deaths (seconds). It runs with game time, and with real time while
   * game time stands still or runs slow (guests' games run on).
   */
  private netNow(): number {
    const c = this.netClock;
    const real = performance.now() / 1000;
    if (c.real > 0) c.now += Math.max(0, this.time - c.game, real - c.real);
    c.game = this.time;
    c.real = real;
    return c.now;
  }

  /** The place players start or come back at within 3 cells of (x, y), if any (the one nearest height z). */
  private startNear(x: number, y: number, z: number): { x: number; y: number; z: number } | null {
    const found = findPlayerStart(this.level);
    const main = found ? { x: found.thing.x, y: found.thing.y, z: standHeight(this.space, this.level.floors.indexOf(found.floor), found.thing.x, found.thing.y) } : null;
    let best: { x: number; y: number; z: number } | null = null;
    let bestD = Infinity;
    for (const s of [...this.starts, ...(main ? [main] : [])]) {
      const d = Math.hypot(s.x - x, s.y - y);
      // (One over another: the one at its height.)
      const score = d + Math.abs(s.z - z) / 8;
      if (d <= 3 && score < bestD) {
        bestD = score;
        best = s;
      }
    }
    // NET: co-op players also come back at the checkpoint the team reached, or beside the host (spec §7.5).
    if (!best && this.mode === 'coop') {
      const cp = this.checkpoint ? this.checkpoints.find((c) => c.id === this.checkpoint!.id) : undefined;
      const cz = cp ? (cp.lift ? cp.lift.pos : cp.z) : 0;
      if (cp && Math.hypot(cp.x - x, cp.y - y) <= 3 && Math.abs(cz - z) <= 2) return { x: cp.x, y: cp.y, z: cz };
      const h = this.player;
      if (!this.dead && Math.hypot(h.x - x, h.y - y) <= 6 && Math.abs(h.z - z) <= 2) return { x: h.x, y: h.y, z: h.z };
    }
    return best;
  }

  /** Host: is this guest's power-up (one the host saw it take) still on? */
  private guestHas(t: NetTrust, id: 'damage' | 'berserk' | 'speed'): boolean {
    return (t.powers.get(id) ?? 0) > this.time;
  }

  /**
   * Host: a guest's state moves the host's idea of it no faster than a run (a speed power-up it took: faster), with a
   * little room for late states, walking as players walk (see walkTrust). It jumps only by a teleporter pad it stood
   * on, or to a start when it comes back after a death the host counted (once its wait is over), or when first seen;
   * its height is always the map's.
   */
  private moveTrust(f: Fighter, x: number, y: number, z: number, dead: boolean): void {
    const fresh = !this.netTrust.has(f);
    const t = this.trustOf(f);
    t.said = { x, y };
    const fast = this.guestHas(t, 'speed') ? Math.max(1, this.settings.powerups.speed.amount) : 1;
    const speed = this.settings.player.runSpeed * fast * NET_SPEED_SLACK;
    const now = this.netNow();
    const dt = Math.min(1, Math.max(0, now - t.at));
    t.room = Math.min(speed * NET_LAG + NET_STEP_SLACK, t.room + dt * speed);
    t.at = now;
    // To a place the map gives (a start, a pad's landing), on its floor; then on towards where it says, as far as `near`.
    const jump = (at: { x: number; y: number; z: number }, near: number) => {
      t.x = at.x;
      t.y = at.y;
      t.z = this.guestFloor(at.x, at.y, at.z);
      t.vz = 0;
      t.room = near;
      this.walkTrust(t, x, y, z, 0);
      t.room = 0;
    };
    if (dead) {
      // Dead where it fell (counted as a death: see applyFighterState).
      if (!t.dead) t.deadAt = now;
      t.dead = true;
      return;
    }
    // NET: revived by a team mate where it lay (co-op): up again there.
    if (t.dead && t.up && Math.hypot(x - t.x, y - t.y) < 2) {
      t.dead = false;
      t.up = false;
      return;
    }
    const start = this.startNear(x, y, z);
    if (t.dead) {
      t.up = false;
      // Back only at a start, once its wait is over (or the host brought it back, in horde).
      const wait = this.match ? this.match.respawnDelay(f) : 0;
      if (!start || (!t.revived && now - t.deadAt < wait - NET_LAG)) return;
      t.dead = false;
      t.revived = false;
      t.powers.clear();
      const kit = this.guestKit(f.slot, true);
      if (!(this.mode === 'coop' && this.match?.settings.coop.keepWeapons)) {
        t.owned = new Set(kit.owned);
        t.ammo = kit.ammo;
        t.backpack = 1;
      } else for (const a of AMMO_TYPES) t.ammo[a] = Math.max(t.ammo[a], kit.ammo[a]);
      return jump(start, 3);
    }
    if (fresh && start) return jump(start, 3);
    for (const p of this.teleporters) {
      const to = p.to ? this.dests.get(p.to) : undefined;
      // Standing on the pad (on its floor, not over or under it), and now where it leads.
      if (!to || Math.hypot(p.x - t.x, p.y - t.y) > 1.5 || Math.abs(p.z - t.z) > MAX_STEP_UP + 1 || Math.hypot(to.x - x, to.y - y) > 1.5) continue;
      return jump({ x: to.x, y: to.y, z: standHeight(this.space, to.floor, to.x, to.y) }, 1.5);
    }
    this.walkTrust(t, x, y, z, dt);
  }

  /**
   * The mover for the player's walk: the usual one, or (online, a guest) one with no doors while a door is on it: its
   * own screen let it in under the door, and the host's door came down on it late. It walks out.
   */
  private walkMover(p: Moving): Mover {
    if (!this.isGuest || this.mover.probe(p.x, p.y, p.z)) return this.mover;
    this.doorFreeMover ??= new Mover(this.space, () => [], () => this.bodies);
    this.doorFreeMover.liftNow = this.liftNow;
    return this.doorFreeMover.probe(p.x, p.y, p.z) ? this.doorFreeMover : this.mover;
  }

  /** Host: how far open a door was at most over the last NET_DOOR_LATE seconds (a guest's late states may have gone by it then). */
  private doorOpenLately(d: DoorState): number {
    let open = d.open;
    for (const w of this.doorWas.get(d) ?? []) open = Math.max(open, w.open);
    return open;
  }

  /**
   * Host: movers for guests' moves, with walls, steps and lifts as players have them: doors as far open as they were
   * lately (`doors`, see guestBlockers), or no doors (`free`: to get out from under a door that shut on it).
   */
  private guestMover(): { doors: Mover; free: Mover } {
    this.guestMovers ??= { doors: new Mover(this.space, () => this.guestBlockers), free: new Mover(this.space, () => []) };
    this.guestMovers.doors.liftNow = this.guestMovers.free.liftNow = this.liftNow;
    return this.guestMovers;
  }

  /** Host: the floor under a guest at (x, y) with feet at about z (on a lift: where the lift is now). */
  private guestFloor(x: number, y: number, z: number): number {
    const k = spanAt(this.space, Math.floor(x), Math.floor(y), z + 0.01);
    if (k < 0) return z;
    const floor = this.liftNow[k] > this.space.bottom[k] ? this.liftNow[k] : this.space.bottom[k];
    const pr = this.guestMover().free.probe(x, y, floor);
    return pr ? Math.max(floor, pr.floor) : floor;
  }

  /**
   * Host: move the host's idea of a guest towards where it says it is, as far as it may go now (`dt`: seconds since its
   * last state), as a player walks: sliding along walls, through doors (one open a moment ago too: its states come
   * late), up steps (and ledges a jump reaches, when jumping is on), falling off ledges, riding lifts; cell by cell round
   * what is in the way. Its height is the map's: where it walked to (floating in water: up to where it says).
   */
  private walkTrust(t: NetTrust, x: number, y: number, z: number, dt: number): void {
    const m = this.guestMover();
    this.guestBlockers = this.doors.map((d) => ({ column: d.column, bottom: d.bottom + this.doorOpenLately(d) * (d.top - d.bottom), top: d.top }));
    const floor = this.guestFloor(t.x, t.y, t.z);
    const g: Moving = { x: t.x, y: t.y, z: Math.max(t.z, floor), vz: t.vz, onGround: t.z <= floor + 1e-3 && t.vz <= 0 };
    const climb = this.allowJump ? JUMP_HEIGHT : 0;
    // It says it is in the air near here: a jump (when jumping is on).
    if (this.allowJump && g.onGround && z > g.z + 1 && Math.hypot(x - g.x, y - g.y) < 3) {
      g.vz = JUMP_SPEED;
      g.onGround = false;
    }
    const plan = Math.max(0.05, Math.min(t.room, Math.hypot(x - g.x, y - g.y)));
    let used = 0;
    const mover = () => (m.doors.probe(g.x, g.y, g.z) ? m.doors : m.free);
    // Towards (tx, ty), at most t.room, a tenth of a cell at a time (time passing as it goes); how far it got.
    const go = (tx: number, ty: number): number => {
      let gone = 0;
      for (let i = 0; i < 80 && t.room > 1e-3; i++) {
        const d = Math.hypot(tx - g.x, ty - g.y);
        if (d < 1e-3) break;
        const s = Math.min(0.1, d, t.room);
        const x0 = g.x;
        const y0 = g.y;
        mover().move(g, ((tx - g.x) / d) * s, ((ty - g.y) / d) * s, (dt * s) / plan, null, climb);
        used += s;
        const moved = Math.hypot(g.x - x0, g.y - y0);
        if (moved < 1e-4) break;
        gone += moved;
        t.room -= moved;
      }
      return gone;
    };
    for (let i = 0; i < 12 && t.room > 1e-3 && Math.hypot(x - g.x, y - g.y) > 1e-3; i++) {
      const before = Math.hypot(x - g.x, y - g.y);
      const was = { ...g };
      const room = t.room;
      const usedBefore = used;
      go(x, y);
      // Straight there (sliding a little along a wall on the way)...
      if (before - Math.hypot(x - g.x, y - g.y) >= 0.9 * Math.min(before, room) - 0.02) continue;
      // ...or else round what is in the way, one cell at a time (no way: it stays).
      Object.assign(g, was);
      t.room = room;
      used = usedBefore;
      const next = this.trustStep(g, x, y, z);
      if (!next || go(next.x, next.y) < 1e-3) break;
    }
    // The rest of the time: it falls, or lands.
    if (used < plan && dt > 0) mover().move(g, 0, 0, dt * (1 - used / plan));
    t.x = g.x;
    t.y = g.y;
    t.z = g.z;
    t.vz = g.onGround ? 0 : g.vz;
    // In deep water it floats where it says (no higher than the top of the water).
    if (Math.hypot(x - g.x, y - g.y) < 0.05 && z > g.z) {
      const k = spanAt(this.space, Math.floor(g.x), Math.floor(g.y), g.z + 0.01);
      const top = k >= 0 ? this.space.swimTop[k] : NaN;
      if (!Number.isNaN(top)) {
        t.z = Math.max(g.z, Math.min(z, top, this.space.top[k] - PLAYER_HEIGHT));
        t.vz = 0;
      }
    }
  }

  /** Host: the next cell on a walker's way from `g` to where a guest says it is (a way map grown from there, round walls and doors shut a while), or null: no way. */
  private trustStep(g: { x: number; y: number; z: number }, x: number, y: number, z: number): { x: number; y: number } | null {
    const from = spanAt(this.space, Math.floor(g.x), Math.floor(g.y), g.z + 0.01);
    let src = spanAt(this.space, Math.floor(x), Math.floor(y), z + 0.01);
    if (src < 0) src = spanAt(this.space, Math.floor(x), Math.floor(y), g.z + 0.01);
    if (src < 0 || from < 0) return null;
    const nav = (this.guestNav ??= new Nav(this.space));
    // Grown again for another place, or when doors may have moved since.
    const now = this.netNow();
    if (nav.source !== src || now - this.guestNavAt > 0.25) {
      const lately = (c: number) => (this.doorsByColumn.get(c) ?? []).some((d) => this.doorOpenLately(d) > 0.5);
      nav.build(src, (c, k) => this.doorBlocked(c, k) && !lately(c), 60);
      this.guestNavAt = now;
    }
    if (nav.dist[from] === FAR) return null;
    return nav.next(from, g);
  }

  /** Host: how hard each hit of this weapon may be for this guest (with the power-ups the host saw it take). */
  private guestHitMost(t: NetTrust, def: WeaponDef): number {
    const boost = this.guestHas(t, 'damage') ? Math.max(1, this.settings.powerups.damage.amount) : 1;
    const berserk = isMelee(def.id) && this.guestHas(t, 'berserk') ? Math.max(1, this.settings.powerups.berserk.amount) : 1;
    // A Weapon Studio weapon's headshot and critical hit can do more (falloff only less): a critical headshot at most.
    const h = def.hit;
    const studio = h ? Math.max(1, h.headshot) * (h.crit > 0 ? Math.max(1, h.critMult) : 1) : 1;
    return def.damage * 1.15 * boost * berserk * studio + 1;
  }

  /**
   * Host: a guest fires shot number `s` (null: a flying shot, each one its own) with weapon `w`: one it has, with
   * ammunition the host counted, no sooner after that weapon's last shot than it fires, and no sooner after a shot of
   * another weapon than a switch takes (NET_FIRE_SLACK seconds early at most: late shots that come together). A shot
   * already counted is fine again (its other pellets, or a hit that waited).
   */
  private guestFired(f: Fighter, t: NetTrust, w: WeaponId, s: number | null): boolean {
    const known = s === null ? undefined : t.fired.get(s);
    if (known) return known.w === w;
    if (f.dead || t.dead || !t.owned.has(w)) return false;
    const def = this.defs[w];
    const a = WEAPON_AMMO[w];
    const uses = !!a && def.magazine > 0;
    if (uses && t.ammo[a] < 1) return false;
    const now = this.netNow();
    const early = (was: { at: number; early: number }, wait: number) => Math.min(NET_FIRE_SLACK, was.early + (now - was.at) - wait);
    const any = t.shot.w === null ? NET_FIRE_SLACK : early(t.shot, t.shot.w === w ? def.rate : 2 * SWITCH_TIME);
    const was = t.shotOf.get(w);
    const same = was ? early(was, def.rate) : NET_FIRE_SLACK;
    if (Math.min(any, same) < -0.03 * def.rate) return false;
    t.shot = { w, at: now, early: any };
    t.shotOf.set(w, { at: now, early: same });
    if (uses) t.ammo[a] -= 1;
    if (s !== null) {
      t.fired.set(s, { w, hits: 0 });
      if (t.fired.size > 16) t.fired.delete(t.fired.keys().next().value!);
    }
    return true;
  }

  /**
   * Host: how much of a guest's hit to believe (0: none; −1: not yet, the host's idea of the guest is still catching
   * up). Shot `s` of weapon `w`, one it has (see guestFired); no more pellets than the weapon fires, each no harder than
   * it hits; the target in range and in sight of where the host believes the guest is, now or a moment ago (lag).
   */
  private guestHit(f: Fighter, w: string, s: number, a: number, target: object, x: number, y: number, z: number, h: number, r: number): number {
    if (!(a > 0)) return 0;
    const t = this.trustOf(f);
    // The weapon it names, if it has it; else the strongest it has that reaches stands in (never more than that one does).
    const named = ALL_WEAPON_IDS.includes(w as WeaponId) ? this.defs[w as WeaponId] : null;
    const shotOf = (d: WeaponDef) => this.guestHitMost(t, d) * d.pellets;
    const far = Math.hypot(x - t.x, y - t.y) - 3;
    const def =
      named && t.owned.has(named.id) && !named.projectile
        ? named
        : [...t.owned]
            .map((id) => this.defs[id])
            .filter((d) => !d.projectile && d.range >= far)
            .sort((p, q) => shotOf(q) - shotOf(p))[0];
    if (!def || !this.guestFired(f, t, def.id, s)) return 0;
    const shot = t.fired.get(s)!;
    if (shot.hits >= def.pellets) return 0;
    if (!this.sawIt(f, t, target, x, y, z, h, r, def.range)) return Math.hypot(t.said.x - t.x, t.said.y - t.y) > 0.5 ? -1 : 0;
    shot.hits++;
    return Math.max(1, Math.round(Math.min(a, this.guestHitMost(t, def))));
  }

  /**
   * Host: could this guest have seen the target (at x, y, z, `h` tall and `r` wide, or where it was a moment ago)
   * within `range`, from where the host believes it is or was?
   */
  private sawIt(f: Fighter, t: NetTrust, target: object, x: number, y: number, z: number, h: number, r: number, range: number): boolean {
    const from: { x: number; y: number; z: number }[] = [t];
    for (const a of this.trail.get(f) ?? []) if (from.every((b) => Math.hypot(a.x - b.x, a.y - b.y) > 0.25 || Math.abs(a.z - b.z) > 1)) from.push(a);
    const to = [{ x, y, z }, ...(this.trail.get(target) ?? [])];
    for (const a of from)
      for (const b of to)
        if (Math.hypot(b.x - a.x, b.y - a.y) <= range + 1 && this.inSight({ x: a.x, y: a.y, z: a.z + EYE_HEIGHT }, b.x, b.y, b.z, h, r)) return true;
    return false;
  }

  /** Can an eye at `eye` see any of something standing at (x, y, z), `h` tall and `r` wide (its middle or near its top, in the middle or at either side)? */
  private inSight(eye: { x: number; y: number; z: number }, x: number, y: number, z: number, h: number, r: number): boolean {
    const d = Math.hypot(x - eye.x, y - eye.y) || 1;
    const sx = (-(y - eye.y) / d) * r * 0.9;
    const sy = ((x - eye.x) / d) * r * 0.9;
    for (const tz of [z + h * 0.5, z + Math.max(0.2, h - 0.3)])
      for (const k of [0, -1, 1]) if (this.lineClear(eye.x, eye.y, eye.z, x + sx * k, y + sy * k, tz)) return true;
    return false;
  }

  /** Host, online: where every player, bot and enemy was over the last moment (for guests' hits, which come late). */
  private keepTrails(): void {
    if (this.net?.role !== 'host' || this.time < this.trailAt) return;
    this.trailAt = this.time + NET_TRAIL_EVERY;
    const add = (o: object, x: number, y: number, z: number) => {
      const l = this.trail.get(o) ?? [];
      l.unshift({ x, y, z });
      if (l.length > NET_TRAIL) l.length = NET_TRAIL;
      this.trail.set(o, l);
    };
    for (const f of this.fighters) if (!f.left) f === this.me ? add(f, this.player.x, this.player.y, this.player.z) : add(f, f.p.x, f.p.y, f.p.z);
    for (const e of this.enemies) if (e.mode !== 'dead') add(e, e.x, e.y, e.z);
    // How open each door was lately (for guests' moves).
    const now = this.netNow();
    for (const d of this.doors) {
      const l = this.doorWas.get(d) ?? [];
      l.unshift({ at: now, open: d.open });
      while (l.length > 1 && now - l[l.length - 1].at > NET_DOOR_LATE) l.pop();
      this.doorWas.set(d, l);
    }
  }

  /** Host: what a guest's pickup gives it, as far as shooting and running go (weapons, ammunition, power-ups): never less than it really gets. */
  private guestTook(f: Fighter, pk: Pickup): void {
    const t = this.trustOf(f);
    const info = thingInfo(pk.type);
    const scale = Math.max(1, this.rules.ammoPickups / 100);
    if (info.weapon) {
      const w = info.weapon;
      const a = WEAPON_AMMO[w];
      if (a) t.ammo[a] += (t.owned.has(w) ? 0 : this.defs[w].magazine) + Math.ceil((WEAPON_PICKUP_AMMO[w] ?? 0) * scale);
      t.owned.add(w);
    } else if (info.ammo) t.ammo[info.ammo] += pk.amount ?? Math.ceil(AMMO_PICKUP[info.ammo] * scale);
    const pw = powerOfThing(pk.type)?.id;
    if (pw === 'backpack') {
      // It may carry more, and gets a box of each kind.
      t.backpack = Math.max(t.backpack, this.settings.powerups.backpack.amount);
      // (rocks, javelins… only for thrown weapons it has)
      for (const a of AMMO_TYPES)
        if (!THROWN_AMMO.includes(a) || [...t.owned].some((w) => WEAPON_AMMO[w] === a)) t.ammo[a] += Math.ceil(AMMO_PICKUP[a] * scale);
    }
    // (AMMOPACK: an ammo pack gives at most what a Max ammo box gives, so the same bound holds.)
    if (pk.type === 'ammo_all' || pk.type === 'ammo_pack')
      // Each kind as much as it may carry (rocks, javelins… only for thrown weapons it has), and every weapon it has loaded.
      for (const a of AMMO_TYPES) {
        const uses = [...t.owned].filter((w) => WEAPON_AMMO[w] === a);
        if (THROWN_AMMO.includes(a) && !uses.length) continue;
        const mags = uses.reduce((n, w) => n + this.defs[w].magazine, 0);
        t.ammo[a] = Math.max(t.ammo[a], Math.round(AMMO_MAX[a] * t.backpack) + mags);
      }
    if (pw === 'damage' || pw === 'berserk' || pw === 'speed') {
      // PWR: the power-up's own duration, else the game settings'.
      const span = powerSpan(this.settings.powerups[pw], pk.lasts);
      t.powers.set(pw, this.time + (typeof span === 'number' ? span + 2 : Infinity));
    }
  }

  /** Host: a guest died. Its "I died" counts once a life, when its own state shows it dead too, and only the one who last hurt it scores. */
  private countDeath(f: Fighter): void {
    if (this.deathCounted.has(f)) return;
    // What it said of its death, if that came in time; else whoever hurt it last, lately (or nobody: its own doing).
    const said = this.deathNews.get(f);
    const lately = this.time - (this.netTrust.get(f)?.hurtAt ?? -Infinity) < 5;
    const news = said && this.time - said.at <= 3 ? said : { by: lately ? f.lastHurtBy : -1, how: '' };
    this.deathNews.delete(f);
    this.deathCounted.add(f);
    f.deadTime = 0;
    const by = news.by >= 0 && (news.by === f.slot || news.by === f.lastHurtBy) ? this.fighter(news.by) : null;
    this.match?.died(f, by, news.how);
  }

  /** Multiplayer: the newest horde corpses stay, older ones go (each costs time every step); items taken from drops go too. */
  private tidyMatch(): void {
    if (this.pickups.some((pk) => pk.dropped && pk.taken)) this.pickups = this.pickups.filter((pk) => !(pk.dropped && pk.taken));
    // Horde and deathmatch: weapons and ammo dropped that nobody takes go after a while (the oldest first when there are many).
    if (this.runsWorld && this.mode !== 'coop') {
      const left = this.pickups.filter((pk) => pk.dropped && !pk.taken);
      for (const pk of left) if (!this.dropBorn.has(pk)) this.dropBorn.set(pk, this.time);
      const age = (pk: Pickup) => this.time - (this.dropBorn.get(pk) ?? this.time);
      left.sort((a, b) => age(b) - age(a));
      left.forEach((pk, i) => {
        if (age(pk) < DROP_LIFE && left.length - i <= MAX_DROPS) return;
        pk.taken = true;
        if (this.net?.role === 'host') this.net.event({ k: 'pk', id: pk.id, taken: true });
      });
    }
    if (this.mode !== 'horde') return;
    let dead = 0;
    for (const e of this.enemies) if (e.mode === 'dead') dead++;
    if (dead <= MAX_CORPSES) return;
    // Only bodies that have lain a few seconds (their fall is over, and guests have been told).
    const old = this.enemies
      .filter((e) => e.mode === 'dead' && e.modeTime > 4)
      .sort((a, b) => b.modeTime - a.modeTime)
      .slice(0, dead - MAX_CORPSES);
    if (!old.length) return;
    const gone = new Set(old);
    this.enemies = this.enemies.filter((e) => !gone.has(e));
    for (const e of gone) {
      this.enemyGoals.delete(e);
      this.bosses.delete(e.id);
      this.drawnLooks.delete(e.id);
      this.drawnFlips.delete(e.id);
    }
    this.updateBodies();
  }

  /** Bots and other players' fighters: thinking, gliding to where they were last seen, pictures. */
  private tickFighters(dt: number): void {
    for (const f of this.fighters) {
      f.shotAge += dt;
      f.painAge += dt;
      if (f.dead) f.deadTime += dt;
      if (f === this.me) {
        f.health = this.health;
        f.armor = this.armor;
        f.weapon = this.weapon;
        continue;
      }
      if (f.left) continue;
      if (f.kind === 'bot') {
        const b = this.bots.get(f.slot);
        if (b && !f.dead && this.match?.phase !== 'over') {
          thinkBot((this.botHostCache ??= this.botHost()), f, b, dt);
          this.collectFor(f);
          this.fighterFloor(f, dt);
          if (f.p.onGround) this.stepOnLift(f.p.x, f.p.y, f.p.z);
        } else if (f.dead) this.mover.move(f.p, 0, 0, dt, f.body);
        continue;
      }
      // Someone at another computer: glide to their last reported place.
      const g = f.goal;
      if (!g) continue;
      // The host runs the lifts: one that goes when stepped on goes for them too.
      if (this.runsWorld && !f.dead) this.stepOnLift(g.x, g.y, g.z);
      const p = f.p;
      const dx = g.x - p.x;
      const dy = g.y - p.y;
      const far = Math.hypot(dx, dy);
      const k = far > 3 ? 1 : Math.min(1, dt * 14);
      p.x += dx * k;
      p.y += dy * k;
      p.z += (g.z - p.z) * Math.min(1, dt * 14);
      p.eyeZ = p.z + EYE_HEIGHT;
      p.yaw += Math.atan2(Math.sin(g.yaw - p.yaw), Math.cos(g.yaw - p.yaw)) * Math.min(1, dt * 16);
      p.pitch += (g.pitch - p.pitch) * Math.min(1, dt * 16);
      f.walk += (far * k) / 0.45;
      f.body.x = p.x;
      f.body.y = p.y;
      f.body.z = p.z;
    }
  }

  /** Burning, poisoned or shocked by a Weapon Studio weapon: a bite every half second until it wears off. */
  private enemyDot(e: Enemy, dt: number): void {
    const d = e.dot;
    if (!d) return;
    // A bite can kill it (read afresh each time).
    const dead = () => e.mode === 'dead';
    if (dead()) {
      e.dot = undefined;
      return;
    }
    d.next -= dt;
    while (d.next <= 0 && d.bites > 0 && !dead()) {
      d.next += DOT_EVERY;
      d.bites--;
      this.effects.push({ kind: d.kind === 'fire' ? 'flame' : d.kind === 'poison' ? 'acid' : 'arc', x: e.x, y: e.y, z: (e.z + e.def.height * 0.6) * UNIT, age: 0 });
      this.hurtEnemy(e, Math.max(1, Math.round(d.dps * DOT_EVERY)), d.by >= 0 ? this.fighter(d.by) : null);
    }
    if (d.bites <= 0 || dead()) e.dot = undefined;
  }

  /** Lava, acid and slime hurt enemies standing (or swimming) in them too, once a second. */
  private enemyFloor(e: Enemy, dt: number): void {
    if (e.mode === 'dead') return;
    const under = e.onGround ? this.cellUnder(e.x, e.y, e.z) : null;
    // A lift's platform does not hurt (as for the player).
    const onLift = under && liftAt(this.lifts, under.f, Math.floor(e.x), Math.floor(e.y));
    const hz = (onLift ? null : floorHazard(under?.cell)) ?? (this.hasWater ? (waterIn(this.space, e.x, e.y, e.z)?.water.hazard ?? null) : null);
    if (!hz) {
      e.burnIn = undefined;
      return;
    }
    e.burnIn = (e.burnIn ?? HAZARD_EVERY * 0.5) - dt;
    if (e.burnIn > 0) return;
    e.burnIn += HAZARD_EVERY;
    const amount = this.settings.hazards[hz];
    if (amount > 0 && this.settings.hazardEnemies) this.hurtEnemy(e, amount, null);
  }

  /** A bot's floor: hazards and teleporters. */
  private fighterFloor(f: Fighter, dt: number): void {
    const p = f.p;
    const under = this.cellUnder(p.x, p.y, p.z);
    const hz = under && !liftAt(this.lifts, under.f, Math.floor(p.x), Math.floor(p.y)) ? floorHazard(under.cell) : null;
    if (hz && p.onGround) {
      // Hurts once a second while standing in it (respawnIn is not needed while alive).
      f.respawnIn -= dt;
      if (f.respawnIn <= 0) {
        f.respawnIn = HAZARD_EVERY;
        this.hurtFighter(f, this.settings.hazards[hz], null, `fell into the ${hz}`);
      }
    }
    for (const t of this.teleporters)
      if (t.to && Math.hypot(t.x - p.x, t.y - p.y) < TELEPORT_REACH && Math.abs(t.z - p.z) <= 1.5) {
        const dest = this.dests.get(t.to);
        if (!dest) continue;
        const z = this.standAt(dest.floor, dest.x, dest.y);
        const a = (dest.angle * Math.PI) / 180;
        this.placeAt(f, { x: dest.x + Math.cos(a) * 1.1, y: dest.y + Math.sin(a) * 1.1, z, angle: dest.angle }, 'bot-teleporter');
        this.effects.push({ kind: 'tele', x: p.x, y: p.y, z: z * UNIT, age: 0 });
        break;
      }
  }

  /** Bots pick things up by walking over them (the host decides). */
  private collectFor(f: Fighter): void {
    const p = f.p;
    const b = this.bots.get(f.slot);
    for (const pk of this.pickups) {
      if (pk.taken || Math.hypot(pk.x - p.x, pk.y - p.y) > PICKUP_REACH) continue;
      if (pk.z < p.z - MAX_STEP_UP - 0.01 || pk.z > p.z + PLAYER_HEIGHT) continue;
      const info = thingInfo(pk.type);
      if (info.weapon) {
        const bw = this.defs[info.weapon]?.base ?? info.weapon;
        if (b?.owned.has(bw)) continue;
        b?.owned.add(bw);
      } else if (pk.type === 'pickup_health') {
        if (f.health >= MAX_HEALTH) continue;
        f.health = Math.min(MAX_HEALTH, f.health + HEALTH_PACK);
      } else if (pk.type === 'pickup_armor') {
        if (f.armor >= ARMOR_VEST) continue;
        f.armor = ARMOR_VEST;
      } else if (pk.type === 'power_mega' || pk.type === 'power_health_bonus') {
        const s = this.settings.powerups[pk.type === 'power_mega' ? 'mega' : 'health_bonus'];
        if (f.health >= s.max) continue;
        f.health = Math.min(s.max, f.health + s.amount);
      } else if (pk.type === 'power_armor_bonus') {
        const s = this.settings.powerups.armor_bonus;
        f.armor = Math.min(s.max, f.armor + s.amount);
      } else if (info.key) {
        this.shareKey(info.key);
      } else continue;
      this.pickupGone(pk);
      this.playAt('pickup', pk.x, pk.y);
      this.storyRunner.notify('pickup', { thing: pk.id });
    }
  }

  /** Keys are shared by everyone in a multiplayer game. */
  private shareKey(color: KeyColor): void {
    if (!this.keys.has(color)) {
      this.keys.add(color);
      this.hudKey = '';
    }
    if (this.net?.role === 'host') this.net.event({ k: 'key', color });
  }

  /** An item was taken in a multiplayer game: gone (and back later in deathmatch), and everyone told. */
  private pickupGone(pk: Pickup): void {
    const rules = this.versus ? this.match!.settings[this.mode as 'deathmatch' | 'team'] : null;
    if (rules?.weaponsStay && thingInfo(pk.type).weapon !== undefined) return;
    pk.taken = true;
    if (rules && !pk.dropped) this.itemBack.set(pk.id, this.time + rules.itemRespawn);
    if (this.net?.role === 'host') this.net.event({ k: 'pk', id: pk.id, taken: true });
  }

  /** Deathmatch items coming back. */
  private tickItems(): void {
    if (!this.itemBack.size) return;
    for (const [id, when] of this.itemBack) {
      if (this.time < when) continue;
      this.itemBack.delete(id);
      const pk = this.pickups.find((x) => x.id === id);
      if (!pk) continue;
      pk.taken = false;
      this.effects.push({ kind: 'tele', x: pk.x, y: pk.y, z: pk.z * UNIT, age: 0 });
      this.playAt('teleport', pk.x, pk.y);
      this.net?.event({ k: 'pk', id, taken: false });
    }
  }

  // ------------------------------------------------------------ online (src/net)

  /** A fighter's state, for the others. */
  private ownState(f: Fighter): NetState {
    const p = f.p;
    const mine = f === this.me;
    return {
      s: f.slot,
      x: r3(p.x),
      y: r3(p.y),
      z: r2(p.z),
      yaw: r3(p.yaw),
      pitch: r2(p.pitch),
      w: ALL_WEAPON_IDS.indexOf(mine ? this.weapon : f.weapon),
      hp: Math.max(0, Math.round(mine ? this.health : f.health)),
      ar: Math.round(mine ? this.armor : f.armor),
      d: f.dead ? 1 : 0,
      m: mine ? (this.bob.amount > 0.3 ? 1 : 0) : f.moving ? 1 : 0,
      n: mine ? this.shots : f.shots,
    };
  }

  /** Send what the others need, a few times a second. */
  private tickNet(dt: number): void {
    const net = this.net;
    if (!net) return;
    this.netTimer -= dt;
    if (this.netTimer > 0) return;
    if (net.role === 'guest') {
      this.netTimer = 1 / 20;
      net.state(this.ownState(this.me));
      return;
    }
    this.netTimer = 1 / 15;
    // A guest dead for a moment with no word of how: its death counts all the same.
    for (const [f, t] of this.netTrust) if (t.dead && !f.left && this.netNow() - t.deadAt > 0.5) this.countDeath(f);
    const e: NetEnemy[] = [];
    this.enemies.forEach((en) => {
      if (!((en.awake && en.mode !== 'dead') || en.modeTime < 1.5)) return;
      const att = en.attack ? en.def.attacks.indexOf(en.attack) : -1;
      e.push([
        en.id,
        r3(en.x),
        r3(en.y),
        r2(en.z),
        r2(en.yaw),
        ENEMY_MODES.indexOf(en.mode),
        r2(en.modeTime),
        (att + 1) * 100 + en.step,
        r2(en.walk),
        Math.round(en.health),
      ]);
    });
    const fx: NetSnapshot['fx'] = [];
    for (const x of this.effects)
      // (Paintball Mode's balls in flight stay on the shooter's screen: a guest would see them stand still.)
      if (!this.fxSent.has(x) && x.kind !== 'pballb' && x.kind !== 'pballg') {
        this.fxSent.add(x);
        fx.push([x.kind, r2(x.x), r2(x.y), r2(x.z)]);
      }
    const snap: NetSnapshot = {
      t: r2(this.time),
      f: this.fighters.filter((f) => !f.left).map((f) => this.ownState(f)),
      e,
      r: this.rockets.map((r) => [
        r2(r.x),
        r2(r.y),
        r2(r.z),
        SHOT_KINDS.indexOf(r.kind ?? 'rocket'),
        r2(r.vx),
        r2(r.vy),
        ...(r.weapon && this.defs[r.weapon]?.thrown ? [ALL_WEAPON_IDS.indexOf(r.weapon)] : []),
      ]),
      b: this.fireballs.map((b) => [r2(b.x), r2(b.y), r2(b.z), b.rocket ? 1 : b.bolt ? 2 : 0]),
      fx,
      snd: this.netSounds.splice(0, 40),
    };
    // Doors and lifts while they move, and all of them once a second (for a guest who came in late or lost a snapshot).
    const all = this.time >= this.worldAt;
    if (all) this.worldAt = this.time + 1;
    if (all || this.time - this.doorsMoved < 0.6) snap.d = this.doors.map((d) => r3(d.open));
    if (all || this.time - this.liftsMoved < 0.6) snap.l = this.lifts.map((l) => r2(l.pos));
    if (this.time >= this.statusAt && this.match) {
      this.statusAt = this.time + 0.5;
      snap.ms = this.match.status();
    }
    this.netSounds.length = 0;
    net.snapshot(snap);
  }

  /** Host: a guest's state arrived. */
  onNetState(from: number, st: NetState): void {
    const f = this.fighter(from);
    // NET: a player who joined during the map is in once their game sends its first state.
    if (f && this.joining.has(f) && st.s === from) {
      this.joining.delete(f);
      f.left = false;
      f.body.solid = true;
      const text = `${f.name} joined the game.`;
      this.onAnnounce(text);
      this.net?.event({ k: 'msg', text });
    }
    if (!f || f.kind !== 'remote' || f.left || st.s !== from) return;
    // Inside the map, whatever a buggy or changed copy of the game says.
    const s = this.space;
    const x = Math.min(s.width, Math.max(0, st.x));
    const y = Math.min(s.height, Math.max(0, st.y));
    const z = Math.min(s.maxHeight + 8, Math.max(s.minHeight - 8, st.z));
    // Where the host believes it is: what it takes, uses, hits or reaches is checked against that.
    this.moveTrust(f, x, y, z, st.d === 1);
    // Drawn, hit and dead where and as the host believes.
    const t = this.trustOf(f);
    this.applyFighterState(f, { ...st, x: t.x, y: t.y, z: t.z, d: t.dead ? 1 : 0 });
    // Events that came from further away than the guest was: try them again now.
    if (this.heldEvents.some((h) => h.f === f)) {
      const again = this.heldEvents.filter((h) => h.f === f);
      this.heldEvents = this.heldEvents.filter((h) => h.f !== f);
      for (const h of again) this.onNetEvent(from, h.ev, h.at);
    }
  }

  private applyFighterState(f: Fighter, st: NetState): void {
    // Seen for the first time: put there. After that, glide (placeAt clears the goal, so the goal cannot tell).
    const first = !this.netSeen.has(f);
    this.netSeen.add(f);
    const goal = { x: st.x, y: st.y, z: st.z, yaw: st.yaw, pitch: st.pitch };
    f.weapon = ALL_WEAPON_IDS[st.w] ?? 'pistol';
    f.health = st.hp;
    f.armor = st.ar;
    f.moving = st.m === 1;
    const wasDead = f.dead;
    f.dead = st.d === 1;
    f.body.solid = !f.dead;
    // Back at a start (or just seen for the first time): no gliding across the map.
    if (first || (wasDead && !f.dead)) this.placeAt(f, { x: st.x, y: st.y, z: st.z, angle: (st.yaw * 180) / Math.PI });
    f.goal = goal;
    if (wasDead !== f.dead) f.deadTime = 0;
    if (this.runsWorld && f.kind === 'remote') {
      // Host: a guest's death counts once the host believes it dead (with its word of how, if that came: else see tickNet); coming back starts a new life.
      if (f.dead && this.deathNews.has(f)) this.countDeath(f);
      else if (!f.dead) this.deathCounted.delete(f);
    }
    if (st.n !== f.shots) {
      if (!first) {
        f.shotAge = 0;
        this.playShot(f.weapon, f.p);
        if (!isMelee(f.weapon) && !this.defs[f.weapon]?.quiet && this.runsWorld) this.noise = true;
      }
      f.shots = st.n;
    }
  }

  /** Guest: the host's snapshot arrived. */
  onNetSnapshot(snap: NetSnapshot): void {
    for (const st of snap.f) {
      if (st.s === this.me.slot) continue;
      const f = this.fighter(st.s);
      if (f) this.applyFighterState(f, st);
    }
    const byId = new Map(this.enemies.map((e) => [e.id, e]));
    for (const [id, x, y, z, yaw, mode, modeTime, step, walk, health] of snap.e) {
      const e = byId.get(id);
      if (!e) continue;
      this.enemyGoals.set(e, { x, y, z, yaw });
      const m = ENEMY_MODES[mode] ?? 'idle';
      if (m !== e.mode || Math.abs(modeTime - e.modeTime) > 0.25) e.modeTime = modeTime;
      e.mode = m;
      const att = Math.floor(step / 100) - 1;
      e.attack = att >= 0 ? (e.def.attacks[att] ?? null) : null;
      e.step = step % 100;
      e.walk = walk;
      e.health = health;
      e.awake = true;
      e.body.solid = m !== 'dead';
      if (Math.hypot(e.x - x, e.y - y) > 3) {
        e.x = x;
        e.y = y;
        e.z = z;
      }
    }
    if (snap.d) {
      let moved = false;
      snap.d.forEach((open, i) => {
        const d = this.doors[i];
        if (d && d.open !== open) {
          d.open = open;
          d.target = open > 0 ? 1 : 0;
          moved = true;
        }
      });
      if (moved) this.updateBlockers();
    }
    if (snap.l) {
      const before = this.lifts.map((l) => l.pos);
      snap.l.forEach((pos, i) => {
        const l = this.lifts[i];
        if (l) l.pos = l.target = pos;
      });
      this.carryRiders(before);
    }
    this.rockets = snap.r.map(([x, y, z, k, vx, vy, w]) => ({
      x,
      y,
      z,
      vx: vx ?? 0,
      vy: vy ?? 0,
      vz: 0,
      age: 0,
      flown: 0,
      owner: -1,
      kind: SHOT_KINDS[k ?? 0] ?? 'rocket',
      ...(w !== undefined && ALL_WEAPON_IDS[w] ? { weapon: ALL_WEAPON_IDS[w] } : {}),
    }));
    this.fireballs = snap.b.map(([x, y, z, style]) => ({
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      damage: 0,
      ...(style === 1 ? { rocket: true } : style === 2 ? { bolt: true } : {}),
    }));
    // At most a few hundred effects: while this tab is in the background the game does not step, but snapshots still come.
    for (const [kind, x, y, z] of snap.fx) if (this.effects.length < MAX_NET_EFFECTS) this.effects.push({ kind: kind as Effect['kind'], x, y, z, age: 0 });
    for (const [id, x, y] of snap.snd) this.playAt(id as SoundId, x, y, false);
    if (snap.ms && this.match) this.match.remote = snap.ms;
  }

  /** An event from another computer (`from`: their slot; for guests, the host's). `heldAt`: it waited for the guest's state (guestNear). */
  onNetEvent(from: number, ev: NetEvent, heldAt = -1): void {
    // Only what the other side may say: guests tell the host what they did; the host tells guests what happened.
    if (!ev || (this.guest ? from !== 0 || !HOST_EVENTS.has(ev.k) : !GUEST_EVENTS.has(ev.k))) return;
    const f = this.fighter(from);
    if (!this.guest) {
      // At the host: from a guest's own fighter, still in the game, doing things where it is (not across the map).
      if (!f || f.kind !== 'remote' || f.left) return;
      if (ev.k === 'use' && !this.guestNear(f, ev, heldAt, ev.x, ev.y, NET_REACH - 1, (this.netTrust.get(f)?.z ?? ev.z) + EYE_HEIGHT)) return;
    }
    switch (ev.k) {
      // ---- at the host, from a guest
      case 'hit': {
        if (!f) return;
        // No more than its weapon does, no faster than it fires, and only what it could see from where it is.
        const e = ev.what === 'enemy' ? this.enemies.find((x) => x.id === ev.id) : undefined;
        const b = ev.what === 'barrel' ? this.barrels.find((x) => x.id === ev.id && !x.gone) : undefined;
        const t = ev.what === 'enemy' || ev.what === 'barrel' ? undefined : this.fighter(Number(ev.id));
        const at = e
          ? { x: e.x, y: e.y, z: e.z, h: e.def.height, r: e.def.radius }
          : b
            ? { x: b.x, y: b.y, z: b.z, h: BARREL_H, r: BARREL_R }
            : t && t !== f
              ? { ...(t === this.me ? this.player : t.p), h: PLAYER_HEIGHT, r: PLAYER_RADIUS }
              : null;
        if (!at) return;
        const a = this.guestHit(f, ev.w, ev.s, ev.a, (e ?? b ?? t)!, at.x, at.y, at.z, at.h, at.r);
        if (a < 0) return this.holdEvent(f, ev, heldAt);
        if (!a) return;
        if (e) {
          this.hurtEnemy(e, a, f);
          // A guest's Weapon Studio weapon pushes and staggers on the host, as the host's own do.
          this.studioImpact(ALL_WEAPON_IDS.includes(ev.w as WeaponId) ? this.defs[ev.w as WeaponId] : undefined, e, e.x - f.p.x, e.y - f.p.y, f);
        } else if (b) this.hurtBarrel(b, a, false, f.slot);
        else if (t) this.hurtFighter(t, a, f, ev.how);
        return;
      }
      case 'rocket':
        if (!f) return;
        {
          // A guest's shot: the host flies it, with the host's own numbers for that weapon (only one whose shots fly).
          // A weapon it has (none named, or an unknown one: no shot), no faster than it fires, not too many in the air.
          const def = ev.w && ALL_WEAPON_IDS.includes(ev.w) ? this.defs[ev.w] : null;
          if (!def?.projectile) return;
          let mine = 0;
          for (const r of this.rockets) if (r.owner === f.slot) mine++;
          const t = this.trustOf(f);
          const sp = Math.hypot(ev.vx, ev.vy, ev.vz * UNIT);
          if (mine >= NET_ROCKETS_MAX || !(sp > 0) || !this.guestFired(f, t, def.id, null)) return;
          f.shotAge = 0;
          // The guest's damage boost, only with a damage power-up the host saw it take, and no more than that gives.
          const boost =
            Number.isFinite(ev.b) && this.guestHas(t, 'damage') ? Math.min(Math.max(1, ev.b!), Math.max(1, this.settings.powerups.damage.amount)) : 1;
          // From where the host believes its eyes are, the way it aimed, at the weapon's own speed.
          this.rockets.push(
            this.makeShot(def, f.slot, { x: t.x, y: t.y, z: t.z + EYE_HEIGHT }, { x: ev.vx / sp, y: ev.vy / sp, z: ev.vz / sp }, ev.p ?? 1, boost),
          );
        }
        this.noise = true;
        return;
      case 'use':
        if (!f) return;
        // At the height the host believes it is (not the one it says).
        this.tryUse({ ...f.p, x: ev.x, y: ev.y, z: this.netTrust.get(f)?.z ?? f.p.z, yaw: ev.yaw }, (text) => this.net?.event({ k: 'msg', text }, from), false);
        return;
      case 'take': {
        const pk = this.pickups.find((x) => x.id === ev.id);
        // Only an item the guest stands next to.
        if (!f || !pk || pk.taken || !this.guestNear(f, ev, heldAt, pk.x, pk.y, NET_REACH, pk.z + 1)) return;
        const key = thingInfo(pk.type).key;
        this.net?.event({ k: 'give', id: pk.id }, from);
        if (key) this.shareKey(key);
        // What it now has to shoot with (and how fast it may run).
        this.guestTook(f, pk);
        this.pickupGone(pk);
        this.storyRunner.notify('pickup', { thing: pk.id });
        return;
      }
      case 'died':
        // Counted once per life, when the guest's own state shows it dead too (an "I died" sent while alive is never counted).
        if (!f || this.deathCounted.has(f)) return;
        this.deathNews.set(f, { by: ev.by, how: ev.how, at: this.time });
        if (f.dead) this.countDeath(f);
        return;
      case 'story': {
        // A guest used, read or took something: the map's events for it run here, and an artifact that is a key works for everyone.
        const u = this.usables.find((x) => x.id === ev.id);
        const w = u ? null : this.wallItems.find((x) => x.id === ev.id);
        const at = u ? { x: u.x, y: u.y, z: u.z + 2 } : w ? { x: w.x + 0.5 + w.dx * 0.4, y: w.y + 0.5 + w.dy * 0.4, z: w.z + 2 } : null;
        if (!f || !at || !this.guestNear(f, ev, heldAt, at.x, at.y, NET_REACH, at.z)) return;
        if (ev.how === 'artifact') {
          if (!u?.artifact?.collect) return;
          if (u.artifact.key) this.shareKey(u.artifact.key);
        }
        this.storyRunner.notify(ev.how, { thing: ev.id });
        return;
      }
      case 'heal': {
        // A guest uses a health station: the host keeps what each one holds.
        const w = this.wallItems.find((x) => x.id === ev.id && x.kind === 'medic');
        if (!f || !w || !this.guestNear(f, ev, heldAt, w.x + 0.5 + w.dx * 0.4, w.y + 0.5 + w.dy * 0.4, NET_REACH, w.z + 2)) return;
        this.stationUsed(w, Math.max(0, Math.min(w.charge ?? 0, ev.need, MAX_HEALTH)), from);
        return;
      }
      case 'exit':
        if (this.mode === 'coop' && f) {
          // Only a guest at an exit ends the map (the nearest one to where the host believes it is).
          const at = this.netTrust.get(f) ?? f.goal ?? f.p;
          const pad = [...this.exits].sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y))[0];
          if (pad && this.guestNear(f, ev, heldAt, pad.x, pad.y, NET_REACH, pad.z + 1)) this.finish();
        }
        return;
      case 'noise':
        this.noise = true;
        return;
      case 'help': {
        // NET: a guest revives a downed team mate standing next to it (spec §7.5): the host decides, once.
        const t = this.fighter(ev.slot);
        if (!f || f.dead || !t || t === f) return;
        const at = t === this.me ? this.player : t.p;
        if (!this.guestNear(f, ev, heldAt, at.x, at.y, REVIVE_REACH + 1, at.z + 1)) return;
        this.reviveMate(t, f);
        return;
      }
      case 'cp': {
        // CKRT (CKP-1), both ways. At a guest: the host says this is the team's checkpoint now. At the host: a guest says
        // it is on this one; it counts once the host sees the guest there (its state may be a step behind: it waits).
        const c = this.checkpoints.find((q) => q.id === ev.id);
        if (!c || this.mode !== 'coop' || !checkpointWins(c.n, this.checkpoint?.n ?? 0)) return;
        if (!this.guest) {
          if (!f) return;
          // Its state may be late or lost on the way (the host's idea of where it is follows at a run, at most ~3 cells a
          // state): near enough means within that of the pad, on its level. Not yet: it waits for the guest's next states.
          const z = c.lift ? c.lift.pos : c.z;
          const t = this.netTrust.get(f);
          if (!this.nearFighter(f, c.x, c.y, CHECKPOINT_NEAR + NET_REACH) || (t && Math.abs(t.z - z) > 3)) {
            this.holdEvent(f, ev, heldAt);
            return;
          }
        }
        this.teamCheckpoint(c);
        return;
      }
      // ---- at a guest, from the host
      case 'hurt':
        this.hurtBy = ev.by;
        this.hurtHow = ev.how;
        this.damage(ev.a);
        if (ev.kick && !this.dead) {
          this.player.vz = Math.max(this.player.vz, ev.kick);
          this.player.onGround = false;
        }
        return;
      case 'give': {
        this.asked.delete(ev.id);
        const pk = this.pickups.find((x) => x.id === ev.id);
        if (pk && this.takePickup(pk, false)) {
          if (!pk.dropped) this.itemsTaken++;
          this.onFlash('pickup');
        }
        return;
      }
      case 'pk': {
        const pk = this.pickups.find((x) => x.id === ev.id);
        if (!pk) return;
        if (!ev.taken && pk.taken) this.effects.push({ kind: 'tele', x: pk.x, y: pk.y, z: pk.z * UNIT, age: 0 });
        pk.taken = ev.taken;
        return;
      }
      case 'addpk': {
        if (this.pickups.some((x) => x.id === ev.id)) return;
        const info = thingInfo(ev.type);
        this.pickups.push({
          id: ev.id,
          type: ev.type,
          x: ev.x,
          y: ev.y,
          z: ev.z,
          sprite: ev.s ?? info.sprite,
          light: this.lightAt(ev.x, ev.y, ev.z),
          taken: false,
          amount: ev.amount,
          dropped: true,
          lift: this.liftUnder(ev.x, ev.y, ev.z),
        });
        return;
      }
      case 'enemy': {
        if (this.enemies.some((x) => x.id === ev.id)) return;
        const kind = ev.kind as EnemyId;
        if (!enemyDef(kind)) return;
        const e = makeEnemy(ev.id, kind, enemyStats(this.settings, kind, null, this.difficulty), ev.x, ev.y, ev.z, (ev.yaw * 180) / Math.PI, false);
        e.awake = true;
        e.mode = 'chase';
        this.enemies.push(e);
        if (kind === 'boss' || e.def.boss) this.bosses.set(ev.id, e.def.name);
        this.updateBodies();
        return;
      }
      case 'barrel': {
        const b = this.barrels.find((x) => x.id === ev.id);
        if (b && !b.gone) {
          b.gone = true;
          this.updateBodies();
        }
        return;
      }
      case 'show':
        this.showThing(ev.id);
        return;
      case 'hide':
        this.hideThing(ev.id);
        return;
      case 'light':
        this.ambient = ev.level;
        return;
      case 'note':
        if (ev.text) this.onMessage(ev.text);
        return;
      case 'sound':
        if (typeof ev.sound === 'string') this.eventSound(ev.sound);
        return;
      case 'doc':
        if (typeof ev.id === 'string' && ev.id) this.onRead(ev.id, null, false);
        return;
      case 'music':
        if (ev.asset === null || typeof ev.asset === 'string') void this.setMusicAsset(ev.asset);
        return;
      case 'seq':
        if (typeof ev.id === 'string' && ev.id) this.onStory(ev.id);
        return;
      case 'sw': {
        // A switch someone worked: the lever shows on or off here too.
        const s = this.switches.find((x) => x.id === ev.id);
        if (!s) return;
        s.on = ev.on === true;
        s.pressed = Number(ev.pressed) || 0;
        this.playAt(s.type === 'button' ? 'button' : 'lever', s.x + 0.5, s.y + 0.5, false);
        return;
      }
      case 'charge': {
        // What a health station holds (the host keeps it); `a`: the health this player got from it.
        const w = this.wallItems.find((x) => x.id === ev.id && x.kind === 'medic');
        if (!w) return;
        w.charge = Math.max(0, ev.left);
        w.tex = w.charge > 0 ? 'wall_medic_on' : 'wall_medic_off';
        if (ev.a === undefined) return;
        if (ev.a > 0 && !this.dead) this.healFrom(w, Math.min(ev.a, MAX_HEALTH - this.health));
        else if (ev.a <= 0) {
          this.play('empty');
          this.onMessage('The health station is empty.');
        }
        return;
      }
      case 'key':
        if (!this.keys.has(ev.color)) {
          this.keys.add(ev.color);
          this.onMessage(`The ${ev.color} key was found: it works for everyone.`);
          this.hudKey = '';
        }
        return;
      case 'msg':
        if (ev.text) this.onAnnounce(ev.text);
        return;
      case 'round':
        this.endRoundPowers();
        return;
      case 'talk':
        this.remoteTalk = ev.v ? { ...ev.v, holds: false, pause: false, remote: true } : null;
        this.onDialogue(this.remoteTalk);
        return;
      case 'up':
        this.standUp(ev.by, ev.hp);
        return;
      case 'refill':
        if (this.isGuest && !this.dead) this.refillSelf(ev.all ? 'all' : 'ammo');
        return;
      case 'sync':
        this.applySync(ev.s);
        return;
      case 'revive':
        this.respawnLocal();
        // Tell the host at once (not only at the next state, which may be a while if the game is held).
        if (!this.dead) this.net?.state(this.ownState(this.me));
        return;
      case 'finish':
        this.finish();
        return;
      case 'over':
        if (this.match) this.match.remote = ev.status;
        this.finish();
        return;
    }
  }

  /** One step of a multiplayer game: bots, items, the match clock, coming back, the network. */
  private tickMatch(dt: number): void {
    const m = this.match!;
    this.tickFighters(dt);
    // CKRT (CKP-7): co-op, the whole team down at once (shut in an arena, say): what an event shut behind them opens, and
    // shuts again when they walk back in, as Persistent World Respawn does alone. Never a fight nobody can get back to.
    if (this.mode === 'coop' && this.runsWorld) {
      const people = this.fighters.filter((f) => !f.left && f.kind !== 'bot');
      const wiped = people.length > 0 && people.every((f) => f.dead);
      if (wiped && !this.teamWiped) this.reopenLockIns();
      this.teamWiped = wiped;
      this.watchLockIns(wiped);
    }
    if (this.runsWorld) {
      this.tickItems();
      m.tick(dt);
      this.tickScale(dt);
      this.tickStuck();
    }
    if (this.dead && !this.finished) {
      this.deadFor += dt;
      const wait = this.respawnWait();
      // Co-op: back by itself. Deathmatch: press fire or Use (or wait a few more seconds).
      const press = this.controls.fire || this.useQueued || this.jumpQueued;
      if (this.deadFor >= wait && (this.mode === 'coop' || press || this.deadFor >= wait + 5)) this.respawnLocal();
      this.useQueued = false;
      this.jumpQueued = false;
    }
    this.tidyMatch();
    this.keepTrails();
    this.tickNet(dt);
    this.syncObjectiveFx();
  }

  /** A player left the online game: their fighter goes. */
  fighterLeft(slot: number): void {
    const f = this.fighter(slot);
    if (!f || f === this.me || f.left) return;
    f.left = true;
    f.dead = true;
    f.body.solid = false;
    for (const e of this.enemies) if (e.foe === f) e.foe = null;
    this.heldEvents = this.heldEvents.filter((h) => h.f !== f);
    this.deathNews.delete(f);
    this.netTrust.delete(f);
  }

  // ------------------------------------------------------------ NET builder (spec §7): join, revive, scale

  /**
   * Someone joined the map being played (spec §7.2). Host: their fighter comes in where lateSpawn says (it stays out
   * of the game, left alone by enemies, until their own game sends its first state); returns that place and the
   * catch-up for them. Guests: the fighter appears (the host's snapshots place it). Null: nothing to do.
   */
  fighterJoined(entry: RosterEntry): { spawn: { x: number; y: number; z: number; angle: number }; sync: NetEvent } | null {
    if (!this.match || entry.slot === this.me.slot || this.finished) return null;
    const old = this.fighter(entry.slot);
    if (old && !old.left && old.name === entry.name) return null;
    const host = this.runsWorld;
    const f = makeFighter(entry.slot, entry.name, entry.color, entry.team, entry.bot && host ? 'bot' : 'remote');
    if (old) {
      // A slot used again (someone left, someone else came): a new fighter, nothing carried over.
      this.fighters = this.fighters.filter((x) => x !== old);
      this.netTrust.delete(old);
      this.deathNews.delete(old);
      this.heldEvents = this.heldEvents.filter((h) => h.f !== old);
      for (const e of this.enemies) if (e.foe === old) e.foe = null;
    }
    this.bots.delete(entry.slot);
    this.fighters.push(f);
    this.fighters.sort((a, b) => a.slot - b.slot);
    this.updateBodies();
    if (!host) return null;
    const at = this.lateSpawn(f);
    this.placeAt(f, at, 'late-join');
    if (entry.bot) {
      this.bots.set(f.slot, makeBot(entry.skill ?? this.match.settings.bots.skill, []));
      this.kitBot(f);
      return null;
    }
    f.left = true;
    f.body.solid = false;
    this.joining.add(f);
    return { spawn: { x: at.x, y: at.y, z: at.z, angle: at.angle }, sync: { k: 'sync', s: this.syncNow() } };
  }

  /**
   * Where a player joining the map in progress comes in (spec §7.2): co-op beside the host; deathmatch at a start
   * away from everyone; team at one of their team's starts; horde at a start no enemy is near. Never inside a wall,
   * a player or an enemy.
   */
  private lateSpawn(f: Fighter): { x: number; y: number; z: number; floor: number; angle: number } {
    if (this.mode === 'coop') {
      // CKRT (CKP-6): at the team's checkpoint when one was reached (owner checkpoint spec 4.5), else beside the host.
      const s = this.checkpointSpot(f) ?? this.spotNearMate(f);
      if (s) return s;
    }
    if (this.mode === 'horde') {
      const free = this.starts.filter((s) => !this.crowded(s.x, s.y, s.z, f, 3));
      if (free.length) return free[Math.floor(this.rand() * free.length)];
      const found = findPlayerStart(this.level);
      const main = found ? { x: found.thing.x, y: found.thing.y } : null;
      const near = main ? this.spotNear(main.x, main.y, this.level.floors.indexOf(found!.floor), f, 3) : null;
      if (near) return near;
    }
    return this.pickStart(f);
  }

  /** Co-op: where a player comes back (spec §7.5): the checkpoint reached, else beside the host; else as before (a start). */
  private respawnSpot(f: Fighter): { x: number; y: number; z: number; floor: number; angle: number } {
    if (this.mode === 'coop' && this.match?.settings.coop.revive && this.match.downable(f)) {
      const cp = this.checkpointSpot(f);
      if (cp) return cp;
      const s = this.spotNearMate(f);
      if (s) return s;
    }
    return this.pickStart(f);
  }

  /** Is anyone (a player up, or an enemy alive) within `r` cells of (x, y)? */
  private crowded(x: number, y: number, z: number, not: Fighter, r: number): boolean {
    for (const e of this.enemies) if (e.mode !== 'dead' && Math.hypot(e.x - x, e.y - y) < r && Math.abs(e.z - z) < 4) return true;
    for (const o of this.fighters) {
      if (o === not || o.dead || o.left) continue;
      const p = o === this.me ? this.player : o.p;
      if (Math.hypot(p.x - x, p.y - y) < Math.min(r, 0.8)) return true;
    }
    return false;
  }

  /**
   * CKRT: co-op, where a player comes in or back at the team's checkpoint: on its pad facing its way, or beside it (within
   * 2.5 cells, where the host takes a guest's comeback) when someone or an enemy stands on it, so two players dying at
   * once do not come back inside each other. Null: no checkpoint reached yet.
   * CKP-26: players down at the same time come back in slot order, each game working its own player's spot out alone
   * (the others still look down in it): the lowest slot down on the pad, the next ones on the spots beside it, one each.
   */
  private checkpointSpot(f: Fighter): { x: number; y: number; z: number; floor: number; angle: number } | null {
    const cp = this.checkpoint && this.mode === 'coop' ? this.checkpoints.find((c) => c.id === this.checkpoint!.id) : undefined;
    if (!cp) return null;
    const z = cp.lift ? cp.lift.pos : cp.z;
    // (This player's own body is not in its way: the local player's is playerBody.)
    const self = f === this.me ? this.playerBody : f.body;
    const rank = this.fighters.filter((o) => o !== f && o.dead && !o.left && o.slot < f.slot).length;
    if (!rank && !this.crowded(cp.x, cp.y, z, f, 0.8) && this.standClear(cp.x, cp.y, z, self)) return { x: cp.x, y: cp.y, z, floor: cp.floor, angle: cp.angle };
    // (Spot `rank` beside it, so the one before in slot order, finding the pad taken, has spot 0 to itself.)
    const spots = this.spotsBeside(cp, f, self);
    const s = spots[Math.min(rank, spots.length - 1)];
    if (s) return { ...s, floor: cp.floor, angle: cp.angle };
    // (Block 3 part 2.4: nowhere free around it: the caller puts the player beside a team mate, never inside something.)
    const free = this.clearAround(cp, self);
    return free && Math.hypot(free.x - cp.x, free.y - cp.y) <= 2.5 ? { ...free, floor: cp.floor, angle: cp.angle } : null;
  }

  /**
   * CKRT (CKP-26): free spots beside checkpoint `c` for player `f`: within 2.5 cells, in sight of it, not on a hurting floor
   * or in a doorway, nobody and no enemy there; nearest first, in the same order in every game.
   */
  private spotsBeside(c: CheckpointPad, f: Fighter, self?: Body): { x: number; y: number; z: number }[] {
    const floor = this.level.floors[c.floor];
    if (!floor) return [];
    const z0 = c.lift ? c.lift.pos : c.z;
    const cx = Math.floor(c.x);
    const cy = Math.floor(c.y);
    const out: { x: number; y: number; z: number; d: number }[] = [];
    for (let ty = cy - 2; ty <= cy + 2; ty++)
      for (let tx = cx - 2; tx <= cx + 2; tx++) {
        if ((tx === cx && ty === cy) || tx < 0 || ty < 0 || tx >= floor.width || ty >= floor.height) continue;
        const cell = floor.cells[ty * floor.width + tx];
        if (cell.kind !== 'floor' || floorHazard(cell) || cell.door || cell.window) continue;
        const sx = tx + 0.5;
        const sy = ty + 0.5;
        const d = Math.hypot(sx - c.x, sy - c.y);
        if (d > 2.5) continue;
        const z = standHeight(this.space, c.floor, sx, sy);
        if (!this.standClear(sx, sy, z, self) || this.crowded(sx, sy, z, f, 0.8)) continue;
        if (!this.lineClear(c.x, c.y, z0 + EYE_HEIGHT, sx, sy, z + EYE_HEIGHT)) continue;
        out.push({ x: sx, y: sy, z, d });
      }
    return out.sort((a, b) => a.d - b.d).map(({ x, y, z }) => ({ x, y, z }));
  }

  /**
   * CKRT: can a player stand with feet at (x, y, z): room for their body (walls, a closed door, the ceiling) and no solid
   * object, enemy or other player there? `self`: the body being placed (not in its own way).
   */
  private standClear(x: number, y: number, z: number, self?: Body): boolean {
    if (!Number.isFinite(z) || !this.mover.probe(x, y, z)) return false;
    for (const b of this.bodies) {
      if (!b.solid || b === self) continue;
      if (Math.hypot(b.x - x, b.y - y) < b.r + PLAYER_RADIUS - 0.02 && b.z < z + PLAYER_HEIGHT && b.z + b.h > z) return false;
    }
    return true;
  }

  /**
   * CKRT (block 3 part 2.4): where to stand at checkpoint `c`: on it, or the nearest free floor within 3 cells on its
   * floor, in sight of it (not through a wall), not on a hurting floor or in a doorway. Null: nowhere.
   */
  private clearAround(c: CheckpointPad, self?: Body): { x: number; y: number; z: number } | null {
    const z0 = c.lift ? c.lift.pos : c.z;
    if (this.standClear(c.x, c.y, z0, self)) return { x: c.x, y: c.y, z: z0 };
    const floor = this.level.floors[c.floor];
    if (!floor) return null;
    const cx = Math.floor(c.x);
    const cy = Math.floor(c.y);
    let best: { x: number; y: number; z: number } | null = null;
    let bestD = Infinity;
    for (let r = 1; r <= 3 && !best; r++)
      for (let ty = cy - r; ty <= cy + r; ty++)
        for (let tx = cx - r; tx <= cx + r; tx++) {
          if (Math.max(Math.abs(tx - cx), Math.abs(ty - cy)) !== r || tx < 0 || ty < 0 || tx >= floor.width || ty >= floor.height) continue;
          const cell = floor.cells[ty * floor.width + tx];
          if (cell.kind !== 'floor' || floorHazard(cell) || cell.door) continue;
          const sx = tx + 0.5;
          const sy = ty + 0.5;
          const z = standHeight(this.space, c.floor, sx, sy);
          if (!this.standClear(sx, sy, z, self) || !this.lineClear(c.x, c.y, z0 + EYE_HEIGHT, sx, sy, z + EYE_HEIGHT)) continue;
          const d = Math.hypot(sx - c.x, sy - c.y);
          if (d < bestD) {
            bestD = d;
            best = { x: sx, y: sy, z };
          }
        }
    return best;
  }

  /** Open floor beside the host (or another person up), for a co-op player coming in or back. Null: nobody to stand by. */
  private spotNearMate(f: Fighter): { x: number; y: number; z: number; floor: number; angle: number } | null {
    const people = this.fighters.filter((o) => o !== f && !o.dead && !o.left && o.kind !== 'bot');
    const mate = people.find((o) => o.slot === 0) ?? people[0];
    if (!mate) return null;
    const p = mate === this.me ? this.player : mate.p;
    // Not before the host's place is known (a guest's game, before the first snapshot).
    if (mate !== this.me && !this.netSeen.has(mate) && this.guest) return null;
    const s = this.spotNear(p.x, p.y, bandAt(this.level, p.z + 1), f, 1.5, p.z + EYE_HEIGHT);
    return s ? { ...s, angle: Math.round((p.yaw * 180) / Math.PI) } : null;
  }

  /**
   * The nearest open floor to (x, y) on a floor, within 6 cells: walkable, no hurting floor, not in a wall, a door or
   * a window, nobody standing there and no enemy within `clear` cells, and (with `eye`) in sight of (x, y).
   */
  private spotNear(x: number, y: number, floorIndex: number, f: Fighter, clear: number, eye?: number) {
    const floor = this.level.floors[floorIndex];
    if (!floor) return null;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    let best: { x: number; y: number; z: number; floor: number; angle: number } | null = null;
    let bestD = Infinity;
    for (let r = 1; r <= 6 && !best; r++)
      for (let ty = cy - r; ty <= cy + r; ty++)
        for (let tx = cx - r; tx <= cx + r; tx++) {
          if (Math.max(Math.abs(tx - cx), Math.abs(ty - cy)) !== r || tx < 0 || ty < 0 || tx >= floor.width || ty >= floor.height) continue;
          const c = floor.cells[ty * floor.width + tx];
          if (c.kind !== 'floor' || floorHazard(c) || c.window || c.door) continue;
          const sx = tx + 0.5;
          const sy = ty + 0.5;
          const z = standHeight(this.space, floorIndex, sx, sy);
          // SPWN: room for the whole body and no solid object there (not only walls).
          if (!Number.isFinite(z) || !this.standClear(sx, sy, z, f === this.me ? this.playerBody : f.body)) continue;
          if (this.crowded(sx, sy, z, f, clear)) continue;
          if (eye !== undefined && !this.lineClear(x, y, eye, sx, sy, z + EYE_HEIGHT)) continue;
          const d = Math.hypot(sx - x, sy - y);
          if (d < bestD) {
            bestD = d;
            best = { x: sx, y: sy, z, floor: floorIndex, angle: 0 };
          }
        }
    return best;
  }

  /** Host: the map as it is now, for a player joining it in progress (spec §7.2, §7.4). */
  private syncNow(): NetSync {
    const placed = (id: string) => this.findThing(id) !== null;
    return {
      keys: [...this.keys],
      hidden: [...this.hiddenThings.keys()],
      taken: this.pickups.filter((pk) => pk.taken && !pk.dropped).map((pk) => pk.id),
      dead: this.enemies.filter((e) => e.mode === 'dead').map((e) => e.id),
      gone: this.barrels.filter((b) => b.gone).map((b) => b.id),
      sw: this.switches.map((w) => [w.id, w.on ? 1 : 0, r2(w.pressed)]),
      charge: this.wallItems.filter((w) => w.kind === 'medic').map((w) => [w.id, w.charge ?? 0]),
      light: this.ambient,
      cp: this.mode === 'coop' ? (this.checkpoint?.id ?? null) : null,
      enemies: this.enemies.filter((e) => e.mode !== 'dead' && !placed(e.id)).map((e) => [e.id, e.def.id, r3(e.x), r3(e.y), r2(e.z), r2(e.yaw)]),
      drops: this.pickups
        .filter((pk) => pk.dropped && !pk.taken)
        .map((pk) => [pk.id, pk.type, r3(pk.x), r3(pk.y), r2(pk.z), pk.amount ?? -1, pk.sprite !== thingInfo(pk.type).sprite ? pk.sprite : '']),
    };
  }

  /** Guest: catch up with the map as the host has it (joined in progress). */
  private applySync(y: NetSync): void {
    const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    const hide = new Set(ids(y.hidden));
    for (const [id, h] of [...this.hiddenThings])
      if (!hide.has(id)) {
        this.hiddenThings.delete(id);
        this.spawn(h.thing, h.floor, true);
      }
    for (const id of hide) this.hideThing(id);
    for (const k of ids(y.keys)) if (k === 'red' || k === 'blue' || k === 'yellow') this.keys.add(k);
    const taken = new Set(ids(y.taken));
    for (const pk of this.pickups) if (taken.has(pk.id)) pk.taken = true;
    const dead = new Set(ids(y.dead));
    for (const e of this.enemies)
      if (dead.has(e.id)) {
        e.mode = 'dead';
        e.modeTime = 99;
        e.health = 0;
        e.awake = false;
        e.body.solid = false;
      }
    const gone = new Set(ids(y.gone));
    for (const b of this.barrels) if (gone.has(b.id)) b.gone = true;
    if (Array.isArray(y.sw))
      for (const [id, on, pressed] of y.sw) {
        const w = this.switches.find((x) => x.id === id);
        if (w) {
          w.on = on === 1;
          w.pressed = Number(pressed) || 0;
        }
      }
    if (Array.isArray(y.charge))
      for (const [id, left] of y.charge) {
        const w = this.wallItems.find((x) => x.id === id && x.kind === 'medic');
        if (w && Number.isFinite(left)) {
          w.charge = Math.max(0, left);
          w.tex = w.charge > 0 ? 'wall_medic_on' : 'wall_medic_off';
        }
      }
    if (y.light === null || Number.isFinite(y.light)) this.ambient = y.light;
    const cp = typeof y.cp === 'string' ? this.checkpoints.find((c) => c.id === y.cp) : undefined;
    // (Never a lower one than this player has: CKP-1.)
    if (cp && checkpointWins(cp.n, this.checkpoint?.n ?? 0)) this.setCheckpoint({ n: cp.n, id: cp.id, save: null });
    if (Array.isArray(y.enemies))
      for (const [id, kind, x, yy, z, yaw] of y.enemies) this.onNetEvent(0, { k: 'enemy', id, kind, x, y: yy, z, yaw });
    if (Array.isArray(y.drops))
      for (const [id, type, x, yy, z, amount, sprite] of y.drops)
        this.onNetEvent(0, { k: 'addpk', id, type: type as ThingType, x, y: yy, z, ...(amount >= 0 ? { amount } : {}), ...(sprite ? { s: sprite } : {}) });
    this.updateBodies();
    this.hudKey = '';
    this.updateHud();
  }

  /** Co-op and horde: a downed team mate (a person or a bot) within reach of this player (null: none), as the match says. */
  private downedNear(): Fighter | null {
    if (!this.match || this.dead || !this.match.reviveOn()) return null;
    const p = this.player;
    let best: Fighter | null = null;
    let bestD = REVIVE_REACH;
    let down: Set<number> | null = null;
    for (const f of this.fighters) {
      if (f === this.me || f.left || !f.dead) continue;
      const d = Math.hypot(f.p.x - p.x, f.p.y - p.y);
      if (d >= bestD || Math.abs(f.p.z - p.z) > 2) continue;
      down ??= new Set(this.match.status().scores.filter((l) => l.down !== undefined).map((l) => l.slot));
      if (!down.has(f.slot)) continue;
      best = f;
      bestD = d;
    }
    return best;
  }

  /** Host: team mates who are down and can still be revived (for bots, which go to revive them). */
  private downedMates(): Fighter[] {
    if (!this.match?.reviveOn()) return [];
    return this.fighters.filter((f) => f.dead && !f.left && f.deadTime < DOWNED_SECONDS && this.match!.downable(f));
  }

  /** Use beside a downed team mate revives them (the host decides; a guest asks it). True: Use was for that. */
  private tryRevive(): boolean {
    const mate = this.downedNear();
    if (!mate) return false;
    if (this.isGuest) this.net!.event({ k: 'help', slot: mate.slot });
    else this.reviveMate(mate, this.me);
    return true;
  }

  /** Host: `by` (a person or a bot) revives `t` (a person or a bot) where it lies, once (not themselves, not after the wait, not twice). */
  private reviveMate(t: Fighter, by: Fighter): boolean {
    if (!this.match || t === by || by.dead || by.left || !t.dead || t.left || !this.match.downable(t)) return false;
    if (t.deadTime > DOWNED_SECONDS + NET_LAG) return false;
    if (t === this.me) this.standUp(by.slot, REVIVE_HEALTH);
    else if (t.kind === 'remote') {
      const tr = this.trustOf(t);
      if (tr.up) return false;
      tr.up = true;
      this.net?.event({ k: 'up', by: by.slot, hp: REVIVE_HEALTH }, t.slot);
    } else if (t.kind === 'bot') {
      // A bot gets up where it lies (everyone sees it in the next snapshot).
      t.dead = false;
      t.deadTime = 0;
      t.respawnIn = 0;
      t.health = REVIVE_HEALTH;
      t.body.solid = true;
      this.settleRevived(t);
      const b = this.bots.get(t.slot);
      if (b) {
        b.foe = null;
        b.goal = null;
      }
    } else return false;
    const text = `${by.name} revived ${t.name}.`;
    this.onAnnounce(text);
    this.net?.event({ k: 'msg', text });
    return true;
  }

  /** This player was revived where they lie, by the player in slot `by`, with `hp` health. */
  private standUp(by: number, hp: number): void {
    if (!this.dead || this.finished || !this.match) return;
    this.dead = false;
    this.deadFor = 0;
    this.me.deadTime = 0;
    this.settleRevived(this.me);
    this.health = Math.max(1, Math.min(MAX_HEALTH, Math.round(hp) || REVIVE_HEALTH));
    this.hurtBy = -1;
    this.controls.fire = false;
    this.useQueued = false;
    this.cooldown = 0.3;
    this.syncPlayerBody();
    this.play('pickup');
    const who = this.fighter(by);
    this.onMessage(`${who && who !== this.me ? who.name : 'A team mate'} revived you.`);
    this.hudKey = '';
    this.updateHud();
    // Tell the host at once.
    if (this.isGuest) this.net!.state(this.ownState(this.me));
  }

  /**
   * Host: co-op and horde enemies a little tougher for each extra person (spec §7.3), the same for every enemy,
   * those that come in later too; again when someone joins or leaves. Bots do not count.
   */
  private tickScale(dt: number): void {
    if (!this.match || (this.mode !== 'coop' && this.mode !== 'horde')) return;
    this.scaleIn -= dt;
    if (this.scaleIn > 0) return;
    this.scaleIn = 0.25;
    const k = enemyScale(this.match.settings, this.mode, this.match.people(), 'health');
    for (const e of this.enemies) {
      if (e.mode === 'dead') continue;
      let base = this.healthBase.get(e);
      if (base === undefined) {
        base = e.stats.health;
        this.healthBase.set(e, base);
      }
      const max = Math.max(1, Math.round(base * k));
      if (max === e.stats.health) continue;
      e.health = Math.max(1, Math.round((e.health * max) / Math.max(1, e.stats.health)));
      e.stats = { ...e.stats, health: max };
    }
  }

  /** How many times their own health enemies have now (1: not scaled), for tests and the automation API. */
  enemyHealthScale(): number {
    return this.match ? enemyScale(this.match.settings, this.mode, this.match.people(), 'health') : 1;
  }

  /** Everyone in a multiplayer game, for tests and the automation API. */
  matchInfo() {
    return {
      mode: this.mode,
      me: this.me.slot,
      status: this.match?.status() ?? null,
      fighters: this.fighters.map((f) => ({
        slot: f.slot,
        name: f.name,
        kind: f.kind,
        x: f === this.me ? this.player.x : f.p.x,
        y: f === this.me ? this.player.y : f.p.y,
        health: f === this.me ? this.health : f.health,
        dead: f.dead,
        left: f.left,
        weapon: f === this.me ? this.weapon : f.weapon,
        owned: f.kind === 'bot' ? [...(this.bots.get(f.slot)?.owned ?? [])] : [],
        // How far its legs have gone (others' fighters: the walking pictures).
        walk: f.walk,
      })),
      enemies: this.enemies.filter((e) => e.mode !== 'dead').length,
      // What lies about: bodies, weapons and ammo dropped and not taken, effects (sparks, blood, smoke).
      bodies: this.enemies.filter((e) => e.mode === 'dead').length,
      drops: this.pickups.filter((pk) => pk.dropped && !pk.taken).length,
      effects: this.effects.length,
      // Rockets, plasma, arrows and bolts in the air.
      shots: this.rockets.length,
      online: this.net ? this.net.role : null,
      // NET builder: how many times their own health enemies have now (co-op and horde scaling: spec §7.3).
      enemyScale: this.enemyHealthScale(),
    };
  }

  /** The match for the HUD and the score table (null outside multiplayer). */
  matchStatus(): MatchStatus | null {
    return this.match?.status() ?? null;
  }

  /** Draw the other players and bots. */
  /** A person to talk to: the built-in person seen from the player's side, or the creator's sprite. */
  private drawNpc(u: Usable): void {
    const n = u.npc!;
    const light = Math.max(u.light, 0.35);
    // The side of them the camera sees (the player's eyes, or a cutscene camera).
    const toViewer = Math.atan2(this.view.y - u.y, this.view.x - u.x);
    const rel = Math.atan2(Math.sin(n.yaw - toViewer), Math.cos(n.yaw - toViewer));
    const k = Math.min(4, Math.round(Math.abs(rel) / (Math.PI / 4)));
    if (n.own) {
      // Their own picture (2026-12-10): a sheet with views (a Character Studio character) shows the side the camera sees,
      // mirrored for the other side, and talks while the player talks to them; a single picture or a sheet with no
      // views draws as before (its idle, front on).
      const talking = this.talk.active && this.talkingTo === u.id;
      const f = this.ownViewFrame(n.own, talking ? ['talk', ...IDLE] : IDLE, k, rel > 0, this.time);
      this.billboard(u.x, u.y, u.z * UNIT, u.size, f.tex ?? n.own, light, f.flip);
      return;
    }
    const frame = `idle_r${k}`;
    const look = n.creature ? (this.wholeSheets.get(n.creature) ?? enemySheet(n.creature)) : undefined;
    if (look && n.creature) {
      // A person from the creature library: its standing pictures, from the side the player sees.
      const i = look.frames.indexOf(frame);
      const tiles = look.tiles ?? 1;
      const y0 = u.z * UNIT - (look.size * (i >= 0 ? look.ground[i] : 1.5)) / TEX_SIZE;
      const flip = rel > 0 && k > 0 && k < 4;
      if (tiles > 1) this.tiledBillboard(u.x, u.y, y0, look.size, `enemy/${n.creature}/${frame}`, light, flip, 0, tiles);
      else this.billboard(u.x, u.y, y0, look.size, `enemy/${n.creature}/${frame}`, light, flip);
      return;
    }
    const sheet = FIGHTER_SHEET;
    const y0 = u.z * UNIT - (sheet.size * fighterGround(frame)) / TEX_SIZE;
    this.billboard(u.x, u.y, y0, sheet.size, `fighter/${n.color}/${frame}`, light, rel > 0 && k > 0 && k < 4);
  }

  private drawFighters(): void {
    for (const f of this.fighters) {
      if (f === this.me || f.left) continue;
      const { frame, flip } = fighterFrame(f, this.view.x, this.view.y);
      const sheet = FIGHTER_SHEET;
      const y0 = f.p.z * UNIT - (sheet.size * fighterGround(frame)) / TEX_SIZE;
      const light = Math.min(1.6, this.lightAt(f.p.x, f.p.y, f.p.z) + (f.shotAge < 0.1 ? 0.5 : 0));
      this.billboard(f.p.x, f.p.y, y0, sheet.size, `fighter/${fighterColor(f)}/${frame}`, Math.max(light, 0.3), flip);
    }
  }

  // ------------------------------------------------------------ quick save

  /** Can the game be saved now? Not while dead, after the exit, or during a cutscene. */
  canSave(): boolean {
    // (`busy`: also while a skipped cutscene's rest waits for a question's answer.)
    return !this.dead && !this.finished && !this.storyRunner.busy && !this.talk.active;
  }

  /** Everything that changes while playing this map, to come back to later (F5 / F9). Null when it cannot be saved now. */
  snapshot(): QuickSave | null {
    if (!this.canSave()) return null;
    const p = this.player;
    const enemyFields = ({ def: _d, stats: _s, body: _b, attack: _a, leap: _l, ...rest }: Enemy) => rest;
    return {
      level: this.level.id,
      time: this.time,
      playTime: this.playTime,
      player: { x: p.x, y: p.y, z: p.z, vz: p.vz, yaw: p.yaw, pitch: p.pitch, onGround: p.onGround, eyeZ: p.eyeZ },
      health: this.health,
      armor: this.armor,
      owned: [...this.owned],
      mags: { ...this.mags },
      reserve: { ...this.reserve },
      weapon: this.switchTo ?? this.weapon,
      keys: [...this.keys],
      backpack: this.backpack,
      // (PWR: -1 until the end of the round, -2 for the entire game.)
      powers: [...this.powers].map(([id, left]) => [id, left === Infinity ? (this.powerScope.get(id) === 'game' ? -2 : -1) : left] as [PowerId, number]),
      kills: this.kills,
      itemsTaken: this.itemsTaken,
      secrets: [...this.secretsFound],
      seen: this.seen.map((s) => s.slice()),
      mapRevealed: this.mapRevealed,
      ambient: this.ambient,
      hidden: [...this.hiddenThings.keys()],
      enemies: this.enemies.map((e) => ({ ...enemyFields(e), mode: e.mode === 'attack' ? 'chase' : e.mode })),
      hiddenEnemies: [...this.hiddenThings.values()].flatMap((h) => (h.enemy ? [{ ...enemyFields(h.enemy), mode: h.enemy.mode === 'attack' ? 'chase' : h.enemy.mode }] : [])),
      pickups: this.pickups.map((pk) => ({ ...pk, lift: pk.lift?.index ?? -1 })),
      doors: this.doors.map((d) => ({ floor: d.floor, x: d.x, y: d.y, open: d.open, target: d.target, wait: d.wait, held: d.held })),
      switches: this.switches.map((s) => ({ id: s.id, on: s.on })),
      lifts: this.lifts.map((l) => ({ floor: l.floor, x: l.cells[0]?.x, y: l.cells[0]?.y, pos: l.pos, target: l.target, wait: l.wait, held: l.held })),
      barrels: this.barrels.map((b) => ({ id: b.id, gone: b.gone, health: b.health, fuse: b.fuse })),
      torch: { on: this.torch.on, battery: this.torch.battery },
      air: this.air,
      stations: this.wallItems.filter((w) => w.kind === 'medic').map((w) => ({ id: w.id, charge: w.charge ?? 0 })),
      usables: this.usables.filter((u) => u.gone).map((u) => u.id),
      read: [...this.readThings],
      collected: [...this.collected],
      flags: [...this.flags],
      story: this.storyRunner.save(),
      ...(this.musicNow !== undefined ? { music: this.musicNow } : {}),
      ...(this.checkpoint ? { checkpoint: this.checkpoint } : {}),
      ...(this.objectivesDone ? { objectives: this.objectivesDone() } : {}),
    };
  }

  /**
   * Go back to a quick save of this map. False if it belongs to another map. SPWN (Phase 8): the saved spot is checked
   * against the map as it is now (settleRestored).
   */
  restore(save: QuickSave): boolean {
    if (!this.restoreSave(save)) return false;
    this.settleRestored();
    return true;
  }

  /** The quick save put back as it was kept (backToCheckpoint checks the spot itself). */
  private restoreSave(save: QuickSave): boolean {
    if (save.level !== this.level.id) return false;
    this.restart();
    // Objects shown or hidden by events since the start.
    const wanted = new Set(save.hidden);
    for (const [id, h] of [...this.hiddenThings])
      if (!wanted.has(id)) {
        this.hiddenThings.delete(id);
        this.spawn(h.thing, h.floor, true);
      }
    for (const id of save.hidden) this.hideThing(id);
    // ENM-16: an enemy an event hid comes back from the save as it was hidden (a body stays a body when shown again).
    for (const s of save.hiddenEnemies ?? []) {
      const e = this.hiddenThings.get(s.id)?.enemy;
      if (!e) continue;
      Object.assign(e, s);
      e.attack = null;
      e.leap = null;
      e.body.x = e.x;
      e.body.y = e.y;
      e.body.z = e.z;
    }
    const p = this.player;
    Object.assign(p, save.player);
    this.time = save.time;
    this.playTime = save.playTime;
    this.health = save.health;
    this.armor = save.armor;
    this.owned = new Set(save.owned.filter((w) => this.defs[w]));
    this.mags = { ...save.mags };
    this.reserve = { ...noAmmo(), ...save.reserve };
    this.weapon = this.defs[save.weapon] ? save.weapon : (this.owned.values().next().value ?? 'knife');
    this.needWeapons(this.owned);
    this.keys = new Set(save.keys);
    this.backpack = save.backpack;
    this.powers = new Map(save.powers.map(([id, left]) => [id, left < 0 ? Infinity : left]));
    this.powerScope = new Map(save.powers.flatMap(([id, left]) => (left < 0 ? [[id, left <= -2 ? 'game' : 'round'] as [PowerId, 'round' | 'game']] : [])));
    this.kills = save.kills;
    this.itemsTaken = save.itemsTaken;
    this.secretsFound = new Set(save.secrets);
    save.seen.forEach((s, i) => this.seen[i]?.set(s));
    this.mapRevealed = save.mapRevealed;
    this.ambient = save.ambient;
    for (const s of save.enemies) {
      const e = this.enemies.find((q) => q.id === s.id);
      if (!e) continue;
      Object.assign(e, s);
      e.attack = null;
      e.leap = null;
      e.body.x = e.x;
      e.body.y = e.y;
      e.body.z = e.z;
      e.body.solid = e.mode !== 'dead';
    }
    // CKRT: doors and lifts found by their place on the map, not their place in a list (older saves: the list).
    const liftOf = save.lifts.map((l, i) =>
      typeof l.x === 'number' ? this.lifts.find((q) => q.floor === l.floor && q.cells.some((c) => c.x === l.x && c.y === l.y)) : this.lifts[i],
    );
    // CKRT (CKP-28): the map's own pickups as the map is now (a game kept before the map was changed): each one taken or
    // not as kept, found by id; one no longer on the map stays gone, one added since lies there. Dropped ones (by an
    // enemy, given by an event) are not on the map: from the save.
    const keptPk = new Map(save.pickups.filter((pk) => !pk.dropped).map((pk) => [pk.id, pk]));
    this.pickups = [
      ...this.pickups.map((pk) => ({ ...pk, taken: keptPk.get(pk.id)?.taken ?? pk.taken })),
      ...save.pickups.filter((pk) => pk.dropped).map((pk) => ({ ...pk, lift: pk.lift >= 0 ? liftOf[pk.lift] : undefined })),
    ];
    save.doors.forEach((d, i) => {
      const door = typeof d.x === 'number' ? this.doors.find((q) => q.floor === d.floor && q.x === d.x && q.y === d.y) : this.doors[i];
      if (door) Object.assign(door, { open: d.open, target: d.target, wait: d.wait, held: d.held });
    });
    for (const s of save.switches) {
      const sw = this.switches.find((q) => q.id === s.id);
      if (sw) sw.on = s.on;
    }
    save.lifts.forEach((l, i) => {
      const lift = liftOf[i];
      if (lift) Object.assign(lift, { pos: l.pos, target: l.target, wait: l.wait, held: l.held });
    });
    for (const s of save.barrels) {
      const b = this.barrels.find((q) => q.id === s.id);
      if (!b) continue;
      b.gone = s.gone;
      b.health = s.health;
      // A lit fuse burns on (older saves did not keep it: a barrel with nothing left goes off at once).
      b.fuse = s.gone ? -1 : (s.fuse ?? (s.health <= 0 ? 0.05 : -1));
    }
    // Things riding lifts follow them.
    for (const b of this.barrels)
      if (b.lift) {
        b.z = b.lift.pos;
        b.body.z = b.z;
      }
    for (const pk of this.pickups) if (pk.lift) pk.z = pk.lift.pos;
    for (const x of this.exits) if (x.lift) x.z = x.lift.pos;
    for (const t of this.teleporters) if (t.lift) t.z = t.lift.pos;
    for (const c of this.checkpoints) if (c.lift) c.z = c.lift.pos;
    // The flashlight, the breath held under water, and what each health station has left (older saves: as at the start).
    if (save.torch) {
      this.torch.on = save.torch.on && this.settings.flashlight.enabled;
      this.torch.battery = Math.max(0, Math.min(1, save.torch.battery));
    }
    if (typeof save.air === 'number') this.air = Math.max(0, Math.min(AIR_TIME, save.air));
    // Already in the water where the save was made: no splash as if just jumping in.
    if (this.hasWater) {
      const wet = waterIn(this.space, p.x, p.y, p.z);
      this.wetNow = wet;
      this.swimNow = !!wet?.deep && p.z <= wet.swimTop + 0.05 && p.vz <= LEAP_VZ;
      this.underNow = this.dead ? null : underWater(this.space, p.x, p.y, p.eyeZ);
      this.setMuffled(!!this.underNow);
    }
    for (const s of save.stations ?? []) {
      const w = this.wallItems.find((q) => q.id === s.id && q.kind === 'medic');
      if (!w) continue;
      w.charge = s.charge;
      w.tex = s.charge > 0 ? 'wall_medic_on' : 'wall_medic_off';
    }
    const gone = new Set(save.usables);
    for (const u of this.usables) u.gone = gone.has(u.id);
    for (const id of save.read) this.readThings.add(id);
    for (const id of save.collected) this.collected.add(id);
    this.flags.clear();
    for (const f of save.flags ?? this.startFlags) if (flagName(f)) this.flags.add(flagName(f));
    // A save is made after the map started: carried flags have had their events run already.
    this.carriedFlags = new Set();
    this.storyRunner.load(save.story);
    this.storyStarted = true;
    // The music an event had changed to when the game was saved.
    if (save.music !== undefined && save.music !== (this.level.environment.music ?? null)) void this.setMusicAsset(save.music);
    this.updateBlockers();
    this.syncLifts();
    this.updateBodies();
    this.syncPlayerBody();
    this.nav.source = -2;
    this.navTimer = 0;
    // The checkpoint reached when the game was saved (none in older saves).
    this.setCheckpoint(save.checkpoint ? this.numbered(save.checkpoint) : null);
    // CKRT (CKP-2): the objectives as they were then (an older save: worked out again from the map as it is now).
    this.onObjectives(Array.isArray(save.objectives) ? save.objectives.filter((id) => typeof id === 'string') : null);
    this.refreshHud();
    return true;
  }

  // ------------------------------------------------------------ checkpoints

  private setCheckpoint(cp: ActiveCheckpoint | null): void {
    // CKRT: never one in a mode without checkpoints (a save or the network cannot bring one in either).
    if (cp && !checkpointsActive(this.mode)) cp = null;
    if (cp === this.checkpoint) return;
    this.checkpoint = cp;
    this.onCheckpoint(cp);
  }

  /**
   * Walking onto (or through) a checkpoint with a higher number than the one reached so far makes it the
   * one to come back to: alone, with the game as it is now (the player on it, facing its way); in co-op,
   * where anyone in the team who dies comes back. Going back past a lower one changes nothing.
   */
  private checkCheckpoints(): void {
    if (!this.checkpoints.length || this.finished || !checkpointsActive(this.mode)) return;
    const p = this.player;
    // CKRT (CKP-5): one reached while the game could not be saved (a dialogue being said) waits; a higher one replaces it.
    if (this.cpWaiting && (this.mode !== 'single' || !checkpointWins(this.cpWaiting.n, this.checkpoint?.n ?? 0))) this.cpWaiting = null;
    // CKRT (CKP-23, CKP-25): it waits while the world stays as it was when the player crossed it (walking on, picking
    // things up are fine). Once anything happened (an event, a switch, a lock, a kill, the player hurt: an arena shutting
    // behind them, say), the game is no longer the game at the checkpoint: it is dropped (missed, never a trap).
    if (this.cpWaiting && this.changedSince(this.cpWaitMark)) this.cpWaiting = null;
    for (const c of this.checkpoints) {
      if (!checkpointWins(c.n, this.checkpoint?.n ?? 0)) continue;
      const z = c.lift ? c.lift.pos : c.z;
      const near = (x: number, y: number, at: number, r: number) => this.padInReach(c, z, x, y, at, r);
      const mine = !this.dead && near(p.x, p.y, p.z, CHECKPOINT_NEAR);
      if (this.mode === 'single') {
        if (!mine) continue;
        // Not during a conversation: it is taken the moment the conversation is over (CKP-5: walking on used to miss it).
        if (!this.takeCheckpoint(c) && (!this.cpWaiting || c.n > this.cpWaiting.n)) {
          this.cpWaiting = c;
          this.cpWaitMark = this.markNow();
        }
      } else if (this.isGuest) {
        // CKRT (CKP-1): online, the host keeps the team's checkpoint. A guest on one tells it (once a second while on it);
        // the host checks the guest is really there and tells everyone, this guest too.
        if (mine && this.time - (this.cpAsked.get(c.id) ?? -99) >= 1) {
          this.cpAsked.set(c.id, this.time);
          this.net?.event({ k: 'cp', id: c.id });
        }
      } else {
        // The others' places come from the network (a step behind): a little more room.
        if (!mine && !this.fighters.some((f) => f !== this.me && !f.dead && !f.left && near(f.p.x, f.p.y, f.p.z, CHECKPOINT_NEAR + 0.4))) continue;
        this.teamCheckpoint(c);
      }
    }
    if (this.cpWaiting && !this.dead) this.takeCheckpoint(this.cpWaiting);
  }

  /**
   * QA2: someone at (x, y, height `at`) reaches checkpoint `c` (its floor now at `z`): within CHECKPOINT_REACH of its
   * middle, or within `r` with the way straight there open (a line at knee and head height, and one a body's half-width
   * to one side or the other: never through a wall, a closed door, a window, a corner or a solid object such as a
   * barricade), on its level.
   */
  private padInReach(c: CheckpointPad, z: number, x: number, y: number, at: number, r: number): boolean {
    const d = Math.hypot(c.x - x, c.y - y);
    if (d >= Math.max(r, CHECKPOINT_REACH) || Math.abs(z - at) > 1.5) return false;
    if (d < CHECKPOINT_REACH) return true;
    const knee = MAX_STEP_UP + 0.5;
    const head = PLAYER_HEIGHT - 0.5;
    const open = (ox: number, oy: number, h: number) => this.lineClear(x + ox, y + oy, at + h, c.x + ox, c.y + oy, z + h);
    if (!open(0, 0, knee) || !open(0, 0, head)) return false;
    const low = Math.min(at, z) + knee;
    const high = Math.max(at, z) + head;
    for (const s of this.decorations) {
      const b = s.body;
      if (!b?.solid || b.z >= high || b.z + b.h <= low) continue;
      const t = Math.max(0, Math.min(1, ((b.x - x) * (c.x - x) + (b.y - y) * (c.y - y)) / (d * d)));
      if (Math.hypot(x + (c.x - x) * t - b.x, y + (c.y - y) * t - b.y) < b.r) return false;
    }
    const side = (PLAYER_RADIUS * 0.8) / d;
    const ox = -(c.y - y) * side;
    const oy = (c.x - x) * side;
    return open(ox, oy, knee) || open(-ox, -oy, knee);
  }

  /** CKRT (CKP-25): the world now, for changedSince. */
  private markNow(): WorldMark {
    return { mark: this.worldMark(), life: this.health + this.armor, doors: this.doors.map((d) => d.target) };
  }

  /** CKRT (CKP-29): a comeback's record kept late (see recordDue), once the game can be kept again. */
  private keepRecordDue(): void {
    const due = this.recordDue;
    if (!due) return;
    const cp = this.checkpoint;
    if (!cp || cp.id !== due.id || this.changedSince(due.mark)) {
      this.recordDue = null;
      return;
    }
    const save = this.snapshot();
    if (!save) return;
    save.player = { ...save.player, x: due.x, y: due.y, z: due.z, vz: 0, yaw: due.yaw, pitch: 0, onGround: true, eyeZ: due.z + EYE_HEIGHT };
    delete save.checkpoint;
    this.recordDue = null;
    this.setCheckpoint({ n: cp.n, id: cp.id, save });
  }

  /** CKRT (CKP-25): how many times the map's events ran, the kills, and the switches. */
  private worldMark(): string {
    let m = `${this.storyRunner.count}:${this.kills}:`;
    for (const w of this.switches) m += w.on ? '1' : '0';
    return m;
  }

  /**
   * CKRT (CKP-25): has the game moved on since mark `w` (a waiting checkpoint crossed, a comeback not yet kept), so that
   * keeping it now would keep a world the player was never in on its pad? Yes after a death, an event, a kill, a switch, a door the player cannot open
   * opening or shutting, or the player hurt. Not for walking on, a pickup (kept either way, never twice) or a door the
   * player opens on the way.
   */
  private changedSince(w: WorldMark | null): boolean {
    if (!w || this.dead || this.health + this.armor < w.life || this.worldMark() !== w.mark) return true;
    return this.doors.some((d, i) => (d.remote || (!!d.key && !this.keys.has(d.key))) && d.target > 0.5 !== (w.doors[i] ?? d.target) > 0.5);
  }

  /**
   * Alone: checkpoint `c` is the one to come back to, with the game as it is now and the player standing on it facing
   * its way. False (nothing changes) when the game cannot be saved now (a conversation).
   */
  private takeCheckpoint(c: CheckpointPad): boolean {
    const save = this.snapshot();
    if (!save) return false;
    const z = c.lift ? c.lift.pos : c.z;
    const yaw = (c.angle * Math.PI) / 180;
    save.player = { ...save.player, x: c.x, y: c.y, z, vz: 0, yaw, pitch: 0, onGround: true, eyeZ: z + EYE_HEIGHT };
    delete save.checkpoint;
    this.cpWaiting = null;
    this.setCheckpoint({ n: c.n, id: c.id, save });
    this.reachedCheckpoint(c);
    return true;
  }

  /**
   * CKRT (CKP-1): co-op, at the host (or a game with bots): checkpoint `c` is the team's now, if it is higher than the
   * one before, and every guest is told. At a guest: the host said so. Everyone comes back there.
   */
  private teamCheckpoint(c: CheckpointPad): void {
    if (!checkpointWins(c.n, this.checkpoint?.n ?? 0)) return;
    this.setCheckpoint({ n: c.n, id: c.id, save: null });
    if (this.net?.role === 'host') this.net.event({ k: 'cp', id: c.id });
    this.reachedCheckpoint(c);
  }

  /** A checkpoint was reached: the message, the sound, and (not at a guest: the host runs them) its map events. */
  private reachedCheckpoint(c: CheckpointPad): void {
    this.onMessage(`Checkpoint ${c.n}`);
    this.play('button');
    if (!this.isGuest) this.storyRunner.notify('checkpoint', { thing: c.id });
  }

  /**
   * Alone, after dying: back to the checkpoint reached, with the game as it was then (health, weapons,
   * ammo, keys, enemies, doors…), standing on it facing its way. False when none was reached. `cp`: one kept
   * from before (Continue on the title screen).
   */
  backToCheckpoint(cp: ActiveCheckpoint | null = this.checkpoint): boolean {
    // CKRT (block 5): Persistent World Respawn, after dying: back there with the world as it is now (no save loaded).
    if (this.dead && cp === this.checkpoint && this.persistentWorld) return this.respawnInWorld();
    if (!cp?.save || cp.save.level !== this.level.id || !checkpointsActive(this.mode)) return false;
    // CKRT (CKP-4): what the player discovered since stays discovered: the secrets found and the map seen (they only count).
    const secrets = [...this.secretsFound];
    const seen = this.seen.map((s) => s.slice());
    if (!this.restoreSave(cp.save)) return false;
    for (const g of secrets) this.secretsFound.add(g);
    seen.forEach((s, i) => {
      const now = this.seen[i];
      if (now && now.length === s.length) for (let k = 0; k < s.length; k++) if (s[k] > now[k]) now[k] = s[k];
    });
    this.setCheckpoint(this.numbered(cp));
    // CKRT (block 3 part 2.4): room to stand there (a map changed since a game was kept for Continue: a wall, a prop or a
    // door where the checkpoint was): else the nearest free floor around the same checkpoint, facing its way; nowhere:
    // the map starts again, said plainly, rather than the player stuck inside something.
    // SPWN: the universal check (spawnSafety.ts) and, blocked, checkpointLanding: the pad's own area by walking, then an
    // earlier pad that can walk back to it (only where the player stands changes), then the map starts again.
    const p = this.player;
    // The checkpoint itself when the player came back to an earlier one instead (checked again after its events).
    let earlierPad: CheckpointPad | null = null;
    if (!this.safeSpot('checkpoint', { floor: bandAt(this.level, p.z + 1), x: p.x, y: p.y, z: p.z }, this.me, { maxSteps: -1 })) {
      const pad = this.checkpoints.find((c) => c.id === cp.id);
      const land = pad ? this.checkpointLanding(pad, 'checkpoint') : null;
      if (!land) {
        this.restart();
        this.onMessage(`Checkpoint ${cp.n} is blocked, so the map starts again.`);
        return true;
      }
      this.standPlayerAt(land.spot);
      if (land.pad !== pad) {
        p.yaw = (land.pad.angle * Math.PI) / 180;
        this.onMessage(`Checkpoint ${cp.n} is blocked, so you are back at checkpoint ${land.pad.n}.`);
        earlierPad = pad ?? null;
      }
    }
    // CKRT (CKP-3): back with enough to go on, when Game settings say so.
    this.respawnSafety();
    // Its events run again, as the moment it was reached comes back.
    this.storyRunner.notify('checkpoint', { thing: cp.id });
    // SPWN: back at an earlier checkpoint, and those events shut the way to this one (a door shut behind the player):
    // the map starts again, said plainly, rather than the player shut off from where they had got to.
    if (earlierPad && !this.wayBackTo(earlierPad, { floor: bandAt(this.level, p.z + 1), x: p.x, y: p.y, z: p.z })) {
      this.restart();
      this.onMessage(`Checkpoint ${cp.n} is blocked, so the map starts again.`);
      return true;
    }
    this.refreshHud();
    return true;
  }

  /**
   * CKRT (block 7): a checkpoint kept in a save or for Continue, with the number the map gives it now (checkpointsOf, the
   * one order everywhere): the number shown, the one kept and the place come back to always agree. One no longer on the
   * map keeps its number.
   */
  private numbered(cp: ActiveCheckpoint): ActiveCheckpoint {
    const pad = this.checkpoints.find((c) => c.id === cp.id);
    return pad && pad.n !== cp.n ? { ...cp, n: pad.n } : cp;
  }

  /** CKRT (blocks 5 and 6): this playthrough's checkpoint behavior (the pause menu's choice; never the project's setting). */
  get checkpointRespawn(): CheckpointRespawn {
    return this.respawnBehavior;
  }

  /**
   * CKRT (block 6): switch what dying does, from the next death on. Nothing else changes: it is not a death, a restart or
   * a checkpoint, nothing is given and nothing undone. Normal → Persistent: the world as it is now is what is kept.
   * Persistent → Normal: the next death goes back to the checkpoint's record, kept when it was reached and again each
   * time the player came back there in Persistent World Respawn (none reached yet: the death screen restarts the map).
   */
  setCheckpointRespawn(mode: CheckpointRespawn): boolean {
    if (mode !== 'normal' && mode !== 'persistent') return false;
    this.respawnBehavior = mode;
    return true;
  }

  /** Persistent World Respawn is what dying does now: chosen, and a game alone (co-op always keeps the world anyway). */
  get persistentWorld(): boolean {
    return this.respawnBehavior === 'persistent' && this.mode === 'single' && !this.match;
  }

  /**
   * CKRT (block 5): Persistent World Respawn. Alone, after dying: back to the latest checkpoint (before one: the start of
   * the map), on it or the nearest free floor around it, facing its way, with the world as it is now: enemies, doors,
   * switches, lifts, pickups, objectives, secrets and the story stay as they are. Health back to the start health;
   * weapons, keys and ammo as they are ("Prevent resource softlocks" raises them to its floor only). An arena or trap that
   * shut the player in opens (reopenLockIns). The checkpoint's record becomes this (Continue comes back to it). No room
   * anywhere there: the map starts again, said plainly. False when the player is not dead.
   */
  private respawnInWorld(): boolean {
    if (!this.dead || this.finished) return false;
    const cp = this.checkpoint;
    // A checkpoint hidden or gone since it was reached: where its record stood the player (never back to the start).
    const pad0 = (cp && (this.checkpoints.find((c) => c.id === cp.id) ?? this.recordPad(cp))) || this.startPad();
    // SPWN: the universal check and a walk from the pad (checkpointLanding); an earlier pad only when it can walk back to it.
    // Then the map's start, the world as it is (SPW-16); then the map starts again.
    let land = pad0 ? this.checkpointLanding(pad0, 'persistent', !!cp) : null;
    // SPW-18: the pad buried by solid things on it and all round it, and no earlier pad or the start to go back to: out
    // of the pile to the nearest open floor by the pad, before starting the map again (that would lose the world).
    if (!land && pad0) {
      const z0 = pad0.lift ? pad0.lift.pos : pad0.z;
      const out = this.safeSpot('persistent', { floor: pad0.floor, x: pad0.x, y: pad0.y, z: z0 }, this.me, { maxSteps: 4, outOfPile: { x: pad0.x, y: pad0.y } });
      if (out) land = { spot: out, pad: pad0 };
    }
    const pad = land?.pad ?? pad0;
    const spot = land?.spot ?? null;
    if (land && land.pad !== pad0 && cp)
      this.onMessage(
        land.start
          ? `Checkpoint ${cp.n} is blocked, so you are back at the start of the map.`
          : `Checkpoint ${cp.n} is blocked, so you are back at checkpoint ${land.pad.n}.`,
      );
    if (!pad || !spot) {
      this.restart();
      this.respawnSafety();
      this.onMessage(cp ? `Checkpoint ${cp.n} is blocked, so the map starts again.` : 'The start of the map is blocked, so the map starts again.');
      return true;
    }
    const p = this.player;
    const died = { x: p.x, y: p.y, floor: bandAt(this.level, p.z + 1) };
    p.x = spot.x;
    p.y = spot.y;
    p.z = spot.z;
    p.vz = 0;
    p.yaw = (pad.angle * Math.PI) / 180;
    p.pitch = 0;
    p.onGround = true;
    p.eyeZ = spot.z + EYE_HEIGHT;
    this.dead = false;
    this.deadFor = 0;
    this.hurtBy = -1;
    this.health = Math.max(1, this.rules.startHealth);
    // PWR: power-ups end (those that last the entire game stay: the game goes on).
    this.dropPowers(true);
    this.hazardTimer = 0;
    this.hazardNow = null;
    this.resetWater();
    this.switchTo = null;
    this.lowered = 0;
    this.anim = null;
    this.reloadLeft = 0;
    this.cooldown = 0.3;
    this.restUntil.clear();
    this.drawing = false;
    this.drawn = 0;
    this.spin = 0;
    this.aimT = 0;
    this.aimWant = false;
    this.controls.fire = false;
    this.useQueued = false;
    this.jumpQueued = false;
    this.reloadQueued = false;
    if (!this.owned.has(this.weapon)) this.weapon = this.owned.values().next().value ?? 'knife';
    this.reopenLockIns(died, { x: spot.x, y: spot.y, floor: pad.floor });
    this.syncPlayerBody();
    this.respawnSafety();
    this.comebackGrace();
    // What is kept now: Continue, and Normal Checkpoints if switched back, come back to this.
    this.recordDue = null;
    if (cp) {
      const save = this.snapshot();
      if (save) {
        delete save.checkpoint;
        this.setCheckpoint({ n: cp.n, id: cp.id, save });
      } else this.recordDue = { id: cp.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, mark: this.markNow() };
    }
    this.effects.push({ kind: 'tele', x: p.x, y: p.y, z: p.z * UNIT, age: 0 });
    this.play('teleport');
    this.refreshHud();
    return true;
  }

  /**
   * SPWN (SPW-17): Persistent World Respawn keeps every enemy where it is, so awake ones near the comeback could hurt the
   * player the moment they are back. Enemies within COMEBACK_CALM_RANGE cells of the player there lose track of them
   * (the coordinator's ruling said those in sight; an awake one round a corner is as quick): they stand where they are
   * and look again in COMEBACK_LOOK_AGAIN seconds (gunfire or being hurt wakes them sooner as ever); their health, place
   * and number do not change. And enemies cannot hurt the player for COMEBACK_SAFE
   * seconds (the map still can: lava, a fall, a script), ending as soon as they fire or use something. Normal Checkpoints and multiplayer modes never come here.
   */
  private comebackGrace(): void {
    const p = this.player;
    for (const e of this.enemies) {
      // In sight or not: one awake just round a corner would be on the player as soon as the protection ends.
      if (e.mode === 'dead' || Math.hypot(e.x - p.x, e.y - p.y) > COMEBACK_CALM_RANGE) continue;
      if (e.awake) {
        e.awake = false;
        e.mode = 'idle';
        e.modeTime = 0;
        e.attack = null;
        e.leap = null;
        e.walk = 0;
      }
      e.seesPlayer = false;
      e.lookIn = Math.max(e.lookIn, COMEBACK_LOOK_AGAIN);
    }
    this.comebackSafe = this.time + COMEBACK_SAFE;
  }

  /** SPWN (SPW-17): still in the comeback's protection (time going back, a loaded game, ends it). */
  private comebackOn(): boolean {
    return this.time < this.comebackSafe && this.comebackSafe - this.time <= COMEBACK_SAFE;
  }

  /** A checkpoint no longer on the map (hidden by an event since): the place its record stood the player, facing as they did. */
  private recordPad(cp: ActiveCheckpoint): CheckpointPad | null {
    const at = cp.save?.player;
    if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.y) || !Number.isFinite(at.z)) return null;
    const angle = Math.round((at.yaw * 180) / Math.PI);
    return { id: cp.id, n: cp.n, x: at.x, y: at.y, z: at.z, floor: bandAt(this.level, at.z + 1), angle, light: 0 };
  }

  /** CKRT: the player is in a doorway: it goes first in the list of doorways walked through (the way into an arena). */
  private noteDoorway(): void {
    const p = this.player;
    const f = bandAt(this.level, p.z + 1);
    const x = Math.floor(p.x);
    const y = Math.floor(p.y);
    const key = `${f}:${x}:${y}`;
    if (this.doorsPassed[0] === key || !this.doors.some((d) => d.floor === f && d.x === x && d.y === y)) return;
    this.doorsPassed = [key, ...this.doorsPassed.filter((k) => k !== key)].slice(0, 8);
  }

  /** The map's player start as a place to come back to (Persistent World Respawn before any checkpoint). */
  private startPad(): CheckpointPad | null {
    const found = findPlayerStart(this.level);
    if (!found) return null;
    const f = this.level.floors.indexOf(found.floor);
    const { id, x, y, angle } = found.thing;
    return { id, n: 0, x, y, z: standHeight(this.space, f, x, y), floor: f, angle, light: 0 };
  }

  /**
   * CKRT (block 5): Persistent World Respawn, after dying. A door an event shut (an arena or a trap closing behind the
   * player) that the player cannot open themselves (switch only, or a key they do not have) opens again, and the event
   * that shut it goes off again when they walk back in, when all it does can happen twice (REARM_ACTIONS): the fight
   * starts again with its enemies as they are. Doors the map shuts at its start are the map's own: left as they are.
   * `died` and `back` (alone): only the doors around the place the player died, and only when those doors shut them off
   * from where they come back. A trap that shut a door ahead of them (they died on the near side) stays as it is: it is
   * still in the way, not a way round it; and of the doors around where they died only the way back in (on the same
   * floor: a door joining the two places; else the doorway they last walked in through), never the arena's way out.
   * Without them (co-op, the whole team down): every such door. A solid object (a barricade) such an event showed
   * across the way, alone and shut off by it, is taken away the same way.
   * `only` (co-op, CKP-31): just these doors, as the whole team down does them (doors only, the events set to go again).
   */
  private reopenLockIns(died?: { x: number; y: number; floor: number }, back?: { x: number; y: number; floor: number }, only?: ReadonlySet<DoorState>): void {
    const locked = (d: DoorState) => d.target !== 1 && (d.remote || (!!d.key && !this.keys.has(d.key)));
    const events = (this.level.story?.events ?? []).filter((e) => e.trigger.kind !== 'start' && this.storyRunner.fired.has(e.id));
    // Solid objects (not enemies) those events showed, still standing: where each stands.
    const blocks = new Map<string, { x: number; y: number; floor: number }>();
    for (const e of events)
      for (const a of e.actions) {
        if (a.do !== 'show' || this.hiddenThings.has(a.thing) || this.enemies.some((q) => q.id === a.thing)) continue;
        const d = this.decorations.find((q) => q.id === a.thing && q.body?.solid);
        const b = this.barrels.find((q) => q.id === a.thing && !q.gone);
        const at = d?.body ?? b?.body;
        if (at) blocks.set(a.thing, { x: Math.floor(at.x), y: Math.floor(at.y), floor: bandAt(this.level, at.z + 1) });
      }
    let around: ((d: DoorState) => boolean) | null = only ? (d) => only.has(d) : null;
    let barricade: ((id: string) => boolean) | null = null;
    if (died && back && Number.isFinite(died.x)) {
      // The way they came in: the latest doorway they walked through that such an event shut (used when the map alone
      // cannot tell: the arena on another floor, or several doors in a row).
      const shutBy = new Set<string>();
      for (const e of events)
        for (const a of e.actions)
          if (a.do === 'door' && !a.open) {
            const f = this.level.floors.findIndex((q) => q.id === a.floor);
            const d = this.doors.find((q) => q.floor === f && q.x === a.x && q.y === a.y);
            if (d && locked(d)) shutBy.add(`${f}:${d.x}:${d.y}`);
          }
      const cameIn = this.doorsPassed.find((k) => shutBy.has(k));
      // Never known (they did not walk in through any of them): all of them, rather than leave them shut out.
      around = cameIn ? (d) => `${d.floor}:${d.x}:${d.y}` === cameIn : null;
      barricade = () => false;
    }
    if (died && back && died.floor === back.floor && Number.isFinite(died.x)) {
      const fl = this.level.floors[back.floor];
      const shut = new Set(this.doors.filter((d) => d.floor === back.floor && locked(d)).map((d) => d.y * fl.width + d.x));
      for (const b of blocks.values()) if (b.floor === back.floor) shut.add(b.y * fl.width + b.x);
      const reach = (x: number, y: number): Set<number> => {
        const seen = new Set<number>();
        const start = Math.floor(y) * fl.width + Math.floor(x);
        const todo = [start];
        seen.add(start);
        while (todo.length) {
          const i = todo.pop()!;
          const cx = i % fl.width;
          const cy = (i - cx) / fl.width;
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= fl.width || ny >= fl.height) continue;
            const j = ny * fl.width + nx;
            if (seen.has(j) || shut.has(j) || fl.cells[j].kind !== 'floor') continue;
            seen.add(j);
            todo.push(j);
          }
        }
        return seen;
      };
      const home = reach(back.x, back.y);
      // Died where they come back can walk to: nothing shut them off.
      if (home.has(Math.floor(died.y) * fl.width + Math.floor(died.x))) return;
      const there = reach(died.x, died.y);
      const touches = (set: Set<number>, x: number, y: number) =>
        [y * fl.width + x - 1, y * fl.width + x + 1, (y - 1) * fl.width + x, (y + 1) * fl.width + x].some((j) => set.has(j));
      // The doors (and barricades) between the two: the way back in. Others around where they died (an arena's way out)
      // stay shut. None joins them directly (several in a row): the way they came in, above.
      const joins = (x: number, y: number) => touches(there, x, y) && touches(home, x, y);
      const door = (a: EventAction) =>
        a.do === 'door' && !a.open && fl.id === a.floor ? this.doors.find((d) => d.floor === back.floor && d.x === a.x && d.y === a.y) : undefined;
      const direct = events.some((e) =>
        e.actions.some((a) => {
          const d = door(a);
          const b = a.do === 'show' ? blocks.get(a.thing) : undefined;
          return (!!d && locked(d) && joins(d.x, d.y)) || (!!b && b.floor === back.floor && joins(b.x, b.y));
        }),
      );
      if (direct) {
        around = (d) => d.floor === back.floor && joins(d.x, d.y);
        barricade = (id) => {
          const b = blocks.get(id);
          return !!b && b.floor === back.floor && joins(b.x, b.y);
        };
      }
    }
    for (const e of events) {
      let opened = false;
      // Alone: a barricade it put across the way to where the player died; the whole team down: none (doors only).
      for (const a of e.actions)
        if (a.do === 'show' && barricade?.(a.thing)) {
          this.hideThing(a.thing);
          opened = true;
        }
      for (const a of e.actions) {
        if (a.do !== 'door' || a.open) continue;
        const f = this.level.floors.findIndex((fl) => fl.id === a.floor);
        for (const d of this.doors) {
          if (d.floor !== f || d.x !== a.x || d.y !== a.y || !locked(d) || (around && !around(d))) continue;
          d.target = 1;
          d.held = true;
          opened = true;
        }
      }
      if (opened && e.actions.every((a) => REARM_ACTIONS.has(a.do))) this.storyRunner.rearm(e.id);
    }
    this.updateBlockers();
  }

  /**
   * CKP-31: co-op (the host), on every death, comeback and leaving. A door an event shut that nobody can open (as for
   * CKP-7) opens again, and its event is set to go again, as soon as no living player is inside what it shut: someone
   * went down on its far side (away from the team's checkpoint, or the starts before one), and nobody still up can walk
   * there. Only the doors on the way from there back (the way back in), never the arena's way out; while a living player
   * is inside, it stays shut; a door shut ahead of the team (nobody went down beyond it) stays shut. The whole team down:
   * tickMatch opens every such door (CKP-7), the same rule with nobody up. Alone (single player): never called.
   */
  private watchLockIns(wiped: boolean): void {
    let changed = false;
    for (const f of this.fighters) {
      if (f.kind === 'bot') continue;
      const up = !f.dead && !f.left;
      const was = this.lockUp.get(f);
      this.lockUp.set(f, up);
      if (was === undefined || was === up) continue;
      changed = true;
      if (!up) this.lockDown.set(f, this.lockSpot(f));
    }
    if (!changed) return;
    if (!wiped) for (const at of this.lockDown.values()) this.freeLockIn(at);
    // Each place is looked at again until they are back (or gone): only those still down are kept.
    for (const f of [...this.lockDown.keys()]) if (!f.dead || f.left) this.lockDown.delete(f);
  }

  /** CKP-31: where a player is, as the host believes (what sets off areas). */
  private lockSpot(f: Fighter): SpawnAt {
    const p = f === this.me ? this.player : (this.netTrust.get(f) ?? f.p);
    return { floor: bandAt(this.level, p.z + 1), x: p.x, y: p.y, z: p.z };
  }

  /**
   * CKP-31: someone went down at `at`. The team's way back (the checkpoint, else the starts) can walk there, or someone
   * up can (inside with it): nothing changes. Else the fewest event-shut doors from there to the way back, or to someone
   * up nearer, open (reopenLockIns, `only`).
   */
  private freeLockIn(at: SpawnAt): void {
    const living = this.fighters.filter((f) => f.kind !== 'bot' && !f.dead && !f.left);
    if (!living.length || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return;
    const locked = (d: DoorState) => d.target !== 1 && (d.remote || (!!d.key && !this.keys.has(d.key)));
    const shut = new Set<DoorState>();
    for (const e of this.level.story?.events ?? []) {
      if (e.trigger.kind === 'start' || !this.storyRunner.fired.has(e.id)) continue;
      for (const a of e.actions) {
        if (a.do !== 'door' || a.open) continue;
        const f = this.level.floors.findIndex((q) => q.id === a.floor);
        for (const d of this.doors) if (d.floor === f && d.x === a.x && d.y === a.y && locked(d)) shut.add(d);
      }
    }
    if (!shut.size) return;
    const space = this.space;
    const k = spanAt(space, Math.floor(at.x), Math.floor(at.y), (at.z ?? 0) + 0.01);
    if (k < 0) return;
    const fixed = this.liftsFixed();
    const o = {
      keys: this.keys,
      open: (f: number, x: number, y: number) => this.doors.some((d) => d.floor === f && d.x === x && d.y === y && d.target === 1),
      lift: (span: number) => fixed.get(span) ?? null,
    };
    const world = this.spawnWorldNow(null);
    const pad = this.checkpoint ? this.checkpoints.find((c) => c.id === this.checkpoint!.id) : undefined;
    const homes: SpawnAt[] = pad ? [{ floor: pad.floor, x: pad.x, y: pad.y, z: pad.lift ? pad.lift.pos : pad.z }] : this.starts;
    const home = walkRegion(world, homes, o);
    const alive = living.map((f) => this.lockSpot(f));
    const up = walkRegion(world, alive, o);
    if (home[k] || up[k]) return;
    // Each door's two sides: the floor next to it a step away (either way).
    const sides = new Map<DoorState, number[]>();
    for (const d of shut) {
      const s = cellSpan(space, d.floor, d.x, d.y);
      const list: number[] = [];
      if (s >= 0)
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const c = columnIndex(space, d.x + dx, d.y + dy);
          if (c < 0) continue;
          for (let t = space.first[c]; t < space.first[c] + space.count[c]; t++) if (canStepSpans(space, s, t) || canStepSpans(space, t, s)) list.push(t);
        }
      sides.set(d, list);
    }
    const spot = (t: number): SpawnAt => {
      const c = space.column[t];
      return { floor: space.floorOf[t], x: (c % space.width) + 0.5, y: Math.floor(c / space.width) + 0.5, z: space.bottom[t] };
    };
    // Door by door out from where they went down: the first door with the way back (or someone up) beyond it ends it.
    let rings: { region: Uint8Array; path: DoorState[] }[] = [{ region: walkRegion(world, [at], o), path: [] }];
    const tried = new Set<DoorState>();
    while (rings.length) {
      const next: typeof rings = [];
      for (const { region, path } of rings)
        for (const [d, list] of sides) {
          if (tried.has(d) || !list.some((t) => region[t])) continue;
          tried.add(d);
          if (list.some((t) => home[t] || up[t])) {
            this.reopenLockIns(undefined, undefined, new Set([...path, d]));
            return;
          }
          const beyond = list.filter((t) => !region[t]);
          if (beyond.length) next.push({ region: walkRegion(world, beyond.map(spot), o), path: [...path, d] });
        }
      rings = next;
    }
  }

  /**
   * CKRT (CKP-3): "Prevent resource softlocks" (Game settings). Alone, coming back after dying (at a checkpoint, or the
   * map restarted from the death screen): at least half the difficulty's start health, some ammo for the weapons the
   * map started with, and a melee weapon (src/runtime/respawnSafety.ts). A floor, never a gift. Never in multiplayer
   * (co-op players come back with the start kit). True when something was topped up.
   */
  respawnSafety(): boolean {
    if (this.settings.preventResourceSoftlocks !== true || this.mode !== 'single' || this.match || this.dead) return false;
    const start = this.startKit();
    const r = respawnTopUp(
      { health: this.health, owned: [...this.owned], mags: this.mags, reserve: this.reserve },
      {
        startHealth: this.rules.startHealth,
        startWeapons: start.owned,
        magazine: (w) => this.defs[w]?.magazine ?? 0,
        maxAmmo: (a) => this.maxAmmo(a),
        exists: (w) => !!this.defs[w],
      },
    );
    const changed = r.health > 0 || r.melee !== null || Object.keys(r.ammo).length > 0;
    if (!changed) return false;
    this.health = r.kit.health;
    this.owned = new Set(r.kit.owned);
    this.mags = r.kit.mags;
    this.reserve = { ...noAmmo(), ...r.kit.reserve };
    if (r.melee) this.needWeapons([r.melee]);
    this.refreshHud();
    return true;
  }

  /**
   * A checkpoint: a mark on the floor pointing the way the player faces there, and an object by it with its number, in
   * the map's look (QA2-9: checkpointStyle.ts), lit once reached. Unlit it still glows a little, to be found in the dark.
   */
  private checkpointPad(c: CheckpointPad): void {
    const style = this.checkpointLook;
    const lit = c.n <= (this.checkpoint?.n ?? 0);
    const z = c.lift ? c.lift.pos : c.z;
    const h = z * UNIT + 0.013;
    const r = 0.46;
    const a = ((c.angle + 90) * Math.PI) / 180;
    const ca = Math.cos(a) * r;
    const sa = Math.sin(a) * r;
    const glow = lit ? 1.5 + Math.sin(this.time * 3 + c.n) * 0.2 : Math.max(c.light, 0.9);
    this.dynamic.quad(
      [
        [c.x - ca + sa, h, c.y - sa - ca, 0, 0],
        [c.x + ca + sa, h, c.y + sa - ca, 1, 0],
        [c.x + ca - sa, h, c.y + sa + ca, 1, 1],
        [c.x - ca - sa, h, c.y - sa + ca, 0, 1],
      ],
      this.renderer.layerOf(padTexture(style, lit)),
      glow,
    );
    this.billboard(c.x, c.y, z * UNIT, 0.8, beaconTexture(style, c.n, lit), lit ? glow : Math.max(c.light, 0.9));
  }

  private cpLook: CheckpointStyle | null = null;
  /** QA2-9: the look of this map's checkpoints (its theme). */
  get checkpointLook(): CheckpointStyle {
    return (this.cpLook ??= checkpointStyleOf(this.level));
  }

  /** What the automap shows now. */
  automap(): AutomapView {
    const p = this.player;
    const f = bandAt(this.level, p.z + 1);
    const on = (z: number) => bandAt(this.level, z + 1) === f;
    return {
      floor: f,
      x: p.x,
      y: p.y,
      yaw: p.yaw,
      seen: this.seen[f],
      revealed: this.mapRevealed,
      doors: this.doors.filter((d) => d.floor === f).map((d) => ({ x: d.x, y: d.y, open: d.open, key: d.key, axis: d.axis })),
      exits: this.exits.filter((x) => on(x.z)).map((x) => ({ x: x.x, y: x.y })),
      teleporters: this.teleporters.filter((t) => on(t.z)).map((t) => ({ x: t.x, y: t.y })),
      lifts: this.lifts.filter((l) => l.floor === f).flatMap((l) => l.cells.map((c) => ({ x: c.x, y: c.y }))),
    };
  }

  // ------------------------------------------------------------ reading

  state(): GameState {
    const p = this.player;
    const f = bandAt(this.level, p.z + 1);
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      floor: f,
      floorName: this.level.floors[f].name,
      stuck: this.stuckView(),
      yaw: ((((p.yaw * 180) / Math.PI) % 360) + 360) % 360,
      pitch: p.pitch,
      onGround: p.onGround,
      paused: this.paused,
      rain: this.rain,
      rainDrops: this.rain ? this.rainPos.reduce((n, v, i) => (i % 4 === 3 && v > 0 ? n + 1 : n), 0) : 0,
      preset: this.renderer.preset,
      quads: this.renderer.quads,
      doors: this.doors.map((d) => ({ x: d.x, y: d.y, floor: d.floor, open: d.open })),
      frames: this.frames,
      eyeZ: p.eyeZ,
      vz: p.vz,
      allowJump: this.allowJump,
      health: this.health,
      armor: this.armor,
      dead: this.dead,
      weapon: this.weapon,
      owned: ALL_WEAPON_IDS.filter((w) => this.owned.has(w)),
      ammo: this.defs[this.weapon].magazine ? this.mags[this.weapon] : null,
      reserve: this.shownAmmo((a) => this.reserve[a]),
      reloading: this.reloadLeft > 0,
      switching: this.switchTo !== null || this.lowered > 0,
      shots: this.shots,
      lastHit: this.lastHit,
      puffs: this.effects.filter((e) => SURFACE_IMPACTS.has(e.kind)).length,
      explosions: this.effects.filter((e) => e.kind === 'boom').length,
      blood: this.effects.filter((e) => e.kind === 'blood' || e.kind === 'ichor' || e.kind === 'oil').length,
      fx: { kinds: countKinds(this.effects), ...this.fx.info(), weather: this.weather.info() },
      recoil: this.recoilInfo(),
      rockets: this.rockets.length,
      fireballs: this.fireballs.length,
      pickups: this.pickups.map((pk) => ({ type: pk.type, x: pk.x, y: pk.y, z: Math.round(this.floatZ(pk.x, pk.y, pk.z) * 10) / 10, taken: pk.taken })),
      enemies: this.enemies.map((e) => ({
        id: e.id,
        type: e.def.id,
        x: e.x,
        y: e.y,
        z: e.z,
        health: e.health,
        mode: e.mode,
        awake: e.awake,
        sees: e.seesPlayer,
        frame: this.drawnLooks.get(e.id) ?? enemyFrame(e, p.x, p.y, this.time).frame,
        flip: this.drawnLooks.has(e.id) ? this.drawnFlips.has(e.id) : enemyFrame(e, p.x, p.y, this.time).flip,
        loaded:
          this.drawnLooks.has(e.id) ||
          this.renderer.hasLayer(`enemy/${e.def.id}/${enemyFrame(e, p.x, p.y, this.time).frame}${(this.sheetOf(e).tiles ?? 1) > 1 ? '#0,0' : ''}`),
        counts: countsAsFoe(e.def),
      })),
      props: this.decorations.flatMap((d) => {
        if (!d.prop) return [];
        const v = this.propView(d, d.prop);
        return [
          {
            id: d.id ?? '',
            art: d.texture,
            mount: d.prop.def.mount,
            texture: v.tex,
            flip: v.flip,
            loaded: this.renderer.hasLayer(v.tex) || (d.prop.def.tiles > 1 && this.renderer.hasLayer(`${v.tex}#0,0`)),
            onWall: !!d.prop.wall,
            light: d.prop.def.light ? Math.round(this.flicker(d) * 100) / 100 : 0,
          },
        ];
      }),
      voices: [...this.creatureVoices],
      switches: this.switches.map((s) => ({ type: s.type, x: s.x, y: s.y, on: s.type === 'button' ? s.pressed > 0 : s.on })),
      keys: [...this.keys],
      difficulty: this.difficulty,
      kills: this.kills,
      finished: this.finished,
      stats: this.stats(),
      audio: {
        on: !!this.audio,
        custom: this.sounds ? [...this.sounds.custom.keys()] : [],
        last: this.sounds?.last ?? null,
        played: this.sounds?.played ?? 0,
        recent: this.sounds ? [...this.sounds.recent] : [],
        shots: [...this.shotSounds],
        music: this.musicState,
        musicOn: this.musicOn,
        musicLayer: this.music?.tune ? this.musicLevel : -1,
        layersReady: this.music?.tune?.layers.length === 2,
        stings: [...this.stingsPlayed],
        env: this.env ? this.env.probe() : null,
      },
      viewFrame: this.viewFrame,
      viewFrameLoaded: this.viewFrame ? this.viewFrame === 'scope' || this.renderer.hasOverlay(this.viewFrame) : null,
      picturesLoading: this.picturesLoading,
      lifts: this.lifts.map((l) => ({ floor: l.floor, x: l.cells[0].x, y: l.cells[0].y, pos: l.pos, low: l.low, high: l.high, moving: l.pos !== l.target })),
      barrels: this.barrels.map((b) => ({ id: b.id, x: b.x, y: b.y, gone: b.gone, health: b.health })),
      teleporters: this.teleporters.map((t) => ({ id: t.id, x: t.x, y: t.y, to: t.to })),
      checkpoint: this.checkpoint?.n ?? 0,
      checkpoints: this.checkpoints.map((c) => ({
        id: c.id,
        n: c.n,
        x: c.x,
        y: c.y,
        floor: c.floor,
        lit: c.n <= (this.checkpoint?.n ?? 0),
        look: this.checkpointLook,
      })),
      powers: [...this.powers].map(([id, left]) => ({
        id,
        left: left === Infinity ? null : Math.round(left * 10) / 10,
        ...(left === Infinity ? { lasts: this.powerScope.get(id) ?? ('round' as const) } : {}),
      })),
      secrets: { found: this.secretsFound.size, total: this.secretCount },
      hazard: this.hazardNow,
      water: {
        in: !!this.wetNow,
        deep: !!this.wetNow?.deep,
        swimming: this.swimNow,
        under: !!this.underNow,
        breath: Math.round(this.air * 10) / 10,
        color: (this.underNow ?? this.wetNow)?.water.color ?? null,
        muffled: this.muffled,
      },
      maxAmmo: this.shownAmmo((a) => this.maxAmmo(a)),
      mapRevealed: this.mapRevealed,
      torch: this.settings.flashlight.enabled ? { on: this.torch.on, battery: this.torch.battery, charging: this.charging !== null } : null,
      draw: this.drawing ? this.drawn : 0,
      aim: { t: this.aimT, zoom: this.zoomNow() },
      shotsFlying: this.rockets.map((r) => ({
        kind: r.kind ?? 'rocket',
        x: r.x,
        y: r.y,
        z: r.z,
        ...(r.weapon ? { weapon: r.weapon } : {}),
        ...(this.thrownPicture(r) ? { picture: this.thrownPicture(r)! } : {}),
      })),
      lastShotNote: this.lastShotNote,
      stations: this.wallItems
        .filter((w) => w.kind === 'charger' || w.kind === 'medic')
        .map((w) => ({ id: w.id, kind: w.kind as 'charger' | 'medic', charge: w.kind === 'medic' ? (w.charge ?? 0) : null })),
      story: {
        fired: [...this.storyRunner.fired],
        read: [...this.readThings],
        collected: [...this.collected],
        cutscene: this.storyRunner.cutscene?.name ?? null,
        dialogue: this.talk.view() ?? this.remoteTalk,
        flags: [...this.flags].sort(),
        hidden: [...this.hiddenThings.keys()],
        darkness: this.ambient ?? 0,
        walls: this.wallItems.length,
        usables: this.usables.filter((u) => !u.gone).length,
        posts: this.posts.length,
      },
    };
  }

  // ------------------------------------------------------------ help for a player who is stuck (owner spec, Stage 4.5)

  /**
   * Help for a player who is stuck: on unless Game settings turns it off (stuckHelp), on a map played to its end
   * (campaign or co-op; not deathmatch, team or horde). After STUCK_AFTER seconds with no step towards the next goal (a
   * key, a door, a switch or the exit), its marker shows and the automap draws the way; "I'm stuck" (askStuck) at once.
   */
  get stuckHelp(): boolean {
    return this.settings.stuckHelp !== false && (!this.match || this.mode === 'coop');
  }
  private stuckState: { goal: string; best: number; since: number; check: number; shown: boolean; asked: boolean; route: StuckRoute | null } = {
    goal: '',
    best: Infinity,
    since: 0,
    check: 0,
    shown: false,
    asked: false,
    route: null,
  };

  /** The next goal and the way there, from where the player is now (stuckHelp.ts). */
  private stuckRoute(): StuckRoute | null {
    // PROG: the progression solver first (it follows keys, switches, story steps and drops with no way back); the
    // walk below when it can't tell from here.
    const solved = this.solverRoute();
    if (solved) return solved;
    const p = this.player;
    const keyPickups: { id: string; color: KeyColor; x: number; y: number; z: number }[] = [];
    for (const k of this.pickups) {
      const color = k.taken ? undefined : thingInfo(k.type).key;
      if (color) keyPickups.push({ id: k.id, color, x: k.x, y: k.y, z: k.z });
    }
    for (const u of this.usables)
      if (!u.gone && u.artifact?.collect && u.artifact.key) keyPickups.push({ id: u.id, color: u.artifact.key, x: u.x, y: u.y, z: u.z });
    const teleports: { from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number } }[] = [];
    for (const t of this.teleporters) {
      const d = t.to ? this.dests.get(t.to) : undefined;
      if (d) teleports.push({ from: t, to: { x: d.x, y: d.y, z: standHeight(this.space, d.floor, d.x, d.y) } });
    }
    return nextGoal({
      space: this.space,
      player: { x: p.x, y: p.y, z: p.z },
      keys: this.keys,
      doors: this.doors,
      keyPickups,
      switches: this.switches.map((s) => ({ id: s.id, x: s.x, y: s.y, z: s.z, on: s.on, exit: s.exit, opens: s.doors })),
      // A switch that ends the map is a way out as well.
      exits: [...this.exits, ...this.switches.filter((s) => s.exit).map((s) => ({ x: s.x + 0.5, y: s.y + 0.5, z: s.z }))],
      teleports,
    });
  }

  /** PROG: the next goal from the progression solver (src/project/playable/nextGoal.ts), in stuckHelp's shape. */
  private solverRoute(): StuckRoute | null {
    const p = this.player;
    const under = this.cellUnder(p.x, p.y, p.z);
    if (!under) return null;
    const opened = [...this.doors.filter((d) => d.open > 0.5 || d.target === 1).map((d) => `${d.floor}:${d.x}:${d.y}`), ...this.switches.filter((s) => s.on).map((s) => s.id)];
    let r: ReturnType<typeof solverNextGoal> = null;
    try {
      r = solverNextGoal(this.level, { floor: under.f, x: p.x, y: p.y, keys: [...this.keys], opened, difficulty: this.difficulty, mode: this.mode === 'coop' ? 'coop' : 'campaign' }, this.story);
    } catch {
      return null;
    }
    if (!r) return null;
    const x = r.goal.x + 0.5;
    const y = r.goal.y + 0.5;
    return { goal: { ...r.goal, x, y, z: standHeight(this.space, r.goal.floor, x, y) }, route: r.route };
  }

  private stuckGoal(r: StuckRoute): string {
    return `${r.goal.kind}:${r.goal.floor}:${Math.floor(r.goal.x)}:${Math.floor(r.goal.y)}`;
  }

  /** Once a second: a new goal (a key taken, a door opened) or a step nearer to it is progress; none for long shows the way. */
  private tickStuckHelp(dt: number): void {
    if (!this.stuckHelp || this.finished) return;
    const st = this.stuckState;
    st.check -= dt;
    if (st.check > 0) return;
    st.check = 1;
    const r = this.stuckRoute();
    st.route = r;
    if (!r) {
      st.goal = '';
      st.shown = st.asked = false;
      return;
    }
    const id = this.stuckGoal(r);
    if (id !== st.goal) {
      st.goal = id;
      st.best = r.route.length;
      st.since = this.time;
      st.shown = st.asked = false;
      return;
    }
    if (r.route.length < st.best - 1) {
      st.best = r.route.length;
      st.since = this.time;
    }
    if (!st.shown && this.time - st.since >= STUCK_AFTER) {
      st.shown = true;
      this.onMessage(`Stuck? The way to ${r.goal.label} is marked, and drawn on the map.`);
    }
  }

  /** "I'm stuck" (the pause menu): the way to the next goal shows now. Null: there is none to show from here. */
  askStuck(): StuckRoute | null {
    if (!this.stuckHelp) return null;
    const st = this.stuckState;
    const r = this.stuckRoute();
    st.route = r;
    st.check = 1;
    if (!r) return null;
    st.goal = this.stuckGoal(r);
    st.best = r.route.length;
    st.since = this.time;
    st.shown = st.asked = true;
    return r;
  }

  /** The goal and the way there while the help shows (null: it does not). */
  stuckHint(): (StuckRoute & { asked: boolean }) | null {
    const st = this.stuckState;
    return st.shown && st.route && this.stuckHelp ? { ...st.route, asked: st.asked } : null;
  }

  private stuckView(): GameState['stuck'] {
    const h = this.stuckHint();
    return h ? { ...h.goal, steps: h.route.length, asked: h.asked } : null;
  }

  /** Is the player's span reachable for enemies (tests)? Works straight after the start: the map is made first if it is not yet. */
  navDistance(x: number, y: number, z: number): number {
    // Made even on a map with no enemies (the game itself only keeps it up for them).
    this.updateNav(0, true);
    const s = spanAt(this.space, Math.floor(x), Math.floor(y), z + 0.01);
    const d = s >= 0 ? this.nav.dist[s] : FAR;
    return d === FAR ? -1 : d;
  }
}
