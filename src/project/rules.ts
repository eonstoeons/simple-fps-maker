/**
 * The creator's game rules: difficulty levels, weapon and enemy numbers, and
 * the player's starting ammunition. These are the defaults every new project
 * starts with, plus the code that repairs settings loaded from a file and
 * works out what applies on one difficulty. The game (src/runtime) reads the
 * result; the Game settings dialog edits the stored values.
 */
import { isLookId, isSoundId } from './media';
import { BARREL_LIMITS, DEFAULT_BARRELS, DEFAULT_HAZARDS, DEFAULT_POWERS, HAZARD_LIMIT, POWERS } from './powers';
import { DEFAULT_MULTIPLAYER, normalizeMultiplayer } from './multiplayer';
import type {
  AmmoType,
  Difficulty,
  DifficultyRules,
  DifficultySettings,
  EnemyId,
  EnemySettings,
  GameRules,
  GameSettings,
  HazardKind,
  PlayerSettings,
  PowerSettings,
  Thing,
  WeaponId,
  WeaponSettings,
} from './types';

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard', 'insane'];
export const WEAPON_IDS: readonly WeaponId[] = ['knife', 'pistol', 'shotgun', 'rifle', 'minigun', 'rocket'];
export const ENEMY_IDS: readonly EnemyId[] = ['soldier', 'zombie', 'demon', 'skitter', 'boss'];
export const AMMO_TYPES: readonly AmmoType[] = ['bullets', 'shells', 'rockets'];

export const AMMO_NAMES: Record<AmmoType, string> = { bullets: 'Bullets', shells: 'Shells', rockets: 'Rockets' };
/** The most spare ammunition the player can carry. */
export const AMMO_MAX: Record<AmmoType, number> = { bullets: 300, shells: 60, rockets: 30 };
/** What one ammo pickup gives on Medium. */
export const AMMO_PICKUP: Record<AmmoType, number> = { bullets: 30, shells: 8, rockets: 3 };
/** Which ammunition each weapon uses (the knife needs none). */
export const WEAPON_AMMO: Record<WeaponId, AmmoType | null> = {
  knife: null,
  pistol: 'bullets',
  shotgun: 'shells',
  rifle: 'bullets',
  minigun: 'bullets',
  rocket: 'rockets',
};
/** Spare ammunition that comes with a weapon pickup, on Medium. */
export const WEAPON_PICKUP_AMMO: Record<WeaponId, number> = { knife: 0, pistol: 12, shotgun: 8, rifle: 30, minigun: 60, rocket: 3 };
/** A health pack gives this much on Medium. */
export const HEALTH_PACK = 25;

export const DEFAULT_DIFFICULTY_LEVELS: Record<Difficulty, DifficultyRules> = {
  easy: {
    name: 'Easy',
    description: 'For exploring. Enemies are weaker and slower, and supplies are generous.',
    enemyHealth: 80,
    enemyDamage: 60,
    enemySpeed: 90,
    enemyAggression: 70,
    enemySight: 80,
    enemyCount: 75,
    playerDamage: 100,
    startHealth: 100,
    startAmmo: 150,
    healthPickups: 150,
    ammoPickups: 150,
    pickupCount: 100,
  },
  medium: {
    name: 'Medium',
    description: 'The game as it was designed.',
    enemyHealth: 100,
    enemyDamage: 100,
    enemySpeed: 100,
    enemyAggression: 100,
    enemySight: 100,
    enemyCount: 100,
    playerDamage: 100,
    startHealth: 100,
    startAmmo: 100,
    healthPickups: 100,
    ammoPickups: 100,
    pickupCount: 100,
  },
  hard: {
    name: 'Hard',
    description: 'Tougher, faster, more aggressive enemies and fewer supplies.',
    enemyHealth: 120,
    enemyDamage: 135,
    enemySpeed: 110,
    enemyAggression: 130,
    enemySight: 120,
    enemyCount: 100,
    playerDamage: 100,
    startHealth: 100,
    startAmmo: 100,
    healthPickups: 85,
    ammoPickups: 85,
    pickupCount: 90,
  },
  insane: {
    name: 'Insane',
    description: 'Deadly enemies that never let up, and scarce supplies. Every shot counts.',
    enemyHealth: 150,
    enemyDamage: 200,
    enemySpeed: 125,
    enemyAggression: 170,
    enemySight: 150,
    enemyCount: 100,
    playerDamage: 100,
    startHealth: 100,
    startAmmo: 70,
    healthPickups: 60,
    ammoPickups: 60,
    pickupCount: 75,
  },
};

