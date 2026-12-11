/**
 * The enemies and how they think. Each one is a small state machine:
 *
 *   idle   standing where it was placed until it sees or hears the player
 *   chase  heading for the player along the distance map (nav.ts), or
 *          straight at them when it can see them
 *   attack playing its attack; the hit, shot or throw lands on one frame
 *   pain   a short flinch after being hurt
 *   dead   falling down; the body stays where it fell
 *
 * The creator's numbers (health, damage, speed, aggression, sight) come from
 * the Game settings and each placed enemy, already adjusted for difficulty
 * (see enemyStats in src/project/rules.ts).
 *
 * Creatures from the library (src/assets/library.ts) use the same brain, with
 * their pack's temper and way of moving:
 *
 *   hostile    like the nine classic enemies
 *   defensive  wanders and grazes until hurt or crowded, then fights
 *   skittish   wanders, and runs when it sees the player or hears gunfire
 *   passive    wanders and grazes; runs when hurt or startled
 *   friendly   the same, and never attacks
 *
 *   wander     calm creatures stroll about near where they were placed
 *   flee       running from the player for a few seconds
 *
 * Fliers hover (the game keeps them at their height and brings them down to
 * bite); swimmers stay in deep water; static creatures turn but never move.
 */
import enemyManifest from '../assets/builtin/enemies/enemies.json';
import { getCreature, type Creature } from '../assets/library';
import { countsAsEnemy, type Moves, type Temper } from '../assets/creatures';
import { MAX_STEP_UP, PLAYER_HEIGHT, type ClassicEnemyId, type EnemyId, type EnemySettings } from '../project/types';
import { FAR, type Nav } from './nav';
import { PLAYER_RADIUS, type Body, type PlayerState } from './player';

/** Who an enemy is after: the player, or in multiplayer any player (or bot). */
export interface Target {
  readonly p: PlayerState;
  readonly dead: boolean;
}
import { UNIT } from './mesh';

export type EnemyMode = 'idle' | 'chase' | 'attack' | 'pain' | 'dead' | 'wander' | 'flee';
export type { Moves, Temper };
/** What a library creature says (see src/runtime/voices.ts). */
export type VoiceKind = 'idle' | 'alert' | 'attack' | 'pain' | 'death' | 'step';

export interface AttackStep {
  frame: string;
  /** Seconds this frame shows. */
  time: number;
  /** The shot, swipe, throw or leap happens as this frame starts. */
  act?: boolean;
}

export interface AttackDef {
  kind: 'burst' | 'melee' | 'fireball' | 'leap' | 'volley';
  steps: AttackStep[];
  /** Distances (map units, centre to centre) it uses this attack from. */
  minRange: number;
  maxRange: number;
  /** Seconds before it attacks again, at aggression 50. */
  cooldown: number;
  /** What a 'fireball' attack throws: fire (default), a boss rocket, or an energy bolt. */
  missile?: 'fire' | 'rocket' | 'bolt';
}

export interface EnemyDef {
  id: EnemyId;
  name: string;
  /** Collision radius, map units. */
  radius: number;
  /** How tall it is for shots, height steps. */
  height: number;
  /** Map units walked per walk frame (sets how fast the legs move). */
  stride: number;
  attacks: AttackDef[];
  /** Chance of flinching when hurt. */
  painChance: number;
  /** Keeps this far from the player while it can see them (0 = walks right up). */
  keepAway: number;
  /** What comes out when it is hit: red blood, green ichor, black oil (machines), or nothing (ghosts, plants). */
  blood: 'blood' | 'ichor' | 'oil' | 'none';
  /** Dropped when it dies (an ammo or pickup object type). */
  drop?: { type: string; amount: number };
  /** It bursts when killed: a blast this many times its damage, this wide (map units). */
  burst?: { damage: number; radius: number };
  /** It swims in deep water (the others will not go in). */
  swims?: boolean;
  /** How it behaves (library creatures; absent: hostile, like the classic enemies). */
  temper?: Temper;
  /** How it gets about (library creatures; absent: walks). */
  moves?: Moves;
  /** Fliers: how high they hover over the floor, in height steps. */
  flyHeight?: number;
  /** Library creatures: the voice it speaks with (src/runtime/voices.ts). */
  voice?: { preset: string; pitch: number };
  /** Shows a boss health bar with its name. */
  boss?: boolean;
  /** It has graze frames (eating, resting) for calm moments. */
  graze?: boolean;
}

/** It counts as an enemy: music tension, kill counts, "all killed" events (hostile and defensive creatures do). */
export const countsAsFoe = (d: EnemyDef): boolean => !d.temper || countsAsEnemy(d.temper);

/**
 * A placed enemy made friendly in its Properties (isFriendly): it has no attacks and the friendly temper, so it
 * strolls about, runs when hurt, can be talked to and counts as no enemy, like a friendly library creature.
 */
export const friendlyDef = (d: EnemyDef): EnemyDef => ({ ...d, temper: 'friendly', attacks: [] });

