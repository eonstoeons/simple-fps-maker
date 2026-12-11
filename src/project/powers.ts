/**
 * Power-ups, floors that hurt, and exploding barrels: what each one does and
 * the numbers a creator can change in Game settings. The game (src/runtime)
 * reads the settings; the Game settings window shows the fields listed here.
 */
import type { BarrelSettings, Cell, HazardKind, PowerId, PowerSettings, ThingType } from './types';

export interface PowerField {
  key: 'seconds' | 'amount' | 'max';
  label: string;
  /** Shown after the number. */
  unit: string;
  min: number;
  max: number;
  step: number;
  hint: string;
}

export interface PowerInfo {
  id: PowerId;
  thing: ThingType;
  name: string;
  /** One line for the library card. */
  hint: string;
  /** Sprite id (built-in). */
  sprite: string;
  /** The settings it has, in the order shown. */
  fields: PowerField[];
  /** Screen tint while it lasts (timed power-ups only). */
  tint?: string;
  /** Short name on the HUD timer. */
  short?: string;
}

const SECONDS: PowerField = {
  key: 'seconds',
  label: 'Lasts',
  unit: 's',
  min: 1,
  max: 600,
  step: 1,
  hint: 'How many seconds it lasts.',
};
const secondsOrMap: PowerField = { ...SECONDS, min: 0, hint: 'How many seconds it lasts. 0 = until the end of the map.' };

export const POWERS: readonly PowerInfo[] = [
  {
    id: 'invuln',
    thing: 'power_invuln',
    name: 'Invulnerability',
    short: 'Invulnerable',
    sprite: 'power_invuln',
    hint: 'Nothing can hurt the player for a while.',
    fields: [SECONDS],
    tint: 'rgba(210, 255, 210, 0.22)',
  },
  {
    id: 'berserk',
    thing: 'power_berserk',
    name: 'Berserk',
    short: 'Berserk',
    sprite: 'power_berserk',
    hint: 'Heals the player and makes the knife hit far harder.',
    fields: [
      secondsOrMap,
      { key: 'amount', label: 'Knife damage', unit: '×', min: 1, max: 20, step: 0.5, hint: 'How many times harder the knife hits.' },
      { key: 'max', label: 'Heals to', unit: 'health', min: 0, max: 200, step: 5, hint: 'Health goes up to this (if it is lower).' },
    ],
    tint: 'rgba(255, 40, 30, 0.14)',
  },
  {
    id: 'damage',
    thing: 'power_damage',
    name: 'Damage boost',
    short: 'Damage',
    sprite: 'power_damage',
    hint: 'Every weapon does more damage for a while.',
    fields: [SECONDS, { key: 'amount', label: 'Damage', unit: '×', min: 1, max: 10, step: 0.5, hint: 'How many times more damage every weapon does.' }],
    tint: 'rgba(150, 60, 255, 0.16)',
  },
  {
    id: 'speed',
    thing: 'power_speed',
    name: 'Speed boots',
    short: 'Speed',
    sprite: 'power_speed',
    hint: 'The player moves faster for a while.',
    fields: [SECONDS, { key: 'amount', label: 'Speed', unit: '×', min: 1, max: 3, step: 0.1, hint: 'How many times faster the player moves.' }],
    tint: 'rgba(80, 200, 255, 0.10)',
  },
  {
    id: 'suit',
    thing: 'power_suit',
    name: 'Hazard suit',
    short: 'Suit',
    sprite: 'power_suit',
    hint: 'Floors that hurt (slime, acid, lava) do no harm for a while.',
    fields: [SECONDS],
    tint: 'rgba(60, 255, 90, 0.14)',
  },
  {
    id: 'invis',
    thing: 'power_invis',
    name: 'Shadow cloak',
    short: 'Cloak',
    sprite: 'power_invis',
    hint: 'The player is hard to see: enemies miss far more often.',
    fields: [SECONDS, { key: 'amount', label: 'Misses', unit: '%', min: 0, max: 100, step: 5, hint: 'Share of enemy attacks that miss.' }],
    tint: 'rgba(20, 20, 40, 0.22)',
  },
  {
    id: 'goggles',
    thing: 'power_goggles',
    name: 'Light goggles',
    short: 'Goggles',
    sprite: 'power_goggles',
    hint: 'Everything is bright, even in the dark.',
    fields: [SECONDS],
    tint: 'rgba(120, 255, 120, 0.08)',
  },
  {
    id: 'map',
    thing: 'power_map',
    name: 'Computer map',
    sprite: 'power_map',
    hint: 'Shows the whole map on the automap (Tab).',
    fields: [],
  },
  {
    id: 'mega',
    thing: 'power_mega',
    name: 'Mega health',
    sprite: 'power_mega',
    hint: 'A lot of health, even above 100.',
    fields: [
      { key: 'amount', label: 'Gives', unit: 'health', min: 1, max: 200, step: 5, hint: 'Health it adds.' },
      { key: 'max', label: 'Up to', unit: 'health', min: 1, max: 200, step: 5, hint: 'The most health it can take the player to.' },
    ],
  },
  {
    id: 'backpack',
    thing: 'power_backpack',
    name: 'Backpack',
    sprite: 'power_backpack',
    hint: 'Carry more ammunition, and some of each kind to start.',
    fields: [{ key: 'amount', label: 'Carries', unit: '×', min: 1, max: 4, step: 0.5, hint: 'How many times more ammunition the player can carry.' }],
  },
  {
    id: 'health_bonus',
    thing: 'power_health_bonus',
    name: 'Health bonus',
    sprite: 'power_health_bonus',
    hint: 'A little health, even above 100. Good for trails and secrets.',
    fields: [
      { key: 'amount', label: 'Gives', unit: 'health', min: 1, max: 100, step: 1, hint: 'Health it adds.' },
      { key: 'max', label: 'Up to', unit: 'health', min: 1, max: 200, step: 5, hint: 'The most health it can take the player to.' },
    ],
  },
  {
    id: 'armor_bonus',
    thing: 'power_armor_bonus',
    name: 'Armor bonus',
    sprite: 'power_armor_bonus',
    hint: 'A little armor, even above 100.',
    fields: [
      { key: 'amount', label: 'Gives', unit: 'armor', min: 1, max: 100, step: 1, hint: 'Armor it adds.' },
      { key: 'max', label: 'Up to', unit: 'armor', min: 1, max: 200, step: 5, hint: 'The most armor it can take the player to.' },
    ],
  },
];

