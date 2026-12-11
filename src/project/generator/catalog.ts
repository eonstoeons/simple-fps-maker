/**
 * Looks a theme profile up in the built-in catalogs: which room presets, creatures, weapons, props and textures it can
 * use, sorted into the groups the generator places by (common, tough, ranged and boss enemies; weapons by power).
 * Results are cached per theme. Unknown ids in a profile are skipped, so a renamed asset never breaks a map.
 */
import { BUILTIN_DECORATIONS, BUILTIN_TEXTURES, getTexture } from '../../assets/builtin';
import type { CreatureGroup } from '../../assets/creatures';
import { CREATURE_LIST, PROP_LIST, getProp, type Creature } from '../../assets/library';
import { LEFT_OUT_WEAPONS, PACK_WEAPON_LIST, type PackWeapon } from '../../assets/weaponPacks';
import { getRoomPreset, type RoomPreset } from '../presets';
import { CLASSIC_ENEMY_DEFAULTS, WEAPON_AMMO } from '../rules';
import { CLASSIC_HEIGHTS } from '../validate';
import type { AmmoType, ClassicEnemyId, WeaponId } from '../types';
import { autoThemes, THEMES, type PackCounts, type ThemeProfile, type ThemeRooms } from './themes';
import { PLACE_LIST, type PlaceKind } from './places';

export interface Foe {
  /** The thing type: enemy_<id>. */
  type: string;
  id: string;
  health: number;
  /** Damage it deals in a hit. */
  damage: number;
  height: number;
  ranged: boolean;
  flies: boolean;
  tier: 'common' | 'tough' | 'heavy' | 'boss';
  /** THEMEV: its creature group (a theme's lead groups lead a map's roster, leadFirst). */
  group?: CreatureGroup;
}

export interface Arm {
  id: string;
  /** 0 melee … 5 the strongest. */
  tier: number;
  ammo: AmmoType | null;
}

export interface ThemeKit {
  theme: ThemeProfile;
  presets: Required<{ [K in keyof ThemeRooms]: RoomPreset[] }>;
  /** A place kind's own rooms for the way in and the far end (places.ts); absent: the theme's rooms. */
  entry?: RoomPreset[];
  deep?: RoomPreset[];
  /** The place kind the kit was built for (absent: the theme's own mix). */
  place?: PlaceKind;
  foes: Foe[];
  bosses: Foe[];
  arms: Arm[];
  scene: string[];
  landmarks: string[];
  lamps: string[];
  trim: string;
  step: string;
  doors: { plain: string; key: string; exit: string };
}

const CLASSIC_RANGED: Partial<Record<ClassicEnemyId, boolean>> = { soldier: true, gunner: true, demon: true, alien: true, boss: true };

const WEAPON_TIER: Record<string, number> = {
  knife: 0,
  axe: 0,
  pistol: 1,
  magnum: 2,
  shortbow: 1,
  crudebow: 1,
  huntbow: 1,
  recurve: 2,
  longbow: 2,
  compound: 2,
  fantasybow: 3,
  handxbow: 1,
  crossbow: 2,
  medievalxbow: 2,
  crudexbow: 1,
  huntxbow: 2,
  repeater: 3,
  heavyxbow: 3,
  fantasyxbow: 3,
  shotgun: 2,
  smg: 2,
  double: 3,
  rifle: 3,
  sniper: 4,
  grenade: 4,
  minigun: 4,
  plasma: 4,
  rocket: 5,
};

/**
 * A pack weapon's tier: its base's, except the energy weapons built on the plasma gun (WDIST-2). Those all shared the
 * plasma gun's tier 4, so a sci-fi map had no weaker-to-stronger ladder and its energy pistol counted as heavy; they go
 * by their own firepower instead (damage a second), from the energy pistol (1) up to the energy cannon (4).
 */
function packTier(w: PackWeapon): number {
  if (w.base !== 'plasma') return WEAPON_TIER[w.base] ?? 2;
  const dps = w.stats.damage * (w.stats.pellets ?? 1) * w.stats.shotsPerSecond;
  return dps < 65 ? 1 : dps < 100 ? 2 : dps < 160 ? 3 : 4;
}