export const ENEMY_DEFS: Record<ClassicEnemyId, EnemyDef> = {
  soldier: {
    id: 'soldier',
    name: 'Soldier',
    radius: 0.28,
    height: 6.4,
    stride: 0.42,
    attacks: [
      {
        kind: 'burst',
        steps: [
          { frame: 'attack0', time: 0.45 },
          { frame: 'attack1', time: 0.07, act: true },
          { frame: 'attack0', time: 0.11 },
          { frame: 'attack1', time: 0.07, act: true },
          { frame: 'attack0', time: 0.11 },
          { frame: 'attack1', time: 0.07, act: true },
          { frame: 'attack0', time: 0.3 },
        ],
        minRange: 0,
        maxRange: 100,
        cooldown: 1.6,
      },
    ],
    painChance: 0.6,
    keepAway: 4,
    blood: 'blood',
    drop: { type: 'ammo_bullets', amount: 10 },
  },
  zombie: {
    id: 'zombie',
    name: 'Zombie',
    radius: 0.3,
    height: 6.2,
    stride: 0.3,
    attacks: [
      {
        kind: 'melee',
        steps: [
          { frame: 'attack0', time: 0.32 },
          { frame: 'attack1', time: 0.14, act: true },
          { frame: 'attack2', time: 0.34 },
        ],
        minRange: 0,
        maxRange: 0.3 + PLAYER_RADIUS + 0.42,
        cooldown: 0.5,
      },
    ],
    painChance: 0.3,
    keepAway: 0,
    blood: 'blood',
  },
  demon: {
    id: 'demon',
    name: 'Fire demon',
    radius: 0.36,
    height: 7.8,
    stride: 0.45,
    attacks: [
      {
        kind: 'melee',
        steps: [
          { frame: 'attack1', time: 0.22 },
          { frame: 'attack2', time: 0.16, act: true },
          { frame: 'attack1', time: 0.22 },
        ],
        minRange: 0,
        maxRange: 0.36 + PLAYER_RADIUS + 0.45,
        cooldown: 0.8,
      },
      {
        kind: 'fireball',
        steps: [
          { frame: 'attack0', time: 0.55 },
          { frame: 'attack1', time: 0.18, act: true },
          { frame: 'attack2', time: 0.3 },
        ],
        minRange: 1.6,
        maxRange: 100,
        cooldown: 2.2,
      },
    ],
    painChance: 0.25,
    keepAway: 2.5,
    blood: 'blood',
  },
  skitter: {
    id: 'skitter',
    name: 'Skitter',
    radius: 0.3,
    height: 3,
    stride: 0.3,
    attacks: [
      {
        kind: 'leap',
        steps: [
          { frame: 'attack0', time: 0.32 },
          { frame: 'attack1', time: 0.42, act: true },
          { frame: 'idle_r0', time: 0.35 },
        ],
        minRange: 0,
        maxRange: 3.4,
        cooldown: 0.9,
      },
    ],
    painChance: 0.5,
    keepAway: 0,
    blood: 'ichor',
  },
  // The Warlord: a huge armoured brute with a cannon arm. It fires volleys of
  // rockets that burst on impact, and stamps on anyone who gets too close.
  boss: {
    id: 'boss',
    name: 'Warlord',
    radius: 0.62,
    height: 13,
    stride: 0.75,
    attacks: [
      {
        kind: 'melee',
        steps: [
          { frame: 'attack2', time: 0.32 },
          { frame: 'attack1', time: 0.16, act: true },
          { frame: 'attack2', time: 0.3 },
        ],
        minRange: 0,
        maxRange: 0.62 + PLAYER_RADIUS + 0.55,
        cooldown: 1,
      },
      {
        kind: 'volley',
        steps: [
          { frame: 'attack0', time: 0.55 },
          { frame: 'attack1', time: 0.14, act: true },
          { frame: 'attack0', time: 0.3 },
          { frame: 'attack1', time: 0.14, act: true },
          { frame: 'attack0', time: 0.3 },
          { frame: 'attack1', time: 0.14, act: true },
          { frame: 'attack0', time: 0.45 },
        ],
        minRange: 2,
        maxRange: 100,
        cooldown: 2.6,
      },
    ],
    painChance: 0.06,
    keepAway: 5,
    blood: 'blood',
  },
  // The Stalker: a tall grey alien that keeps its distance and fires energy bolts.
  alien: {
    id: 'alien',
    name: 'Stalker',
    swims: true,
    radius: 0.27,
    height: 7.4,
    stride: 0.55,
    attacks: [
      {
        kind: 'fireball',
        missile: 'bolt',
        steps: [
          { frame: 'attack0', time: 0.4 },
          { frame: 'attack1', time: 0.16, act: true },
          { frame: 'attack0', time: 0.22 },
        ],
        minRange: 1.2,
        maxRange: 100,
        cooldown: 1.5,
      },
    ],
    painChance: 0.4,
    keepAway: 5,
    blood: 'ichor',
  },
  // The Heavy gunner: slow and tough, with long bursts from a heavy machine gun.
  gunner: {
    id: 'gunner',
    name: 'Heavy gunner',
    radius: 0.34,
    height: 7,
    stride: 0.39,
    attacks: [
      {
        kind: 'burst',
        steps: [
          { frame: 'attack0', time: 0.6 },
          ...Array.from({ length: 6 }, () => [
            { frame: 'attack1', time: 0.06, act: true },
            { frame: 'attack0', time: 0.08 },
          ]).flat(),
          { frame: 'attack0', time: 0.35 },
        ],
        minRange: 0,
        maxRange: 100,
        cooldown: 2.2,
      },
    ],
    painChance: 0.15,
    keepAway: 5,
    blood: 'blood',
    drop: { type: 'ammo_bullets', amount: 20 },
  },
  // The Hellhound: a fast beast that bites up close and pounces from a few cells away.
  hound: {
    id: 'hound',
    name: 'Hellhound',
    swims: true,
    radius: 0.32,
    height: 3.6,
    stride: 0.19,
    attacks: [
      {
        kind: 'melee',
        steps: [
          { frame: 'attack1', time: 0.14, act: true },
          { frame: 'attack2', time: 0.24 },
        ],
        minRange: 0,
        maxRange: 0.32 + PLAYER_RADIUS + 0.4,
        cooldown: 0.5,
      },
      {
        kind: 'leap',
        steps: [
          { frame: 'attack0', time: 0.28 },
          { frame: 'attack1', time: 0.4, act: true },
          { frame: 'attack2', time: 0.3 },
        ],
        minRange: 1.4,
        maxRange: 4,
        cooldown: 1.4,
      },
    ],
    painChance: 0.35,
    keepAway: 0,
    blood: 'blood',
  },
  // The Bloater: a swollen zombie that slams up close and bursts when it dies. Keep your distance.
  bloater: {
    id: 'bloater',
    name: 'Bloater',
    swims: true,
    radius: 0.38,
    height: 6.4,
    stride: 0.3,
    attacks: [
      {
        kind: 'melee',
        steps: [
          { frame: 'attack0', time: 0.45 },
          { frame: 'attack1', time: 0.16, act: true },
          { frame: 'attack0', time: 0.3 },
        ],
        minRange: 0,
        maxRange: 0.38 + PLAYER_RADIUS + 0.4,
        cooldown: 0.9,
      },
    ],
    painChance: 0.2,
    keepAway: 0,
    blood: 'ichor',
    burst: { damage: 2.5, radius: 2.4 },
  },
};

/** The sprite sheet layout written by tools/art/sprites.py. */
export interface EnemySheet {
  file: string;
  cols: number;
  /** The 64 × 64 picture covers this many map units. */
  size: number;
  frames: string[];
  /** Pixels between the bottom of each picture and the ground it stands on (in 64-pixel units). */
  ground: number[];
  /** A big enemy's frames are tiles x tiles game textures (2 for the boss: 128 x 128 pictures). */
  tiles?: number;
}
export const ENEMY_SHEETS = (enemyManifest as unknown as { enemies: Record<ClassicEnemyId, EnemySheet> }).enemies;

const creatureDefs = new Map<string, EnemyDef>();
function creatureDef(c: Creature): EnemyDef {
  const d = c.def;
  return {
    id: c.id,
    name: c.name,
    radius: d.radius,
    height: d.height,
    stride: d.stride,
    attacks: c.temper === 'friendly' ? [] : d.attacks,
    painChance: d.painChance,
    keepAway: d.keepAway,
    blood: d.blood,
    ...(d.drop ? { drop: d.drop } : {}),
    ...(d.burst ? { burst: d.burst } : {}),
    ...(c.moves === 'swim' || d.swims ? { swims: true } : {}),
    temper: c.temper,
    moves: c.moves,
    ...(c.moves === 'fly' ? { flyHeight: c.flyHeight } : {}),
    voice: c.voice,
    ...(c.boss ? { boss: true } : {}),
    ...(c.graze ? { graze: true } : {}),
  };
}

/** Any creature's definition: one of the nine classic enemies, or a library creature. Undefined when unknown. */
export function enemyDef(id: EnemyId): EnemyDef | undefined {
  if (Object.hasOwn(ENEMY_DEFS, id)) return ENEMY_DEFS[id as ClassicEnemyId];
  let d = creatureDefs.get(id);
  if (!d) {
    const c = getCreature(id);
    if (!c) return undefined;
    d = creatureDef(c);
    creatureDefs.set(id, d);
  }
  return d;
}

/** Any creature's sprite sheet layout. Undefined when unknown. */
export function enemySheet(id: EnemyId): EnemySheet | undefined {
  if (Object.hasOwn(ENEMY_SHEETS, id)) return ENEMY_SHEETS[id as ClassicEnemyId];
  return getCreature(id)?.sheet;
}

/** The picture (url) of any creature's sprite sheet: a library creature's, or '' for the classic ones (see enemySheetUrl in builtin.ts). */
export const creatureSheetUrl = (id: EnemyId): string => getCreature(id)?.url ?? '';

type PlayVoice = (ctx: BaseAudioContext, dest: AudioNode, preset: string, kind: VoiceKind, pitch?: number, gain?: number) => void;
// The creature voices (src/runtime/voices.ts) when that file is there; a small stand-in voice until then.
const voiceModule = Object.values(import.meta.glob<{ playVoice?: PlayVoice }>('./voices.ts', { eager: true }))[0];

/** A library creature's voice into `dest`: its preset's sound for this moment, at its pitch, `gain` loud (0 to 1). */
export function playCreatureVoice(ctx: BaseAudioContext, dest: AudioNode, preset: string, kind: VoiceKind, pitch = 1, gain = 1): void {
  const play = voiceModule?.playVoice;
  if (play)
    try {
      play(ctx, dest, preset, kind, pitch, gain);
      return;
    } catch (err) {
      console.warn(`Simple FPS Maker - Retro: the voice "${preset}" could not play (${String(err)}).`);
    }
  standInVoice(ctx, dest, kind, pitch, gain);
}

