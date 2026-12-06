/**
 * The game: runs one map of a project. It only reads the project; the editor
 * hands it a copy when Play is pressed, so the playtest is the real game.
 *
 * The simulation runs in fixed steps of 1/60 s, separate from drawing, so it
 * behaves the same on every computer (and tests can run it without waiting).
 * Random choices (enemy aim, weapon spread) come from a seeded generator, so
 * the same inputs always play out the same way.
 */
import { SPRITE_UNITS, VIEW_BASE, WEAPON_FRAMES } from '../assets/builtin';
import { DEFAULT_TEXTURES } from '../project/defaults';
import { findPlayerStart } from '../project/maps';
import { doorAxis } from '../project/ops';
import {
  AMMO_MAX,
  AMMO_NAMES,
  AMMO_PICKUP,
  AMMO_TYPES,
  DIFFICULTIES,
  HEALTH_PACK,
  WEAPON_AMMO,
  WEAPON_PICKUP_AMMO,
  appearsOn,
  defaultRules,
  enemyStats,
  keptByCount,
} from '../project/rules';
import { SPAN_ROOF, SPAN_SKY, bandAt, buildSpace, columnIndex, spanAt, standHeight, type Space } from '../project/space';
import { WEAPON_IDS, angleDir, isEnemy, isItem, thingInfo, type WeaponId } from '../project/things';
import {
  MAX_STEP_UP,
  PLAYER_HEIGHT,
  type AmmoType,
  type Difficulty,
  type DifficultyRules,
  type EnemyId,
  type GameSettings,
  type KeyColor,
  type Level,
  type Thing,
  type ThingType,
} from '../project/types';
import { ENEMY_SHEETS, EnemyBrain, HEARING, enemyFrame, enemyMiddle, makeEnemy, rayHitsEnemy, type Enemy, type EnemyHost } from './enemies';
import { MeshBuilder, UNIT, buildMapMesh } from './mesh';
import { FAR, Nav } from './nav';
import { EYE_HEIGHT, Mover, PLAYER_RADIUS, RUN_SPEED, WALK_SPEED, type Blocker, type Body, type PlayerState } from './player';
import { Renderer, TEX_SIZE, skyLook, type OverlayItem, type Preset } from './renderer';
import { Sounds, type SoundId } from './sound';
import { frameAt, frameId, pickAnimation, type SpriteSheet } from '../project/media';

const IDLE = ['idle'] as const;
import { fitSquare, loadEnemyImages, loadGameImages, loadWeaponImages, type GameImage } from './textures';
import { SWITCH_TIME, WEAPONS, type WeaponDef } from './weapons';

const TICK = 1 / 60;
const RAIN_DROPS = 1400;
const TURN_SPEED = 2.4; // radians per second for keyboard turning
const DOOR_SPEED = 1.6; // fraction of the door per second
const DOOR_WAIT = 4; // seconds a door stays open
const BUTTON_WAIT = 6; // seconds a door opened by a button stays open
const MAX_HEALTH = 100;
const ARMOR_VEST = 100;
/** How close (map units) the player must come to collect a pickup. */
const PICKUP_REACH = 0.55;
/** How close the player must be to flip a switch or open a door. */
const USE_REACH = 1.4;
/** Stepping this close to a level exit finishes the map. */
const EXIT_REACH = 0.42;
const PUFF_TIME = 0.3;
const BOOM_TIME = 0.6;
const BLOOD_TIME = 0.36;
const FIRE_TIME = 0.4;
const FIREBALL_SPEED = 8;
/** Shots that pass just above or below an enemy still hit it (height steps); helps with mouse and touch aiming. */
const AIM_HELP = 2.5;

export interface Controls {
  /** −1 … 1: backwards / forwards. */
  forward: number;
  /** −1 … 1: left / right. */
  strafe: number;
  /** −1 … 1: turn left / right (keyboard). */
  turn: number;
  run: boolean;
  /** Fire held down. */
  fire: boolean;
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
}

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
}

/** A bullet puff, an explosion, a splash of blood or a fireball bursting, in world units (y up). */
interface Effect {
  kind: 'puff' | 'boom' | 'blood' | 'ichor' | 'fire';
  x: number;
  y: number;
  z: number;
  age: number;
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
}

interface Fireball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  damage: number;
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
  exit: boolean;
  light: number;
}

interface ExitPad {
  x: number;
  y: number;
  z: number;
  light: number;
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
}

/** The end-of-map score. */
export interface LevelStats {
  kills: number;
  enemies: number;
  items: number;
  itemsTotal: number;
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
  /** The creator's own sound files, by asset id: replacements for game sounds and map music. */
  audio?: ReadonlyMap<string, Uint8Array>;
  /** The player's Music switch (default on). */
  music?: boolean;
  /** How many cells one repeat of each of the creator's textures covers (only those not 1). */
  textureScales?: Readonly<Record<string, number>>;
  /** Frames and animations of the creator's sprite sheets, by asset id (their frames are in `images` as "id#n"). */
  sheets?: Readonly<Record<string, SpriteSheet>>;
}

