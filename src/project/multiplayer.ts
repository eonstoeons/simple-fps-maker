/**
 * Advanced mode: multiplayer. The creator turns it on in Game settings; then
 * the editor shows the multiplayer tools (start points, horde entry points,
 * which modes each map and object is in) and the game gets a Multiplayer menu:
 * deathmatch, team deathmatch, co-op and horde, with bots and/or other people
 * joining online with a join code.
 *
 * This file holds the creator's settings for it, their defaults and limits,
 * and the small rules the editor, the map checker and the game share.
 */
import { ENEMY_IDS } from './rules';
import { getCreature } from '../assets/library';
import type { EnemyId, Level, Thing } from './types';

export type MatchMode = 'coop' | 'deathmatch' | 'team' | 'horde';
export const MATCH_MODES: readonly MatchMode[] = ['coop', 'deathmatch', 'team', 'horde'];
/** "single" is the normal one-player game; the rest are multiplayer modes. */
export type PlayMode = 'single' | MatchMode;
export const PLAY_MODES: readonly PlayMode[] = ['single', ...MATCH_MODES];

export const MODE_NAMES: Record<PlayMode, string> = {
  single: 'Single player',
  coop: 'Co-op',
  deathmatch: 'Deathmatch',
  team: 'Team deathmatch',
  horde: 'Horde',
};

export const MODE_HINTS: Record<MatchMode, string> = {
  coop: 'Play the maps together against the enemies. Anyone reaching the exit ends the map for everyone.',
  deathmatch: 'Everyone against everyone. Most kills wins.',
  team: 'Red team against blue team. The team with the most kills wins, or play King of the Hill, Domination or Capture the Flag (Match rules → Play for).',
  horde: 'Survive waves of enemies together. Each wave is bigger.',
};

export type BotSkill = 'easy' | 'normal' | 'hard';
export const BOT_SKILLS: readonly BotSkill[] = ['easy', 'normal', 'hard'];
export const BOT_SKILL_NAMES: Record<BotSkill, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

/** Most players in one game (people and bots together). */
export const MAX_PLAYERS = 8;

// --- NET builder (spec §7.5). (The player caps per mode are PLAYER_CAP in mapTypes.ts.)
/** Seconds a co-op player who is down can be revived before they come back by themselves (spec §7.5). */
export const DOWNED_SECONDS = 15;
/** Health a revived player gets back. */
export const REVIVE_HEALTH = 50;
// --- end NET builder

export interface DeathmatchSettings {
  /** Kills to win (0: no limit). */
  fragLimit: number;
  /** Minutes (0: no limit). */
  timeLimit: number;
  /** Seconds before a taken item comes back. */
  itemRespawn: number;
  /** Weapons stay where they are when taken (everyone can take each one). */
  weaponsStay: boolean;
  /** The map's enemies are there too. */
  enemies: boolean;
  // --- NET builder (the owner's match settings). Missing in older projects: as they played before.
  /** Seconds before a player comes back after dying (at least 1.2; bots 1.3 s more, at least 2.5). */
  respawnTime: number;
  /** Seconds a player who has just come back cannot be hurt (0: off); firing ends it. */
  spawnProtection: number;
  /** What everyone starts and comes back with: the game's starting weapons, a pistol only, or every weapon (full ammo). */
  startWith: StartWith;
  /** The map's power-ups are there. */
  powerups: boolean;
  /** Still tied when the time runs out: sudden death (the next kill wins), or a draw. */
  tie: TieBreak;
}

/** NET: the rules a host can change for one match (the game's own are the defaults). */
export type MatchRules = Pick<MultiplayerSettings, 'deathmatch' | 'team' | 'horde'>;
export type StartWith = 'start' | 'pistol' | 'all';
export type TieBreak = 'sudden' | 'draw';
export type HordeRefill = 'none' | 'ammo' | 'all';

export interface TeamSettings extends DeathmatchSettings {
  /** Shots hurt team mates. */
  friendlyFire: boolean;
  /** NET builder: teams are evened out at the start (people spread first, bots fill in); a late joiner goes to the smaller team. */
  autoBalance: boolean;
  /** MPH: what the teams play for: kills (team deathmatch), the hill, the control points or the flags (older projects: kills). */
  goal: TeamGoal;
  /** MPH: King of the Hill: points to win (a point a second held; 0: no limit). */
  hillScore: number;
  /** MPH: Domination: points to win (each point held scores one a second; 0: no limit). */
  pointScore: number;
  /** MPH: Capture the Flag: captures to win (0: no limit). */
  flagScore: number;
}

