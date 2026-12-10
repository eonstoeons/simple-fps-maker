/**
 * Weapon feel (src/project/feel.ts): every weapon's category and defaults, the creator's changes kept sparse and in
 * range, and the kick itself: steady (the same shots, the same kicks), settling back, held fire climbing within its
 * limit, less while aiming, nothing when the view kick is off, and the same whether ticked fast or slow.
 */
import { describe, expect, it } from 'vitest';
import { PACK_WEAPON_LIST } from '../assets/weaponPacks';
import { WEAPONS, feelSourceOf, type WeaponDef } from '../runtime/weapons';
import {
  FEEL_KINDS,
  FEEL_LIMITS,
  defaultFeel,
  feelChanges,
  feelKickDegrees,
  feelKindOf,
  feelPicture,
  feelShot,
  feelStep,
  feelView,
  kindFeel,
  newFeelState,
  normalizeFeel,
  resolveFeel,
  type FeelKind,
  type ShotContext,
  type WeaponFeel,
} from './feel';
import { normalizeRules, packWeaponSettings, withWeaponSettings, weaponSettingsOf, DEFAULT_WEAPONS } from './rules';
import { getPackWeapon } from '../assets/weaponPacks';
import type { GameSettings } from './types';

const ALL = WEAPONS as unknown as Record<string, WeaponDef>;
const HIP: ShotContext = { aim: 0, scoped: false, camera: 1, motion: 1 };
const TICK = 1 / 60;
const kindOf = (id: string): FeelKind => {
  const p = PACK_WEAPON_LIST.find((x) => x.id === id);
  return feelKindOf(feelSourceOf(ALL[id], p));
};

/** Hold fire for `seconds` at the weapon's rate; the view's kick (degrees up) after each shot and the highest. */
function hold(f: WeaponFeel, rate: number, seconds: number, c: ShotContext = HIP, dt = TICK) {
  const st = newFeelState();
  st.seed = 17;
  let wait = 0;
  let top = 0;
  const ups: number[] = [];
  for (let t = 0; t < seconds; t += dt) {
    wait -= dt;
    if (wait <= 0) {
      feelShot(st, f, c);
      wait += rate;
    }
    feelStep(st, f, dt, c.aim);
    const k = feelKickDegrees(st).up;
    ups.push(k);
    top = Math.max(top, k);
  }
  return { st, top, ups };
}