export interface GameState {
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
  reserve: Record<AmmoType, number>;
  reloading: boolean;
  switching: boolean;
  shots: number;
  lastHit: Hit | null;
  puffs: number;
  explosions: number;
  blood: number;
  rockets: number;
  fireballs: number;
  pickups: { type: ThingType; x: number; y: number; taken: boolean }[];
  /** `frame`: the built-in picture (e.g. "walk2_r0"), or the creator's own one ("spr_x#3") when Looks gives it one. */
  enemies: { id: string; type: EnemyId; x: number; y: number; z: number; health: number; mode: string; awake: boolean; sees: boolean; frame: string }[];
  switches: { type: 'switch' | 'button'; x: number; y: number; on: boolean }[];
  keys: KeyColor[];
  difficulty: Difficulty;
  kills: number;
  finished: boolean;
  stats: LevelStats;
  /** Sound: which game sounds use the creator's recordings, the last sound played, the map's music. */
  audio: { on: boolean; custom: SoundId[]; last: { id: SoundId; custom: boolean } | null; played: number; music: 'none' | 'loading' | 'playing'; musicOn: boolean };
  /** The weapon picture drawn last frame, e.g. "pistol/fire1" (null when none). */
  viewFrame: string | null;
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

/** The six weapons with the creator's numbers. */
function weaponDefs(settings: GameSettings): Record<WeaponId, WeaponDef> {
  const out = {} as Record<WeaponId, WeaponDef>;
  for (const w of WEAPON_IDS) {
    const s = settings.weapons[w];
    out[w] = {
      ...WEAPONS[w],
      damage: s.damage,
      rate: 1 / s.shotsPerSecond,
      magazine: w === 'knife' ? 0 : s.magazine,
      reload: w === 'knife' ? 0 : s.reload,
      range: s.range,
    };
  }
  return out;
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
  private effects: Effect[] = [];
  private rockets: Rocket[] = [];
  private fireballs: Fireball[] = [];
  private dynamic = new MeshBuilder(64);
  private blockers: Blocker[] = [];
  private bodies: Body[] = [];
  private playerBody: Body = { x: 0, y: 0, z: 0, r: PLAYER_RADIUS, h: PLAYER_HEIGHT, solid: true };
  readonly controls: Controls = { forward: 0, strafe: 0, turn: 0, run: false, fire: false };
  private look = { x: 0, y: 0 };
  private useQueued = false;
  private jumpQueued = false;
  private reloadQueued = false;
  readonly allowJump: boolean;
  private carry: PlayerCarry | null;
  // Player condition and weapons.
  health = MAX_HEALTH;
  armor = 0;
  dead = false;
  weapon: WeaponId = 'pistol';
  private owned = new Set<WeaponId>();
  private mags = {} as Record<WeaponId, number>;
  private reserve = { bullets: 0, shells: 0, rockets: 0 } as Record<AmmoType, number>;
  private keys = new Set<KeyColor>();
  private cooldown = 0;
  private reloadLeft = 0;
  private dryFired = false;
  private switchTo: WeaponId | null = null;
  /** 0 = weapon up, 1 = fully lowered (while switching). */
  private lowered = 0;
  private anim: { frames: readonly [string, number][]; i: number; t: number } | null = null;
  private spin = 0;
  private flash = 0;
  private bob = { phase: 0, amount: 0 };
  private shots = 0;
  private lastHit: Hit | null = null;
  private viewFrame: string | null = null;
  /** Gunfire this step: wakes enemies that can hear it. */
  private noise = false;
  private navTimer = 0;
  private enemyMoved = false;
  private rand: () => number = seeded(1);
  // The score.
  private kills = 0;
  private itemsTaken = 0;
  private playTime = 0;
  finished = false;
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
  private audio: { ctx: AudioContext; gain: GainNode } | null = null;
  private audioFiles: ReadonlyMap<string, Uint8Array>;
  private sheets: Readonly<Record<string, SpriteSheet>>;
  /** The creator's pictures the game has, with their sizes in pixels. */
  readonly ownImages = new Map<string, [number, number]>();
  /** The own picture each enemy with a Look showed last frame. */
  private drawnLooks = new Map<string, string>();
  private music: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private musicState: 'none' | 'loading' | 'playing' = 'none';
  musicOn = true;
  private sounds: Sounds | null = null;
  /** Called with short messages for the player (locked doors, pickups). */
  onMessage: (text: string) => void = () => {};
  /** Called when something the HUD shows changes (floor, prompts, health, ammo). */
  onHud: (hud: Hud) => void = () => {};
  /** Called when the player picks something up or gets hurt (for a screen flash). */
  onFlash: (kind: 'pickup' | 'hurt') => void = () => {};
  /** Called once when the player reaches the level exit. */
  onFinish: (stats: LevelStats) => void = () => {};
  private hudKey = '';

  private constructor(
    readonly canvas: HTMLCanvasElement,
    readonly level: Level,
    renderer: Renderer,
    options: GameOptions,
  ) {
    this.renderer = renderer;
    this.settings = options.settings ?? { title: '', startLevelId: level.id, allowJump: true, ...defaultRules() };
    this.difficulty = options.difficulty && DIFFICULTIES.includes(options.difficulty) ? options.difficulty : this.settings.difficulty.default;
    this.rules = this.settings.difficulty.levels[this.difficulty];
    this.defs = weaponDefs(this.settings);
    this.carry = options.carry ?? null;
    this.allowJump = options.allowJump ?? this.settings.allowJump;
    this.space = buildSpace(level);
    this.mover = new Mover(this.space, () => this.blockers, () => this.bodies);
    this.nav = new Nav(this.space);
    this.brain = new EnemyBrain(this.enemyHost());
    this.rain = options.rain ?? level.environment.rain;
    this.audioFiles = options.audio ?? new Map();
    this.sheets = options.sheets ?? {};
    this.musicOn = options.music !== false;
    renderer.setPreset(options.preset);
    const mesh = new MeshBuilder(8192);
    const scales = options.textureScales ?? {};
    buildMapMesh(this.space, renderer.layerOf, mesh, (id) => scales[id] ?? 1);
    renderer.setStaticMesh(mesh);
    this.collectDoors();
    this.player = { x: 0, y: 0, z: 0, vz: 0, yaw: 0, pitch: 0, onGround: true, eyeZ: 0 };
    this.restart();
  }

  /** Make a game for one map. Throws a plain-language Error if it cannot run. */
  static async create(canvas: HTMLCanvasElement, level: Level, options: GameOptions): Promise<Game> {
    if (!findPlayerStart(level)) throw new Error('This map has no player start. Place one with the Player Start tool (P).');
    const renderer = new Renderer(canvas);
    const enemyIds = new Set<EnemyId>();
    for (const f of level.floors) for (const t of f.things) if (isEnemy(t.type)) enemyIds.add(thingInfo(t.type).enemy!);
    // Built-in textures: the ones painted on this map, and the defaults the game falls back to.
    const used = new Set<string>(Object.values(DEFAULT_TEXTURES));
    for (const f of level.floors)
      for (const c of f.cells) {
        used.add(c.wall).add(c.floor).add(c.ceiling);
        if (c.door) used.add(c.door.texture);
      }
    const [images, enemies, weapons] = await Promise.all([loadGameImages(used), loadEnemyImages(enemyIds), loadWeaponImages()]);
    const own = options.images ?? [];
    // The creator's own pictures come before the enemy frames, so a very full map never loses them.
    renderer.setTextures([...images, ...own.map(fitSquare), ...enemies]);
    // Own pictures for weapons in hand are drawn over the view at their own size.
    const hands = new Set(Object.entries(options.settings?.looks ?? {}).flatMap(([k, v]) => (k.startsWith('hand_') && v ? [v] : [])));
    const handImages = own.filter((i) => hands.has(i.id.split('#')[0])).map((i) => ({ id: `own/${i.id}`, source: i.source }));
    renderer.setOverlayImages([...weapons, ...handImages]);
    const game = new Game(canvas, level, renderer, options);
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

  /** Put every enemy, pickup, switch, exit and decoration of the map in place, for this difficulty. */
  private collectThings(): void {
    this.pickups = [];
    this.enemies = [];
    this.switches = [];
    this.exits = [];
    this.decorations = [];
    const d = this.difficulty;
    this.level.floors.forEach((floor, f) => {
      for (const t of floor.things) {
        if (t.type === 'player_start' || !appearsOn(t, d)) continue;
        const z = standHeight(this.space, f, t.x, t.y);
        const light = this.lightAt(t.x, t.y, z);
        const info = thingInfo(t.type);
        if (info.enemy) {
          if (!keptByCount(t, this.rules.enemyCount)) continue;
          const stats = enemyStats(this.settings, info.enemy, t, d);
          this.enemies.push(makeEnemy(t.id, info.enemy, stats, t.x, t.y, z, t.angle, t.props.ambush === true));
        } else if (t.type === 'switch' || t.type === 'button') {
          this.switches.push(this.makeSwitch(t, f, z, light));
        } else if (t.type === 'exit') {
          this.exits.push({ x: t.x, y: t.y, z, light });
        } else if (t.type === 'decoration') {
          const art = typeof t.props.art === 'string' ? t.props.art : '';
          if (!art) continue;
          const size = typeof t.props.size === 'number' ? Math.max(0.1, Math.min(4, t.props.size)) : 1;
          const deco: Sprite = { x: t.x, y: t.y, z, texture: art, size, light };
          if (t.props.solid === true) deco.body = { x: t.x, y: t.y, z, r: Math.min(0.45, size * 0.3), h: size / UNIT, solid: true };
          this.decorations.push(deco);
        } else if (isItem(t.type)) {
          const resource = t.type.startsWith('pickup_') || t.type.startsWith('ammo_');
          if (resource && !keptByCount(t, this.rules.pickupCount)) continue;
          this.pickups.push({ id: t.id, type: t.type, x: t.x, y: t.y, z, sprite: info.sprite, light, taken: false });
        }
      }
    });
    this.bodies = [this.playerBody, ...this.enemies.map((e) => e.body), ...this.decorations.flatMap((s) => (s.body ? [s.body] : []))];
  }

  private makeSwitch(t: Thing, f: number, z: number, light: number): SwitchState {
    const { dx, dy } = angleDir(t.angle);
    const x = Math.floor(t.x);
    const y = Math.floor(t.y);
    const doors: DoorState[] = [];
    for (const l of t.links ?? []) {
      const door = this.doors.find((q) => q.floor === f && q.x === l.x && q.y === l.y);
      if (door) doors.push(door);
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
      exit: t.props.exit === true,
      light,
    };
  }

  private updateBlockers(): void {
    this.blockers = this.doors.map((d) => ({ column: d.column, bottom: d.bottom + d.open * (d.top - d.bottom), top: d.top }));
  }

  /** What the player has at the start of this map: brought along, or fresh from the game settings and difficulty. */
  private startKit(): PlayerCarry {
    if (this.carry) return structuredClone(this.carry);
    const owned = WEAPON_IDS.filter((w) => this.settings.weapons[w].start);
    if (!owned.length) owned.push('knife');
    const mags = {} as Record<WeaponId, number>;
    for (const w of WEAPON_IDS) mags[w] = this.defs[w].magazine;
    const reserve = {} as Record<AmmoType, number>;
    for (const a of AMMO_TYPES) reserve[a] = Math.min(AMMO_MAX[a], Math.round((this.settings.player.startAmmo[a] * this.rules.startAmmo) / 100));
    const weapon = owned.includes('pistol') ? 'pistol' : (owned.find((w) => w !== 'knife') ?? owned[0]);
    return { health: this.rules.startHealth, armor: 0, owned, mags, reserve, weapon };
  }

  /** What the player has now, to take to the next map. */
  carryOut(): PlayerCarry {
    return {
      health: Math.max(1, this.health),
      armor: this.armor,
      owned: WEAPON_IDS.filter((w) => this.owned.has(w)),
      mags: { ...this.mags },
      reserve: { ...this.reserve },
      weapon: this.switchTo ?? this.weapon,
    };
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
    this.rand = seeded(1);
    this.rainCount = 0;
    this.collectThings();
    this.effects = [];
    this.rockets = [];
    this.fireballs = [];
    const kit = this.startKit();
    this.health = kit.health;
    this.armor = kit.armor;
    this.dead = false;
    this.owned = new Set(kit.owned);
    this.mags = { ...kit.mags };
    this.reserve = { ...kit.reserve };
    this.weapon = kit.weapon;
    this.keys = new Set();
    this.cooldown = 0;
    this.reloadLeft = 0;
    this.dryFired = false;
    this.switchTo = null;
    this.lowered = 0;
    this.anim = null;
    this.spin = 0;
    this.flash = 0;
    this.kills = 0;
    this.itemsTaken = 0;
    this.playTime = 0;
    this.finished = false;
    this.noise = false;
    this.navTimer = 0;
    this.nav.source = -2;
    this.controls.fire = false;
    this.jumpQueued = false;
    this.reloadQueued = false;
    this.useQueued = false;
    this.syncPlayerBody();
    this.updateHud();
  }

  private syncPlayerBody(): void {
    const b = this.playerBody;
    b.x = this.player.x;
    b.y = this.player.y;
    b.z = this.player.z;
    b.solid = !this.dead;
  }

  // ------------------------------------------------------------ control

  start(): void {
    if (this.raf) return;
    this.last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (!this.paused && !this.timeHeld) {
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
    void this.audio?.ctx.close();
    this.audio = null;
    this.sounds = null;
    this.music = null;
    this.renderer.dispose();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.controls.fire = false;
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
    return true;
  }

  /** Next (1) or previous (−1) weapon the player has, in slot order. */
  cycleWeapon(dir: 1 | -1): void {
    const owned = WEAPON_IDS.filter((w) => this.owned.has(w));
    const cur = owned.indexOf(this.switchTo ?? this.weapon);
    this.selectWeapon(owned[(cur + dir + owned.length) % owned.length]);
  }

  /** Give a weapon with a full magazine and some spare ammunition (tests and the debug panel). */
  giveWeapon(w: WeaponId): void {
    this.owned.add(w);
    this.mags[w] = this.defs[w].magazine;
    const a = WEAPON_AMMO[w];
    if (a) this.reserve[a] = Math.min(AMMO_MAX[a], this.reserve[a] + Math.max(this.defs[w].magazine * 2, WEAPON_PICKUP_AMMO[w]));
  }

  /** Set spare ammunition directly (tests). */
  setReserve(a: AmmoType, n: number): void {
    this.reserve[a] = Math.max(0, Math.min(AMMO_MAX[a], Math.round(n)));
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

  /** Move the player (for tests and the debug panel). */
  teleport(x: number, y: number, floor: number): void {
    const p = this.player;
    p.x = x;
    p.y = y;
    p.z = standHeight(this.space, floor, x, y);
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
    Object.assign(this.controls, { forward: 0, strafe: 0, turn: 0, run: false, fire: false }, held);
    if (use) this.use();
    if (jump) this.jump();
    if (reload) this.reload();
    if (weapon) this.selectWeapon(weapon);
    if (cycle) this.cycleWeapon(cycle);
    if (lookX || lookY) this.addLook(lookX ?? 0, lookY ?? 0);
    const n = Math.round(seconds / TICK);
    for (let i = 0; i < n; i++) this.tick(TICK);
    Object.assign(this.controls, { forward: 0, strafe: 0, turn: 0, run: false, fire: false });
    this.updateHud();
    this.draw();
  }

  private tick(dt: number): void {
    if (this.finished) return;
    this.time += dt;
    if (!this.dead) this.playTime += dt;
    const p = this.player;
    const c = this.controls;
    // Look.
    if (!this.dead) {
      p.yaw += this.look.x * 0.0026 + c.turn * TURN_SPEED * dt;
      p.pitch = Math.max(-1.15, Math.min(1.15, p.pitch - this.look.y * 0.0026));
    }
    this.look.x = 0;
    this.look.y = 0;
    // Jump.
    if (this.jumpQueued) {
      this.jumpQueued = false;
      if (this.allowJump && !this.dead) this.mover.jump(p);
    }
    // Move.
    const speed = this.dead ? 0 : (c.run ? RUN_SPEED : WALK_SPEED) * dt;
    let fx = c.forward;
    let sx = c.strafe;
    const len = Math.hypot(fx, sx);
    if (len > 1) {
      fx /= len;
      sx /= len;
    }
    const cos = Math.cos(p.yaw);
    const sin = Math.sin(p.yaw);
    const dx = (cos * fx - sin * sx) * speed;
    const dy = (sin * fx + cos * sx) * speed;
    this.syncPlayerBody();
    this.mover.move(p, dx, dy, dt, this.playerBody);
    this.mover.settleEye(p, dt);
    if (this.dead) p.eyeZ = Math.max(p.z + 1.5, p.eyeZ - dt * 12);
    this.syncPlayerBody();
    // The weapon bobs while walking.
    const walking = p.onGround && Math.hypot(dx, dy) > 0.001;
    this.bob.amount += ((walking ? 1 : 0) - this.bob.amount) * Math.min(1, dt * 8);
    if (walking) this.bob.phase += dt * (c.run ? 11 : 8);
    // Weapons, rockets, effects, pickups.
    if (!this.dead) this.tickWeapon(dt);
    this.tickRockets(dt);
    this.tickFireballs(dt);
    this.effects = this.effects.filter((e) => (e.age += dt) < this.effectTime(e.kind));
    this.flash = Math.max(0, this.flash - dt * 9);
    if (!this.dead) this.collect();
    // Enemies.
    this.updateNav(dt);
    if (this.noise) {
      this.noise = false;
      for (const e of this.enemies) if (!e.awake && e.span >= 0 && this.nav.dist[e.span] <= HEARING) this.brain.wake(e, true);
    }
    for (const e of this.enemies) {
      this.enemyMoved = false;
      this.brain.update(e, dt);
      // Anything that did not walk this step still falls (off a ledge, after a leap, when killed in the air).
      if (!this.enemyMoved && (!e.onGround || e.vz !== 0)) this.mover.move(e, 0, 0, dt, e.body);
    }
    // Switches, doors and the exit.
    if (this.useQueued) {
      this.useQueued = false;
      if (!this.dead) this.tryUse();
    }
    for (const s of this.switches) s.pressed = Math.max(0, s.pressed - dt);
    let moved = false;
    for (const d of this.doors) {
      if (d.target === 1 && d.open >= 1 && !d.held) {
        d.wait -= dt;
        if (d.wait <= 0 && !this.someoneUnder(d)) d.target = 0;
      }
      const goal = d.target;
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
    if (moved) this.updateBlockers();
    if (!this.dead) this.checkExit();
    this.stepRain(dt);
    this.updateHud();
  }

  private effectTime(kind: Effect['kind']): number {
    return kind === 'puff' ? PUFF_TIME : kind === 'boom' ? BOOM_TIME : kind === 'fire' ? FIRE_TIME : BLOOD_TIME;
  }

  /** Keep the enemies' distance map up to date with where the player is. */
  private updateNav(dt: number): void {
    if (!this.enemies.length) return;
    this.navTimer -= dt;
    const p = this.player;
    const span = spanAt(this.space, Math.floor(p.x), Math.floor(p.y), p.z + 0.01);
    if (span === this.nav.source && this.navTimer > 0) return;
    this.navTimer = 0.5;
    this.nav.build(span, (column, k) => {
      const list = this.doorsByColumn.get(column);
      if (!list) return false;
      for (const d of list)
        if ((d.key || d.remote) && d.open < 0.99 && Math.abs(this.space.bottom[k] - d.bottom) < 0.5) return true;
      return false;
    });
    for (const e of this.enemies) e.span = spanAt(this.space, Math.floor(e.x), Math.floor(e.y), e.z + 0.01);
  }

  private enemyHost(): EnemyHost {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const game = this;
    return {
      get player() {
        return game.player;
      },
      get playerDead() {
        return game.dead;
      },
      get nav() {
        return game.nav;
      },
      rand: () => game.rand(),
      lineClear: (ax, ay, az, bx, by, bz) => game.lineClear(ax, ay, az, bx, by, bz),
      moveEnemy: (e, dx, dy, dt) => {
        game.enemyMoved = true;
        return game.mover.move(e, dx, dy, dt, e.body);
      },
      spanOf: (e) => spanAt(game.space, Math.floor(e.x), Math.floor(e.y), e.z + 0.01),
      openDoorFor: (column) => {
        for (const d of game.doorsByColumn.get(column) ?? []) {
          if (d.key || d.remote || d.target === 1) continue;
          d.target = 1;
          d.wait = DOOR_WAIT;
        }
      },
      columnAt: (x, y) => columnIndex(game.space, Math.floor(x), Math.floor(y)),
      hurtPlayer: (amount) => game.damage(amount),
      bullet: (e, hit) => game.enemyBullet(e, hit),
      throwFireball: (e) => game.throwFireball(e),
      sound: (id, x, y) => game.playAt(id as SoundId, x, y),
    };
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

  private someoneUnder(d: DoorState): boolean {
    const inside = (x: number, y: number, z: number, h: number, r: number) =>
      x + r > d.x && x - r < d.x + 1 && y + r > d.y && y - r < d.y + 1 && z < d.top && z + h > d.bottom;
    const p = this.player;
    if (inside(p.x, p.y, p.z, PLAYER_HEIGHT, 0.26)) return true;
    for (const e of this.enemies) if (e.mode !== 'dead' && inside(e.x, e.y, e.z, Math.min(e.def.height, PLAYER_HEIGHT), e.def.radius)) return true;
    return false;
  }

  /** The door in front of the player within reach, if any, and how far. */
  private doorAhead(): { door: DoorState; dist: number } | null {
    const p = this.player;
    for (let t = 0.2; t <= USE_REACH; t += 0.1) {
      const x = Math.floor(p.x + Math.cos(p.yaw) * t);
      const y = Math.floor(p.y + Math.sin(p.yaw) * t);
      const d = this.doors.find(
        (q) => q.x === x && q.y === y && q.bottom <= p.z + MAX_STEP_UP && q.top >= p.z + PLAYER_HEIGHT - 1,
      );
      if (d) return { door: d, dist: t };
      const c = columnIndex(this.space, x, y);
      if (c < 0 || spanAt(this.space, x, y, p.z + 1) < 0) return null;
    }
    return null;
  }

  /** The switch or button the player is looking at within reach, if any, and how far. */
  private switchAhead(): { sw: SwitchState; dist: number } | null {
    const p = this.player;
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

  private tryUse(): void {
    const sw = this.switchAhead();
    const door = this.doorAhead();
    if (sw && (!door || sw.dist <= door.dist + 0.2)) {
      this.useSwitch(sw.sw);
      return;
    }
    if (!door) return;
    const d = door.door;
    if (d.remote) {
      this.play('locked');
      this.onMessage('This door opens with a switch or button somewhere else.');
      return;
    }
    if (d.key && !this.keys.has(d.key)) {
      this.play('locked');
      this.onMessage(`This door is locked. It needs the ${d.key} key.`);
      return;
    }
    if (d.key && d.target === 0 && d.open === 0) this.onMessage(`Opened with the ${d.key} key.`);
    d.target = 1;
    d.wait = DOOR_WAIT;
  }

  private useSwitch(s: SwitchState): void {
    if (s.type === 'button') {
      if (s.pressed > 0) return;
      s.pressed = 1;
      this.play('button');
      for (const d of s.doors) {
        d.target = 1;
        d.wait = Math.max(d.wait, BUTTON_WAIT);
      }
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
    }
    if (s.exit) {
      this.finish();
      return;
    }
    if (!s.doors.length) this.onMessage(s.type === 'button' ? 'Click. Nothing seems to happen.' : 'The switch clicks. Nothing seems to happen.');
  }

  private checkExit(): void {
    const p = this.player;
    for (const x of this.exits)
      if (Math.hypot(x.x - p.x, x.y - p.y) < EXIT_REACH && Math.abs(x.z - p.z) <= 1) {
        this.finish();
        return;
      }
  }

  /** The map is done: stop the game and report the score. */
  finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.controls.fire = false;
    this.play('exit');
    this.updateHud();
    this.onFinish(this.stats());
  }

  stats(): LevelStats {
    return {
      kills: this.kills,
      enemies: this.enemies.length,
      items: this.itemsTaken,
      itemsTotal: this.pickups.filter((pk) => !pk.dropped).length,
      time: Math.round(this.playTime * 10) / 10,
    };
  }

  private updateHud(): void {
    const p = this.player;
    const floor = this.level.floors[bandAt(this.level, p.z + 1)];
    let prompt: string | null = null;
    if (!this.dead && !this.finished) {
      const sw = this.switchAhead();
      const door = this.doorAhead();
      if (sw && (!door || sw.dist <= door.dist + 0.2))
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
      }
    }
    const def = this.defs[this.weapon];
    const ammoType = WEAPON_AMMO[this.weapon];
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
      owned: WEAPON_IDS.filter((w) => this.owned.has(w)),
      keys: (['red', 'blue', 'yellow'] as KeyColor[]).filter((k) => this.keys.has(k)),
      dead: this.dead,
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
    const c = this.controls;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.anim) {
      this.anim.t += dt;
      while (this.anim && this.anim.t >= this.anim.frames[this.anim.i][1]) {
        this.anim.t -= this.anim.frames[this.anim.i][1];
        this.anim.i++;
        if (this.anim.i >= this.anim.frames.length) this.anim = null;
      }
    }
    // Switching: lower the old weapon, then raise the new one.
    if (this.switchTo) {
      this.lowered = Math.min(1, this.lowered + dt / SWITCH_TIME);
      if (this.lowered >= 1) {
        this.weapon = this.switchTo;
        this.switchTo = null;
        this.spin = 0;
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
      if (this.reloadLeft <= 0) {
        this.reloadLeft = 0;
        if (ammoType) {
          const take = Math.min(def.magazine - this.mags[w], this.reserve[ammoType]);
          this.mags[w] += take;
          this.reserve[ammoType] -= take;
        }
      }
      this.reloadQueued = false;
      return;
    }
    if (this.reloadQueued) {
      this.reloadQueued = false;
      this.startReload();
      if (this.reloadLeft > 0) return;
    }
    if (!c.fire) this.dryFired = false;
    if (def.magazine && this.mags[w] === 0 && this.cooldown === 0) {
      // An empty magazine reloads by itself once the last shot is done.
      if (ammoType && this.reserve[ammoType] > 0) {
        this.startReload();
        return;
      }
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
    if (def.spinUp) {
      if (c.fire && this.spin === 0) this.play('spin');
      this.spin = c.fire ? Math.min(1, this.spin + dt / def.spinUp) : Math.max(0, this.spin - dt / (def.spinUp * 2));
      if (this.spin < 1) return;
    }
    if (c.fire && this.cooldown === 0) this.fire(def);
  }

  /** The best weapon that can still shoot (never the rocket launcher: its blast is too risky to switch to unasked). */
  private bestWeapon(): WeaponId | null {
    for (const w of ['rifle', 'shotgun', 'minigun', 'pistol', 'knife'] as WeaponId[]) {
      if (!this.owned.has(w)) continue;
      const a = WEAPON_AMMO[w];
      if (!a || this.mags[w] > 0 || this.reserve[a] > 0) return w;
    }
    return null;
  }

  private startReload(): void {
    const def = this.defs[this.weapon];
    const a = WEAPON_AMMO[this.weapon];
    if (!def.magazine || !a || this.mags[this.weapon] >= def.magazine || this.reserve[a] <= 0) return;
    this.reloadLeft = Math.max(TICK, def.reload);
    this.anim = null;
    this.play('reload');
  }

  private fire(def: WeaponDef): void {
    if (def.magazine) this.mags[def.id]--;
    this.cooldown = def.rate;
    this.anim = { frames: def.frames, i: 0, t: 0 };
    this.flash = Math.max(this.flash, def.flash);
    this.shots++;
    this.play(def.id);
    if (def.id !== 'knife') this.noise = true;
    const p = this.player;
    const eye = { x: p.x, y: p.y, z: p.eyeZ };
    if (def.projectile) {
      const d = this.aim(p.yaw, p.pitch);
      // It leaves from just in front of the player, so it never starts inside a wall.
      this.rockets.push({
        x: eye.x + d.x * 0.3,
        y: eye.y + d.y * 0.3,
        z: eye.z - 0.6 + d.z * 0.3,
        vx: d.x * def.projectile.speed,
        vy: d.y * def.projectile.speed,
        vz: d.z * def.projectile.speed,
        age: 0,
        flown: 0,
      });
      return;
    }
    for (let i = 0; i < def.pellets; i++) {
      const yaw = p.yaw + (this.rand() * 2 - 1) * def.spread;
      const pitch = p.pitch + (this.rand() * 2 - 1) * def.spread * 0.6;
      const d = this.aim(yaw, pitch);
      const wall = this.trace(eye, d, def.range);
      const reach = wall ? wall.dist : def.range;
      // The nearest enemy in the way, if it is nearer than the wall.
      let target: Enemy | null = null;
      let at = reach;
      for (const e of this.enemies) {
        const t = rayHitsEnemy(e, eye, d, at, def.id === 'knife' ? 4 : AIM_HELP);
        if (t !== null && t < at) {
          at = t;
          target = e;
        }
      }
      if (target) {
        const hit = { x: eye.x + d.x * at, y: eye.y + d.y * at, z: Math.max(target.z + 0.5, Math.min(target.z + target.def.height - 0.5, eye.z + d.z * at)) };
        this.lastHit = { ...hit, dist: at, sky: false, enemy: target.id };
        this.effects.push({ kind: target.def.blood, x: hit.x - d.x * 0.1, y: hit.y - d.y * 0.1, z: hit.z * UNIT, age: 0 });
        this.hurtEnemy(target, Math.round(def.damage * (0.85 + this.rand() * 0.3)));
        continue;
      }
      if (!wall) continue;
      this.lastHit = wall;
      if (!wall.sky) this.addPuff(wall, d);
    }
  }

  private hurtEnemy(e: Enemy, amount: number): void {
    if (this.brain.hurt(e, amount)) {
      this.kills++;
      if (e.def.drop) {
        const info = thingInfo(e.def.drop.type);
        this.pickups.push({
          id: `drop-${e.id}`,
          type: e.def.drop.type,
          x: e.x,
          y: e.y,
          z: e.z,
          sprite: info.sprite,
          light: this.lightAt(e.x, e.y, e.z),
          taken: false,
          amount: e.def.drop.amount,
          dropped: true,
        });
      }
    }
  }

  /** Direction for a yaw and pitch, per map unit travelled (z in height steps). */
  private aim(yaw: number, pitch: number): { x: number; y: number; z: number } {
    const cp = Math.cos(pitch);
    return { x: Math.cos(yaw) * cp, y: Math.sin(yaw) * cp, z: Math.sin(pitch) / UNIT };
  }

  private addPuff(hit: Hit, d: { x: number; y: number; z: number }): void {
    // Step back towards the shooter so the puff sits in front of the surface.
    const back = 0.06;
    this.effects.push({ kind: 'puff', x: hit.x - d.x * back, y: hit.y - d.y * back, z: (hit.z - d.z * back) * UNIT, age: 0 });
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

  private tickRockets(dt: number): void {
    const def = this.defs.rocket;
    const keep: Rocket[] = [];
    for (const r of this.rockets) {
      r.age += dt;
      const dist = Math.hypot(r.vx, r.vy, r.vz * UNIT) * dt;
      const steps = Math.max(1, Math.ceil(dist / 0.05));
      let gone = false;
      for (let i = 0; i < steps && !gone; i++) {
        const nx = r.x + (r.vx * dt) / steps;
        const ny = r.y + (r.vy * dt) / steps;
        const nz = r.z + (r.vz * dt) / steps;
        const what = this.pointAt(nx, ny, nz);
        const struck = this.enemies.find(
          (e) => e.mode !== 'dead' && Math.hypot(nx - e.x, ny - e.y) < e.def.radius + 0.1 && nz >= e.z && nz <= e.z + e.def.height,
        );
        if (what === 'open' && !struck) {
          r.x = nx;
          r.y = ny;
          r.z = nz;
          r.flown += dist / steps;
          if (r.flown >= def.range) {
            gone = true;
            this.explode(r.x, r.y, r.z, def);
          }
        } else {
          gone = true;
          if (what === 'solid' || struck) this.explode(r.x, r.y, r.z, def);
        }
      }
      if (!gone && r.age < 8) keep.push(r);
    }
    this.rockets = keep;
  }

  private explode(x: number, y: number, z: number, def: WeaponDef): void {
    this.effects.push({ kind: 'boom', x, y, z: z * UNIT, age: 0 });
    this.lastHit = { x, y, z, dist: 0, sky: false };
    this.play('explosion');
    this.noise = true;
    const p = this.player;
    const r = def.projectile!.radius;
    // Enemies caught in the blast (not through walls).
    for (const e of this.enemies) {
      if (e.mode === 'dead') continue;
      const d = Math.max(0, Math.hypot(e.x - x, e.y - y, (enemyMiddle(e) - z) * UNIT) - e.def.radius);
      if (d >= r || !this.lineClear(x, y, z, e.x, e.y, enemyMiddle(e))) continue;
      this.hurtEnemy(e, Math.round(def.damage * (1 - d / r)));
    }
    // Distance to the middle of the player's body, in map units.
    const d = Math.hypot(p.x - x, p.y - y, (p.z + PLAYER_HEIGHT / 2 - z) * UNIT);
    this.flash = Math.max(this.flash, 1.4 * Math.max(0, 1 - d / 8));
    if (d < r) {
      const k = 1 - d / r;
      // Your own rockets hurt you at half strength, and throw you upwards.
      this.damage(Math.round(def.damage * 0.5 * k));
      if (!this.dead) {
        p.vz = Math.max(p.vz, 46 * k);
        p.onGround = false;
      }
    }
  }

  /** A soldier fires one bullet: it hits, or kicks up a puff near the player. */
  private enemyBullet(e: Enemy, hit: boolean): void {
    if (hit) return;
    const p = this.player;
    const from = { x: e.x, y: e.y, z: e.z + e.def.height * 0.75 };
    const tz = p.z + PLAYER_HEIGHT * (0.2 + this.rand() * 0.8);
    const yaw = Math.atan2(p.y - e.y, p.x - e.x) + (this.rand() * 2 - 1) * 0.12;
    const flat = Math.hypot(p.x - e.x, p.y - e.y);
    const pitch = Math.atan2((tz - from.z) * UNIT, flat);
    const d = this.aim(yaw, pitch);
    const wall = this.trace(from, d, flat + 6);
    if (wall && !wall.sky) this.addPuff(wall, d);
  }

  private throwFireball(e: Enemy): void {
    const p = this.player;
    const from = { x: e.x, y: e.y, z: e.z + e.def.height * 0.7 };
    const to = { x: p.x, y: p.y, z: p.z + PLAYER_HEIGHT * 0.55 };
    const flat = Math.max(0.01, Math.hypot(to.x - from.x, to.y - from.y));
    const yaw = Math.atan2(to.y - from.y, to.x - from.x);
    const pitch = Math.atan2((to.z - from.z) * UNIT, flat);
    const d = this.aim(yaw, pitch);
    // Start just in front of the demon's hand.
    const start = { x: from.x + d.x * (e.def.radius + 0.15), y: from.y + d.y * (e.def.radius + 0.15), z: from.z + d.z * (e.def.radius + 0.15) };
    if (this.pointAt(start.x, start.y, start.z) !== 'open') return;
    this.fireballs.push({
      ...start,
      vx: d.x * FIREBALL_SPEED,
      vy: d.y * FIREBALL_SPEED,
      vz: d.z * FIREBALL_SPEED,
      age: 0,
      damage: Math.round(e.stats.damage * (0.8 + this.rand() * 0.4)),
    });
  }

  private tickFireballs(dt: number): void {
    const keep: Fireball[] = [];
    const p = this.player;
    for (const f of this.fireballs) {
      f.age += dt;
      const dist = Math.hypot(f.vx, f.vy, f.vz * UNIT) * dt;
      const steps = Math.max(1, Math.ceil(dist / 0.05));
      let gone = false;
      for (let i = 0; i < steps && !gone; i++) {
        const nx = f.x + (f.vx * dt) / steps;
        const ny = f.y + (f.vy * dt) / steps;
        const nz = f.z + (f.vz * dt) / steps;
        const hitsPlayer = !this.dead && Math.hypot(nx - p.x, ny - p.y) < PLAYER_RADIUS + 0.14 && nz >= p.z - 0.5 && nz <= p.z + PLAYER_HEIGHT + 0.5;
        const what = this.pointAt(nx, ny, nz);
        if (hitsPlayer || what !== 'open') {
          gone = true;
          if (hitsPlayer) this.damage(f.damage);
          if (what !== 'sky') {
            this.effects.push({ kind: 'fire', x: f.x, y: f.y, z: f.z * UNIT, age: 0 });
            this.playAt('fireball_hit', f.x, f.y);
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
    if (this.dead || amount <= 0 || this.finished) return;
    const scaled = Math.max(1, Math.round((amount * this.rules.playerDamage) / 100));
    if (this.rules.playerDamage <= 0) return;
    const soaked = Math.min(this.armor, Math.round(scaled / 3));
    this.armor -= soaked;
    this.health = Math.max(0, this.health - (scaled - soaked));
    this.play('hurt');
    this.onFlash('hurt');
    if (this.health <= 0) {
      this.dead = true;
      this.controls.fire = false;
      this.play('death');
      this.syncPlayerBody();
    }
  }

  // ------------------------------------------------------------ pickups

  private collect(): void {
    const p = this.player;
    const healthGain = Math.max(1, Math.round((HEALTH_PACK * this.rules.healthPickups) / 100));
    const ammoScale = this.rules.ammoPickups / 100;
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      if (Math.hypot(pk.x - p.x, pk.y - p.y) > PICKUP_REACH) continue;
      if (pk.z < p.z - MAX_STEP_UP - 0.01 || pk.z > p.z + PLAYER_HEIGHT) continue;
      const info = thingInfo(pk.type);
      if (info.weapon) {
        const w = info.weapon;
        const a = WEAPON_AMMO[w];
        const isNew = !this.owned.has(w);
        const extra = a ? Math.max(1, Math.round(WEAPON_PICKUP_AMMO[w] * ammoScale)) : 0;
        if (!isNew && (!a || this.reserve[a] >= AMMO_MAX[a])) continue; // nothing to gain: leave it
        this.owned.add(w);
        if (isNew) this.mags[w] = this.defs[w].magazine;
        if (a) this.reserve[a] = Math.min(AMMO_MAX[a], this.reserve[a] + extra);
        if (isNew) this.selectWeapon(w);
        this.onMessage(
          isNew
            ? `You got the ${this.defs[w].name.toLowerCase()}! Key ${this.defs[w].slot} selects it.`
            : `${this.defs[w].name}: +${extra} ${AMMO_NAMES[a!].toLowerCase()}.`,
        );
        this.play('pickup');
      } else if (info.ammo) {
        const a = info.ammo;
        if (this.reserve[a] >= AMMO_MAX[a]) continue;
        const gain = Math.min(AMMO_MAX[a] - this.reserve[a], pk.amount ?? Math.max(1, Math.round(AMMO_PICKUP[a] * ammoScale)));
        this.reserve[a] += gain;
        this.onMessage(`+${gain} ${AMMO_NAMES[a].toLowerCase()}.`);
        this.play('ammo');
      } else if (info.key) {
        this.keys.add(info.key);
        this.onMessage(`You got the ${info.key} key.`);
        this.play('key');
      } else if (pk.type === 'pickup_health') {
        if (this.health >= MAX_HEALTH) continue; // left for later
        const gain = Math.min(healthGain, MAX_HEALTH - this.health);
        this.health += gain;
        this.onMessage(`Health pack: +${gain} health.`);
        this.play('health');
      } else if (pk.type === 'pickup_armor') {
        if (this.armor >= ARMOR_VEST) continue;
        this.armor = ARMOR_VEST;
        this.onMessage('Armor: 100.');
        this.play('armor');
      } else continue;
      pk.taken = true;
      if (!pk.dropped) this.itemsTaken++;
      this.onFlash('pickup');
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
      pos[o] += 0.6 * dt;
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
      v[k + 4] = pos[o] - 0.03;
      v[k + 5] = pos[o + 1] + 0.32;
      v[k + 6] = pos[o + 2];
      v[k + 7] = 0.05;
      n++;
    }
    return n;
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
      src.connect(lp).connect(gain).connect(ctx.destination);
      src.start();
      this.audio = { ctx, gain };
      this.sounds = new Sounds(ctx);
      this.updateAudio();
      void this.loadAudio(ctx);
    } catch {
      this.audio = null;
    }
  }

  private play(id: SoundId): void {
    const a = this.audio;
    if (!a || !this.sounds) return;
    if (a.ctx.state === 'suspended') void a.ctx.resume();
    if (a.ctx.state !== 'closed') this.sounds.play(id);
  }

  /** A sound from a place in the world: quieter further off, and from its side. */
  private playAt(id: SoundId, x: number, y: number): void {
    const a = this.audio;
    if (!a || !this.sounds || a.ctx.state === 'closed') return;
    const p = this.player;
    const dx = x - p.x;
    const dy = y - p.y;
    const dist = Math.hypot(dx, dy);
    const vol = Math.pow(Math.max(0, 1 - dist / 24), 1.6);
    if (vol < 0.02) return;
    // The player's right is the facing direction turned a quarter clockwise.
    const pan = dist > 0.01 ? (dx * -Math.sin(p.yaw) + dy * Math.cos(p.yaw)) / dist : 0;
    if (a.ctx.state === 'suspended') void a.ctx.resume();
    this.sounds.play(id, 0, { vol, pan: pan * 0.8 });
  }

  private updateAudio(): void {
    if (!this.audio) return;
    const on = this.rain && !this.paused;
    this.audio.gain.gain.setTargetAtTime(on ? 0.22 : 0, this.audio.ctx.currentTime, 0.3);
    // Music keeps playing quietly in the pause menu.
    if (this.music) this.music.gain.gain.setTargetAtTime(this.musicOn ? (this.paused ? 0.12 : 0.42) : 0, this.audio.ctx.currentTime, 0.25);
  }

  /** Decode the creator's sounds for this game: replacements for game sounds, and the map's music (looped). */
  private async loadAudio(ctx: AudioContext): Promise<void> {
    const decode = async (assetId: string | null | undefined): Promise<AudioBuffer | null> => {
      const bytes = assetId ? this.audioFiles.get(assetId) : undefined;
      if (!bytes) return null;
      try {
        return await ctx.decodeAudioData(bytes.slice().buffer);
      } catch {
        return null;
      }
    };
    for (const [id, assetId] of Object.entries(this.settings.sounds) as [SoundId, string][]) {
      const buf = await decode(assetId);
      if (buf && this.sounds && this.audio?.ctx === ctx) this.sounds.custom.set(id, buf);
    }
    const musicId = this.level.environment.music;
    if (!musicId) return;
    this.musicState = 'loading';
    const buf = await decode(musicId);
    if (!buf || this.audio?.ctx !== ctx) {
      this.musicState = 'none';
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(ctx.destination);
    src.start();
    this.music = { src, gain };
    this.musicState = 'playing';
    this.updateAudio();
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
    for (const d of this.doors) {
      if (d.open >= 1) continue;
      const b = (d.bottom + d.open * (d.top - d.bottom)) * UNIT;
      const t = d.top * UNIT;
      const layer = this.renderer.layerOf(d.texture);
      const light = (this.level.floors[d.floor].cells[d.column].light / 100) * 0.95;
      // Faces towards the open sides; the sides against walls are hidden anyway.
      const sides: [number, number][] = d.axis === 'y' ? [[0, 1], [0, -1]] : d.axis === 'x' ? [[1, 0], [-1, 0]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [sx, sy] of sides) this.doorFace(d, sx, sy, b, t, layer, light);
      dyn.flat(d.x, d.y, b, layer, light * 0.7);
    }
    for (const x of this.exits) this.exitPad(x);
    for (const s of this.switches) this.switchPlate(s);
    for (const s of this.sprites) this.billboard(s.x, s.y, s.z * UNIT, s.size, s.texture, s.light);
    for (const s of this.decorations) this.billboard(s.x, s.y, s.z * UNIT, s.size, this.ownFrame(s.texture, IDLE, this.time) ?? s.texture, s.light);
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      const own = this.lookOf(pk.type);
      this.billboard(pk.x, pk.y, pk.z * UNIT, SPRITE_UNITS, (own && this.ownFrame(own, IDLE, this.time)) ?? pk.sprite, pk.light);
    }
    for (const e of this.enemies) this.drawEnemy(e);
    for (const e of this.effects) {
      if (e.kind === 'puff') {
        const f = Math.min(3, Math.floor((e.age / PUFF_TIME) * 4));
        this.billboard(e.x, e.y, e.z - 0.14, 0.28, `fx_puff${f}`, 1.1);
      } else if (e.kind === 'boom') {
        const f = Math.min(5, Math.floor((e.age / BOOM_TIME) * 6));
        this.billboard(e.x, e.y, e.z - 0.8, 1.6, `fx_boom${f}`, 2.2);
      } else if (e.kind === 'fire') {
        const f = Math.min(5, Math.floor((e.age / FIRE_TIME) * 6));
        this.billboard(e.x, e.y, e.z - 0.35, 0.7, `fx_boom${f}`, 2.2);
      } else {
        const f = Math.min(2, Math.floor((e.age / BLOOD_TIME) * 3));
        this.billboard(e.x, e.y, e.z - 0.18, 0.36, `fx_${e.kind}${f}`, 1);
      }
    }
    for (const r of this.rockets) this.billboard(r.x, r.y, r.z * UNIT - 0.12, 0.24, 'fx_rocket', 2.2);
    for (const f of this.fireballs) this.billboard(f.x, f.y, f.z * UNIT - 0.2, 0.4, `fx_fireball${Math.floor(this.time * 12) % 2}`, 2.4);
    const rainCount = this.rain ? this.buildRainVerts() : 0;
    const overlay = this.weaponOverlay();
    this.renderer.render({
      camera: { eye: [p.x, p.eyeZ * UNIT, p.y], yaw: p.yaw, pitch: p.pitch },
      env: this.level.environment,
      time: this.time,
      rain: this.rain ? this.rainVerts : null,
      rainCount,
      dynamic: dyn,
      flash: this.flash,
      overlay: overlay ? { items: overlay, light: this.viewLight(), base: VIEW_BASE } : undefined,
    });
    this.frames++;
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
    const anim = pickAnimation(sheet, names);
    if (!anim) return assetId;
    const n = frameAt(once ? { ...anim, loop: false } : anim, t);
    const id = frameId(assetId, n);
    return this.ownImages.has(id) ? id : assetId;
  }

  private drawEnemy(e: Enemy): void {
    const own = this.lookOf(`enemy_${e.def.id}`);
    if (own) {
      let tex: string | null;
      if (e.mode === 'dead') tex = this.ownFrame(own, ['death', 'pain'], e.modeTime, true);
      else if (e.mode === 'pain') tex = this.ownFrame(own, ['pain', 'idle', 'walk'], e.modeTime, true);
      else if (e.mode === 'attack') tex = this.ownFrame(own, ['attack', 'idle', 'walk'], e.modeTime, true);
      else if (e.mode === 'chase' && e.walk > 0) tex = this.ownFrame(own, ['walk', 'idle'], this.time);
      else tex = this.ownFrame(own, ['idle', 'walk'], this.time);
      const light = Math.min(1.6, this.lightAt(e.x, e.y, e.z));
      this.drawnLooks.set(e.id, tex ?? own);
      this.billboard(e.x, e.y, e.z * UNIT, ENEMY_SHEETS[e.def.id].size, tex ?? own, light);
      return;
    }
    const p = this.player;
    const { frame, flip } = enemyFrame(e, p.x, p.y, this.time);
    const sheet = ENEMY_SHEETS[e.def.id];
    const i = sheet.frames.indexOf(frame);
    const ground = i >= 0 ? sheet.ground[i] : 1.5;
    const flashLit = e.mode === 'attack' && frame === 'attack1' && e.def.id === 'soldier' ? 0.5 : 0;
    const light = Math.min(1.6, this.lightAt(e.x, e.y, e.z) + flashLit);
    this.billboard(e.x, e.y, e.z * UNIT - (sheet.size * ground) / TEX_SIZE, sheet.size, `enemy/${e.def.id}/${frame}`, light, flip);
  }

  /** A flat picture standing at (x, y) with its bottom at height y0 (world units), always facing the camera. */
  private billboard(x: number, y: number, y0: number, size: number, texture: string, light: number, flip = false): void {
    const outdoor = this.outdoorAt(x, y, y0 / UNIT + 1);
    const yaw = this.player.yaw;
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

  /** The weapon picture for this frame, moved by walking, switching and reloading. */
  private weaponOverlay(): OverlayItem[] | null {
    this.viewFrame = null;
    if (this.dead) return null;
    const own = this.lookOf(`hand_${this.weapon}`);
    if (own) return this.ownWeaponOverlay(own);
    const frames = WEAPON_FRAMES[this.weapon];
    if (!frames) return null;
    let name = 'idle';
    if (this.anim) name = this.anim.frames[this.anim.i][0];
    else if (this.weapon === 'minigun' && this.spin > 0 && this.spin < 1) name = Math.floor(this.time * 24) % 2 ? 'fire2' : 'idle';
    if (!frames[name]) name = 'idle';
    const f = frames[name];
    const b = this.bob;
    let dx = Math.sin(b.phase) * 9 * b.amount;
    let dy = Math.abs(Math.cos(b.phase)) * 7 * b.amount + this.lowered * 300;
    const def = this.defs[this.weapon];
    if (this.reloadLeft > 0 && def.reload > 0) {
      const t = 1 - this.reloadLeft / def.reload;
      dy += Math.sin(t * Math.PI) * 190;
      dx += Math.sin(t * Math.PI) * 30;
    }
    dy += Math.max(-10, Math.min(16, this.player.vz * 0.35));
    this.viewFrame = `${this.weapon}/${name}`;
    // Shrink towards the bottom centre of the screen, where the arms come in.
    const k = def.viewScale ?? 1;
    const bw = VIEW_BASE.w;
    const bh = VIEW_BASE.h;
    return [{ id: this.viewFrame, x: bw / 2 + (f.x - bw / 2) * k + dx, y: bh - (bh - f.y) * k + dy, w: f.w * k, h: f.h * k }];
  }

  /** The creator's own picture for the weapon in hand: idle, or its fire animation while firing. */
  private ownWeaponOverlay(assetId: string): OverlayItem[] {
    const sheet = this.sheets[assetId];
    let tex: string = assetId;
    if (sheet) {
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
    let dx = Math.sin(b.phase) * 9 * b.amount;
    let dy = Math.abs(Math.cos(b.phase)) * 7 * b.amount + this.lowered * 300;
    const def = this.defs[this.weapon];
    if (this.reloadLeft > 0 && def.reload > 0) {
      const t = 1 - this.reloadLeft / def.reload;
      dy += Math.sin(t * Math.PI) * 190;
      dx += Math.sin(t * Math.PI) * 30;
    }
    // A kick while firing when there is no fire animation.
    if (this.anim && !sheet?.animations.some((a) => a.name === 'fire')) dy += this.anim.i === 0 ? 10 : 0;
    dy += Math.max(-10, Math.min(16, this.player.vz * 0.35));
    const bw = VIEW_BASE.w;
    const bh = VIEW_BASE.h;
    // As big as fits in the lower middle of the screen, keeping its shape.
    const k = Math.min((bw * 0.4) / w, (bh * 0.5) / h) * (def.viewScale ?? 1);
    this.viewFrame = `own/${tex}`;
    return [{ id: this.viewFrame, x: bw / 2 - (w * k) / 2 + dx, y: bh - h * k + dy, w: w * k, h: h * k }];
  }

  /** How bright the weapon looks: the light where the player stands, plus muzzle flash. */
  private viewLight(): number {
    const p = this.player;
    const floor = this.level.floors[bandAt(this.level, p.z + 1)];
    const cell = floor.cells[Math.floor(p.y) * floor.width + Math.floor(p.x)];
    let cellLight = cell ? cell.light / 100 : 1;
    if (this.outdoorAt(p.x, p.y, p.z + 1)) {
      // Outdoors the sky's light counts too: bright in the sun, dark at night.
      const l = skyLook(this.level.environment.sky, this.rain).light;
      cellLight *= l[0] * 0.3 + l[1] * 0.55 + l[2] * 0.15;
    }
    const ambient = (this.level.environment.ambientLight / 100) * 0.75;
    return Math.min(1.7, Math.max(ambient, cellLight) + this.flash * 0.6);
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
      yaw: (((p.yaw * 180) / Math.PI) % 360 + 360) % 360,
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
      owned: WEAPON_IDS.filter((w) => this.owned.has(w)),
      ammo: this.defs[this.weapon].magazine ? this.mags[this.weapon] : null,
      reserve: { ...this.reserve },
      reloading: this.reloadLeft > 0,
      switching: this.switchTo !== null || this.lowered > 0,
      shots: this.shots,
      lastHit: this.lastHit,
      puffs: this.effects.filter((e) => e.kind === 'puff').length,
      explosions: this.effects.filter((e) => e.kind === 'boom').length,
      blood: this.effects.filter((e) => e.kind === 'blood' || e.kind === 'ichor').length,
      rockets: this.rockets.length,
      fireballs: this.fireballs.length,
      pickups: this.pickups.map((pk) => ({ type: pk.type, x: pk.x, y: pk.y, taken: pk.taken })),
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
      })),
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
        music: this.musicState,
        musicOn: this.musicOn,
      },
      viewFrame: this.viewFrame,
    };
  }

  /** Is the player's span reachable for enemies (tests)? */
  navDistance(x: number, y: number, z: number): number {
    const s = spanAt(this.space, Math.floor(x), Math.floor(y), z + 0.01);
    const d = s >= 0 ? this.nav.dist[s] : FAR;
    return d === FAR ? -1 : d;
  }
}
