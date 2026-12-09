/**
 * WPV (owner brief, 2026-12-09: "make players feel like they're discovering an arsenal, not repeatedly finding the same
 * four weapons"): which kinds of weapon a generated campaign or co-op map hands out. The map's weapon section
 * (populate.ts, WPN) decides how many pickups and where; this decides what, from the theme's own weapons (catalog.ts
 * themeKit: real weapons with real pictures, nothing made up), by category:
 *  - each kind is drawn by weight from the weapons near the strength the map's progress wants there (weaker to
 *    stronger as it goes), seeded by the map's code (the same code, the same weapons; another code, another mix);
 *  - automatic weapons (submachine guns, assault and battle rifles, machine and rotary guns) weigh most, more on
 *    crowded maps; precision rifles more on open maps, shotguns more on close ones; a category already chosen much less;
 *  - one explosive kind at most, and only in the later half; the map has at least one automatic weapon when its theme
 *    has any;
 *  - the secret closet's weapon is a strong one the map does not hand out on the way (a find), not always the launcher.
 * Pure: tested on its own (weaponMix.test.ts).
 */
import { getPackWeapon } from '../../assets/weaponPacks';
import { DEFAULT_WEAPONS } from '../rules';
import type { Arm } from './catalog';

export type WeaponCategory = 'melee' | 'sidearm' | 'smg' | 'rifle' | 'mg' | 'shotgun' | 'precision' | 'bow' | 'explosive' | 'energy';

/** The game's own weapons (and pack weapons' bases) by category. */
const BY_BASE: Record<string, WeaponCategory> = {
  knife: 'melee',
  axe: 'melee',
  pistol: 'sidearm',
  magnum: 'sidearm',
  smg: 'smg',
  rifle: 'rifle',
  minigun: 'mg',
  shotgun: 'shotgun',
  double: 'shotgun',
  sniper: 'precision',
  grenade: 'explosive',
  rocket: 'explosive',
  plasma: 'energy',
};
for (const b of ['shortbow', 'crudebow', 'huntbow', 'recurve', 'longbow', 'compound', 'fantasybow', 'handxbow', 'crossbow', 'medievalxbow', 'crudexbow', 'huntxbow', 'repeater', 'heavyxbow', 'fantasyxbow'])
  BY_BASE[b] = 'bow';

/** A weapon's category: a pack weapon's from its own kind, group and base; the game's own by its id. */
export function weaponCategory(id: string): WeaponCategory {
  const w = getPackWeapon(id);
  if (!w) return BY_BASE[id] ?? 'rifle';
  if (w.kind === 'melee') return 'melee';
  if (w.group === 'Machine guns' || w.base === 'minigun') return 'mg';
  return BY_BASE[w.base] ?? 'rifle';
}

/** The automatic weapons: good against groups, and meant to turn up regularly. */
export const AUTOMATIC: ReadonlySet<WeaponCategory> = new Set(['smg', 'rifle', 'mg']);

/** An automatic weapon: of those categories, or an energy weapon that fires five or more shots a second (a pulse rifle). */
export function isAutomatic(id: string): boolean {
  const c = weaponCategory(id);
  if (AUTOMATIC.has(c)) return true;
  if (c !== 'energy') return false;
  const sps = getPackWeapon(id)?.stats.shotsPerSecond ?? (DEFAULT_WEAPONS as Record<string, { shotsPerSecond: number } | undefined>)[id]?.shotsPerSecond ?? 0;
  return sps >= 5;
}

/** How likely each category is, before the map's own leanings. */
const WEIGHT: Record<WeaponCategory, number> = {
  melee: 0,
  sidearm: 0.5,
  smg: 1.4,
  rifle: 1.4,
  mg: 1.8,
  shotgun: 1,
  precision: 0.9,
  bow: 1,
  explosive: 0.6,
  energy: 1.1,
};