/** MPH: what a team match is played for. */
export type TeamGoal = 'kills' | 'hill' | 'points' | 'flag';
export const TEAM_GOALS: readonly TeamGoal[] = ['kills', 'hill', 'points', 'flag'];
export const GOAL_NAMES: Record<TeamGoal, string> = { kills: 'Team deathmatch', hill: 'King of the Hill', points: 'Domination', flag: 'Capture the Flag' };
export const GOAL_HINTS: Record<TeamGoal, string> = {
  kills: 'The team with more kills wins.',
  hill: 'Hold the hill: a point for each second your team alone stands in it.',
  points: 'Take and hold the control points: each one your team holds scores every second.',
  flag: "Take the other team's flag to your own flag while yours is at home.",
};

export interface CoopSettings {
  /** Shots hurt other players. */
  friendlyFire: boolean;
  /** Seconds before a player who died comes back (at the start). */
  respawnTime: number;
  /** A player who comes back keeps their weapons (otherwise they start again with the starting weapons). */
  keepWeapons: boolean;
  /**
   * A player whose health runs out is down, not dead, for DOWNED_SECONDS: a team mate standing next to them and
   * pressing Use revives them where they are. Not revived in time: they come back at the highest checkpoint reached
   * (or near the host). Only with a team mate in the game (a person or a bot: bots revive too). Older projects: off.
   */
  revive: boolean;
  /** Co-op and horde: enemies get a little tougher for each extra person (bots do not count). Older projects: off. */
  scaleEnemies: boolean;
  /** Percent more enemy health for each person after the first (co-op and horde). */
  scaleHealth: number;
  /** Horde: percent more enemies in each wave for each person after the first. */
  scaleCount: number;
}

export interface HordeSettings {
  /** Waves to win (0: endless). */
  waves: number;
  /** Enemies in the first wave. */
  firstWave: number;
  /** How many more enemies each wave has, percent. */
  growth: number;
  /** Seconds of rest between waves. */
  breakTime: number;
  /** A boss every this many waves (0: never). */
  bossEvery: number;
  /** Which enemies come (the boss comes on its own). */
  enemies: EnemyId[];
  /** Down, not out: a player or bot who falls can be revived by a team mate for DOWNED_SECONDS; else out until the wave is beaten (older projects: off). */
  revive: boolean;
  /** NET builder: between waves everyone gets their ammo (and health) back: none, ammo, or ammo and health. */
  refill: HordeRefill;
  /** NET builder: enemies get this much more health each wave, percent (0: the same every wave). */
  toughen: number;
  /** NET builder: the team's lives, shared (0: unlimited). Each player or bot out (not revived) uses one; with none left the horde wins. */
  lives: number;
}

export interface MultiplayerSettings {
  /** MULTIPLAYER is on (Game settings): the game's title screen offers Co-op, Horde and Multiplayer, and the editor shows the multiplayer tools. Off hides them; nothing is deleted. */
  enabled: boolean;
  /** Which multiplayer modes the game offers (missing in older projects: all of them). A mode with no map for it is not shown. */
  modes: Record<MatchMode, boolean>;
  deathmatch: DeathmatchSettings;
  team: TeamSettings;
  coop: CoopSettings;
  horde: HordeSettings;
  /** What the Play with bots screen starts with. */
  bots: { count: number; skill: BotSkill };
  /**
   * Online games across the internet use a free public address book (a STUN
   * server) so the two computers can find each other; nothing of the game goes
   * through it. Off: only players on the same network can join.
   */
  internet: boolean;
}

/** Which modes a map can be played in. */
export type MapModes = Record<MatchMode, boolean>;
export const ALL_MODES: MapModes = { coop: true, deathmatch: true, team: true, horde: true };

export const MP_LIMITS = {
  fragLimit: [0, 999],
  timeLimit: [0, 120],
  itemRespawn: [5, 300],
  respawnTime: [0, 60],
  waves: [0, 99],
  firstWave: [1, 60],
  growth: [0, 200],
  breakTime: [3, 120],
  bossEvery: [0, 50],
  bots: [0, MAX_PLAYERS - 1],
  scaleHealth: [0, 100],
  scaleCount: [0, 100],
  spawnProtection: [0, 3],
  toughen: [0, 100],
  hillScore: [0, 999],
  pointScore: [0, 999],
  flagScore: [0, 20],
  lives: [0, 99],
} as const;