/** A short growl, chirp or cry made on the spot (used when there is no voice file). */
function standInVoice(ctx: BaseAudioContext, dest: AudioNode, kind: VoiceKind, pitch: number, gain: number): void {
  if (kind === 'step') return;
  const t = ctx.currentTime;
  const len = { idle: 0.32, alert: 0.4, attack: 0.2, pain: 0.18, death: 0.7 }[kind];
  const from = { idle: 150, alert: 230, attack: 190, pain: 320, death: 210 }[kind] * pitch;
  const to = { idle: 120, alert: 160, attack: 120, pain: 200, death: 60 }[kind] * pitch;
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + len);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = Math.min(8000, 1100 * pitch);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.3 * gain), t + 0.03);
  env.gain.exponentialRampToValueAtTime(0.0001, t + len);
  osc.connect(filter).connect(env).connect(dest);
  osc.start(t);
  osc.stop(t + len + 0.05);
}

/** Seconds each death frame shows; the last one stays. */
const DEATH_TIMES = [0.1, 0.12, 0.14, 0.16];
const PAIN_TIME = 0.24;
/** How far away gunfire wakes enemies, in steps along the way there. */
export const HEARING = 18;

export interface Enemy {
  /** Id of the placed thing. */
  id: string;
  def: EnemyDef;
  stats: EnemySettings;
  x: number;
  y: number;
  z: number;
  vz: number;
  onGround: boolean;
  /** Facing, radians (0 = east, π/2 = south). */
  yaw: number;
  body: Body;
  health: number;
  mode: EnemyMode;
  /** Seconds in the current mode. */
  modeTime: number;
  awake: boolean;
  /** Placed as an ambush: wakes only when it sees the player, not by noise. */
  ambush: boolean;
  seesPlayer: boolean;
  /** Seconds until the next look for the player. */
  lookIn: number;
  /** Seconds until it may attack (reaction time, then cooldowns). */
  cooldown: number;
  attack: AttackDef | null;
  step: number;
  stepTime: number;
  leap: { vx: number; vy: number; hit: boolean } | null;
  walk: number;
  /** Span it stands in (for the distance map). */
  span: number;
  /** Seconds it has been trying to move without getting anywhere. */
  stuck: number;
  /** Seconds it has been held up on its way (by others in a crowd, mostly): it steps round them, then squeezes past. */
  jam: number;
  /** A flier that could not shoot the player from higher up (over a window's top) flies no higher than this; HOVER_FREE: as usual. */
  hoverMax: number;
  /** Seconds left that it fires even with the player inside its attacks' least range (backed into a corner it could not leave). */
  cornered: number;
  /** It sees the player and could walk straight at them (no wall in the way at knee height); looked at with its sight. */
  straight: boolean;
  /** The side it steps round others to while held up (1 or -1; 0: not yet chosen, see sideOf): the way it first slid along something. */
  side: number;
  /** Seconds left of walking straight at the player (or along the map after being stuck). */
  detour: number;
  /** Seconds until its next idle noise. */
  noiseIn: number;
  light: number;
  /** Multiplayer: the player it is after, and when it looks for the nearest one again (game time). */
  foe?: Target | null;
  foeCheck?: number;
  /** Seconds until a floor (or water) that hurts hurts it again. */
  burnIn?: number;
  /**
   * Burning, poisoned or shocked by a Weapon Studio weapon (host): damage a second, bites left (one every half second),
   * seconds to the next, and whose it is (a fighter's slot, so a quick save keeps plain numbers).
   */
  dot?: { dps: number; bites: number; next: number; kind: 'fire' | 'poison' | 'shock'; by: number };
  /** Where it was placed: calm creatures wander near it. */
  homeX: number;
  homeY: number;
  /** The height it started at (a calm flier cruises relative to it, so it does not sink into a pit it crosses). */
  homeZ: number;
  /** A defensive creature that was hurt or crowded: it fights like a hostile one from now on. */
  provoked: boolean;
  /** Seconds left of running away. */
  fleeFor: number;
  /** Turned this far off its way when running into something (radians). */
  fleeBias: number;
  /** Calm creatures: seconds before strolling on, and where to. */
  restFor: number;
  wanderX: number;
  wanderY: number;
  /** Eating or resting (graze frames) while it stands. */
  grazing: boolean;
  /** Seconds the player has been crowding a defensive creature. */
  crowd: number;
  /** Fliers: the floor below (kept by the game), and diving to bite. */
  ground: number;
  swoop: boolean;
}

/** What an enemy needs from the game around it. */
export interface EnemyHost {
  /** The player this enemy is after now. */
  target(e: Enemy): Target;
  readonly nav: Nav;
  /** The way to the player for fliers (over pits and water), when the map has any. */
  readonly flyNav?: Nav | null;
  /** The way to the player round deep water, for creatures that do not swim (when the map has deep water). */
  readonly dryNav?: Nav | null;
  /** The ceiling over an enemy (height steps; Infinity under the sky): it looks and shoots from below it. */
  ceilingOf?(e: Enemy): number;
  rand(): number;
  /** Nothing solid between two points (z in height steps). */
  lineClear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean;
  /** Walk; returns whether it moved at all. `squeeze`: pass through other enemies (jammed in a crowd). */
  moveEnemy(e: Enemy, dx: number, dy: number, dt: number, squeeze?: boolean): boolean;
  /** Is another enemy or a solid prop right in its way, going (dx, dy)? (Not a wall or a low ceiling.) */
  crowded?(e: Enemy, dx: number, dy: number): boolean;
  /** Would the map let it take the step (dx, dy), bodies aside? (Not at a wall's corner, the edge of a gap.) */
  walkable?(e: Enemy, dx: number, dy: number): boolean;
  spanOf(e: Enemy): number;
  /** It wants to go through this column: open the door there if it may. */
  openDoorFor(column: number): void;
  columnAt(x: number, y: number): number;
  /** The enemy's attack lands on its target. */
  hurtTarget(e: Enemy, t: Target, amount: number): void;
  /** A soldier's bullet: hit or a miss puff near its target. */
  bullet(e: Enemy, t: Target, hit: boolean): void;
  /** `spread`: radians off straight at the target. `missile`: fire, a boss rocket that bursts, or an energy bolt. */
  throwFireball(e: Enemy, t: Target, spread?: number, missile?: 'fire' | 'rocket' | 'bolt'): void;
  /** How likely the enemy's attack on this target is to miss on purpose (a shadow cloak), 0 to 1. */
  missChance(t: Target): number;
  /** A sound from (x, y); `z` its height (steps), for the environmental audio (another floor, through a floor). */
  sound(id: string, x: number, y: number, z?: number): void;
  /** A library creature's voice, at its position. */
  voice?(e: Enemy, kind: VoiceKind): void;
}