export const DEFAULT_WEAPONS: Record<WeaponId, WeaponSettings> = {
  knife: { damage: 25, shotsPerSecond: 2.4, magazine: 0, reload: 0, range: 1.25, start: true },
  pistol: { damage: 14, shotsPerSecond: 3.3, magazine: 12, reload: 1.1, range: 40, start: true },
  shotgun: { damage: 9, shotsPerSecond: 1.05, magazine: 8, reload: 1.8, range: 24, start: false },
  rifle: { damage: 11, shotsPerSecond: 10, magazine: 30, reload: 1.6, range: 40, start: false },
  minigun: { damage: 9, shotsPerSecond: 18, magazine: 120, reload: 2.6, range: 36, start: false },
  rocket: { damage: 90, shotsPerSecond: 1, magazine: 1, reload: 1.2, range: 60, start: false },
};

export const DEFAULT_ENEMIES: Record<EnemyId, EnemySettings> = {
  soldier: { health: 30, damage: 7, speed: 2.0, aggression: 60, sight: 16 },
  zombie: { health: 60, damage: 15, speed: 1.3, aggression: 70, sight: 12 },
  demon: { health: 100, damage: 18, speed: 1.8, aggression: 50, sight: 20 },
  skitter: { health: 25, damage: 7, speed: 4.2, aggression: 85, sight: 14 },
  boss: { health: 1500, damage: 20, speed: 1.5, aggression: 60, sight: 40 },
};

export const DEFAULT_PLAYER: PlayerSettings = { startAmmo: { bullets: 50, shells: 0, rockets: 0 }, walkSpeed: 4.4, runSpeed: 7.2, viewBob: 35 };

/** Limits for every number a creator can type, so a game can never break. */
export const LIMITS = {
  percent: [0, 500],
  enemyCount: [0, 100],
  pickupCount: [0, 100],
  startHealth: [1, 200],
  weapon: {
    damage: [0, 1000],
    shotsPerSecond: [0.2, 30],
    magazine: [1, 500],
    reload: [0, 10],
    range: [0.5, 200],
  },
  enemy: {
    health: [1, 10000],
    damage: [0, 500],
    speed: [0, 12],
    aggression: [0, 100],
    sight: [1, 100],
  },
  startAmmo: [0, 999],
  speed: [1, 16],
  viewBob: [0, 100],
} as const;

