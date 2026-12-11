/**
 * Weapon Studio weapons in the game: each design becomes a weapon the game knows (registered beside the weapon
 * library's, src/assets/weaponPacks.ts setProjectWeapons), with its numbers, its first-person pictures cut from its
 * sprite sheet, its pickup and its sound. The editor registers the open project's weapons whenever it changes; a game
 * (exported, online guest) registers its project's before it starts (src/player/bundle.ts).
 *
 * Its pictures (a sprite sheet asset) hold these animations, each optional:
 *   idle, fire (the shot or swing), reload, aim, aimfire, draw (a bow drawn: two frames), heavy (a melee heavy attack).
 * A weapon with no sheet shows the first-person pictures of the game weapon it works like.
 */
import { setProjectWeapons, type PackAnim, type PackWeapon, type PackWeaponKind, type StudioWeaponExtras } from '../assets/weaponPacks';
import type { WeaponFrame } from '../assets/builtin';
import { pickAnimation, type SheetAnimation } from '../project/media';
import type { AssetMeta } from '../project/types';
import { categoryOf, normalizeDesign, type WeaponDesign, type WeaponFamily, type WeaponStats } from './def';
import { FEEL_GROUPS, feelKindOf, normalizeFeel, type FeelKind, type FeelOverrides, type WeaponFeel } from '../project/feel';
import { WEAPONS, feelSourceOf, studioWeaponDef } from '../runtime/weapons';

/** Where the project's pictures come from (the editor's loaded art, or an exported game's decoded files). */
export interface WeaponArtSource {
  /** A URL of frame `n` of a sprite sheet asset (null: the whole picture); hand pixels kept coded or made plain. Null when not loaded. */
  frame(a: AssetMeta, n: number | null, keepHands: boolean, fit?: number): string | null;
  /** Changes whenever the asset's picture changes ('' while it is not loaded). */
  version(a: AssetMeta): string;
}

const KIND: Record<WeaponFamily, PackWeaponKind> = {
  firearm: 'firearm',
  shotgun: 'shotgun',
  launcher: 'launcher',
  energy: 'energy',
  melee: 'melee',
  bow: 'bow',
  crossbow: 'crossbow',
};

const SCREEN_W = 640;
const SCREEN_H = 400;

/** Where a frame of this size sits on the 640 × 400 screen: a screen-shaped frame fills it; a smaller picture sits at the bottom centre. */
export function placeFrame(fw: number, fh: number, look: Pick<WeaponDesign['look'], 'scale' | 'x' | 'y'>): { x: number; y: number; w: number; h: number } {
  const screenShaped = Math.abs(fw / Math.max(1, fh) - SCREEN_W / SCREEN_H) < 0.12;
  const k0 = screenShaped ? SCREEN_W / fw : Math.min((SCREEN_W * 0.4) / fw, (SCREEN_H * 0.5) / fh);
  const k = k0 * look.scale;
  const w = fw * k;
  const h = fh * k;
  return { x: (SCREEN_W - w) / 2 + look.x, y: SCREEN_H - h + look.y, w, h };
}