export function makeEnemy(id: string, enemy: EnemyId, stats: EnemySettings, x: number, y: number, z: number, angle: number, ambush: boolean): Enemy {
  const def = enemyDef(enemy) ?? ENEMY_DEFS.zombie;
  return {
    id,
    def,
    stats,
    x,
    y,
    z,
    vz: 0,
    onGround: true,
    yaw: (angle * Math.PI) / 180,
    body: { x, y, z, r: def.radius, h: def.height, solid: true, full: def.radius },
    health: stats.health,
    mode: 'idle',
    modeTime: 0,
    awake: false,
    ambush,
    seesPlayer: false,
    lookIn: 0,
    cooldown: 0,
    attack: null,
    step: 0,
    stepTime: 0,
    leap: null,
    walk: 0,
    span: -1,
    stuck: 0,
    jam: 0,
    hoverMax: HOVER_FREE,
    cornered: 0,
    straight: false,
    side: 0,
    detour: 0,
    // Spread the first growls out by position, not Math.random, so a game replays the same way.
    noiseIn: 2 + ((Math.floor(x) * 7 + Math.floor(y) * 13) % 16) / 4,
    light: 1,
    homeX: x,
    homeY: y,
    homeZ: z,
    provoked: false,
    fleeFor: 0,
    fleeBias: 0,
    // Calm creatures start their first stroll at different times.
    restFor: 1 + ((Math.floor(x) * 11 + Math.floor(y) * 5) % 12) / 3,
    wanderX: x,
    wanderY: y,
    grazing: !!def.graze && (Math.floor(x) + Math.floor(y)) % 2 === 0,
    crowd: 0,
    ground: z,
    swoop: false,
  };
}

/** Fights: a hostile creature (all classic enemies), or a defensive one that was provoked. */
export const isHostile = (e: Enemy): boolean => !e.def.temper || e.def.temper === 'hostile' || e.provoked;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const agg = (e: Enemy) => e.stats.aggression / 100;
/** Where an enemy looks from (a share of its height) and at (the player's eyes, or chest), in order: its eyes first. */
const SIGHT_LINES: readonly (readonly [number, boolean])[] = [
  [0.85, true],
  [0.5, true],
  [0.5, false],
  [0.2, false],
];
/** A flier's hoverMax when it flies at its usual height (a plain number, so a quick save keeps it). */
const HOVER_FREE = 1e9;
/** Seconds held up in a crowd before an enemy squeezes past the others. */
const JAM_SQUEEZE = 1;
/** Seconds held up in a crowd that an enemy tries stepping round the one in front; then it waits its turn (in a queue). */
const JAM_SIDESTEP = 0.5;
/** Which way an enemy steps round one in its way: left (1) or right (−1), fixed by its id. */
function sideOf(id: string): 1 | -1 {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return h & 1 ? 1 : -1;
}

/** The picture to draw for an enemy seen from (vx, vy): frame name and whether to mirror it. */
/**
 * Which side of an enemy facing `yaw` someone at (vx, vy) sees: 0 its front, 2 its side, 4 its
 * back (1 and 3 between), and whether it is the side that is drawn mirrored.
 */
export function viewOf(yaw: number, x: number, y: number, vx: number, vy: number): { view: number; otherSide: boolean } {
  const rel = wrap(yaw - Math.atan2(vy - y, vx - x));
  return { view: Math.min(4, Math.round(Math.abs(rel) / (Math.PI / 4))), otherSide: rel > 0 };
}

export function enemyFrame(e: Enemy, vx: number, vy: number, time: number): { frame: string; flip: boolean } {
  const sheet = enemySheet(e.def.id) ?? ENEMY_SHEETS.zombie;
  if (e.mode === 'dead') {
    let t = e.modeTime;
    let i = 0;
    while (i < DEATH_TIMES.length && t >= DEATH_TIMES[i]) t -= DEATH_TIMES[i++];
    return { frame: `death${Math.min(i, 4)}`, flip: false };
  }
  if (e.mode === 'pain') return { frame: 'pain', flip: false };
  if (e.mode === 'attack' && e.attack) {
    const f = e.attack.steps[e.step]?.frame ?? 'idle_r0';
    return { frame: sheet.frames.includes(f) ? f : 'idle_r0', flip: false };
  }
  // Idle and walking are drawn from five sides; the other three are mirrored.
  const toViewer = Math.atan2(vy - e.y, vx - e.x);
  const rel = wrap(e.yaw - toViewer);
  const k = Math.min(4, Math.round(Math.abs(rel) / (Math.PI / 4)));
  const flip = rel > 0 && k > 0 && k < 4;
  const moving = (e.mode === 'chase' || e.mode === 'wander' || e.mode === 'flee') && e.walk > 0;
  // Calm creatures with graze frames eat or rest while they stand.
  const base = moving ? `walk${Math.floor(e.walk) % 4}` : e.grazing && e.def.graze && e.mode === 'idle' ? `graze${Math.floor(time * 1.5) % 2}` : 'idle';
  return { frame: `${base}_r${k}`, flip };
}

export class EnemyBrain {
  constructor(private host: EnemyHost) {}

  /** A sound from an enemy: a classic enemy's own sound, or a library creature's voice. */
  private say(e: Enemy, kind: VoiceKind): void {
    if (e.def.voice) {
      this.host.voice?.(e, kind);
      return;
    }
    const sound = { idle: 'idle', alert: 'sight', attack: 'attack', pain: 'pain', death: 'death', step: '' }[kind];
    if (sound) this.host.sound(`${e.def.id}_${sound}`, e.x, e.y, enemyMiddle(e) + 1);
  }

  /** Wake an enemy (it heard gunfire, or was hurt). Calm creatures are startled instead (the timid ones run). */
  wake(e: Enemy, byNoise = false): void {
    if (e.mode === 'dead' || e.awake) return;
    if (!isHostile(e)) {
      if (e.def.temper === 'defensive') {
        // Gunfire does not bother it; being called on by a map event does.
        if (!byNoise) this.provoke(e);
      } else this.startle(e, 2.5 + this.host.rand() * 2);
      return;
    }
    if (byNoise && e.ambush) return;
    e.awake = true;
    // Reaction time before the first attack: quicker when more aggressive.
    e.cooldown = Math.max(e.cooldown, 0.25 + (1 - agg(e)) * 0.8 + this.host.rand() * 0.3);
    if (e.mode === 'idle' || e.mode === 'wander' || e.mode === 'flee') this.setMode(e, 'chase');
    this.say(e, 'alert');
  }

  /** A defensive creature fights back from now on. */
  private provoke(e: Enemy): void {
    if (e.provoked || e.mode === 'dead') return;
    e.provoked = true;
    e.grazing = false;
    e.fleeFor = 0;
    this.wake(e);
  }

  /** A calm creature runs from the player for a while. */
  private startle(e: Enemy, seconds: number): void {
    if (e.mode === 'dead' || isHostile(e) || e.def.moves === 'static') return;
    const was = e.fleeFor;
    e.fleeFor = Math.max(e.fleeFor, seconds);
    e.grazing = false;
    if (was <= 0) this.say(e, 'alert');
    if (e.mode === 'idle' || e.mode === 'wander') this.setMode(e, 'flee');
  }

  hurt(e: Enemy, amount: number): boolean {
    if (e.mode === 'dead' || amount <= 0) return false;
    e.health -= amount;
    if (e.health <= 0) {
      e.health = 0;
      this.setMode(e, 'dead');
      e.body.solid = false;
      e.leap = null;
      e.grazing = false;
      this.say(e, 'death');
      return true;
    }
    if (!isHostile(e)) {
      // Calm creatures: a defensive one fights back, the others run.
      if (e.def.temper === 'defensive') this.provoke(e);
      else {
        const fleeing = e.fleeFor > 0;
        this.startle(e, 4 + this.host.rand() * 2);
        if (!fleeing || this.host.rand() < e.def.painChance) {
          this.setMode(e, 'pain');
          this.say(e, 'pain');
        }
        return false;
      }
    }
    const wasAwake = e.awake;
    e.awake = true;
    if (!wasAwake) e.cooldown = Math.max(e.cooldown, 0.2);
    // A leap in mid-air carries on; anything else may be interrupted.
    if (!e.leap && this.host.rand() < e.def.painChance) {
      this.setMode(e, 'pain');
      this.say(e, 'pain');
    } else if (e.mode === 'idle' || e.mode === 'wander' || e.mode === 'flee') this.setMode(e, 'chase');
    return false;
  }