export const DEFAULT_MULTIPLAYER: MultiplayerSettings = {
  enabled: false,
  modes: { coop: true, deathmatch: true, team: true, horde: true },
  deathmatch: { fragLimit: 20, timeLimit: 10, itemRespawn: 30, weaponsStay: true, enemies: false, respawnTime: 2, spawnProtection: 2, startWith: 'start', powerups: true, tie: 'sudden' },
  team: {
    fragLimit: 30,
    timeLimit: 10,
    itemRespawn: 30,
    weaponsStay: true,
    enemies: false,
    respawnTime: 2,
    spawnProtection: 2,
    startWith: 'start',
    powerups: true,
    tie: 'sudden',
    // TDY-9: same key order as normalizeMultiplayer builds, so a saved project reads back byte-for-byte.
    friendlyFire: false,
    autoBalance: true,
    goal: 'kills',
    hillScore: 100,
    pointScore: 200,
    flagScore: 3,
  },
  coop: { friendlyFire: false, respawnTime: 5, keepWeapons: true, revive: true, scaleEnemies: true, scaleHealth: 20, scaleCount: 15 },
  horde: { waves: 10, firstWave: 6, growth: 30, breakTime: 12, bossEvery: 5, enemies: ['soldier', 'zombie', 'demon', 'skitter'], revive: true, refill: 'ammo', toughen: 10, lives: 0 },
  bots: { count: 3, skill: 'normal' },
  internet: true,
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, [lo, hi]: readonly [number, number], d: number) =>
  Math.round(Math.max(lo, Math.min(hi, typeof v === 'number' && Number.isFinite(v) ? v : d)));
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

/** A library creature that can come in horde waves: hostile, not a boss, and able to walk or fly to the players. */
export function isHordeCreature(id: string): boolean {
  const c = getCreature(id);
  return !!c && c.temper === 'hostile' && !c.boss && (c.moves === 'walk' || c.moves === 'fly');
}

/** Repair multiplayer settings read from a file. */
export function normalizeMultiplayer(raw: unknown): MultiplayerSettings {
  const d = structuredClone(DEFAULT_MULTIPLAYER);
  const r = isObj(raw) ? raw : {};
  const dm = isObj(r.deathmatch) ? r.deathmatch : {};
  const tm = isObj(r.team) ? r.team : {};
  const co = isObj(r.coop) ? r.coop : {};
  const ho = isObj(r.horde) ? r.horde : {};
  const bo = isObj(r.bots) ? r.bots : {};
  const match = (x: Record<string, unknown>, base: DeathmatchSettings): DeathmatchSettings => ({
    fragLimit: num(x.fragLimit, MP_LIMITS.fragLimit, base.fragLimit),
    timeLimit: num(x.timeLimit, MP_LIMITS.timeLimit, base.timeLimit),
    itemRespawn: num(x.itemRespawn, MP_LIMITS.itemRespawn, base.itemRespawn),
    weaponsStay: bool(x.weaponsStay, base.weaponsStay),
    enemies: bool(x.enemies, base.enemies),
    // NET: missing (older projects): as before (1.2 s back, no protection, the starting weapons, power-ups, a draw).
    respawnTime: num(x.respawnTime, MP_LIMITS.respawnTime, 1),
    spawnProtection: num(x.spawnProtection, MP_LIMITS.spawnProtection, 0),
    startWith: x.startWith === 'pistol' || x.startWith === 'all' ? x.startWith : 'start',
    powerups: bool(x.powerups, true),
    tie: x.tie === 'sudden' ? 'sudden' : 'draw',
  });
  const enemies: EnemyId[] = Array.isArray(ho.enemies)
    ? [
        ...ENEMY_IDS.filter((e) => e !== 'boss' && (ho.enemies as unknown[]).includes(e)),
        ...[...new Set(ho.enemies)].filter((e): e is string => typeof e === 'string' && isHordeCreature(e)),
      ]
    : d.horde.enemies;
  const mo = isObj(r.modes) ? r.modes : {};
  return {
    enabled: r.enabled === true,
    modes: { coop: mo.coop !== false, deathmatch: mo.deathmatch !== false, team: mo.team !== false, horde: mo.horde !== false },
    deathmatch: match(dm, d.deathmatch),
    team: {
      ...match(tm, d.team),
      friendlyFire: bool(tm.friendlyFire, d.team.friendlyFire),
      autoBalance: bool(tm.autoBalance, false),
      // MPH: missing (older projects): team deathmatch, as before.
      goal: TEAM_GOALS.includes(tm.goal as TeamGoal) ? (tm.goal as TeamGoal) : 'kills',
      hillScore: num(tm.hillScore, MP_LIMITS.hillScore, d.team.hillScore),
      pointScore: num(tm.pointScore, MP_LIMITS.pointScore, d.team.pointScore),
      flagScore: num(tm.flagScore, MP_LIMITS.flagScore, d.team.flagScore),
    },
    coop: {
      friendlyFire: bool(co.friendlyFire, d.coop.friendlyFire),
      respawnTime: num(co.respawnTime, MP_LIMITS.respawnTime, d.coop.respawnTime),
      keepWeapons: bool(co.keepWeapons, d.coop.keepWeapons),
      // Saved before these existed: off, so an older game plays as it always did (new projects have them on).
      revive: bool(co.revive, false),
      scaleEnemies: bool(co.scaleEnemies, false),
      scaleHealth: num(co.scaleHealth, MP_LIMITS.scaleHealth, d.coop.scaleHealth),
      scaleCount: num(co.scaleCount, MP_LIMITS.scaleCount, d.coop.scaleCount),
    },
    horde: {
      waves: num(ho.waves, MP_LIMITS.waves, d.horde.waves),
      firstWave: num(ho.firstWave, MP_LIMITS.firstWave, d.horde.firstWave),
      growth: num(ho.growth, MP_LIMITS.growth, d.horde.growth),
      breakTime: num(ho.breakTime, MP_LIMITS.breakTime, d.horde.breakTime),
      bossEvery: num(ho.bossEvery, MP_LIMITS.bossEvery, d.horde.bossEvery),
      enemies: enemies.length ? enemies : ['zombie'],
      // Missing (made before it existed): off, so the game plays as it did.
      revive: bool(ho.revive, false),
      refill: ho.refill === 'ammo' || ho.refill === 'all' ? ho.refill : 'none',
      toughen: num(ho.toughen, MP_LIMITS.toughen, 0),
      lives: num(ho.lives, MP_LIMITS.lives, 0),
    },
    bots: {
      count: num(bo.count, MP_LIMITS.bots, d.bots.count),
      skill: BOT_SKILLS.includes(bo.skill as BotSkill) ? (bo.skill as BotSkill) : d.bots.skill,
    },
    internet: bool(r.internet, d.internet),
  };
}