/** The pictures and animations of a design's sprite sheet, as the game names them (idle, fire1…, reload1…, aim…). */
function framesOf(d: WeaponDesign, sheet: AssetMeta, art: WeaponArtSource): { frames: Record<string, WeaponFrame>; anim?: PackAnim; anims?: Record<string, PackAnim> } | null {
  const sh = sheet.sheet;
  if (!sh) return null;
  const keep = d.look.hands;
  const place = placeFrame(sh.frameW, sh.frameH, d.look);
  const muzzle = d.look.muzzle ?? [0.5, 0.35];
  const at = (p: [number, number]): [number, number] => [place.x + p[0] * place.w, place.y + p[1] * place.h];
  const frames: Record<string, WeaponFrame> = {};
  const put = (name: string, n: number, aim = false): boolean => {
    const url = art.frame(sheet, n, keep);
    if (!url) return false;
    frames[name] = { url, ...place, muzzle: at(muzzle), ...(aim ? { aim: at(d.look.sight ?? [0.5, 0.45]) } : {}) };
    return true;
  };
  const anim = (name: string): SheetAnimation | undefined => sh.animations.find((a) => a.name === name && a.frames.length);
  const timed = (a: SheetAnimation, prefix: string): PackAnim => {
    const out: PackAnim = [];
    a.frames.forEach((n, i) => {
      if (put(`${prefix}${i + 1}`, n)) out.push([`${prefix}${i + 1}`, 1 / Math.max(1, a.fps)]);
    });
    return out;
  };
  const idle = pickAnimation(sh, ['idle']) ?? sh.animations[0];
  if (!put('idle', idle?.frames[0] ?? 0)) return null;
  const fire = anim('fire');
  const fireAnim = fire ? fitToRate(timed(fire, 'fire'), d) : undefined;
  const reload = anim('reload');
  if (reload) reload.frames.forEach((n, i) => put(`reload${i + 1}`, n));
  // The reload from empty (chambering a round), played instead when the magazine ran dry.
  const reloadEmpty = anim('reloadempty');
  if (reloadEmpty) reloadEmpty.frames.forEach((n, i) => put(`reloadempty${i + 1}`, n));
  const aim = anim('aim');
  if (aim) put('aim', aim.frames[0], true);
  const aimfire = anim('aimfire');
  if (aimfire) put('aimfire', aimfire.frames[0], true);
  const draw = anim('draw');
  if (draw) {
    put('draw1', draw.frames[0]);
    put('draw2', draw.frames[draw.frames.length - 1]);
  }
  const heavy = anim('heavy');
  const heavyAnim = heavy ? timed(heavy, 'heavy') : undefined;
  return {
    frames,
    ...(fireAnim?.length ? { anim: fireAnim } : {}),
    ...(heavyAnim?.length ? { anims: { heavy: heavyAnim } } : {}),
  };
}

/**
 * Full auto and bursts: the firing animation fits in the time between two shots, so held fire shows every shot's
 * flash (a longer one would start over part way at each shot). Semi-automatic and melee keep their own timing.
 */
export function fitToRate(a: PackAnim, d: Pick<WeaponDesign, 'stats' | 'category'>): PackAnim {
  const fam = categoryOf(d.category).family;
  if (fam === 'melee' || fam === 'bow' || fam === 'crossbow' || d.stats.fireMode === 'semi') return a;
  const gap = 1 / Math.max(0.1, d.stats.shotsPerSecond);
  const total = a.reduce((t, [, s]) => t + s, 0);
  if (total <= gap * 0.95 || !total) return a;
  const k = (gap * 0.95) / total;
  return a.map(([n, s]) => [n, s * k]);
}

/**
 * Headshots, critical hits and falloff, for the kinds whose hits the game works out itself (bullets, pellets, swings and
 * energy shots; launchers blast, bows and crossbows have their own in archery). None when they change nothing.
 */
function hitOf(fam: WeaponFamily, s: WeaponStats): Pick<StudioWeaponExtras, 'hit'> {
  if (fam !== 'firearm' && fam !== 'shotgun' && fam !== 'energy' && fam !== 'melee') return {};
  const fallsOff = (fam === 'firearm' || fam === 'shotgun') && s.falloffEnd > s.falloffStart && s.falloffMin < 100;
  // Damage over time: swings and energy shots (the kinds that offer it).
  const burns = (fam === 'energy' || fam === 'melee') && s.dotDamage > 0 && s.dotSeconds > 0;
  if (!(s.headshot > 1) && !(s.critChance > 0) && !fallsOff && !(s.knockback > 0) && !(s.stagger > 0) && !burns) return {};
  return {
    hit: {
      headshot: Math.max(1, s.headshot),
      crit: Math.max(0, s.critChance),
      critMult: Math.max(1, s.critMult),
      ...(fallsOff ? { falloff: { start: s.falloffStart, end: s.falloffEnd, min: s.falloffMin } } : {}),
      ...(s.knockback > 0 ? { knockback: s.knockback } : {}),
      ...(s.stagger > 0 ? { stagger: s.stagger } : {}),
      ...(burns ? { dot: { dps: s.dotDamage, seconds: s.dotSeconds, kind: s.dotKind } } : {}),
    },
  };
}

