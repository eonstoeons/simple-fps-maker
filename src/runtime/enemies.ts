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
 */
import enemyManifest from '../assets/builtin/enemies/enemies.json';
import { MAX_STEP_UP, PLAYER_HEIGHT, type EnemyId, type EnemySettings } from '../project/types';
import { FAR, type Nav } from './nav';
import { PLAYER_RADIUS, type Body, type PlayerState } from './player';

/** Who an enemy is after: the player, or in multiplayer any player (or bot). */
export interface Target {
  readonly p: PlayerState;
  readonly dead: boolean;
}
import { UNIT } from './mesh';

export type EnemyMode = 'idle' | 'chase' | 'attack' | 'pain' | 'dead';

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
  blood: 'blood' | 'ichor';
  /** Dropped when it dies. */
  drop?: { type: 'ammo_bullets'; amount: number };
  /** It bursts when killed: a blast this many times its damage, this wide (map units). */
  burst?: { damage: number; radius: number };
  /** It swims in deep water (the others will not go in). */
  swims?: boolean;
}

export const ENEMY_DEFS: Record<EnemyId, EnemyDef> = {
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
export const ENEMY_SHEETS = (enemyManifest as unknown as { enemies: Record<EnemyId, EnemySheet> }).enemies;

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
}

/** What an enemy needs from the game around it. */
export interface EnemyHost {
  /** The player this enemy is after now. */
  target(e: Enemy): Target;
  readonly nav: Nav;
  rand(): number;
  /** Nothing solid between two points (z in height steps). */
  lineClear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean;
  /** Walk; returns whether it moved at all. */
  moveEnemy(e: Enemy, dx: number, dy: number, dt: number): boolean;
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
  sound(id: string, x: number, y: number): void;
}

export function makeEnemy(id: string, enemy: EnemyId, stats: EnemySettings, x: number, y: number, z: number, angle: number, ambush: boolean): Enemy {
  const def = ENEMY_DEFS[enemy];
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
    body: { x, y, z, r: def.radius, h: def.height, solid: true },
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
    detour: 0,
    // Spread the first growls out by position, not Math.random, so a game replays the same way.
    noiseIn: 2 + ((Math.floor(x) * 7 + Math.floor(y) * 13) % 16) / 4,
    light: 1,
  };
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const agg = (e: Enemy) => e.stats.aggression / 100;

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
  const sheet = ENEMY_SHEETS[e.def.id];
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
  const moving = e.mode === 'chase' && e.walk > 0;
  const base = moving ? `walk${Math.floor(e.walk) % 4}` : 'idle';
  void time;
  return { frame: `${base}_r${k}`, flip };
}

export class EnemyBrain {
  constructor(private host: EnemyHost) {}

  /** Wake an enemy (it heard gunfire, or was hurt). */
  wake(e: Enemy, byNoise = false): void {
    if (e.mode === 'dead' || e.awake) return;
    if (byNoise && e.ambush) return;
    e.awake = true;
    // Reaction time before the first attack: quicker when more aggressive.
    e.cooldown = Math.max(e.cooldown, 0.25 + (1 - agg(e)) * 0.8 + this.host.rand() * 0.3);
    if (e.mode === 'idle') this.setMode(e, 'chase');
    this.host.sound(`${e.def.id}_sight`, e.x, e.y);
  }

  hurt(e: Enemy, amount: number): boolean {
    if (e.mode === 'dead' || amount <= 0) return false;
    e.health -= amount;
    if (e.health <= 0) {
      e.health = 0;
      this.setMode(e, 'dead');
      e.body.solid = false;
      e.leap = null;
      this.host.sound(`${e.def.id}_death`, e.x, e.y);
      return true;
    }
    const wasAwake = e.awake;
    e.awake = true;
    if (!wasAwake) e.cooldown = Math.max(e.cooldown, 0.2);
    // A leap in mid-air carries on; anything else may be interrupted.
    if (!e.leap && this.host.rand() < e.def.painChance) {
      this.setMode(e, 'pain');
      this.host.sound(`${e.def.id}_pain`, e.x, e.y);
    } else if (e.mode === 'idle') this.setMode(e, 'chase');
    return false;
  }

  private setMode(e: Enemy, mode: EnemyMode): void {
    e.mode = mode;
    e.modeTime = 0;
    if (mode !== 'attack') {
      e.attack = null;
      e.leap = null;
    }
  }