  /** A hit that staggers (a Weapon Studio weapon's Stagger): it flinches, unless dead, in mid-leap or a calm creature. */
  flinch(e: Enemy): void {
    if (e.mode === 'dead' || e.leap || !isHostile(e)) return;
    this.setMode(e, 'pain');
    this.say(e, 'pain');
  }

  /**
   * A hit that knocks it back `dist` cells along (dx, dy): in small steps through the same mover as its walking, so walls,
   * ledges and other bodies stop it as they would. A boss stands its ground.
   */
  knock(e: Enemy, dx: number, dy: number, dist: number): void {
    const len = Math.hypot(dx, dy);
    if (e.mode === 'dead' || e.def.boss || !(dist > 0) || len < 1e-6) return;
    let left = Math.min(dist, 5);
    while (left > 1e-3) {
      const s = Math.min(0.2, left);
      const x0 = e.x;
      const y0 = e.y;
      this.host.moveEnemy(e, (dx / len) * s, (dy / len) * s, 0, false);
      left -= s;
      // Against a wall or another body: it stops there.
      if (Math.hypot(e.x - x0, e.y - y0) < s * 0.25) break;
    }
    e.body.x = e.x;
    e.body.y = e.y;
    e.body.z = e.z;
  }

  private setMode(e: Enemy, mode: EnemyMode): void {
    e.mode = mode;
    e.modeTime = 0;
    if (mode !== 'attack') {
      e.attack = null;
      e.leap = null;
    }
    if (mode !== 'idle') e.grazing = false;
  }

  update(e: Enemy, dt: number): void {
    const h = this.host;
    e.modeTime += dt;
    e.span = h.spanOf(e);
    if (e.mode === 'dead') {
      // A body killed in mid-air falls on (the game drops it).
      if (e.onGround) e.vz = 0;
      return;
    }
    e.cooldown = Math.max(0, e.cooldown - dt);
    const t = h.target(e);
    const p = t.p;
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const dist = Math.hypot(dx, dy);

    if (!isHostile(e)) {
      this.calm(e, t, dist, dt);
      e.body.x = e.x;
      e.body.y = e.y;
      e.body.z = e.z;
      return;
    }
    // Looking for the player a few times a second.
    e.lookIn -= dt;
    if (e.lookIn <= 0) {
      e.lookIn = 0.15 + h.rand() * 0.1;
      e.seesPlayer = !t.dead && this.canSee(e, p, dist);
      if (e.seesPlayer && !e.awake) this.wake(e);
      if (e.def.moves === 'fly') this.hover(e, p, dist);
      // Seen through a gap or a window, with a wall between: it goes by the map, not straight into the wall.
      const knee = MAX_STEP_UP + 0.5;
      e.straight = e.seesPlayer && (e.def.moves === 'fly' || h.lineClear(e.x, e.y, e.z + knee, p.x, p.y, p.z + knee));
    }
    if (e.awake && e.mode !== 'attack') {
      e.noiseIn -= dt;
      if (e.noiseIn <= 0) {
        e.noiseIn = 3 + h.rand() * 5;
        this.say(e, 'idle');
      }
    }
    // Fliers dive to bite and claw, and keep their height to shoot.
    if (e.def.moves === 'fly') e.swoop = e.awake && dist < 3.5 && e.def.attacks.some((a) => a.kind === 'melee' || a.kind === 'leap');

    switch (e.mode) {
      case 'idle':
        e.walk = 0;
        break;
      case 'pain':
        if (e.modeTime >= PAIN_TIME) this.setMode(e, 'chase');
        break;
      case 'chase':
        // Not after anyone yet (a cutscene walked it somewhere): it stands and waits.
        if (!e.awake) {
          this.setMode(e, 'idle');
          e.walk = 0;
          break;
        }
        if (t.dead) {
          e.walk = 0;
          break;
        }
        if (this.tryAttack(e, t, dist, dt)) break;
        this.chase(e, p, dist, dt);
        break;
      case 'attack':
        this.runAttack(e, t, dist, dt);
        break;
    }
    e.body.x = e.x;
    e.body.y = e.y;
    e.body.z = e.z;
  }

  /**
   * A creature that does not fight (yet): it stands, grazes and strolls about near
   * where it was placed, and runs when it has a reason to.
   */
  private calm(e: Enemy, t: Target, dist: number, dt: number): void {
    const h = this.host;
    const p = t.p;
    const temper = e.def.temper;
    e.lookIn -= dt;
    if (e.lookIn <= 0) {
      e.lookIn = 0.2 + h.rand() * 0.15;
      e.seesPlayer = !t.dead && this.canSee(e, p, dist);
      // Skittish creatures run when they see the player coming.
      if (temper === 'skittish' && e.seesPlayer && dist < Math.min(e.stats.sight, 9)) this.startle(e, 2 + h.rand() * 1.5);
    }
    // A defensive creature crowded for a moment turns on the player.
    if (temper === 'defensive' && !t.dead && dist < e.def.radius + 1.3 && Math.abs(p.z - e.z) <= MAX_STEP_UP + 1) {
      e.crowd += dt;
      if (e.crowd > 1.2) {
        this.provoke(e);
        return;
      }
    } else e.crowd = Math.max(0, e.crowd - dt);
    // Now and then a sound, wherever it is (the game makes it quiet when far away).
    e.noiseIn -= dt;
    if (e.noiseIn <= 0) {
      e.noiseIn = 6 + h.rand() * 9;
      this.say(e, 'idle');
    }
    if (e.fleeFor > 0) e.fleeFor = Math.max(0, e.fleeFor - dt);
    if (e.def.moves === 'fly') e.swoop = false;
    switch (e.mode) {
      case 'pain':
        if (e.modeTime >= PAIN_TIME) this.setMode(e, e.fleeFor > 0 ? 'flee' : 'idle');
        break;
      case 'flee':
        if (e.fleeFor <= 0) {
          this.setMode(e, 'idle');
          e.restFor = 1 + h.rand() * 2;
          e.walk = 0;
        } else this.flee(e, p, dt);
        break;
      case 'wander':
        if (e.fleeFor > 0) this.setMode(e, 'flee');
        else this.stroll(e, dt);
        break;
      default:
        // Standing (or grazing): after a while, a stroll.
        e.walk = 0;
        if (e.fleeFor > 0) {
          this.setMode(e, 'flee');
          break;
        }
        e.restFor -= dt;
        if (e.restFor <= 0 && e.def.moves !== 'static' && e.stats.speed > 0) {
          const a = h.rand() * Math.PI * 2;
          const len = 1 + h.rand() * 2.5;
          let tx = e.x + Math.cos(a) * len;
          let ty = e.y + Math.sin(a) * len;
          // Strayed far from home: head back that way.
          if (Math.hypot(tx - e.homeX, ty - e.homeY) > 4.5) {
            tx = e.homeX + (h.rand() - 0.5) * 2;
            ty = e.homeY + (h.rand() - 0.5) * 2;
          }
          e.wanderX = tx;
          e.wanderY = ty;
          e.stuck = 0;
          this.setMode(e, 'wander');
        } else if (e.restFor <= 0) e.restFor = 3 + h.rand() * 4;
    }
  }

  /** A calm stroll to (wanderX, wanderY), at a gentle pace. */
  private stroll(e: Enemy, dt: number): void {
    const h = this.host;
    const tx = e.wanderX;
    const ty = e.wanderY;
    const len = Math.hypot(tx - e.x, ty - e.y);
    const stepLen = Math.min(len, Math.max(0.3, e.stats.speed * 0.45) * dt);
    if (len < 0.15 || stepLen <= 1e-4) {
      this.rest(e);
      return;
    }
    const want = Math.atan2(ty - e.y, tx - e.x);
    e.yaw += Math.max(-6 * dt, Math.min(6 * dt, wrap(want - e.yaw)));
    const x0 = e.x;
    const y0 = e.y;
    h.moveEnemy(e, ((tx - e.x) / len) * stepLen, ((ty - e.y) / len) * stepLen, dt);
    const moved = Math.hypot(e.x - x0, e.y - y0);
    e.walk += moved / e.def.stride;
    if (moved < stepLen * 0.25) {
      e.stuck += dt;
      if (e.stuck > 0.5) this.rest(e);
    } else e.stuck = Math.max(0, e.stuck - dt);
  }