export const POWER_IDS: readonly PowerId[] = POWERS.map((p) => p.id);
const byId = new Map(POWERS.map((p) => [p.id, p]));
const byThing = new Map(POWERS.map((p) => [p.thing, p]));

export function powerInfo(id: PowerId): PowerInfo {
  return byId.get(id)!;
}

/** The power-up a placed thing is, or null. */
export function powerOfThing(type: ThingType): PowerInfo | null {
  return byThing.get(type) ?? null;
}

/** Timed power-ups (they have a "Lasts" setting). */
export const isTimed = (id: PowerId): boolean => powerInfo(id).fields.some((f) => f.key === 'seconds');

/**
 * PWR (owner spec, 2026-12-11): every timed power-up lasts 30 seconds in a new project (and in a saved one that has no
 * number for it). A project saved with other numbers keeps them (a "Custom" duration in the Power-ups section).
 */
export const DEFAULT_POWERS: Record<PowerId, PowerSettings> = {
  invuln: { seconds: 30, amount: 1, max: 0 },
  berserk: { seconds: 30, amount: 4, max: 100 },
  damage: { seconds: 30, amount: 2, max: 0 },
  speed: { seconds: 30, amount: 1.5, max: 0 },
  suit: { seconds: 30, amount: 1, max: 0 },
  invis: { seconds: 30, amount: 70, max: 0 },
  goggles: { seconds: 30, amount: 1, max: 0 },
  map: { seconds: 0, amount: 1, max: 0 },
  mega: { seconds: 0, amount: 100, max: 200 },
  backpack: { seconds: 0, amount: 2, max: 0 },
  health_bonus: { seconds: 0, amount: 2, max: 200 },
  armor_bonus: { seconds: 0, amount: 2, max: 200 },
};

/**
 * PWR: how long a timed power-up lasts, the five choices of the Power-ups section (and of the map and campaign
 * generators): 15, 30 or 60 seconds, until the end of the round, or the entire game.
 *
 * - The round: the map (campaign, co-op, a single map), the wave in Horde, the match in deathmatch and team.
 * - The entire game: it comes along to every later map of a campaign or an endless run (PlayerCarry.powers).
 *
 * Kept in PowerSettings as `seconds` (15, 30, 60, or any other number of seconds: "Custom") with `lasts` 'round' or
 * 'game' when it is one of those; and on a placed power-up as its own `props.lasts` (generated maps), which wins.
 */
