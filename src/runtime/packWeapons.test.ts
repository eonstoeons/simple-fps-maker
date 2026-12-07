/**
 * The weapon library in the game: each pack weapon is made from its base with the right
 * mechanics for its kind, has its settings, ammunition, pickups and pictures, and an
 * exported game keeps only the pack weapons it uses.
 */
import { describe, expect, it } from 'vitest';
import { WEAPON_FRAMES, getSprite } from '../assets/builtin';
import { PACK_AMMO, PACK_WEAPON_LIST, getPackWeapon, packWeaponUrls } from '../assets/weaponPacks';
import { usedPackWeapons } from '../assets/used';
import { createProject } from '../project/defaults';
import { makeId } from '../project/ids';
import {
  ALL_WEAPON_IDS,
  LIMITS,
  THROWN_AMMO,
  WEAPON_AMMO,
  WEAPON_IDS,
  WEAPON_PICKUP_AMMO,
  isBow,
  isMelee,
  normalizeRules,
  packWeaponSettings,
  startWeapons,
  weaponSettingsOf,
  withWeaponSettings,
} from '../project/rules';
import { isThingType, thingInfo, weaponThing } from '../project/things';
import type { Thing, ThingType, WeaponId } from '../project/types';
import { unusedPictures, usedBuiltins } from '../export/builtins';
import { isSoundPreset, isWeaponSound } from './sound';
import { WEAPONS } from './weapons';

const def = (id: string) => WEAPONS[id as WeaponId];
const settings = createProject('T').settings;