  /** Stop strolling: stand (or graze) for a few seconds. */
  private rest(e: Enemy): void {
    const h = this.host;
    this.setMode(e, 'idle');
    e.walk = 0;
    e.stuck = 0;
    e.restFor = 2 + h.rand() * 4;
    e.grazing = !!e.def.graze && h.rand() < 0.6;
  }

  /** Running from the player: along the map away from them, turning aside when something is in the way. */
  private flee(e: Enemy, p: PlayerState, dt: number): void {
    const h = this.host;
    const speed = e.def.moves === 'static' ? 0 : e.stats.speed * dt;
    if (speed <= 0) {
      e.walk = 0;
      return;
    }
    const nav = e.def.moves === 'fly' && h.flyNav ? h.flyNav : h.nav;
    const away = nav.dist[e.span] !== FAR ? nav.away(e.span) : null;
    const base = away && Math.hypot(p.x - e.x, p.y - e.y) < 12 ? Math.atan2(away.y - e.y, away.x - e.x) : Math.atan2(e.y - p.y, e.x - p.x);
    const want = base + e.fleeBias;
    e.yaw += Math.max(-10 * dt, Math.min(10 * dt, wrap(want - e.yaw)));
    const x0 = e.x;
    const y0 = e.y;
    h.moveEnemy(e, Math.cos(want) * speed, Math.sin(want) * speed, dt);
    const moved = Math.hypot(e.x - x0, e.y - y0);
    e.walk += moved / e.def.stride;
    if (moved < speed * 0.25) {
      // Cornered or blocked: try another way next time.
      e.stuck += dt;
      if (e.stuck > 0.15) {
        e.stuck = 0;
        e.fleeBias = e.fleeBias > 0 ? -e.fleeBias - 0.7 : -e.fleeBias + 0.7;
        if (Math.abs(e.fleeBias) > Math.PI) e.fleeBias = 0;
      }
    } else {
      e.stuck = Math.max(0, e.stuck - dt);
      e.fleeBias *= Math.max(0, 1 - dt * 0.8);
    }
  }

  private canSee(e: Enemy, p: PlayerState, dist: number): boolean {
    if (dist > e.stats.sight) return false;
    if (Math.abs(p.z - e.z) > 40) return false;
    // Unless already hunting, it only notices what is in front of it (or right beside it).
    if (!e.awake && dist > 1.5) {
      const rel = wrap(Math.atan2(p.y - e.y, p.x - e.x) - e.yaw);
      if (Math.abs(rel) > (110 * Math.PI) / 180) return false;
    }
    return this.sees(e, p);
  }

  /**
   * Can it see the player from its eyes, or failing that from lower down its body
   * (a tall one behind a window, under a low lintel: any part of it the player could shoot)?
   */
  sees(e: Enemy, p: PlayerState): boolean {
    const chest = p.z + PLAYER_HEIGHT * 0.45;
    return SIGHT_LINES.some(([k, eyes]) => this.host.lineClear(e.x, e.y, this.eye(e, k), p.x, p.y, eyes ? p.eyeZ : chest));
  }

  /**
   * A flier that shoots, hunting a player it cannot shoot from up here (it hovers over the top of
   * a window): it comes down to the highest height it can shoot them from, if there is one.
   */
  private hover(e: Enemy, p: PlayerState, dist: number): void {
    if (!e.awake || dist > e.stats.sight || !e.def.attacks.some((a) => a.kind === 'burst' || a.kind === 'fireball' || a.kind === 'volley')) {
      e.hoverMax = HOVER_FREE;
      return;
    }
    const chest = p.z + PLAYER_HEIGHT * 0.55;
    if (this.shootFrom(e, p, 0.7, chest) !== null) return;
    e.hoverMax = HOVER_FREE;
    for (let z = e.z - 1; z >= e.ground - 1e-6; z -= 1)
      if (this.host.lineClear(e.x, e.y, z + e.def.height * 0.5, p.x, p.y, chest)) {
        e.hoverMax = z;
        return;
      }
  }

  /**
   * The line a shot at the player takes: from k of its height (its gun, its mouth), or failing that its eyes,
   * middle or legs, at height toZ (their chest), or failing that their head; the first that is clear (a tall
   * one behind a window shoots through it, a short one over the sill). Null when none is.
   */
  shootFrom(e: Enemy, p: { x: number; y: number; z: number }, k: number, toZ: number): { from: number; to: number } | null {
    for (const to of [toZ, p.z + PLAYER_HEIGHT * 0.85])
      for (const kk of [k, 0.85, 0.5, 0.2]) {
        const from = this.eye(e, kk);
        if (this.host.lineClear(e.x, e.y, from, p.x, p.y, to)) return { from, to };
      }
    return null;
  }

  /** Where it looks (0.85) or shoots (0.75) from: under the ceiling over it (see enemyEye). */
  private eye(e: Enemy, k: number): number {
    return enemyEye(e, k, this.host.ceilingOf?.(e));
  }

  private tryAttack(e: Enemy, t: Target, dist: number, dt: number): boolean {
    e.cornered = Math.max(0, e.cornered - dt);
    if (!e.seesPlayer || e.cooldown > 0) return false;
    const p = t.p;
    for (const a of e.def.attacks) {
      if (!this.inRange(e, a, dist) || !this.usable(e, a, p)) continue;
      // Close-range attacks happen as soon as they can; ranged ones now and then.
      const rate = a.kind === 'melee' ? 100 : 0.5 + 3.5 * agg(e);
      if (this.host.rand() > rate * dt) return false;
      e.attack = a;
      e.step = 0;
      e.stepTime = 0;
      this.setModeKeep(e, 'attack');
      e.yaw = Math.atan2(p.y - e.y, p.x - e.x);
      if (a.steps[0].act) this.act(e, t, dist);
      return true;
    }
    return false;
  }

  /** Change mode without clearing the attack just chosen. */
  private setModeKeep(e: Enemy, mode: EnemyMode): void {
    e.mode = mode;
    e.modeTime = 0;
  }

  private runAttack(e: Enemy, t: Target, dist: number, dt: number): void {
    const a = e.attack!;
    const p = t.p;
    if (!e.leap) e.yaw = Math.atan2(p.y - e.y, p.x - e.x);
    if (e.leap) this.flyLeap(e, t, dt);
    e.stepTime += dt;
    while (e.mode === 'attack' && e.stepTime >= a.steps[e.step].time) {
      e.stepTime -= a.steps[e.step].time;
      e.step++;
      if (e.step >= a.steps.length) {
        e.leap = null;
        // Aggressive enemies attack again sooner.
        e.cooldown = a.cooldown * (1.5 - agg(e)) * (0.8 + this.host.rand() * 0.4);
        this.setMode(e, 'chase');
        return;
      }
      if (a.steps[e.step].act) this.act(e, t, Math.hypot(p.x - e.x, p.y - e.y));
    }
    void dist;
  }