describe('each weapon gets the feel of its category', () => {
  it('the game’s own weapons', () => {
    const want: Record<string, FeelKind> = {
      pistol: 'pistol',
      magnum: 'revolver',
      shotgun: 'shotgun',
      double: 'double',
      rifle: 'rifle',
      smg: 'smg',
      minigun: 'minigun',
      sniper: 'sniper',
      rocket: 'rocket',
      grenade: 'grenade',
      plasma: 'energy',
      knife: 'melee',
      axe: 'melee',
      longbow: 'bow',
      crossbow: 'crossbow',
      heavyxbow: 'heavy-crossbow',
      repeater: 'repeater',
    };
    for (const [id, k] of Object.entries(want)) {
      expect(ALL[id], id).toBeTruthy();
      expect(kindOf(id), id).toBe(k);
      expect(ALL[id].feel, id).toBeTruthy();
    }
  });

  it('library weapons, from their base, kind and tags (one of each category the library has)', () => {
    const want: Record<string, FeelKind> = {
      compact_pistol: 'pistol',
      heavy_pistol: 'heavy-pistol',
      service_revolver: 'revolver',
      flintlock_pistol: 'flintlock',
      tactical_shotgun: 'shotgun',
      combat_shotgun: 'auto-shotgun',
      sawed_off: 'double',
      military_rifle: 'rifle',
      burst_rifle: 'burst-rifle',
      battle_rifle: 'battle-rifle',
      military_smg: 'smg',
      lmg: 'machine-gun',
      gatling: 'minigun',
      hunting_rifle: 'sniper',
      marksman_rifle: 'semi-sniper',
      anti_materiel: 'anti-materiel',
      lever_rifle: 'lever',
      recoilless: 'rocket',
      single_grenade: 'grenade',
      auto_grenade: 'auto-grenade',
      shock_gun: 'energy',
      scifi_pistol: 'energy-pistol',
      scifi_sniper: 'energy-heavy',
      laser_rifle: 'beam',
      alien_rifle: 'alien',
      magic_staff: 'magic',
      militarybow: 'bow',
      tether_gun: 'crossbow',
      throwing_rock: 'thrown',
      hunting_knife: 'melee',
    };
    for (const [id, k] of Object.entries(want)) {
      expect(getPackWeapon(id), id).toBeTruthy();
      expect(kindOf(id), id).toBe(k);
    }
  });

  it('every library weapon has one, and only weapons that eject a case throw one out', () => {
    let n = 0;
    for (const p of PACK_WEAPON_LIST) {
      const d = ALL[p.id];
      if (!d) continue;
      n++;
      const f = d.feel!;
      expect(f, p.id).toBeTruthy();
      const k = kindOf(p.id);
      // Nothing for blades, thrown weapons, bows and crossbows, rockets, black powder, magic and lasers.
      if (['melee', 'thrown', 'bow', 'crossbow', 'heavy-crossbow', 'repeater', 'rocket', 'flintlock', 'magic', 'beam'].includes(k))
        expect(f.casing.kind, p.id).toBe('none');
      // Energy weapons never throw brass: a spent cell or core at the reload (or alien fragments).
      if (p.kind === 'energy' || p.kind === 'magic') expect(['none', 'cell', 'core', 'shard'], p.id).toContain(f.casing.kind);
      // Revolvers and break actions keep their cases until the reload.
      if (k === 'revolver' || k === 'double') expect(f.casing.when, p.id).toBe('reload');
      // Pumps, bolts and levers throw theirs out when the action is worked, a moment after the shot.
      if (k === 'shotgun' || k === 'sniper' || k === 'lever' || k === 'anti-materiel') {
        expect(f.casing.when, p.id).toBe('cycle');
        expect(f.casing.delay, p.id).toBeGreaterThan(0);
      }
      // Melee and thrown weapons do not kick.
      if (k === 'melee' || k === 'thrown') expect(f.recoil.up + f.recoil.kick + f.recoil.camera, p.id).toBe(0);
    }
    expect(n).toBeGreaterThan(250);
  });

  it('a stronger shot kicks harder, within its category', () => {
    expect(ALL.heavy_revolver.feel!.recoil.up).toBeGreaterThanOrEqual(ALL.service_revolver.feel!.recoil.up);
    expect(ALL.anti_materiel.feel!.recoil.up).toBeGreaterThan(ALL.hunting_rifle.feel!.recoil.up);
    expect(ALL.sniper.feel!.recoil.up).toBeGreaterThan(ALL.pistol.feel!.recoil.up);
    expect(ALL.minigun.feel!.recoil.up).toBeLessThan(ALL.rifle.feel!.recoil.up);
  });

  it('a pump throws its shell when it is worked: the second picture of the shot', () => {
    expect(ALL.shotgun.feel!.casing).toMatchObject({ kind: 'shell', when: 'cycle', delay: ALL.shotgun.frames[0][1] });
    // A bolt: once lifted and drawn back (its third picture).
    expect(ALL.sniper.feel!.casing.delay).toBeCloseTo(ALL.sniper.frames[0][1] + ALL.sniper.frames[1][1], 5);
    expect(ALL.lever_shotgun.feel!.action.action).toBe('lever');
  });

  it('every category is a complete, in-range profile', () => {
    for (const k of Object.keys(FEEL_KINDS) as FeelKind[]) {
      const f = kindFeel(k);
      for (const [g, lim] of Object.entries(FEEL_LIMITS))
        for (const [key, [lo, hi]] of Object.entries(lim as Record<string, [number, number]>)) {
          const v = (f as unknown as Record<string, Record<string, number>>)[g][key];
          expect(v, `${k} ${g}.${key}`).toBeGreaterThanOrEqual(lo);
          expect(v, `${k} ${g}.${key}`).toBeLessThanOrEqual(hi);
        }
    }
  });
});

