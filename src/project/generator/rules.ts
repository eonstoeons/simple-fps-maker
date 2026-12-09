/**
 * The map generator's rules and weights, as readable tables: sizes, complexity steps, the pacing curve, encounter
 * templates, the supplies budget, the contrast rules and the scorer's weights. Tune them here; no code changes needed.
 */
import type { Difficulty } from '../types';

export type GenMode = 'campaign' | 'coop' | 'horde' | 'deathmatch' | 'team';
export const GEN_MODES: readonly GenMode[] = ['campaign', 'coop', 'horde', 'deathmatch', 'team'];
export type SizeId = 'small' | 'medium' | 'large' | 'huge';
export const SIZE_IDS: readonly SizeId[] = ['small', 'medium', 'large', 'huge'];

export const MODE_INFO: Record<GenMode, { name: string; hint: string }> = {
  campaign: { name: 'Campaign', hint: 'One player, start to exit, with keys and a climax.' },
  coop: { name: 'Co-op', hint: 'The campaign for a team: wider ways, more enemies and supplies.' },
  horde: { name: 'Horde', hint: 'Survive waves in a loop-heavy arena with entries round the edge.' },
  deathmatch: { name: 'Deathmatch', hint: 'Everyone for themselves: loops everywhere and weapons by power.' },
  team: { name: 'Team', hint: 'Red base against blue base, mirrored, with a fought-over middle.' },
};