/** How many textures, props and creatures each pack has (for automatic themes and mix-ins). */
export function packCounts(): PackCounts {
  const out: PackCounts = {};
  const bump = (p: string, k: 'textures' | 'props' | 'creatures') => ((out[p] ??= { textures: 0, props: 0, creatures: 0 })[k] += 1);
  for (const t of BUILTIN_TEXTURES) for (const p of t.packs ?? []) if (t.category === 'wall' || t.category === 'floor') bump(p, 'textures');
  for (const p of PROP_LIST) for (const k of p.packs) bump(k, 'props');
  for (const c of CREATURE_LIST) for (const k of c.packs) bump(k, 'creatures');
  return out;
}

let themeCache: ThemeProfile[] | null = null;
/** Every theme: the hand-made profiles, then one per pack no profile covers. */
export function allThemes(): ThemeProfile[] {
  return (themeCache ??= [...THEMES, ...autoThemes(packCounts())]);
}

export const themeById = (id: string): ThemeProfile | undefined => allThemes().find((t) => t.id === id);

const isProp = (id: string) => !!getProp(id) || BUILTIN_DECORATIONS.some((d) => d.id === id);
const presets = (ids: readonly string[] | undefined) => (ids ?? []).map((id) => getRoomPreset(id)).filter((p): p is RoomPreset => !!p);

function foeOf(c: Creature): Foe {
  const ranged = c.def.attacks.some((a) => a.kind === 'burst' || a.kind === 'fireball' || a.kind === 'volley');
  const tier = c.boss ? 'boss' : c.stats.health < 80 ? 'common' : c.stats.health < 250 ? 'tough' : 'heavy';
  const damage = Math.max(1, ...c.def.attacks.map(() => c.stats.damage));
  return { type: `enemy_${c.id}`, id: c.id, health: c.stats.health, damage, height: c.def.height, ranged, flies: c.moves === 'fly', tier, group: c.group };
}

/**
 * THEMEV (owner, 2026-12-11: "on scifi maps more variation like aliens and just more character variation in general
 * relevant to the themes"): a map's roster, in the order it brings kinds in, led by the theme's own creatures (a
 * sci-fi map's aliens): one of them first, then about two of every three kinds. The order within each side is kept;
 * nothing is added or left out. With no lead groups, or none of them (or nothing else) here, the list as it is.
 */
export function leadFirst(foes: readonly Foe[], lead: readonly CreatureGroup[] | undefined): Foe[] {
  if (!lead?.length) return [...foes];
  const isLead = (f: Foe) => !!f.group && lead.includes(f.group);
  const mine = foes.filter(isLead);
  const rest = foes.filter((f) => !isLead(f));
  if (!mine.length || !rest.length) return [...foes];
  const out: Foe[] = [];
  for (let k = 0; mine.length || rest.length; k++) {
    const want = k % 3 === 1 ? rest : mine;
    out.push((want.length ? want : want === mine ? rest : mine).shift()!);
  }
  return out;
}

/** DESC: the creatures with these ids (library or classic), as the map generator places them; unknown ids are skipped. */
export function foesByIds(ids: readonly string[]): Foe[] {
  const out: Foe[] = [];
  for (const id of ids) {
    if (id in CLASSIC_ENEMY_DEFAULTS) {
      if (id !== 'boss') out.push(classicFoe(id as ClassicEnemyId));
      continue;
    }
    const c = CREATURE_LIST.find((x) => x.id === id);
    if (c && !c.boss && c.temper === 'hostile' && (c.moves === 'walk' || c.moves === 'fly')) out.push(foeOf(c));
  }
  return out;
}

/** DESC: the classic enemies' creature groups (a description that leaves out "zombies" leaves out the classic zombie too). */
export const CLASSIC_GROUP: Record<string, string> = {
  zombie: 'undead',
  bloater: 'undead',
  skitter: 'insects',
  hound: 'animals',
  demon: 'demons',
  alien: 'aliens',
  soldier: 'humans',
  gunner: 'humans',
};