/**
 * NET builder (spec §7.3): how much tougher enemies are with `people` people playing (bots never count). Co-op and
 * horde only, with "Scale enemies" on: health × (1 + scaleHealth% × extra people); horde waves also have
 * × (1 + scaleCount% × extra people) enemies. Defaults (20%, 15%): 2 people 1.2× health, 4 people 1.6× health;
 * a horde wave of 10 is 13 with 3 people. One person (or scaling off): 1.
 */
export function enemyScale(s: MultiplayerSettings, mode: PlayMode, people: number, what: 'health' | 'count'): number {
  if (!s.coop.scaleEnemies || (mode !== 'coop' && mode !== 'horde') || (what === 'count' && mode !== 'horde')) return 1;
  const extra = Math.max(0, Math.min(people, MAX_PLAYERS) - 1);
  return 1 + (extra * (what === 'health' ? s.coop.scaleHealth : s.coop.scaleCount)) / 100;
}

/** Which multiplayer modes a map can be played in: its types (mapTypes.ts; a map saved before them: all of them). */
export function mapModes(level: Pick<Level, 'modes'>): MapModes {
  const m = level.modes;
  return { coop: m?.coop !== false, deathmatch: m?.deathmatch !== false, team: m?.team !== false, horde: m?.horde !== false };
}

/** Does a placed object appear in this mode? Its "Appears in" choice (absent: every mode). */
export function appearsInMode(thing: Thing, mode: PlayMode): boolean {
  const m = thing.props.modes;
  if (typeof m !== 'string' || !m) return true;
  return m.split(',').includes(mode);
}

/** The "Appears in" value for a set of modes (all of them: no value). */
export function modesValue(modes: readonly PlayMode[]): string | undefined {
  const set = PLAY_MODES.filter((m) => modes.includes(m));
  return set.length === PLAY_MODES.length ? undefined : set.join(',');
}

/** Player colours: each player in a free-for-all game has one; teams use red and blue. */
export const PLAYER_COLORS = ['#3d8bff', '#ff4d4d', '#4fe07a', '#ffd23d', '#c46bff', '#ff8f2e', '#37e0e0', '#f0f0f0'] as const;
export const PLAYER_COLOR_NAMES = ['Blue', 'Red', 'Green', 'Yellow', 'Purple', 'Orange', 'Cyan', 'White'] as const;
export const TEAM_NAMES = ['Red', 'Blue'] as const;
/** Index into PLAYER_COLORS of each team's colour. */
export const TEAM_COLOR = [1, 0] as const;

export const BOT_NAMES = ['Viper', 'Brick', 'Nova', 'Hex', 'Rook', 'Juno', 'Tank', 'Flint', 'Echo', 'Ash', 'Kilo', 'Mags'] as const;
