/**
 * MPH: the horde wave director. Every wave has a purpose instead of one random soup that only grows:
 *
 *   intro     the first wave: only the plainest enemies, to learn them
 *   pressure  more of them, and quicker
 *   speed     fast ones: standing still gets you caught
 *   heavy     fewer, tougher ones: keep firing or fall back
 *   ranged    shooters: a spot you hold gets shot at
 *   flank     they come from behind the players, from the entries they are not facing
 *   recovery  a breather: fewer, weaker, slower, and the supplies come back halfway
 *   mixed     every kind together
 *   elite     a dangerous mix, the tough and the fast together
 *   boss      the boss with an escort
 *
 * Difficulty (Easy … Insane) shapes the waves (how many, how many at once, how quickly they come, how soon new kinds
 * and elite waves appear), never the enemies' damage (the game's difficulty settings own that). More players mean more
 * at once, quicker arrivals and attacks from two sides, not tougher enemies (the creator's "Scale enemies" switch still
 * adds its share, as before). The creator's settings keep their meaning: waves, first wave, growth, boss every, the
 * enemies chosen. Pure: the wave number and the settings give the plan.
 */
import type { Difficulty, EnemyId } from '../project/types';
import type { HordeSettings } from '../project/multiplayer';

export type WaveKind = 'intro' | 'pressure' | 'speed' | 'heavy' | 'ranged' | 'flank' | 'recovery' | 'mixed' | 'elite' | 'boss';
export type Role = 'plain' | 'fast' | 'heavy' | 'ranged';
/** Where a wave comes in: every entry by turns, from behind the players, or mostly from one side. */
export type EntryStyle = 'spread' | 'flank' | 'side';

export interface WavePlan {
  n: number;
  kind: WaveKind;
  /** Plain words for the HUD and the announcement. */
  name: string;
  /** Enemies to beat (the boss not counted). */
  count: number;
  boss: boolean;
  /** How likely each role is. */
  roles: Record<Role, number>;
  /** Seconds between two coming in. */
  interval: number;
  /** Most alive at once. */
  atOnce: number;
  entries: EntryStyle;
  /** Recovery waves: the supplies come back when half the wave is beaten. */
  restock: boolean;
}

/** The classic enemies' roles. Library creatures: by their speed, health and attack (roleFrom). */
export const CLASSIC_ROLE: Record<Exclude<EnemyId, 'boss'>, Role> = {
  zombie: 'plain',
  soldier: 'ranged',
  skitter: 'fast',
  hound: 'fast',
  demon: 'heavy',
  bloater: 'heavy',
  gunner: 'heavy',
  alien: 'ranged',
};

/** A creature's role from what it is like. */
export function roleFrom(s: { speed: number; health: number; ranged: boolean }): Role {
  if (s.speed >= 3.5) return 'fast';
  if (s.health >= 120) return 'heavy';
  if (s.ranged) return 'ranged';
  return 'plain';
}

/** How each difficulty shapes the waves (never the damage). */
export const CURVES: Record<Difficulty, { count: number; atOnce: number; interval: number; later: number; elite: boolean; growthCap: number }> = {
  easy: { count: 0.75, atOnce: 12, interval: 0.95, later: 1, elite: false, growthCap: 8 },
  medium: { count: 1, atOnce: 18, interval: 0.7, later: 0, elite: true, growthCap: 10 },
  hard: { count: 1.15, atOnce: 22, interval: 0.55, later: 0, elite: true, growthCap: 12 },
  insane: { count: 1.3, atOnce: 26, interval: 0.45, later: -1, elite: true, growthCap: 14 },
};

/** After the first wave the waves go round this cycle (boss waves come in on top, every "boss every" waves). */
export const CYCLE: readonly WaveKind[] = ['pressure', 'speed', 'heavy', 'recovery', 'flank', 'ranged', 'mixed', 'elite'];

/** The first wave each role may come in (Easy a wave later, Insane a wave sooner). */
const ROLE_FROM: Record<Role, number> = { plain: 1, ranged: 1, fast: 2, heavy: 3 };