/** DESC: every creature id (library and classic) in these groups. */
export function creatureIdsIn(groups: readonly string[]): string[] {
  const g = new Set(groups);
  return [...Object.keys(CLASSIC_GROUP).filter((id) => g.has(CLASSIC_GROUP[id]) || g.has(id)), ...CREATURE_LIST.filter((c) => g.has(c.group)).map((c) => c.id)];
}

function classicFoe(id: ClassicEnemyId): Foe {
  const s = CLASSIC_ENEMY_DEFAULTS[id];
  const tier = id === 'boss' ? 'boss' : s.health < 80 ? 'common' : s.health < 250 ? 'tough' : 'heavy';
  return {
    type: `enemy_${id}`,
    id,
    health: s.health,
    damage: s.damage,
    height: CLASSIC_HEIGHTS[`enemy_${id}`] ?? 7,
    ranged: !!CLASSIC_RANGED[id],
    flies: false,
    tier,
    group: (CLASSIC_GROUP[id] as CreatureGroup | undefined) ?? (id === 'boss' ? 'bosses' : undefined),
  };
}

const kits = new Map<string, ThemeKit>();

/** Everything a theme can use, looked up once. */
export function themeKit(theme: ThemeProfile): ThemeKit {
  const had = kits.get(theme.id);
  if (had) return had;
  const packs = new Set(theme.packs);
  const not = new Set(theme.creatures.not ?? []);
  const fits = (c: Creature) =>
    !not.has(c.id) &&
    c.temper === 'hostile' &&
    (c.moves === 'walk' || c.moves === 'fly') &&
    ((theme.creatures.groups.includes(c.group) && c.packs.some((p) => packs.has(p))) || (theme.creatures.extra ?? []).includes(c.id));
  const library = CREATURE_LIST.filter((c) => fits(c) && !c.boss).map(foeOf);
  const foes = [...theme.creatures.classic.map(classicFoe), ...library].sort((a, b) => a.type.localeCompare(b.type));
  // Fall back on the game's own enemies when a theme finds too few.
  if (foes.filter((f) => f.tier === 'common').length < 2) foes.push(classicFoe('zombie'), classicFoe('skitter'), classicFoe('soldier'));
  const bossIds = new Set([...(theme.creatures.boss ?? [])]);
  const bosses = [
    ...CREATURE_LIST.filter((c) => bossIds.has(c.id) && (c.moves === 'walk' || c.moves === 'fly')).map((c) => ({ ...foeOf(c), tier: 'boss' as const })),
    ...CREATURE_LIST.filter((c) => c.boss && c.moves === 'walk' && c.packs.includes(theme.packs[0]) && !bossIds.has(c.id)).map(foeOf),
  ];
  if (!bosses.length) bosses.push(classicFoe('boss'));

  const classicArms: Arm[] = theme.weapons.classic.map((id) => ({ id, tier: WEAPON_TIER[id] ?? 2, ammo: WEAPON_AMMO[id as WeaponId] ?? null }));
  const extra = new Set(theme.weapons.extra ?? []);
  const packArms: Arm[] = PACK_WEAPON_LIST.filter(
    (w) => !LEFT_OUT_WEAPONS.has(w.id) && ((theme.weapons.kinds.includes(w.kind) && w.packs.some((p) => packs.has(p))) || extra.has(w.id)),
  ).map((w) => ({ id: w.id, tier: w.kind === 'melee' ? 0 : packTier(w), ammo: WEAPON_AMMO[w.id as WeaponId] ?? null }));
  // Only what fits the theme: none left out, and only the theme's ammunition (melee always fits).
  const leftOut = new Set(theme.weapons.not ?? []);
  const ammo = theme.weapons.ammo;
  const arms = [...classicArms, ...packArms]
    .filter((a) => !leftOut.has(a.id) && (!ammo || !a.ammo || ammo.includes(a.ammo)))
    .sort((a, b) => a.tier - b.tier || a.id.localeCompare(b.id));

  const trims = BUILTIN_TEXTURES.filter((t) => t.category === 'trim' && (t.packs ?? []).some((p) => packs.has(p)));
  const step = trims.find((t) => t.id.startsWith('trim_stairs'))?.id ?? 'trim_step';
  const trim = trims.find((t) => !t.id.startsWith('trim_stairs') && t.id !== 'trim_step')?.id ?? step;
  const tex = (id: string, fallback: string) => (getTexture(id) ? id : fallback);
  const p = theme.presets;
  const rooms = presets(p.rooms);
  const kit: ThemeKit = {
    theme,
    presets: {
      rooms: rooms.length ? rooms : presets(['storage', 'office']),
      halls: presets(p.halls).length ? presets(p.halls) : rooms,
      small: presets(p.small).length ? presets(p.small) : rooms,
      outdoor: presets(p.outdoor).length ? presets(p.outdoor) : presets(['yard', 'courtyard']),
      caves: presets(p.caves).length ? presets(p.caves) : presets(['cave', 'cavern']),
      boss: presets(p.boss).length ? presets(p.boss) : presets(p.halls).length ? presets(p.halls) : rooms,
    },
    foes,
    bosses,
    arms: arms.length ? arms : [{ id: 'pistol', tier: 1, ammo: 'bullets' }],
    scene: theme.scene.filter(isProp),
    landmarks: theme.landmarks.filter(isProp),
    lamps: theme.lamps.filter(isProp),
    trim,
    step,
    doors: { plain: tex(theme.doors.plain, 'door_metal'), key: tex(theme.doors.key, 'door_security'), exit: tex(theme.doors.exit, 'door_metal') },
  };
  kits.set(theme.id, kit);
  return kit;
}