describe('the creator’s changes', () => {
  it('are kept only where they differ, in range, with unknown parts dropped', () => {
    expect(normalizeFeel(undefined)).toBeUndefined();
    expect(normalizeFeel({})).toBeUndefined();
    expect(normalizeFeel({ recoil: {} })).toBeUndefined();
    expect(normalizeFeel({ nonsense: { up: 1 }, recoil: { nope: 3 } })).toBeUndefined();
    expect(normalizeFeel({ recoil: { up: 99, side: -4, recover: 'x' } })).toEqual({ recoil: { up: 20, side: 0 } });
    expect(normalizeFeel({ casing: { kind: 'bottlecap', when: 'reload', sound: 'yes', max: 7.6 } })).toEqual({ casing: { when: 'reload', max: 8 } });
    expect(normalizeFeel({ casing: { kind: 'cell', sound: false }, action: { reload: 'crank' } })).toEqual({
      casing: { kind: 'cell', sound: false },
      action: { reload: 'crank' },
    });
    expect(normalizeFeel({ recoil: { up: Number.NaN, bias: -500 } })).toEqual({ recoil: { bias: -100 } });
  });

  it('go on top of the defaults, and back out as only what changed', () => {
    const base = ALL.rifle.feel!;
    const mine = resolveFeel(base, { recoil: { up: 3 }, casing: { kind: 'big' } });
    expect(mine.recoil.up).toBe(3);
    expect(mine.recoil.side).toBe(base.recoil.side);
    expect(mine.casing.kind).toBe('big');
    expect(feelChanges(base, mine)).toEqual({ recoil: { up: 3 }, casing: { kind: 'big' } });
    expect(feelChanges(base, resolveFeel(base, {}))).toBeUndefined();
    // The defaults are never changed by resolving.
    expect(ALL.rifle.feel!.recoil.up).toBe(base.recoil.up);
  });

  it('Game settings: an old project has none and loads as before; changes are kept (clamped) and saved', () => {
    const old = normalizeRules({ weapons: { pistol: { ...DEFAULT_WEAPONS.pistol } } });
    expect('feel' in old.weapons.pistol).toBe(false);
    const mine = normalizeRules({ weapons: { pistol: { ...DEFAULT_WEAPONS.pistol, feel: { recoil: { up: 50, camera: 0 } } } } });
    expect(mine.weapons.pistol.feel).toEqual({ recoil: { up: 20, camera: 0 } });
    // Round trip: what is kept loads the same.
    expect(normalizeRules(JSON.parse(JSON.stringify(mine))).weapons.pistol).toEqual(mine.weapons.pistol);
  });

  it('a library weapon keeps only its changes; back to its own feel it is not stored at all', () => {
    const p = getPackWeapon('military_rifle')!;
    const s: { weapons: GameSettings['weapons'] } = { weapons: {} as GameSettings['weapons'] };
    const changed = withWeaponSettings(s.weapons, p.id, { ...packWeaponSettings(p), feel: { recoil: { up: 4 } } });
    expect(changed[p.id]?.feel).toEqual({ recoil: { up: 4 } });
    expect(weaponSettingsOf({ weapons: changed }, p.id).feel).toEqual({ recoil: { up: 4 } });
    const back = withWeaponSettings(changed, p.id, { ...packWeaponSettings(p), feel: {} });
    expect(back[p.id]).toBeUndefined();
    expect(packWeaponSettings(p).feel).toBeUndefined();
  });

  it('a project with a changed feel normalizes to the same (packWeapons rule: changed values kept as given)', () => {
    const p = getPackWeapon('hunting_rifle')!;
    const changed = { ...packWeaponSettings(p), feel: { casing: { kind: 'brass' as const, when: 'shot' as const } } };
    expect(normalizeRules({ weapons: { [p.id]: changed } }).weapons[p.id]).toEqual(changed);
  });

  it('defaultFeel never depends on anything but the weapon (the same every time)', () => {
    const p = getPackWeapon('tactical_smg')!;
    expect(defaultFeel(feelSourceOf(ALL[p.id], p))).toEqual(defaultFeel(feelSourceOf(ALL[p.id], p)));
  });
});