const KIND: Record<WaveKind, { count: number; roles: Record<Role, number>; pace: number; entries: EntryStyle; name: string }> = {
  intro: { count: 1, roles: { plain: 3, ranged: 1, fast: 0, heavy: 0 }, pace: 1.2, entries: 'spread', name: 'They are coming' },
  pressure: { count: 1.25, roles: { plain: 4, ranged: 2, fast: 1, heavy: 0.5 }, pace: 0.8, entries: 'spread', name: 'Pressure: more of them, faster' },
  speed: { count: 1.1, roles: { plain: 1, ranged: 0.5, fast: 4, heavy: 0 }, pace: 0.5, entries: 'spread', name: 'Fast ones: keep moving' },
  heavy: { count: 0.7, roles: { plain: 2, ranged: 1, fast: 0, heavy: 3 }, pace: 1.2, entries: 'side', name: 'Heavy ones: keep firing' },
  ranged: { count: 0.9, roles: { plain: 2, ranged: 4, fast: 0.5, heavy: 0.5 }, pace: 1, entries: 'spread', name: 'Shooters: get to cover' },
  flank: { count: 1, roles: { plain: 3, ranged: 1, fast: 2, heavy: 0.5 }, pace: 0.9, entries: 'flank', name: 'Watch your back' },
  recovery: { count: 0.4, roles: { plain: 4, ranged: 1, fast: 0, heavy: 0 }, pace: 1.5, entries: 'side', name: 'A breather: stock up' },
  mixed: { count: 1, roles: { plain: 2, ranged: 2, fast: 2, heavy: 1.5 }, pace: 0.9, entries: 'spread', name: 'All of them at once' },
  elite: { count: 0.85, roles: { plain: 0.5, ranged: 2, fast: 2.5, heavy: 2.5 }, pace: 0.9, entries: 'flank', name: 'Elite wave: the worst of them' },
  boss: { count: 0.5, roles: { plain: 3, ranged: 2, fast: 1, heavy: 0 }, pace: 1.1, entries: 'spread', name: 'A boss is coming' },
};

export interface WaveContext {
  difficulty: Difficulty;
  /** Fighters in the game (people and bots). */
  players: number;
  /** The creator's "Scale enemies" share for the people playing (1: none). */
  scale: number;
  /** Which roles the chosen enemies cover. */
  have: ReadonlySet<Role>;
}

/** The plan for wave `n` (1 …). */
type HordeShape = Pick<HordeSettings, 'firstWave' | 'growth' | 'bossEvery'>;
const ABOUT: Partial<Record<WaveKind, Role>> = { speed: 'fast', heavy: 'heavy', ranged: 'ranged' };

/** A cycle kind as it can be on wave n: elite waves are flank waves on Easy, a wave about a role that cannot come yet is mixed. */
function fitKind(kind: WaveKind, n: number, ctx: WaveContext): WaveKind {
  const curve = CURVES[ctx.difficulty] ?? CURVES.medium;
  if (kind === 'elite' && !curve.elite) kind = 'flank';
  const need = ABOUT[kind];
  if (need && !(ctx.have.has(need) && n >= ROLE_FROM[need] + curve.later)) kind = n <= 2 ? 'pressure' : 'mixed';
  return kind;
}

/** What wave n is about: the intro, a boss wave every "boss every" waves, a breather after each boss, else the cycle, never the same twice running. */
export function waveKind(n: number, hz: HordeShape, ctx: WaveContext): WaveKind {
  if (n <= 1) return 'intro';
  if (hz.bossEvery > 0 && n % hz.bossEvery === 0) return 'boss';
  if (hz.bossEvery > 1 && n > 2 && (n - 1) % hz.bossEvery === 0) return 'recovery';
  const prev = waveKind(n - 1, hz, ctx);
  for (let s = 0; s < CYCLE.length; s++) {
    const kind = fitKind(CYCLE[(n - 2 + s) % CYCLE.length], n, ctx);
    if (kind !== prev) return kind;
  }
  return prev === 'pressure' ? 'mixed' : 'pressure';
}

export function planWave(n: number, hz: HordeShape, ctx: WaveContext): WavePlan {
  const curve = CURVES[ctx.difficulty] ?? CURVES.medium;
  const boss = hz.bossEvery > 0 && n % hz.bossEvery === 0;
  const kind = waveKind(n, hz, ctx);
  // Roles that cannot come yet (or that nobody chose) are left out.
  const open = (r: Role) => ctx.have.has(r) && n >= ROLE_FROM[r] + curve.later;
  const k = KIND[kind];
  const roles = { ...k.roles };
  for (const r of Object.keys(roles) as Role[]) if (!open(r)) roles[r] = 0;
  if (!Object.values(roles).some((w) => w > 0)) for (const r of ctx.have) roles[r] = 1;
  // Growth as the creator set it, gentler after the curve's cap (endless games stay playable).
  const g = 1 + hz.growth / 100;
  const steps = n - 1;
  const grown = Math.pow(g, Math.min(steps, curve.growthCap)) * (1 + Math.max(0, steps - curve.growthCap) * (g - 1) * 0.5);
  const base = hz.firstWave * grown * ctx.scale;
  const count = Math.max(1, Math.min(120, Math.round(base * curve.count * k.count)));
  const extra = Math.max(0, Math.min(ctx.players, 8) - 1);
  return {
    n,
    kind,
    name: k.name,
    count,
    boss,
    roles,
    // The intro wave is for learning the enemies: never faster or denser than Medium's (playtest: Insane overran two
    // fighters on wave 2 in 10 of 12 runs).
    interval: Math.max(0.25, (kind === 'intro' ? Math.max(curve.interval, CURVES.medium.interval) : curve.interval) * k.pace * (1 - 0.07 * extra)),
    atOnce: Math.round((kind === 'intro' ? Math.min(curve.atOnce, CURVES.medium.atOnce) : curve.atOnce) * (kind === 'recovery' ? 0.6 : 1)) + 3 * extra,
    // Several players: heavy waves come from two sides, not one; a lone player is not flanked on Easy.
    entries: k.entries === 'side' && extra >= 2 ? 'spread' : k.entries === 'flank' && ctx.difficulty === 'easy' && extra === 0 ? 'spread' : k.entries,
    restock: kind === 'recovery',
  };
}