export const RULES = {
  /** Map side in cells, plot size, the share of plots used at each complexity, play time, and caps that keep it smooth. */
  sizes: {
    small: { name: 'Small', minutes: '3–5 minutes', map: 46, plot: 14, fill: [0.55, 0.65, 0.8, 0.9, 1], enemies: 16, props: 90 },
    medium: { name: 'Medium', minutes: '8–12 minutes', map: 64, plot: 14, fill: [0.5, 0.6, 0.72, 0.85, 1], enemies: 36, props: 180 },
    large: { name: 'Large', minutes: '15–25 minutes', map: 90, plot: 15, fill: [0.45, 0.55, 0.7, 0.82, 0.95], enemies: 64, props: 300 },
    huge: { name: 'Huge', minutes: '25+ minutes', map: 120, plot: 15, fill: [0.4, 0.5, 0.62, 0.75, 0.9], enemies: 100, props: 420 },
  },
  /** Complexity 1–5: keys, the share of extra links made (loops), height levels used, shapes, secrets. */
  complexity: [
    {
      name: 'Simple',
      hint: 'One floor level with a few steps, few rooms, very clear paths.',
      keys: 0,
      loops: 0.15,
      heights: [0, 2],
      shapes: 0.1,
      secrets: 0,
      balconies: 0,
      lifts: false,
    },
    {
      name: 'Standard',
      hint: 'Some height changes, a few loops, one key and door; now and then a room with a floor above (Medium maps and bigger).',
      keys: 1,
      loops: 0.25,
      heights: [0, 2, 4],
      shapes: 0.3,
      secrets: 1,
      balconies: 0,
      lifts: false,
    },
    {
      name: 'Layered',
      hint: 'Two floor levels, stairs, balconies over rooms, buildings of two or three floors, up to two keys (Layout: one on a Straightforward Small or Medium map).',
      keys: 2,
      loops: 0.35,
      heights: [0, 4, 8],
      shapes: 0.5,
      secrets: 2,
      balconies: 1,
      lifts: false,
    },
    {
      name: 'Complex',
      hint: 'Buildings of three or four floors, big outdoor areas, secrets, up to three keys (Straightforward: one, two on Large maps).',
      keys: 3,
      loops: 0.45,
      heights: [-4, 0, 4, 8],
      shapes: 0.6,
      secrets: 3,
      balconies: 2,
      lifts: false,
    },
    {
      name: 'Epic',
      hint: 'Large mixed areas, three or more levels, buildings of four or five floors, many secrets, optional areas; three keys with Complex layouts.',
      keys: 3,
      loops: 0.5,
      heights: [-8, 0, 8, 16],
      shapes: 0.7,
      secrets: 4,
      balconies: 3,
      lifts: true,
    },
  ],
  /** The pacing curve along the main path (0 = start, 1 = exit): how hard the fights are. Quiet, small fight, explore, medium, breather, set piece, climax. */
  pacing: [
    [0, 0],
    [0.12, 0.05],
    [0.25, 0.35],
    [0.4, 0.3],
    [0.55, 0.6],
    [0.65, 0.35],
    [0.8, 0.8],
    [1, 1],
  ] as [number, number][],
  /** Enemies per 100 open cells at full intensity, by difficulty. Easy has far fewer (the owner found Easy too hard). */
  density: { easy: 1.8, medium: 3, hard: 3.8, insane: 4.6 } as Record<Difficulty, number>,
  /** Monsters on deathmatch and team maps: as they always were (the owner asked to keep deathmatch the same). */
  versusDensity: { easy: 2.2, medium: 3, hard: 3.8, insane: 4.6 } as Record<Difficulty, number>,
  /**
   * Supplies by difficulty, on campaign, co-op and horde maps (deathmatch and team maps keep theirs). `amount`: the
   * ammunition, health and weapon pickups a map gets, as a share of Medium's on the same map. `gap`: the least gap, in
   * cells, between two supply pickups. Easy: much more, close together, and a weapon near the start (`starter`).
   * Hard and Insane: fewer, further apart. The owner asked for supplies that follow the difficulty.
   */
  supplies: {
    easy: { amount: 2.2, gap: 4, starter: true },
    medium: { amount: 1, gap: 6, starter: false },
    hard: { amount: 0.7, gap: 9, starter: false },
    insane: { amount: 0.5, gap: 12, starter: false },
  } as Record<Difficulty, { amount: number; gap: number; starter: boolean }>,
  /**
   * Horde arenas: the same, with smaller gaps (an arena holds many supplies). Easy is in the middle: more than Medium
   * but less than the campaign's Easy.
   */
  hordeSupplies: {
    easy: { amount: 1.5, gap: 3, starter: false },
    medium: { amount: 1, gap: 4, starter: false },
    hard: { amount: 0.7, gap: 7, starter: false },
    insane: { amount: 0.5, gap: 10, starter: false },
  } as Record<Difficulty, { amount: number; gap: number; starter: boolean }>,
  /** Medium's ammunition: ammo damage the player can deal, as a share of the enemies' total health (slightly short of generous). */
  ammoShare: 1.5,
  /** Medium's health: health pickups (25 each) per 100 points of damage the enemies could deal in their first seconds. */
  healthPer: 0.7,
  /** Never less ammunition than this share of the enemies' health, whatever the difficulty: every map can be finished. */
  ammoFloor: 0.65,
  /** Easy: the strongest hit an enemy may have (Medium's damage), and the first fights (up to this far along) have no heavy enemies. */
  easyFoes: { damage: 34, gentleUntil: 0.5, gentleDamage: 20 },
  /** The accepted range of the supplies check (ammo damage ÷ enemy health) on Medium; other difficulties scale it by their share. */
  ammoRange: [0.9, 3.5] as [number, number],
  /** Co-op: more of everything. */
  coop: { enemies: 1.35, supplies: 1.5, starts: 3 },
  /** Versus maps. */
  deathmatchStarts: 8,
  teamStarts: 4,
  hordeEntries: { small: 2, medium: 3, large: 4, huge: 6 } as Record<string, number>,
  /** Encounter templates: when they are used and how big they are. Weights per role of the area. */
  encounters: {
    patrol: { weight: 3, squad: ['common', 'common', 'common'], note: 'A few weak enemies in open view.' },
    pack: { weight: 2, squad: ['common', 'common', 'common', 'common', 'tough'], note: 'A melee pack with one heavy.' },
    backline: { weight: 2, squad: ['ranged', 'ranged', 'common', 'common'], note: 'Ranged enemies behind melee ones.' },
    perch: { weight: 2, squad: ['ranged', 'ranged'], note: 'Ranged enemies on a ledge.' },
    ambush: { weight: 1, squad: ['common', 'common', 'tough'], note: 'Hidden enemies appear when the key is taken.' },
    heavy: { weight: 1, squad: ['tough', 'common', 'common'], note: 'One heavy and its escort.' },
    scare: { weight: 1, squad: ['tough'], note: 'An empty, tense room; one enemy waits in the dark.' },
  },
  /** Light levels (0–100) by the job of an area, before the theme's base. Contrast: bright and dark take turns. */
  light: { start: 12, hub: 15, exit: 18, boss: 5, key: 8, side: -12, path: 0, base: 10, mid: 15, corridor: -14, pool: 22, mainBoost: 6, secret: -18 },
  /** Ceiling heights (height steps) by kind of space. */
  /** Corridors lower than the rooms they join; rooms vary round their kind's height by one of `roomVary`. */
  ceilings: { small: 8, room: 10, big: 16, hall: 20, corridor: 8, yard: 40, cave: [10, 18] as [number, number] },
  roomVary: [-1, 0, 1, 2, 4],
  /**
   * Wall textures that show a thing (a chalkboard, shelves, a window, a console) rather than a material: never more
   * than `featureRun` of them side by side along a wall, then the plain wall.
   */
  features:
    /^wall_(chalkboard|bookshelf|command|computer|control|cryo|fusebox|holo|lockers|machinery|morgue|racking|reactor|shop_shelves|tapestry|win_|egypt_paint|fresco)/,
  featureRun: 2,
  /** Detail: how many props of a staged scene, how many big pieces per zone. */
  detail: { scene: 4, landmarksPerZone: 1, lampsPerRoom: 2 },
  /** The quality scorer: what each part counts. */
  score: { loops: 1, height: 1, light: 1, space: 1, cohesion: 1, landmarks: 1, pacing: 1, fairness: 1.2, supplies: 1, exploration: 1, navigation: 1, flow: 1 },
  /** Below this the generator tries the next variation (up to `tries`). */
  bar: 6,
  tries: 6,
  /** Campaign and co-op: a variation at least this alike (0 … 1, signature.ts) to a map made just before is passed over. */
  alike: 0.8,
} as const;