export const POWER_DURATIONS = ['15', '30', '60', 'round', 'game'] as const;
export type PowerDuration = (typeof POWER_DURATIONS)[number];
export const DEFAULT_DURATION: PowerDuration = '30';
export const DURATION_INFO: Record<PowerDuration, { name: string; hint: string }> = {
  '15': { name: '15 s', hint: 'Lasts 15 seconds.' },
  '30': { name: '30 s', hint: 'Lasts 30 seconds.' },
  '60': { name: '60 s', hint: 'Lasts 60 seconds.' },
  round: {
    name: 'Until the end of the round',
    hint: 'Lasts until the round ends: the end of the map (in Horde, the wave; in deathmatch and team, the match).',
  },
  game: { name: 'Entire game / campaign', hint: 'Lasts for the rest of the game: it comes along to every later map of a campaign.' },
};
export const isDuration = (v: unknown): v is PowerDuration => typeof v === 'string' && (POWER_DURATIONS as readonly string[]).includes(v);

/** How long one pickup of a power lasts: seconds, or until the round or the game ends. */
export type PowerSpan = number | 'round' | 'game';

/**
 * How long a timed power lasts when picked up: the placed power-up's own duration (`props.lasts`) when it has one,
 * else the game settings' (Berserk's older "0 seconds" is until the end of the map: the round).
 */
export function powerSpan(s: PowerSettings, own?: unknown): PowerSpan {
  if (isDuration(own)) return own === 'round' || own === 'game' ? own : Number(own);
  if (s.lasts === 'round' || s.lasts === 'game') return s.lasts;
  return s.seconds > 0 ? s.seconds : 'round';
}

/** The duration the Power-ups section shows for these settings: one of the five, or null for any other seconds (Custom). */
export function durationOf(s: PowerSettings): PowerDuration | null {
  const span = powerSpan(s);
  if (typeof span !== 'number') return span;
  const d = String(span);
  return isDuration(d) ? d : null;
}

/** These settings with one of the five durations (the rest kept). */
export function withDuration(s: PowerSettings, d: PowerDuration): PowerSettings {
  const rest: PowerSettings = { ...s };
  delete rest.lasts;
  return d === 'round' || d === 'game' ? { ...rest, lasts: d } : { ...rest, seconds: Number(d) };
}

/** Plain words for how long it lasts: "for 30 seconds", "until the end of the map", "for the rest of the game". */
export function spanWords(span: PowerSpan, round = 'map'): string {
  if (span === 'round') return `until the end of the ${round}`;
  if (span === 'game') return 'for the rest of the game';
  return `for ${span} second${span === 1 ? '' : 's'}`;
}

export interface HazardInfo {
  id: HazardKind;
  name: string;
  /** The built-in floor texture that goes with it. */
  texture: string;
  hint: string;
}

export const HAZARDS: readonly HazardInfo[] = [
  { id: 'slime', name: 'Slime', texture: 'floor_slime', hint: 'A little damage, for long swamps and sewers.' },
  { id: 'acid', name: 'Acid', texture: 'floor_acid', hint: 'Burns: hurts more than slime.' },
  { id: 'lava', name: 'Lava', texture: 'floor_lava', hint: 'Hurts a lot. Cross it fast.' },
];

export const DEFAULT_HAZARDS: Record<HazardKind, number> = { slime: 5, acid: 10, lava: 20 };

/** Floor textures that hurt by themselves: painting lava makes lava. */
export const HAZARD_TEXTURES: Readonly<Record<string, HazardKind>> = Object.fromEntries(HAZARDS.map((h) => [h.texture, h.id]));

/**
 * What hurts on a floor cell: its own setting, else what its floor texture is (lava, acid,
 * slime), unless it is set to 'none'. Null for walls and harmless floors.
 */
export function floorHazard(c: Cell | null | undefined): HazardKind | null {
  if (!c || c.kind !== 'floor' || c.hazard === 'none') return null;
  return c.hazard ?? HAZARD_TEXTURES[c.floor] ?? null;
}
export const HAZARD_LIMIT: readonly [number, number] = [0, 200];

export const DEFAULT_BARRELS: BarrelSettings = { health: 20, damage: 80, radius: 2.5 };
export const BARREL_LIMITS: Record<keyof BarrelSettings, readonly [number, number]> = {
  health: [1, 1000],
  damage: [0, 1000],
  radius: [0.5, 10],
};

export const LIGHT_FX_NAMES = { flicker: 'Flicker', pulse: 'Pulse', strobe: 'Strobe', fire: 'Fire' } as const;