/** Pick a role by the wave's weights (r: 0 … 1). */
export function pickRole(plan: WavePlan, r: number): Role {
  const list = (Object.keys(plan.roles) as Role[]).filter((x) => plan.roles[x] > 0);
  const total = list.reduce((s, x) => s + plan.roles[x], 0);
  let v = r * total;
  for (const x of list) {
    v -= plan.roles[x];
    if (v <= 0) return x;
  }
  return list[list.length - 1] ?? 'plain';
}

export interface EntrySpot {
  x: number;
  y: number;
  z: number;
  /** The first wave it is used in (multi-stage maps open entries as the waves go on). */
  from?: number;
  /** Which side of the map it is on (entries with the same name are one side). */
  side?: string;
  /** The boss comes in here (a big open space). */
  boss?: boolean;
}

export interface EntryAsk {
  spots: readonly EntrySpot[];
  wave: number;
  style: EntryStyle;
  /** Side waves: the entry the wave mostly comes from (index into spots). */
  main: number;
  players: readonly { x: number; y: number; yaw: number }[];
  /** Can a player at (x, y) see the entry? */
  seen(s: EntrySpot): boolean;
  /** Times each entry was used this wave. */
  used: readonly number[];
  rand(): number;
  /** The enemy is a boss: its own entries first, when the map has some. */
  boss?: boolean;
}

/** The entry an enemy comes in at (index), or −1 when none can be used (all too close to a player). */
export function pickEntry(ask: EntryAsk): number {
  const bossOnes = ask.boss ? ask.spots.map((s, i) => ({ s, i })).filter(({ s }) => s.boss) : [];
  const open = bossOnes.length ? bossOnes : ask.spots.map((s, i) => ({ s, i })).filter(({ s }) => (s.from ?? 1) <= ask.wave);
  const list = open.length ? open : ask.spots.map((s, i) => ({ s, i }));
  const cx = ask.players.reduce((a, p) => a + p.x, 0) / Math.max(1, ask.players.length);
  const cy = ask.players.reduce((a, p) => a + p.y, 0) / Math.max(1, ask.players.length);
  const fx = ask.players.reduce((a, p) => a + Math.cos(p.yaw), 0);
  const fy = ask.players.reduce((a, p) => a + Math.sin(p.yaw), 0);
  const facing = Math.hypot(fx, fy) > 0.01 ? Math.atan2(fy, fx) : 0;
  const main = ask.spots[ask.main];
  let best = -1;
  let bestScore = -Infinity;
  // MPH-A: players standing on every entry must not stop the wave: then the entry furthest from them is used.
  let farthest = -1;
  let farNear = -1;
  for (const { s, i } of list) {
    let near = Infinity;
    for (const p of ask.players) near = Math.min(near, Math.hypot(p.x - s.x, p.y - s.y));
    if (near > farNear) ((farNear = near), (farthest = i));
    if (near < 3) continue;
    let score = (ask.seen(s) ? 0 : 60) + Math.min(near, 30) - 6 * (ask.used[i] ?? 0) + ask.rand() * 8;
    if (ask.style === 'flank' && ask.players.length) {
      // Behind the players: the further the entry is from where they face, the better.
      const a = Math.atan2(s.y - cy, s.x - cx);
      const off = Math.abs(((a - facing + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      score += 40 * (off / Math.PI);
    } else if (ask.style === 'side' && main) {
      const same = main.side && s.side ? main.side === s.side : Math.hypot(s.x - main.x, s.y - main.y) < 14;
      score += same ? 45 : 0;
    }
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best >= 0 ? best : farthest;
}