  /** The moment an attack lands. */
  private act(e: Enemy, t: Target, dist: number): void {
    const h = this.host;
    const p = t.p;
    const a = e.attack!;
    switch (a.kind) {
      case 'burst': {
        this.say(e, 'attack');
        const sees = this.shootFrom(e, p, 0.75, p.z + PLAYER_HEIGHT * 0.6) !== null;
        // Harder to hit from far away.
        const chance = sees ? Math.max(0.2, Math.min(0.8, 0.85 - dist * 0.035)) : 0;
        const hit = !t.dead && h.rand() < chance * (1 - h.missChance(t));
        h.bullet(e, t, hit);
        if (hit) h.hurtTarget(e, t, Math.round(e.stats.damage * (0.6 + h.rand() * 0.4)));
        break;
      }
      case 'melee':
        this.say(e, 'attack');
        if (!t.dead && dist <= a.maxRange + 0.3 && Math.abs(p.z - e.z) <= MAX_STEP_UP + 1 && h.rand() >= h.missChance(t) * 0.6)
          h.hurtTarget(e, t, Math.round(e.stats.damage * (0.8 + h.rand() * 0.4)));
        break;
      case 'fireball':
        this.say(e, 'attack');
        h.throwFireball(e, t, h.rand() < h.missChance(t) ? (h.rand() < 0.5 ? -1 : 1) * (0.18 + h.rand() * 0.2) : 0, a.missile ?? 'fire');
        break;
      case 'volley': {
        this.say(e, 'attack');
        // Three rockets a volley: the middle one aimed, the others a little to each side.
        const side = (e.step % 3) - 1;
        const miss = h.rand() < h.missChance(t) ? (h.rand() < 0.5 ? -1 : 1) * 0.25 : 0;
        h.throwFireball(e, t, side * 0.09 + miss, 'rocket');
        break;
      }
      case 'leap': {
        this.say(e, 'attack');
        const speed = Math.max(5, e.stats.speed * 1.7);
        const len = Math.max(0.001, dist);
        e.leap = { vx: ((p.x - e.x) / len) * speed, vy: ((p.y - e.y) / len) * speed, hit: false };
        e.vz = 18;
        e.onGround = false;
        break;
      }
    }
  }

  private flyLeap(e: Enemy, t: Target, dt: number): void {
    const l = e.leap!;
    const p = t.p;
    this.host.moveEnemy(e, l.vx * dt, l.vy * dt, dt);
    if (!l.hit && Math.hypot(p.x - e.x, p.y - e.y) < e.def.radius + PLAYER_RADIUS + 0.18 && Math.abs(p.z - e.z) <= MAX_STEP_UP + 1) {
      l.hit = true;
      if (!t.dead) this.host.hurtTarget(e, t, Math.round(e.stats.damage * (0.8 + this.host.rand() * 0.4)));
      l.vx *= 0.2;
      l.vy *= 0.2;
    }
  }

  /** Can it use this attack (its cooldown aside) on a player `dist` away? */
  private usable(e: Enemy, a: AttackDef, p: PlayerState): boolean {
    // Static creatures (turrets, plants) and ones set to speed 0 do not leap.
    if (a.kind === 'leap' && (e.def.moves === 'static' || e.stats.speed <= 0)) return false;
    // Must be on about the same level to bite or claw.
    if ((a.kind === 'melee' || a.kind === 'leap') && Math.abs(p.z - e.z) > MAX_STEP_UP + 1) return false;
    // A leap needs a way through at knee height (never at a window: it would only hit the wall).
    const knee = MAX_STEP_UP + 0.5;
    return a.kind !== 'leap' || this.host.lineClear(e.x, e.y, e.z + knee, p.x, p.y, p.z + knee);
  }

  /** Does one of its attacks work from this distance? */
  private attackFits(e: Enemy, p: PlayerState, dist: number): boolean {
    return e.def.attacks.some((a) => this.inRange(e, a, dist) && this.usable(e, a, p));
  }

  /**
   * Is the player in reach of this attack? Something that cannot step back (a turret, or backed into a corner) also
   * shoots inside its least range: its fireballs, rockets and bullets never hurt itself or other enemies.
   */
  private inRange(e: Enemy, a: AttackDef, dist: number): boolean {
    if (dist > Math.min(a.maxRange, e.stats.sight)) return false;
    const pointBlank = a.kind !== 'melee' && a.kind !== 'leap' && (e.def.moves === 'static' || e.stats.speed <= 0 || e.cornered > 0);
    return dist >= a.minRange || pointBlank;
  }

  /** Is it too close for an attack it could use from further away (a fireball, rockets)? */
  private needsRoom(e: Enemy, p: PlayerState, dist: number): boolean {
    return e.def.attacks.some((a) => a.minRange > dist && a.minRange <= Math.min(a.maxRange, e.stats.sight) && this.usable(e, a, p));
  }

  /** Would coming closer bring one of its attacks into reach (a bite or claw)? */
  private closerHelps(e: Enemy, dist: number): boolean {
    return e.def.attacks.length === 0 || e.def.attacks.some((a) => a.maxRange < dist && (a.kind !== 'leap' || (e.def.moves !== 'static' && e.stats.speed > 0)));
  }

  /** Too close for every attack it has: back away from the player, still facing them (sideways along a wall). */
  private backOff(e: Enemy, p: PlayerState, dist: number, speed: number, dt: number): void {
    e.yaw = Math.atan2(p.y - e.y, p.x - e.x);
    const ax = dist > 1e-3 ? (e.x - p.x) / dist : -Math.cos(e.yaw);
    const ay = dist > 1e-3 ? (e.y - p.y) / dist : -Math.sin(e.yaw);
    const x0 = e.x;
    const y0 = e.y;
    const ways = [
      [ax, ay],
      [-ay, ax],
      [ay, -ax],
    ];
    for (let i = 0; i < ways.length; i++) {
      // Time passes (for falling) only once.
      this.host.moveEnemy(e, ways[i][0] * speed, ways[i][1] * speed, i ? 0 : dt);
      if (Math.hypot(e.x - x0, e.y - y0) > speed * 0.25) break;
    }
    // Backed into a corner: for a while it fires anyway (see inRange).
    // (Shuffling along the wall it is backed against gets it no further from them.)
    if (Math.hypot(e.x - p.x, e.y - p.y) - dist <= speed * 0.25) e.cornered = 2;
    e.walk += Math.hypot(e.x - x0, e.y - y0) / e.def.stride;
  }