export interface Supplies {
  amount: number;
  gap: number;
  starter: boolean;
}

/** A difficulty's supplies in a mode. Deathmatch and team: null (their supplies do not follow the difficulty). */
export function suppliesFor(mode: GenMode, d: Difficulty): Supplies | null {
  if (mode === 'deathmatch' || mode === 'team') return null;
  const table = mode === 'horde' ? RULES.hordeSupplies : RULES.supplies;
  return table[d] ?? table.medium;
}

/** How many more (or fewer) enemies than Medium a difficulty has: supplies per enemy make up for it. */
const perFoe = (d: Difficulty) => RULES.density.medium / (RULES.density[d] ?? RULES.density.medium);

/** Ammunition as a share of the enemies' health, so the whole map gets `amount` times Medium's (and never less than the floor). */
export function ammoShareFor(mode: GenMode, d: Difficulty): number {
  const s = suppliesFor(mode, d);
  return s ? Math.max(RULES.ammoFloor, RULES.ammoShare * s.amount * perFoe(d)) : RULES.ammoShare;
}

/** Health pickups per enemy (see `healthPer`), so the whole map gets `amount` times Medium's. */
export function healthRateFor(mode: GenMode, d: Difficulty): number {
  const s = suppliesFor(mode, d);
  return s ? RULES.healthPer * s.amount * perFoe(d) : RULES.healthPer;
}

// ---------------------------------------------------------------- DENS: enemy density (owner spec 2.C)

export type EnemyDensity = 'sparse' | 'normal' | 'increased' | 'heavy';
export const ENEMY_DENSITIES: readonly EnemyDensity[] = ['sparse', 'normal', 'increased', 'heavy'];

/**
 * How many enemies a generated map gets, apart from the difficulty (owner spec 2.C). `count`: times the enemies the
 * difficulty, the place and the brief give; `cap`: times the size's enemy cap (the frame-rate budget for things grows
 * with it). Counts and group sizes only: never an enemy's health, damage, speed, sight or the difficulty. Normal is
 * the maps as they always were. The supplies follow the enemies (ammunition and health per enemy stay the same).
 */
export const ENEMY_DENSITY: Record<EnemyDensity, { name: string; hint: string; count: number; cap: number }> = {
  sparse: { name: 'Sparse', hint: 'Fewer enemies: smaller fights and more quiet rooms to explore.', count: 0.6, cap: 1 },
  normal: { name: 'Normal', hint: 'The balanced amount for the difficulty.', count: 1, cap: 1 },
  increased: { name: 'Increased', hint: 'Noticeably more fights and bigger groups, with breathers kept between them.', count: 1.4, cap: 1.25 },
  heavy: { name: 'Heavy', hint: 'Densely packed: big fights, reinforcements and guarded side rooms. A real challenge.', count: 1.85, cap: 1.5 },
};

export function isEnemyDensity(v: unknown): v is EnemyDensity {
  return typeof v === 'string' && (ENEMY_DENSITIES as readonly string[]).includes(v);
}

/** The density as an option keeps it: absent for Normal (and for anything that is not a density), so Normal maps' options stay as they were. */
export function cleanEnemyDensity(v: unknown): Exclude<EnemyDensity, 'normal'> | undefined {
  return isEnemyDensity(v) && v !== 'normal' ? v : undefined;
}

/** A density's numbers (Normal when absent or unknown). */
export function densityOf(d: EnemyDensity | null | undefined): (typeof ENEMY_DENSITY)[EnemyDensity] {
  return ENEMY_DENSITY[isEnemyDensity(d) ? d : 'normal'];
}

/** The most enemies a generated map of this size and mode gets (co-op more; the density's cap). */
export function enemyCapFor(size: SizeId, mode: GenMode, d?: EnemyDensity | null): number {
  return Math.round(RULES.sizes[size].enemies * (mode === 'coop' ? RULES.coop.enemies : 1) * densityOf(d).cap);
}

/** The frame-rate budget for things on a generated map: the size's props and two per enemy the cap allows. */
export function thingBudget(size: SizeId, mode: GenMode, d?: EnemyDensity | null): number {
  return RULES.sizes[size].props + enemyCapFor(size, mode, d) * 2;
}