/**
 * A design's feel, as changes from its kind's (src/project/feel.ts): its recoil numbers (a gun's: muzzle rise, settle
 * time, kick while aiming), no cases when they are turned off, and whatever the Feel tab changed on top.
 */
export function studioFeel(d: WeaponDesign): FeelOverrides | undefined {
  const fam = categoryOf(d.category).family;
  const s = d.stats;
  const out: FeelOverrides = {};
  if (fam === 'firearm' || fam === 'shotgun' || fam === 'launcher' || fam === 'energy')
    out.recoil = { up: s.recoil, recover: s.recoilRecovery, ads: s.ads.recoil };
  if (!d.effects.casings) out.casing = { kind: 'none' };
  for (const g of FEEL_GROUPS) {
    const own = d.feel?.[g];
    if (own) (out as Record<string, unknown>)[g] = { ...(out[g] ?? {}), ...own };
  }
  return normalizeFeel(out);
}

/**
 * A design's feel before the Feel tab's changes (its kind's, scaled by its numbers, with its recoil numbers and cases
 * switch), and the category it comes from: what the Feel tab starts from. Worked out the way the game does it
 * (runtime/weapons.ts studioWeaponDef) from the design as the game gets it; `assets`: the project's (its own pictures'
 * timing, which sets when a worked action throws its case).
 */
export function designFeelBase(d: WeaponDesign, assets: readonly AssetMeta[]): { base: WeaponFeel; kind: FeelKind } {
  const timing: WeaponArtSource = { frame: () => 'about:blank', version: () => '' };
  const p = designToWeapon({ ...d, feel: undefined }, assets, timing);
  const def = studioWeaponDef(p, WEAPONS[d.base] ?? WEAPONS.pistol);
  return { base: def.feel!, kind: feelKindOf(feelSourceOf(def, p)) };
}