/**
 * What a player starts a map of this theme with: the theme's start weapons (those it has); else the game's own when
 * they fit the theme; else the theme's first melee weapon and its first weapon that shoots. The owner: "an ancient map
 * starts with a melee weapon and a bow, not a pistol".
 */
export function themeLoadout(kit: ThemeKit, gameStart: readonly string[]): string[] {
  const has = (id: string) => kit.arms.some((a) => a.id === id);
  const own = (kit.theme.weapons.start ?? []).filter(has);
  if (own.length) return own;
  const fits = gameStart.filter(has);
  const melee = kit.arms.find((a) => a.tier === 0 && !a.ammo);
  const shoots = kit.arms.find((a) => a.tier >= 1 && a.ammo);
  const out = fits.length ? [...fits] : melee ? [melee.id] : [];
  if (shoots && !out.some((id) => kit.arms.find((a) => a.id === id)?.ammo)) out.push(shoots.id);
  return out.length ? out : [...gameStart];
}

/** Ammunition a start weapon may use (not thrown things, grenades, rockets or heavy rounds). */
const START_AMMO = new Set<string>(['bullets', 'cells', 'arrows', 'bolts']);
/** How many weapons of each power (1 … 5) a mixed map gets, besides its start weapons. */
const MIX_TIERS = [0, 1, 2, 2, 2, 1];

/**
 * The theme left to chance (Random, Surprise me, Random map, Endless with any theme) and Weapons = Theme: a random
 * mix of weapons from every theme, picked by `rng` (the same code, the same mix). The owner: "if the entire generation
 * is set to random including the theme just make the weapons random for that". Fair: the start is a melee weapon and
 * an easy one that shoots; the map gets a few of each power, in at most three kinds of ammunition so there is enough
 * of each (the map's ammunition follows the weapons, as on a themed map).
 */