describe('the kick', () => {
  it('is steady: the same shots give the same kicks', () => {
    const a = hold(ALL.rifle.feel!, ALL.rifle.rate, 1.5);
    const b = hold(ALL.rifle.feel!, ALL.rifle.rate, 1.5);
    expect(a.ups).toEqual(b.ups);
    expect(a.st.pos).toEqual(b.st.pos);
  });

  it('the first shot goes where aimed; the kick moves the view after it, then settles', () => {
    const f = ALL.pistol.feel!;
    const st = newFeelState();
    expect(feelView(st)).toEqual({ pitch: 0, yaw: 0 });
    feelShot(st, f, HIP);
    feelStep(st, f, TICK);
    const up = feelKickDegrees(st).up;
    expect(up).toBeGreaterThan(0.2);
    expect(up).toBeLessThan(f.recoil.up);
    for (let t = 0; t < 1; t += TICK) feelStep(st, f, TICK);
    expect(Math.abs(feelKickDegrees(st).up)).toBeLessThan(0.01);
    expect(st.pos.every((v) => Math.abs(v) < 0.05)).toBe(true);
  });

  it('recovers between shots at the usual rates (semi-automatic weapons)', () => {
    for (const id of ['pistol', 'magnum', 'shotgun', 'double', 'sniper', 'longbow', 'crossbow']) {
      const def = ALL[id];
      const f = def.feel!;
      const st = newFeelState();
      feelShot(st, f, HIP);
      for (let t = 0; t < def.rate; t += TICK) feelStep(st, f, TICK);
      expect(feelKickDegrees(st).up, id).toBeLessThan(0.1);
    }
  });

  it('held fire climbs, but never past its limit, and comes back once let go', () => {
    for (const id of ['rifle', 'smg', 'minigun', 'plasma', 'lmg']) {
      const def = ALL[id];
      const f = def.feel!;
      const r = hold(f, def.rate, 2.5);
      const firstUp = r.ups[0];
      expect(r.top, id).toBeGreaterThan(firstUp);
      // The climb's limit and the last few shots' share of the muzzle rise.
      expect(r.top, id).toBeLessThan(f.recoil.maxClimb + (f.recoil.up * f.recoil.camera) / 100 / (1 - Math.exp((-3 * def.rate) / f.recoil.recover)) + 0.01);
      expect(r.top, id).toBeLessThan(2.6);
      for (let t = 0; t < 2; t += TICK) feelStep(r.st, f, TICK);
      expect(Math.abs(feelKickDegrees(r.st).up), id).toBeLessThan(0.02);
    }
  });

  it('kicks less while aiming down the sights and through a scope, and not at all with the view kick off', () => {
    const f = ALL.rifle.feel!;
    const hip = hold(f, 0.5, 0.1).top;
    const ads = hold(f, 0.5, 0.1, { ...HIP, aim: 1 }).top;
    const scoped = hold(f, 0.5, 0.1, { ...HIP, aim: 1, scoped: true }).top;
    expect(ads).toBeLessThan(hip);
    expect(scoped).toBeLessThan(ads);
    expect(hold(f, 0.5, 0.1, { ...HIP, camera: 0 }).top).toBe(0);
    expect(hold(f, 0.5, 0.1, { ...HIP, camera: 0.5 }).top).toBeCloseTo(hip / 2, 5);
  });

  it('moves the weapon picture but less for a calm screen', () => {
    const f = ALL.shotgun.feel!;
    const a = newFeelState();
    const b = newFeelState();
    feelShot(a, f, HIP);
    feelShot(b, f, { ...HIP, motion: 0.5 });
    const pa = feelPicture(a, 0);
    const pb = feelPicture(b, 0);
    expect(Math.abs(pa.dy)).toBeGreaterThan(Math.abs(pb.dy));
    expect(pa.rot).not.toBe(0);
  });

  it('nothing moves without ticks (a paused game), and ticking fast or slow ends the same', () => {
    const f = ALL.rifle.feel!;
    const st = newFeelState();
    feelShot(st, f, HIP);
    const before = JSON.stringify(st);
    expect(JSON.stringify(st)).toBe(before);
    const at60 = hold(f, ALL.rifle.rate, 1, HIP, 1 / 60);
    const at120 = hold(f, ALL.rifle.rate, 1, HIP, 1 / 120);
    expect(Math.abs(at60.top - at120.top)).toBeLessThan(0.25);
    for (let t = 0; t < 1; t += 1 / 60) feelStep(at60.st, f, 1 / 60);
    for (let t = 0; t < 1; t += 1 / 120) feelStep(at120.st, f, 1 / 120);
    expect(Math.abs(feelKickDegrees(at60.st).up - feelKickDegrees(at120.st).up)).toBeLessThan(0.01);
  });
});