  update(e: Enemy, dt: number): void {
    const h = this.host;
    e.modeTime += dt;
    e.span = h.spanOf(e);
    if (e.mode === 'dead') {
      e.vz = 0;
      return;
    }
    e.cooldown = Math.max(0, e.cooldown - dt);
    const t = h.target(e);
    const p = t.p;
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const dist = Math.hypot(dx, dy);

    // Looking for the player a few times a second.
    e.lookIn -= dt;
    if (e.lookIn <= 0) {
      e.lookIn = 0.15 + h.rand() * 0.1;
      e.seesPlayer = !t.dead && this.canSee(e, p, dist);
      if (e.seesPlayer && !e.awake) this.wake(e);
    }
    if (e.awake && e.mode !== 'attack') {
      e.noiseIn -= dt;
      if (e.noiseIn <= 0) {
        e.noiseIn = 3 + h.rand() * 5;
        h.sound(`${e.def.id}_idle`, e.x, e.y);
      }
    }

    switch (e.mode) {
      case 'idle':
        e.walk = 0;
        break;
      case 'pain':
        if (e.modeTime >= PAIN_TIME) this.setMode(e, 'chase');
        break;
      case 'chase':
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

  private canSee(e: Enemy, p: PlayerState, dist: number): boolean {
    if (dist > e.stats.sight) return false;
    if (Math.abs(p.z - e.z) > 40) return false;
    // Unless already hunting, it only notices what is in front of it (or right beside it).
    if (!e.awake && dist > 1.5) {
      const rel = wrap(Math.atan2(p.y - e.y, p.x - e.x) - e.yaw);
      if (Math.abs(rel) > (110 * Math.PI) / 180) return false;
    }
    return this.host.lineClear(e.x, e.y, e.z + e.def.height * 0.85, p.x, p.y, p.eyeZ);
  }

  private tryAttack(e: Enemy, t: Target, dist: number, dt: number): boolean {
    if (!e.seesPlayer || e.cooldown > 0) return false;
    const p = t.p;
    for (const a of e.def.attacks) {
      if (dist < a.minRange || dist > Math.min(a.maxRange, e.stats.sight)) continue;
      if (a.kind === 'melee' || a.kind === 'leap') {
        // Must be on about the same level to bite or claw.
        if (Math.abs(p.z - e.z) > MAX_STEP_UP + 1) continue;
      }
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
        h.sound(`${e.def.id}_attack`, e.x, e.y);
        const sees = h.lineClear(e.x, e.y, e.z + e.def.height * 0.75, p.x, p.y, p.z + PLAYER_HEIGHT * 0.6);
        // Harder to hit from far away.
        const chance = sees ? Math.max(0.2, Math.min(0.8, 0.85 - dist * 0.035)) : 0;
        const hit = !t.dead && h.rand() < chance * (1 - h.missChance(t));
        h.bullet(e, t, hit);
        if (hit) h.hurtTarget(e, t, Math.round(e.stats.damage * (0.6 + h.rand() * 0.4)));
        break;
      }
      case 'melee':
        h.sound(`${e.def.id}_attack`, e.x, e.y);
        if (!t.dead && dist <= a.maxRange + 0.3 && Math.abs(p.z - e.z) <= MAX_STEP_UP + 1 && h.rand() >= h.missChance(t) * 0.6)
          h.hurtTarget(e, t, Math.round(e.stats.damage * (0.8 + h.rand() * 0.4)));
        break;
      case 'fireball':
        h.sound(`${e.def.id}_attack`, e.x, e.y);
        h.throwFireball(e, t, h.rand() < h.missChance(t) ? (h.rand() < 0.5 ? -1 : 1) * (0.18 + h.rand() * 0.2) : 0, a.missile ?? 'fire');
        break;
      case 'volley': {
        h.sound(`${e.def.id}_attack`, e.x, e.y);
        // Three rockets a volley: the middle one aimed, the others a little to each side.
        const side = (e.step % 3) - 1;
        const miss = h.rand() < h.missChance(t) ? (h.rand() < 0.5 ? -1 : 1) * 0.25 : 0;
        h.throwFireball(e, t, side * 0.09 + miss, 'rocket');
        break;
      }
      case 'leap': {
        h.sound(`${e.def.id}_attack`, e.x, e.y);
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

  private chase(e: Enemy, p: PlayerState, dist: number, dt: number): void {
    const h = this.host;
    const speed = e.stats.speed * dt;
    if (speed <= 0) {
      e.walk = 0;
      return;
    }
    let tx: number;
    let ty: number;
    const sameLevel = Math.abs(p.z - e.z) <= MAX_STEP_UP;
    const direct = e.seesPlayer && sameLevel && e.detour <= 0;
    if (direct) {
      // Ranged enemies keep their distance while they can shoot.
      if (e.def.keepAway && dist <= e.def.keepAway) {
        e.yaw = Math.atan2(p.y - e.y, p.x - e.x);
        e.walk = 0;
        return;
      }
      tx = p.x;
      ty = p.y;
    } else {
      e.detour = Math.max(0, e.detour - dt);
      const next = h.nav.dist[e.span] === FAR ? null : h.nav.next(e.span);
      if (!next) {
        // No way through (or already in the player's cell): go straight at them if close.
        if (dist < 2.5 && sameLevel) {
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
    h.moveEnemy(e, mx, my, dt);
    const moved = Math.hypot(e.x - x0, e.y - y0);
    e.walk += moved / e.def.stride;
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

/** Where a straight shot (origin o, direction d per map unit, z in height steps) meets an enemy, or null. */
export function rayHitsEnemy(
  e: Enemy,
  o: { x: number; y: number; z: number },
  d: { x: number; y: number; z: number },
  maxDist: number,
  aimHelp: number,
): number | null {
  if (e.mode === 'dead') return null;
  return rayHitsBody(e.x, e.y, e.z, e.def.radius, e.def.height, o, d, maxDist, aimHelp);
}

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
  const lo = z - aimHelp;
  const hi = z + h + aimHelp;
  const za = o.z + d.z * t;
  const zb = o.z + d.z * t2;
  if (Math.max(za, zb) < lo || Math.min(za, zb) > hi) return null;
  return t;
}

/** Height (height steps) of an enemy's middle, for explosions and aiming at it. */
export const enemyMiddle = (e: Enemy): number => e.z + e.def.height / 2;

export { UNIT };