describe('pack weapons in the game', () => {
  it('every pack weapon has a def, settings, ammunition, a pickup and every picture its animations show', () => {
    expect(ALL_WEAPON_IDS.length).toBe(WEAPON_IDS.length + PACK_WEAPON_LIST.length);
    for (const p of PACK_WEAPON_LIST) {
      const d = def(p.id);
      expect(d, p.id).toBeTruthy();
      expect(d.base).toBe(p.base);
      expect(d.slot).toBe(WEAPONS[p.base as WeaponId].slot);
      expect(WEAPON_FRAMES[p.id], p.id).toBe(p.frames);
      for (const [n] of [...d.frames, ...(d.heavy?.frames ?? [])]) expect(WEAPON_FRAMES[p.id][n], `${p.id} ${n}`).toBeTruthy();
      expect(WEAPON_AMMO[p.id as WeaponId], p.id).not.toBeUndefined();
      expect(isMelee(p.id) || WEAPON_AMMO[p.id as WeaponId], p.id).toBeTruthy();
      expect(WEAPON_PICKUP_AMMO[p.id as WeaponId], p.id).toBeGreaterThanOrEqual(0);
      // Its numbers as it comes fit what Game settings allows, and survive a save and load unchanged.
      const ws = packWeaponSettings(p);
      expect(ws.damage).toBeGreaterThanOrEqual(LIMITS.weapon.damage[0]);
      expect(ws.start).toBe(false);
      const changed = { ...ws, start: true };
      const back = normalizeRules({ weapons: { [p.id]: changed } }).weapons[p.id];
      expect(back, p.id).toEqual(changed);
      // The pickup thing and its picture.
      const t = weaponThing(p.id as WeaponId);
      expect(t.type).toBe(`weapon_${p.id}`);
      expect(t.weapon).toBe(p.id);
      expect(t.tab).toBe('weapons');
      expect(getSprite(t.sprite)?.url).toBe(p.pickupUrl);
      // A sound the game can play: a weapon sound preset, or a game sound (its base's when neither).
      expect(isWeaponSound(p.sound.preset) || isSoundPreset(p.sound.preset) || isWeaponSound(p.base), p.id).toBe(true);
      if (d.hitAt !== undefined) expect(d.hitAt).toBeLessThan(d.frames.reduce((t, [, s]) => t + s, 0) + 1e-9);
    }
  });

  it('firearms: the base with the pack numbers, pictures, firing animation and sound', () => {
    const d = def('compact_pistol');
    expect(d).toMatchObject({ base: 'pistol', slot: 2, pellets: 1, magazine: 10, sound: { preset: 'pistol', pitch: 1.15 }, fx: 'pistol', aims: true });
    expect(d.rate).toBeCloseTo(1 / getPackWeapon('compact_pistol')!.stats.shotsPerSecond, 6);
    expect(d.viewScale).toBe(WEAPONS.pistol.viewScale);
    expect(WEAPON_AMMO['compact_pistol' as WeaponId]).toBe('bullets');
    expect(weaponSettingsOf(settings, 'compact_pistol').aim).toEqual({ on: true, style: 'iron', zoom: 1.3 });
  });

  it('shotguns fire pellets; a slug shotgun one heavy slug, straighter', () => {
    expect(def('tactical_shotgun').pellets).toBe(WEAPONS.shotgun.pellets);
    expect(def('slug_shotgun').pellets).toBe(1);
    expect(def('slug_shotgun').spread).toBeLessThan(WEAPONS.shotgun.spread / 2);
    expect(WEAPON_AMMO['slug_shotgun' as WeaponId]).toBe('shells');
  });

  it('burst, spin-up and scoped rifles', () => {
    expect(def('burst_rifle').burst).toBe(3);
    expect(def('compact_pistol').burst).toBeUndefined();
    expect(def('rotary_cannon').spinUp).toBe(0.7);
    expect(def('precision_rifle').scope).toBe(5);
    expect(weaponSettingsOf(settings, 'precision_rifle').aim).toEqual({ on: true, style: 'scope', zoom: 5 });
    // Iron sights (scope 0): it aims along its sights, never through a scope.
    expect(def('classic_rifle').scope).toBeUndefined();
    expect(weaponSettingsOf(settings, 'classic_rifle').aim?.style).toBe('iron');
  });

  it('bows draw like bows and use arrows; crossbows use bolts', () => {
    const bows = PACK_WEAPON_LIST.filter((p) => p.kind === 'bow');
    expect(bows.length).toBeGreaterThan(0);
    for (const b of bows) {
      expect(isBow(b.id)).toBe(true);
      expect(WEAPON_AMMO[b.id as WeaponId]).toBe('arrows');
      expect(weaponSettingsOf(settings, b.id).archery?.draw).toBeGreaterThan(0);
      expect(def(b.id).projectile?.kind).toBe('arrow');
    }
    for (const c of PACK_WEAPON_LIST.filter((p) => p.kind === 'crossbow')) expect(WEAPON_AMMO[c.id as WeaponId]).toBe('bolts');
  });

  it('melee weapons: no ammunition, a light swing landing on its hit picture, a heavy attack', () => {
    const d = def('survival_knife');
    expect(isMelee('survival_knife')).toBe(true);
    expect(WEAPON_AMMO['survival_knife' as WeaponId]).toBeNull();
    expect(weaponSettingsOf(settings, 'survival_knife').magazine).toBe(0);
    expect(weaponSettingsOf(settings, 'survival_knife').aim?.on).toBe(false);
    // light1 shows 0.05 s, then light2 is the hit; heavy1 0.14 + heavy2 0.1, then heavy3.
    expect(d.hitAt).toBeCloseTo(0.05, 6);
    expect(d.heavy).toMatchObject({ damage: 46 });
    expect(d.heavy!.hitAt).toBeCloseTo(0.24, 6);
    expect(d.heavy!.frames.map(([n]) => n)).toEqual(['heavy1', 'heavy2', 'heavy3', 'heavy4', 'recover']);
    for (const p of PACK_WEAPON_LIST.filter((x) => x.kind === 'melee')) expect(isMelee(p.id), p.id).toBe(true);
    // A dual weapon strikes with each hand: on light2, then on light4.
    const dual = def('dual_knives');
    expect(dual.hitAt).toBeCloseTo(0.049, 6);
    expect(dual.moreHits).toHaveLength(1);
    expect(dual.moreHits![0]).toBeCloseTo(0.147, 6);
    expect(d.moreHits).toBeUndefined();
  });

  it('thrown weapons use their own ammunition and throw their own pictures; what can be picked up again lies there', () => {
    const rock = def('throwing_rock');
    expect(WEAPON_AMMO['throwing_rock' as WeaponId]).toBe('rocks');
    expect(WEAPON_PICKUP_AMMO['throwing_rock' as WeaponId]).toBe(6);
    expect(rock.thrown).toMatchObject({ flying: ['thrown_throwing_rock_0'], rest: 'thrown_throwing_rock_rest', shaft: false });
    expect(rock.thrown!.size).toBeCloseTo(0.5 / 2.4, 6);
    expect(def('flint_javelin').thrown).toMatchObject({ stuck: 'thrown_flint_javelin_stuck', shaft: true });
    expect(def('throwing_star').thrown!.flying).toEqual(['thrown_throwing_star_0', 'thrown_throwing_star_1']);
    expect(def('blowgun').quiet).toBe(true);
    for (const id of [
      'thrown_throwing_rock_0',
      'thrown_throwing_rock_rest',
      'thrown_flint_javelin_stuck',
      'thrown_throwing_star_1',
      'ammo_rocks',
      'ammo_blowdarts',
    ])
      expect(getSprite(id)?.url, id).toBeTruthy();
    // Picked up again where it fell (a rock); a slingshot's shot is gone.
    expect(weaponSettingsOf(settings, 'throwing_rock').archery!.recover).toBeGreaterThan(0);
    expect(weaponSettingsOf(settings, 'wooden_slingshot').archery!.recover).toBe(0);
    for (const a of THROWN_AMMO) expect(thingInfo(`ammo_${a}` as ThingType)?.ammo, a).toBe(a);
  });

  it('energy and magic weapons throw out no spent cases', () => {
    expect(getPackWeapon('experimental_rifle')!.kind).toBe('energy');
    expect(def('experimental_rifle').fx).toBe('plasma');
    expect(getPackWeapon('magic_staff')!.kind).toBe('magic');
    expect(def('magic_staff')).toMatchObject({ fx: 'plasma', sound: { preset: 'spell-arcane' } });
    expect(WEAPON_AMMO['magic_staff' as WeaponId]).toBe('cells');
  });

  it('pack ammunition pickups refill the game’s own kinds', () => {
    expect(PACK_AMMO.size).toBeGreaterThan(0);
    for (const a of PACK_AMMO.values()) {
      expect(isThingType(a.id), a.id).toBe(true);
      expect(thingInfo(a.id as ThingType).ammo).toBe(a.refills);
      expect(getSprite(a.id)?.url).toBe(a.url);
    }
  });

  it('Game settings: only changed pack weapons are stored; start weapons include them', () => {
    const p = getPackWeapon('compact_pistol')!;
    const changed = withWeaponSettings(settings.weapons, p.id, { ...packWeaponSettings(p), start: true });
    expect(changed[p.id]?.start).toBe(true);
    expect(startWeapons({ weapons: changed })).toContain(p.id);
    expect(withWeaponSettings(changed, p.id, packWeaponSettings(p))[p.id]).toBeUndefined();
    // A file naming a weapon that does not exist loses it.
    expect(normalizeRules({ weapons: { no_such_gun: { damage: 5 } } }).weapons.no_such_gun).toBeUndefined();
  });

  it('a game loads only the pack weapons a map places, the game starts with, or the player carries in', () => {
    const level = createProject('T').levels[0];
    const t: Thing = { id: makeId('thg'), type: 'weapon_burst_rifle' as ThingType, x: 2.5, y: 2.5, angle: 0, props: {} };
    level.floors[0].things.push(t);
    expect(usedPackWeapons(level)).toEqual(['burst_rifle']);
    expect(usedPackWeapons(level, { kukri: { start: true } }, ['flint_javelin'])).toEqual(['burst_rifle', 'flint_javelin', 'kukri']);
  });

  it('an exported game keeps the pictures of the pack weapons it uses, and leaves out every other', () => {
    const project = createProject('Export');
    project.levels[0].floors[0].things.push({ id: makeId('thg'), type: 'weapon_throwing_star' as ThingType, x: 2.5, y: 2.5, angle: 0, props: {} });
    project.levels[0].floors[0].things.push({ id: makeId('thg'), type: 'ammo_revolver' as ThingType, x: 3.5, y: 2.5, angle: 0, props: {} });
    project.settings.weapons.kukri = { ...packWeaponSettings(getPackWeapon('kukri')!), start: true };
    const u = usedBuiltins(project);
    expect([...u.weapons].filter((w) => getPackWeapon(w)).sort()).toEqual(['kukri', 'throwing_star']);
    const unused = unusedPictures(project);
    for (const id of ['throwing_star', 'kukri'])
      for (const url of packWeaponUrls(getPackWeapon(id)!)) expect(unused.has(url), `${id} ${url.slice(0, 40)}`).toBe(false);
    expect(unused.has(PACK_AMMO.get('ammo_revolver')!.url)).toBe(false);
    for (const p of PACK_WEAPON_LIST) {
      if (p.id === 'throwing_star' || p.id === 'kukri') continue;
      // Pictures shared with a used weapon (the same file twice) stay; every other is left out.
      const own = Object.values(p.frames).map((f) => f.url);
      expect(
        own.some((url) => unused.has(url)),
        p.id,
      ).toBe(true);
    }
  });
});