  private chase(e: Enemy, p: PlayerState, dist: number, dt: number): void {
    const h = this.host;
    const speed = e.def.moves === 'static' ? 0 : e.stats.speed * dt;
    if (speed <= 0) {
      // Never moves: it only turns to face the player.
      if (e.def.moves === 'static') e.yaw += Math.max(-4 * dt, Math.min(4 * dt, wrap(Math.atan2(p.y - e.y, p.x - e.x) - e.yaw)));
      e.walk = 0;
      return;
    }
    let tx: number;
    let ty: number;
    const flies = e.def.moves === 'fly';
    const sameLevel = Math.abs(p.z - (flies ? e.ground : e.z)) <= MAX_STEP_UP;
    // Fliers go straight at a player they can see, over gaps and water.
    const direct = e.seesPlayer && e.straight && (sameLevel || flies) && e.detour <= 0;
    if (direct) {
      const fits = this.attackFits(e, p, dist);
      // Ranged enemies keep their distance while they can shoot from there.
      if (e.def.keepAway && dist <= e.def.keepAway && fits) {
        e.yaw = Math.atan2(p.y - e.y, p.x - e.x);
        e.walk = 0;
        return;
      }
      // No way to walk up to them (behind a window): it shoots from where it sees them, rather than walk
      // into the wall and lose sight of them.
      if (fits && !flies && h.nav.dist[e.span] === FAR) {
        e.yaw = Math.atan2(p.y - e.y, p.x - e.x);
        e.walk = 0;
        return;
      }
      // No attack works from here and none closer in: step back until one does.
      if (!fits && !this.closerHelps(e, dist)) {
        this.backOff(e, p, dist, speed, dt);
        return;
      }
      tx = p.x;
      ty = p.y;
    } else {
      e.detour = Math.max(0, e.detour - dt);
      // Non-swimmers go round deep water; with no dry way round, the plain map brings them to the water's edge, as near as they can get.
      let nav = flies && h.flyNav ? h.flyNav : !e.def.swims && h.dryNav ? h.dryNav : h.nav;
      let next = nav.next(e.span, flies ? undefined : e);
      if (!next && nav === h.dryNav && nav.dist[e.span] === FAR) {
        nav = h.nav;
        next = nav.next(e.span, e);
      }
      // It sees a player it cannot walk up to (on a ledge, or no way there): it shoots from where it stands, or steps back until it can.
      if (e.seesPlayer && !flies && (!next || nav.belowLedge(e.span))) {
        if (this.attackFits(e, p, dist)) {
          e.yaw = Math.atan2(p.y - e.y, p.x - e.x);
          e.walk = 0;
          return;
        }
        if (this.needsRoom(e, p, dist)) {
          this.backOff(e, p, dist, speed, dt);
          return;
        }
      }
      if (!next) {
        // No way through (or already in the player's cell, or at the foot of the ledge they are on): go straight at them if close.
        if (dist < 2.5 && Math.abs(p.z - (flies ? e.ground : e.z)) <= MAX_STEP_UP + 1) {
          tx = p.x;
          ty = p.y;
        } else {
          e.walk = 0;
          return;
        }
      } else {
        tx = next.x;
        ty = next.y;
        h.openDoorFor(h.columnAt(tx, ty));
      }
    }
    const want = Math.atan2(ty - e.y, tx - e.x);
    // Turn smoothly rather than snapping.
    const turn = wrap(want - e.yaw);
    e.yaw += Math.max(-10 * dt, Math.min(10 * dt, turn));
    const len = Math.hypot(tx - e.x, ty - e.y);
    const stepLen = Math.min(speed, Math.max(0, len - (direct ? e.def.radius + PLAYER_RADIUS : 0)));
    if (stepLen <= 1e-4) {
      e.walk = 0;
      return;
    }
    const mx = ((tx - e.x) / len) * stepLen;
    const my = ((ty - e.y) / len) * stepLen;
    const x0 = e.x;
    const y0 = e.y;
    // Jammed a while (a crowd at a corridor's mouth): it squeezes past the other enemies.
    const squeeze = e.jam > JAM_SQUEEZE;
    h.moveEnemy(e, mx, my, dt, squeeze);
    const moved = Math.hypot(e.x - x0, e.y - y0);
    // Sliding sideways along something: it steps round others the same way, never back against the slide. Chosen once
    // while held up (with the way ahead dead ahead, which way it slides flips back and forth).
    const slid = mx * (e.y - y0) - my * (e.x - x0);
    if (!e.side && Math.abs(slid) > stepLen * stepLen * 0.1) e.side = slid > 0 ? 1 : -1;
    if (moved < stepLen * 0.25 && h.crowded?.(e, mx, my)) {
      // Held up by the one in front (or a prop): step round it, to its own side (two meeting do not mirror each other).
      // Only for a moment, and not when the map is in the way too (queued at a gap): stepping aside cannot help
      // there, and it would only shuffle to and fro; it waits its turn (squeezing past once jammed a while).
      const side = e.side || sideOf(e.id);
      if (e.jam < JAM_SIDESTEP && h.walkable?.(e, mx, my) !== false) {
        const sx = e.x;
        const sy = e.y;
        const sz = e.z;
        h.moveEnemy(e, -my * side, mx * side, 0, squeeze);
        // Never a step back (half a sidestep, sliding along a wall or another body, can be): then it stays.
        if ((e.x - sx) * mx + (e.y - sy) * my < -1e-6) {
          e.x = sx;
          e.y = sy;
          e.z = sz;
        }
      }
      e.jam += dt;
      // Only walking freely again ends the jam (not a little sliding along in a queue).
    } else if (moved >= stepLen * 0.75) {
      e.jam = Math.max(0, e.jam - dt * 2);
      if (e.jam === 0) e.side = 0;
    }
    e.walk += Math.hypot(e.x - x0, e.y - y0) / e.def.stride;
    if (moved < stepLen * 0.25) {
      e.stuck += dt;
      // Walking straight is blocked (a corner, a pillar): follow the map for a while.
      if (e.stuck > 0.3) {
        e.detour = 1.2;
        e.stuck = 0;
      }
    } else e.stuck = Math.max(0, e.stuck - dt);
  }
}

/**
 * How wide a creature is to shots, at least (map units): a lizard or a beetle from the library can be
 * far thinner than that, and would be nearly impossible to hit. Every classic enemy is wider already.
 */
export const SHOT_MIN_RADIUS = 0.18;

/** A creature's radius as far as shots go (see SHOT_MIN_RADIUS). */
export const shotRadius = (e: Enemy): number => Math.max(e.def.radius, SHOT_MIN_RADIUS);

/** Where a straight shot (origin o, direction d per map unit, z in height steps) meets an enemy, or null. */
export function rayHitsEnemy(
  e: Enemy,
  o: { x: number; y: number; z: number },
  d: { x: number; y: number; z: number },
  maxDist: number,
  aimHelp: number,
  open?: OpenBetween,
): number | null {
  if (e.mode === 'dead') return null;
  return rayHitsBody(e.x, e.y, e.z, shotRadius(e), e.def.height, o, d, maxDist, aimHelp, open);
}

/** Whether it is open air straight up or down from (x, y) at height `from` to height `to` (height steps): no floor or ceiling between. */
export type OpenBetween = (x: number, y: number, from: number, to: number) => boolean;

/** Where a straight shot meets an upright cylinder at (x, y), from z up h height steps, radius r; or null. */
export function rayHitsBody(
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  o: { x: number; y: number; z: number },
  d: { x: number; y: number; z: number },
  maxDist: number,
  aimHelp: number,
  open?: OpenBetween,
): number | null {
  const ox = o.x - x;
  const oy = o.y - y;
  const a = d.x * d.x + d.y * d.y;
  if (a < 1e-9) return null;
  const b = 2 * (ox * d.x + oy * d.y);
  const c = ox * ox + oy * oy - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const t1 = (-b - sq) / (2 * a);
  const t2 = (-b + sq) / (2 * a);
  if (t2 < 0) return null;
  const t = Math.max(0, t1);
  if (t > maxDist) return null;
  // Between t and t2 the shot is inside the body's circle: is it at body height (with a little aim help)?
  // Only up to maxDist: there a wall, ceiling or floor stops the shot.
  const lo = z - aimHelp;
  const hi = z + h + aimHelp;
  const end = Math.min(t2, maxDist);
  const za = o.z + d.z * t;
  const zb = o.z + d.z * end;
  const top = Math.max(za, zb);
  const bottom = Math.min(za, zb);
  if (top < lo || bottom > hi) return null;
  // A near miss (aim help) counts only in the open: not through a ceiling or floor between the shot and the body,
  // so a body on the floor above or below, or crouched behind a railing, is safe.
  if (open && (top < z || bottom > z + h)) {
    const under = top < z;
    const at = (under ? za > zb : za < zb) ? t : end;
    if (!open(o.x + d.x * at, o.y + d.y * at, under ? top : bottom, under ? z : z + h)) return null;
  }
  return t;
}

/** Height (height steps) of an enemy's middle, for explosions and aiming at it. */
export const enemyMiddle = (e: Enemy): number => e.z + e.def.height / 2;

/**
 * The height (height steps) an enemy looks or shoots from: `k` of the way up its body, but
 * a step below the ceiling over it (and never lower than on a player-sized body), so a big
 * creature in a low room sees and shoots as if stooping. Its picture keeps its full height.
 */
export function enemyEye(e: Enemy, k: number, ceiling = Infinity): number {
  const full = e.def.height * k;
  const stooped = Math.min(e.def.height, PLAYER_HEIGHT) * k;
  return e.z + Math.min(full, Math.max(stooped, ceiling - e.z - 1));
}

export { UNIT };