export function mixedArms(pool: readonly Arm[], rng: { next(): number }): { arms: Arm[]; loadout: string[] } {
  const shuffled = [...pool]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((a) => ({ a, k: rng.next() }))
    .sort((x, y) => x.k - y.k)
    .map((x) => x.a);
  const melee = shuffled.find((a) => a.tier === 0 && !a.ammo);
  const starter = shuffled.find((a) => a.tier === 1 && !!a.ammo && START_AMMO.has(a.ammo)) ?? { id: 'pistol', tier: 1, ammo: 'bullets' as AmmoType };
  const kinds = new Set<string>([starter.ammo!]);
  for (const a of shuffled) if (kinds.size < 3 && a.tier >= 2 && a.ammo) kinds.add(a.ammo);
  const chosen: Arm[] = [];
  const free = (a: Arm) => a.id !== starter.id && !chosen.includes(a);
  for (let tier = 1; tier <= 5; tier++) {
    const fits = shuffled.filter((a) => a.tier === tier && !!a.ammo && kinds.has(a.ammo) && free(a));
    // Too few in those kinds: any ammunition (except for the strongest, which is only ever a bonus).
    const more = tier < 5 ? shuffled.filter((a) => a.tier === tier && !!a.ammo && !kinds.has(a.ammo) && free(a)) : [];
    chosen.push(...[...fits, ...more].slice(0, MIX_TIERS[tier]));
  }
  const arms = [...(melee ? [melee] : []), starter, ...chosen].sort((a, b) => a.tier - b.tier || a.id.localeCompare(b.id));
  return { arms, loadout: [...(melee ? [melee.id] : []), starter.id] };
}

/**
 * A theme's kit for one place kind: the place's rooms in place of the theme's where it has them (its way in and far end
 * as well), and its big pieces and scene props first, the theme's after (they still fit).
 */
export function placeKit(kit: ThemeKit, place: PlaceKind | undefined): ThemeKit {
  if (!place) return kit;
  const r = place.rooms;
  const or = (ids: string[] | undefined, fallback: RoomPreset[]) => {
    const got = presets(ids);
    return got.length ? got : fallback;
  };
  const rooms = or(r.core, kit.presets.rooms);
  return {
    ...kit,
    presets: {
      rooms,
      halls: or(r.halls, kit.presets.halls),
      small: or(r.small, kit.presets.small),
      outdoor: or(r.outdoor, kit.presets.outdoor),
      caves: or(r.caves, kit.presets.caves),
      boss: or(r.boss, kit.presets.boss),
    },
    entry: presets(r.entry),
    deep: presets(r.deep),
    place,
    landmarks: [...new Set([...(place.landmarks ?? []).filter((id) => isProp(id) && (!getProp(id) || getProp(id)!.mount === 'stand')), ...kit.landmarks])],
    scene: [...new Set([...(place.scene ?? []).filter(isProp), ...kit.scene])],
  };
}

/** Ids in the hand-made profiles that are not in the catalogs (for tests). */
export function unknownIds(): string[] {
  const out: string[] = [];
  for (const t of THEMES) {
    for (const list of Object.values(t.presets)) for (const id of list ?? []) if (!getRoomPreset(id)) out.push(`${t.id}: room preset ${id}`);
    for (const id of [...t.scene, ...t.landmarks, ...t.lamps]) if (!isProp(id)) out.push(`${t.id}: prop ${id}`);
    for (const id of Object.values(t.doors)) if (!getTexture(id)) out.push(`${t.id}: door ${id}`);
    if (!getTexture(t.outdoorWall)) out.push(`${t.id}: wall ${t.outdoorWall}`);
    for (const id of [...(t.creatures.extra ?? []), ...(t.creatures.boss ?? [])])
      if (!CREATURE_LIST.some((c) => c.id === id)) out.push(`${t.id}: creature ${id}`);
    for (const id of [...(t.weapons.extra ?? []), ...(t.weapons.start ?? [])])
      if (!PACK_WEAPON_LIST.some((w) => w.id === id) && !t.weapons.classic.includes(id as WeaponId)) out.push(`${t.id}: weapon ${id}`);
  }
  for (const p of PLACE_LIST) {
    for (const list of Object.values(p.rooms)) for (const id of list ?? []) if (!getRoomPreset(id)) out.push(`place ${p.id}: room preset ${id}`);
    for (const id of [...(p.landmarks ?? []), ...(p.scene ?? [])]) if (!isProp(id)) out.push(`place ${p.id}: prop ${id}`);
  }
  return out;
}
