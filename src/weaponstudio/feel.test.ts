/**
 * A Weapon Studio weapon's feel: its recoil numbers (muzzle rise, settle time, kick while aiming) are what the game
 * plays (they were offered but never applied before: WPN-24), its kind's feel is the start, the Feel tab's changes
 * go on top and are kept with the design, and "Spent cases" off means no cases (WPN-26: brass came out anyway).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom } from '../project/ops';
import { emptyStory } from '../project/story';
import { headlessGame } from '../project/playable/headless';
import type { Level, WeaponId } from '../project/types';
import { WEAPONS, type WeaponDef } from '../runtime/weapons';
import { fieldsFor, newDesign, normalizeDesign, type WeaponDesign } from './def';
import { registerProjectWeapons, studioFeel, type WeaponArtSource } from './engine';

const art: WeaponArtSource = { frame: () => null, version: () => '' };
afterEach(() => registerProjectWeapons(null, art));
const def = (id: string) => (WEAPONS as unknown as Record<string, WeaponDef>)[id];

function room(): Level {
  const base = createLevel('feel', 14, 10);
  const f = createRoom(
    { ...base.floors[0], things: [] },
    { x: 0, y: 0, w: 12, h: 8 },
    { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels', ceilingHeight: 16 },
  );
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 4 }, 0);
}

function holding(d: WeaponDesign) {
  registerProjectWeapons({ weapons: [d], assets: [] }, art);
  const l = room();
  const g = headlessGame(l, { settings: defaultSettings('', l.id), story: emptyStory() });
  g.giveWeapon(d.id as WeaponId);
  g.simulate({ weapon: d.id as WeaponId }, 1.5);
  return g;
}

describe('a Weapon Studio weapon’s feel', () => {
  it('its recoil numbers are offered for guns and are what the game plays', () => {
    for (const c of ['pistol', 'shotgun', 'assault-rifle', 'rocket-launcher', 'energy'])
      expect(fieldsFor(c), c).toEqual(expect.arrayContaining(['recoil', 'recoilRecovery']));
    expect(fieldsFor('sword')).not.toContain('recoil');
    const d = newDesign('pistol', 'Kicker', 'ws_kick');
    d.stats = { ...d.stats, recoil: 6, recoilRecovery: 0.5, ads: { ...d.stats.ads, recoil: 40 } };
    registerProjectWeapons({ weapons: [d], assets: [] }, art);
    expect(def('ws_kick').feel!.recoil).toMatchObject({ up: 6, recover: 0.5, ads: 40 });
    // It starts from its kind's feel: a pistol's brass case on each shot.
    expect(def('ws_kick').feel!.casing).toMatchObject({ kind: 'brass', when: 'shot' });
  });

  it('a stronger recoil number kicks the view further in the game', () => {
    const fire = (recoil: number) => {
      const d = newDesign('pistol', 'P', 'ws_p');
      d.stats = { ...d.stats, recoil };
      const g = holding(d);
      g.simulate({ fire: true }, 1 / 60);
      g.simulate({}, 2 / 60);
      return g.state().recoil.up;
    };
    const soft = fire(1);
    const hard = fire(6);
    expect(soft).toBeGreaterThan(0);
    expect(hard).toBeGreaterThan(soft * 3);
    expect(fire(0)).toBe(0);
  });

  it('"Spent cases" off: no cases at all (a bullet weapon threw brass anyway before)', () => {
    const d = newDesign('pistol', 'Clean', 'ws_clean');
    d.effects = { ...d.effects, casings: false, tracers: false };
    expect(studioFeel(d)?.casing).toEqual({ kind: 'none' });
    const g = holding(d);
    g.simulate({ fire: true }, 1 / 60);
    g.simulate({}, 0.5);
    expect(g.state().fx.made.casing ?? 0).toBe(0);
    const on = holding({ ...d, id: 'ws_dirty', effects: { ...d.effects, casings: true } });
    on.simulate({ fire: true }, 1 / 60);
    expect(on.state().fx.made.casing).toBe(1);
  });

  it('the Feel tab’s changes go on top, are kept with the design, and an old design has none', () => {
    const d = newDesign('revolver', 'R', 'ws_rev');
    expect(studioFeel(d)?.casing).toBeUndefined();
    const mine = { ...d, feel: { casing: { when: 'shot' as const }, handling: { weight: 140 } } };
    registerProjectWeapons({ weapons: [mine], assets: [] }, art);
    expect(def('ws_rev').feel!.casing.when).toBe('shot');
    expect(def('ws_rev').feel!.handling.weight).toBe(140);
    // Saved and read back: kept (in range); a design without one reads back without one.
    const back = normalizeDesign(JSON.parse(JSON.stringify({ ...mine, feel: { ...mine.feel, recoil: { up: 99 } } })), ['magnum'])!;
    expect(back.feel).toEqual({ casing: { when: 'shot' }, handling: { weight: 140 }, recoil: { up: 20 } });
    expect('feel' in normalizeDesign(JSON.parse(JSON.stringify(d)), ['magnum'])!).toBe(false);
  });

  it('a revolver design keeps its cases for the reload; an energy design never throws brass', () => {
    registerProjectWeapons(
      { weapons: [newDesign('revolver', 'R', 'ws_r1'), newDesign('energy', 'E', 'ws_e1'), newDesign('crossbow', 'X', 'ws_x1')], assets: [] },
      art,
    );
    expect(def('ws_r1').feel!.casing.when).toBe('reload');
    expect(['cell', 'core', 'none', 'shard']).toContain(def('ws_e1').feel!.casing.kind);
    expect(def('ws_x1').feel!.casing.kind).toBe('none');
  });
});