/** A design as a weapon the game knows. `assets`: the project's, to find its pictures. */
export function designToWeapon(d: WeaponDesign, assets: readonly AssetMeta[], art: WeaponArtSource): PackWeapon {
  const cat = categoryOf(d.category);
  const s = d.stats;
  const melee = cat.family === 'melee';
  const archery = cat.family === 'bow' || cat.family === 'crossbow';
  const sheet = d.look.sheet ? assets.find((a) => a.id === d.look.sheet && a.kind === 'sprite') : undefined;
  const own = sheet ? framesOf(d, sheet, art) : null;
  const pickupAsset = d.look.pickup ? assets.find((a) => a.id === d.look.pickup && (a.kind === 'sprite' || a.kind === 'texture')) : undefined;
  // The pickup, fitted into 64 × 64 like every pickup picture.
  const pickupUrl = pickupAsset ? (art.frame(pickupAsset, pickupAsset.sheet ? (pickAnimation(pickupAsset.sheet, ['idle'])?.frames[0] ?? 0) : null, false, 64) ?? '') : '';
  const aim = s.ads;
  const studio: StudioWeaponExtras = {
    start: d.start,
    spread: (s.spread * Math.PI) / 180,
    ...(s.fireMode === 'semi' && !melee && !archery ? { semi: true } : {}),
    ...(melee && s.hitAt > 0 ? { hitAt: s.hitAt } : {}),
    // A reload from empty takes its own time when it differs from a tactical one (rounds still in the magazine).
    ...(!melee && !archery && s.reloadEmpty > 0 && Math.abs(s.reloadEmpty - s.reload) > 1e-6 ? { reloadEmpty: s.reloadEmpty } : {}),
    ...hitOf(cat.family, s),
    ...(!melee && !archery && s.infiniteAmmo ? { infinite: true } : {}),
    ...(!melee && !archery && !s.infiniteAmmo && s.ammoPerShot > 1 ? { ammoPerShot: Math.round(s.ammoPerShot) } : {}),
    ...(melee ? { heavyTime: s.heavyTime } : {}),
    ...(archery
      ? {
          archery: {
            draw: cat.family === 'bow' ? s.draw : 0,
            minPower: s.minPower,
            speed: s.projectileSpeed || 30,
            drop: s.gravity,
            spread: s.spread,
            headshot: s.headshot,
            crit: s.critChance,
            critMult: s.critMult,
            pierce: s.pierce,
            recover: s.recover,
          },
        }
      : {}),
    aim: { on: aim.on && !melee, style: aim.style, zoom: aim.zoom },
    flash: d.effects.flash,
    fx: d.effects.casings || d.effects.tracers ? d.base : null,
    ownFrames: !!own,
    category: cat.id,
    ...((feel) => (feel ? { feel } : {}))(studioFeel(d)),
  };
  return {
    id: d.id,
    name: d.name,
    base: d.base,
    kind: KIND[cat.family],
    group: 'Your weapons',
    pack: 'project',
    packs: [],
    tags: [...s.tags, s.rarity, cat.name.toLowerCase()],
    stats: {
      damage: s.damage,
      shotsPerSecond: s.shotsPerSecond,
      magazine: melee ? 0 : s.magazine,
      reload: melee ? 0 : s.reload,
      range: s.range,
      scope: aim.on && !melee && AIM_SCOPES.has(aim.style) ? aim.zoom : 0,
      ...(s.spinUp > 0 ? { spinUp: s.spinUp } : {}),
      ...(s.fireMode === 'burst' && s.burst > 1 ? { burst: s.burst } : {}),
      pellets: s.pellets,
      ...(melee ? { heavyDamage: s.heavyDamage } : {}),
    },
    frames: own?.frames ?? {},
    ...(own?.anim ? { anim: own.anim } : {}),
    ...(own?.anims ? { anims: own.anims } : {}),
    pickupUrl,
    sound: { preset: d.sounds.fire?.preset ?? '', pitch: d.sounds.fire?.pitch ?? 1 },
    notes: d.notes,
    studio,
  };
}

/** Aim styles that look through a scope (the weapon out of sight). */
const AIM_SCOPES = new Set(['scope', 'longscope', 'thermal']);

let lastKey = '';

/**
 * Make the project's Weapon Studio weapons the game's (none for null). Does nothing when neither they nor their
 * pictures changed since the last call. True when they changed.
 */
export function registerProjectWeapons(project: { weapons?: readonly WeaponDesign[]; assets: readonly AssetMeta[] } | null, art: WeaponArtSource): boolean {
  const designs = project?.weapons ?? [];
  const used = new Set(designs.flatMap((d) => [d.look.sheet, d.look.pickup].filter((x): x is string => !!x)));
  const assets = project?.assets ?? [];
  const key = JSON.stringify([designs, assets.filter((a) => used.has(a.id)).map((a) => [a.id, a.kind, a.sheet ?? null, art.version(a)])]);
  if (key === lastKey) return false;
  lastKey = key;
  setProjectWeapons(designs.map((d) => designToWeapon(d, assets, art)));
  return true;
}

/** The Weapon Studio weapons of a project file, repaired (`bases`: the game's own weapon ids they may work like). */
export function normalizeWeapons(raw: unknown, bases: readonly string[]): WeaponDesign[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: WeaponDesign[] = [];
  for (const r of raw.slice(0, 200)) {
    const d = normalizeDesign(r, bases);
    if (d && !seen.has(d.id)) {
      seen.add(d.id);
      out.push(d);
    }
  }
  return out;
}