export interface MixLeanings {
  /** A number from the map's code for each draw (the same code, the same draws). */
  seed: (key: string) => number;
  /** The share of the map's rooms that are big and open (0 … 1): precision rifles like them, shotguns less. */
  open: number;
  /** How crowded the fights are (0: few enemies, 1 or more: many): automatic weapons more. */
  crowd: number;
  /** How tough a typical enemy is (0: weak ones in numbers … 1: few strong ones): heavy hitters more, SMGs less. */
  tough?: number;
}

function draw<T>(items: { v: T; w: number }[], r: number): T | undefined {
  const total = items.reduce((s, x) => s + x.w, 0);
  if (!(total > 0)) return undefined;
  let at = r * total;
  for (const x of items) {
    at -= x.w;
    if (at < 0) return x.v;
  }
  return items[items.length - 1].v;
}
const unit = (n: number) => (n % 100_003) / 100_003;

/** How likely `a` is for a kind wanted at `tierWanted`, with `chosen` already picked. */
function weight(a: Arm, tierWanted: number, chosen: readonly Arm[], late: boolean, o: MixLeanings): number {
  const c = weaponCategory(a.id);
  let w = WEIGHT[c];
  if (c === 'explosive' && (!late || chosen.some((x) => weaponCategory(x.id) === 'explosive'))) return 0;
  if (c === 'precision') w *= o.open >= 0.3 ? 1.4 : 0.75;
  if (c === 'shotgun') w *= o.open >= 0.3 ? 0.8 : 1.25;
  if (isAutomatic(a.id)) w *= 1 + 0.25 * Math.min(2, o.crowd);
  const t = o.tough ?? 0;
  if (c === 'smg') w *= 1 - 0.3 * t;
  if (c === 'precision' || c === 'shotgun' || c === 'energy') w *= 1 + 0.35 * t;
  if (c === 'explosive') w *= 1 + 0.6 * t;
  w *= 0.2 ** chosen.filter((x) => weaponCategory(x.id) === c).length;
  const dt = Math.abs(a.tier - tierWanted);
  return w * (dt === 0 ? 1 : dt === 1 ? 0.35 : 0.04);
}

/**
 * The kinds a map hands out, weakest first: `kinds` of them from `offer` (the theme's weapons stronger than the start's),
 * from the first real upgrade up the ladder of strength.
 */