export function clampNum(v: unknown, [lo, hi]: readonly [number, number], fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(lo, Math.min(hi, n));
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function defaultRules(): GameRules {
  return structuredClone({
    difficulty: { default: 'medium' as Difficulty, playerChooses: true, levels: DEFAULT_DIFFICULTY_LEVELS },
    weapons: DEFAULT_WEAPONS,
    enemies: DEFAULT_ENEMIES,
    player: DEFAULT_PLAYER,
    sounds: {},
    looks: {},
    powerups: DEFAULT_POWERS,
    hazards: DEFAULT_HAZARDS,
    barrels: DEFAULT_BARRELS,
    multiplayer: DEFAULT_MULTIPLAYER,
  });
}

/** Repair game rules read from a file: anything missing or out of range gets its default. */
export function normalizeRules(raw: Record<string, unknown>): GameRules {
  const d = defaultRules();
  const dr = isObj(raw.difficulty) ? raw.difficulty : {};
  const difficulty: DifficultySettings = {
    default: DIFFICULTIES.includes(dr.default as Difficulty) ? (dr.default as Difficulty) : 'medium',
    playerChooses: dr.playerChooses !== false,
    levels: d.difficulty.levels,
  };
  const levelsRaw = isObj(dr.levels) ? dr.levels : {};
  for (const k of DIFFICULTIES) {
    const r = isObj(levelsRaw[k]) ? levelsRaw[k] : {};
    const base = d.difficulty.levels[k];
    const out = { ...base };
    if (typeof r.name === 'string' && r.name.trim()) out.name = r.name.trim().slice(0, 40);
    if (typeof r.description === 'string') out.description = r.description.slice(0, 300);
    for (const key of Object.keys(base) as (keyof DifficultyRules)[]) {
      if (key === 'name' || key === 'description') continue;
      const lim = key === 'enemyCount' || key === 'pickupCount' ? LIMITS.enemyCount : key === 'startHealth' ? LIMITS.startHealth : LIMITS.percent;
      (out as Record<string, number | string>)[key] = Math.round(clampNum(r[key], lim, base[key] as number));
    }
    difficulty.levels[k] = out;
  }
  const weapons = d.weapons;
  const wr = isObj(raw.weapons) ? raw.weapons : {};
  for (const w of WEAPON_IDS) {
    const r = isObj(wr[w]) ? wr[w] : {};
    const base = weapons[w];
    weapons[w] = {
      damage: clampNum(r.damage, LIMITS.weapon.damage, base.damage),
      shotsPerSecond: clampNum(r.shotsPerSecond, LIMITS.weapon.shotsPerSecond, base.shotsPerSecond),
      magazine: w === 'knife' ? 0 : Math.round(clampNum(r.magazine, LIMITS.weapon.magazine, base.magazine)),
      reload: w === 'knife' ? 0 : clampNum(r.reload, LIMITS.weapon.reload, base.reload),
      range: clampNum(r.range, LIMITS.weapon.range, base.range),
      start: typeof r.start === 'boolean' ? r.start : base.start,
    };
  }
  const enemies = d.enemies;
  const er = isObj(raw.enemies) ? raw.enemies : {};
  for (const e of ENEMY_IDS) {
    const r = isObj(er[e]) ? er[e] : {};
    const base = enemies[e];
    enemies[e] = {
      health: Math.round(clampNum(r.health, LIMITS.enemy.health, base.health)),
      damage: clampNum(r.damage, LIMITS.enemy.damage, base.damage),
      speed: clampNum(r.speed, LIMITS.enemy.speed, base.speed),
      aggression: Math.round(clampNum(r.aggression, LIMITS.enemy.aggression, base.aggression)),
      sight: clampNum(r.sight, LIMITS.enemy.sight, base.sight),
    };
  }
  const pr = isObj(raw.player) ? raw.player : {};
  const ar = isObj(pr.startAmmo) ? pr.startAmmo : {};
  const player: PlayerSettings = {
    startAmmo: { ...d.player.startAmmo },
    walkSpeed: Math.round(clampNum(pr.walkSpeed, LIMITS.speed, d.player.walkSpeed) * 10) / 10,
    runSpeed: Math.round(clampNum(pr.runSpeed, LIMITS.speed, d.player.runSpeed) * 10) / 10,
    viewBob: Math.round(clampNum(pr.viewBob, LIMITS.viewBob, d.player.viewBob)),
  };
  for (const a of AMMO_TYPES) player.startAmmo[a] = Math.round(clampNum(ar[a], LIMITS.startAmmo, d.player.startAmmo[a]));
  // Own sounds and looks: only known names, pointing at an asset id (checked against the assets by the caller).
  const sounds: GameRules['sounds'] = {};
  if (isObj(raw.sounds)) for (const [k, v] of Object.entries(raw.sounds)) if (isSoundId(k) && typeof v === 'string' && v) sounds[k] = v;
  const looks: GameRules['looks'] = {};
  if (isObj(raw.looks)) for (const [k, v] of Object.entries(raw.looks)) if (isLookId(k) && typeof v === 'string' && v) looks[k] = v;
  // Power-ups: each field within the range the Game settings window allows.
  const powerups = d.powerups;
  const pwr = isObj(raw.powerups) ? raw.powerups : {};
  for (const info of POWERS) {
    const r: Record<string, unknown> = isObj(pwr[info.id]) ? (pwr[info.id] as Record<string, unknown>) : {};
    const out: PowerSettings = { ...powerups[info.id] };
    for (const f of info.fields) out[f.key] = clampNum(r[f.key], [f.min, f.max], out[f.key]);
    powerups[info.id] = out;
  }
  const hazards = d.hazards;
  const hr = isObj(raw.hazards) ? raw.hazards : {};
  for (const k of Object.keys(hazards) as HazardKind[]) hazards[k] = clampNum(hr[k], HAZARD_LIMIT, hazards[k]);
  const br = isObj(raw.barrels) ? raw.barrels : {};
  const barrels = d.barrels;
  for (const k of Object.keys(barrels) as (keyof typeof barrels)[]) barrels[k] = clampNum(br[k], BARREL_LIMITS[k], barrels[k]);
  return { difficulty, weapons, enemies, player, sounds, looks, powerups, hazards, barrels, multiplayer: normalizeMultiplayer(raw.multiplayer) };
}

/** Does a placed thing appear on this difficulty (its own tick boxes)? */
export function appearsOn(thing: Thing, d: Difficulty): boolean {
  return thing.props[d] !== false;
}

/**
 * The "enemy count" and "pickup count" percentages thin out what is placed
 * on a map. Which ones are left out is fixed by each thing's id, so the same
 * map always plays the same way on the same difficulty.
 */
export function keptByCount(thing: Thing, percent: number): boolean {
  if (percent >= 100) return true;
  if (percent <= 0) return false;
  let h = 2166136261;
  for (let i = 0; i < thing.id.length; i++) {
    h ^= thing.id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 10 < percent;
}

/** An enemy's numbers for one placed enemy on one difficulty. */
export function enemyStats(settings: GameSettings, id: EnemyId, thing: Thing | null, d: Difficulty): EnemySettings {
  const base = settings.enemies[id];
  const rules = settings.difficulty.levels[d];
  const own = (k: keyof EnemySettings) => {
    const v = thing?.props[k];
    return typeof v === 'number' && Number.isFinite(v) ? clampNum(v, LIMITS.enemy[k], base[k]) : base[k];
  };
  return {
    health: Math.max(1, Math.round((own('health') * rules.enemyHealth) / 100)),
    damage: (own('damage') * rules.enemyDamage) / 100,
    speed: (own('speed') * rules.enemySpeed) / 100,
    aggression: Math.min(100, (own('aggression') * rules.enemyAggression) / 100),
    sight: (own('sight') * rules.enemySight) / 100,
  };
}