export function chooseKinds(offer: readonly Arm[], kinds: number, o: MixLeanings): Arm[] {
  const tiers = [...new Set(offer.map((a) => a.tier))].sort((p, q) => p - q);
  const lowT = tiers.find((t) => t >= 2) ?? tiers[0] ?? 1;
  const highT = Math.min(tiers[tiers.length - 1] ?? lowT, lowT + kinds);
  const types: Arm[] = [];
  for (let k = 0; k < kinds; k++) {
    const tierWanted = lowT + Math.round((k / Math.max(1, kinds - 1)) * (highT - lowT));
    const late = k >= Math.floor(kinds / 2);
    const cands = offer.filter((a) => !types.includes(a)).map((a) => ({ v: a, w: weight(a, tierWanted, types, late, o) }));
    const pick = draw(cands, unit(o.seed(`kind${k}`)));
    if (pick) types.push(pick);
  }
  // At least one automatic weapon when the theme has any: in the place of the second kind (the first stays the early
  // upgrade), or the only one.
  if (types.length && !types.some((a) => isAutomatic(a.id))) {
    const autos = offer.filter((a) => isAutomatic(a.id) && !types.includes(a));
    const slot = types.length > 1 ? 1 : 0;
    const near = autos.map((a) => ({ v: a, w: Math.abs(a.tier - types[slot].tier) <= 1 ? 1 : 0.2 }));
    const auto = draw(near, unit(o.seed('auto')));
    if (auto) types[slot] = auto;
  }
  // WPV (owner: "more weapons … especially machine guns"): a machine gun on a map of three kinds or more when the theme
  // has one, in the place of the kind nearest its strength that is not the first, an explosive, or the only automatic.
  if (types.length >= 3 && !types.some((a) => weaponCategory(a.id) === 'mg')) {
    const mgs = offer.filter((a) => weaponCategory(a.id) === 'mg' && !types.includes(a));
    const mg = draw(
      mgs.map((a) => ({ v: a, w: 1 })),
      unit(o.seed('mg')),
    );
    if (mg) {
      const autos = types.filter((a) => isAutomatic(a.id)).length;
      const slots = types
        .map((a, k) => ({ a, k }))
        .filter(({ a, k }) => k > 0 && weaponCategory(a.id) !== 'explosive' && !(isAutomatic(a.id) && autos === 1))
        .sort((p, q) => Math.abs(p.a.tier - mg.tier) - Math.abs(q.a.tier - mg.tier) || q.k - p.k);
      if (slots.length) types[slots[0].k] = mg;
    }
  }
  types.sort((a, b) => a.tier - b.tier || a.id.localeCompare(b.id));
  // WPV (owner brief: "access to a useful automatic weapon … relatively early"): one of the first two handed out is an
  // automatic when the map has one that is not far stronger (a machine gun at most a tier over the second kind).
  const auto = (a: Arm) => isAutomatic(a.id);
  if (types.length >= 3 && !types.slice(0, 2).some(auto)) {
    const k = types.findIndex((a, j) => j >= 2 && auto(a) && (weaponCategory(a.id) !== 'mg' || a.tier <= types[1].tier + 1));
    if (k >= 0) types.splice(1, 0, ...types.splice(k, 1));
  }
  return types;
}

/**
 * Horde and deathmatch: `count` of `arms` in the order they are handed out, by weight and category (few of one category,
 * one explosive at most), seeded by the map's code: so each map has its own set, not always the theme's first ones.
 */
export function spreadArms(arms: readonly Arm[], count: number, o: MixLeanings, key: string): Arm[] {
  const out: Arm[] = [];
  for (let k = 0; k < Math.min(count, arms.length); k++) {
    const left = arms.filter((a) => !out.includes(a));
    const cands = left.map((a) => {
      const c = weaponCategory(a.id);
      const boom = c === 'explosive' && out.some((x) => weaponCategory(x.id) === 'explosive');
      return { v: a, w: boom ? 0 : Math.max(0.05, WEIGHT[c]) * (isAutomatic(a.id) ? 1 + 0.25 * Math.min(2, o.crowd) : 1) * 0.2 ** out.filter((x) => weaponCategory(x.id) === c).length };
    });
    const pick = draw(cands, unit(o.seed(`${key}${k}`))) ?? left[0];
    if (pick) out.push(pick);
  }
  return out;
}

/**
 * The secret closet's weapon: a strong one (tier 3 or more) the map does not hand out on the way, by weight (an
 * explosive only if none is handed out); none such: the strongest of the handed-out ones; none at all: `fallback`.
 */
export function chooseSecretArm(arms: readonly Arm[], types: readonly Arm[], fallback: Arm | undefined, o: MixLeanings): Arm | undefined {
  const top = Math.max(0, ...arms.map((a) => a.tier));
  const fresh = arms.filter((a) => a.tier >= 3 && !types.includes(a));
  const boom = types.some((a) => weaponCategory(a.id) === 'explosive');
  const cands = fresh.map((a) => {
    const c = weaponCategory(a.id);
    const w = c === 'explosive' && boom ? 0 : WEIGHT[c] * (a.tier >= top - 1 ? 1.5 : 1);
    return { v: a, w };
  });
  return draw(cands, unit(o.seed('secret'))) ?? fallback;
}

/** A weapon handed out again (more pickups than kinds) may not be an explosive, nor lie within this of the last one like it. */
export const REPEAT_GAP = 12;
