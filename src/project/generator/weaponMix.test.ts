/**
 * WPV (owner brief 2026-12-09, weapon variety, spawn frequency and progression): which weapons a generated map hands
 * out (weaponMix.ts) and how many (populate.ts). Unit: categories, weights and rules; maps: scaling with the fighting,
 * machine guns and automatic weapons regularly, early automatic weapons, no same weapon close together, horde variety,
 * health with the extra weapons (and vials with Breadcrumbs on), the same code the same map.
 */
import { describe, expect, it } from 'vitest';
import { allThemes, themeKit, type Arm } from './catalog';
import { generateMap, type GenOptions } from './index';
import { hash } from './populate';
import { AUTOMATIC, chooseKinds, chooseSecretArm, isAutomatic, REPEAT_GAP, spreadArms, weaponCategory, type MixLeanings } from './weaponMix';

const mix = (seed: string, extra: Partial<MixLeanings> = {}): MixLeanings => ({ seed: (k) => hash(`${k}${seed}`), open: 0.2, crowd: 0.5, ...extra });
const armsOf = (theme: string) => themeKit(allThemes().find((t) => t.id === theme)!).arms as Arm[];
const SEEDS = Array.from({ length: 60 }, (_, k) => `S${k}`);

describe('WPV: weapon categories and the mix', () => {
  it('categories: the game\u2019s own weapons and pack weapons by their kind, group and base', () => {
    expect(weaponCategory('knife')).toBe('melee');
    expect(weaponCategory('minigun')).toBe('mg');
    expect(weaponCategory('rocket')).toBe('explosive');
    expect(weaponCategory('sniper')).toBe('precision');
    expect(weaponCategory('double')).toBe('shotgun');
    expect(weaponCategory('crossbow')).toBe('bow');
    expect(isAutomatic('smg')).toBe(true);
    expect(isAutomatic('plasma')).toBe(true);
    expect(isAutomatic('shotgun')).toBe(false);
    // Every military weapon has a category; its arsenal has machine guns, automatic rifles and SMGs.
    const cats = new Set(armsOf('military').map((a) => weaponCategory(a.id)));
    for (const c of ['mg', 'rifle', 'smg', 'shotgun', 'precision', 'explosive', 'sidearm']) expect(cats.has(c as never), c).toBe(true);
  });

  it('the kinds: weakest first, one explosive at most and in the later half, a machine gun and an automatic early', () => {
    const offer = armsOf('military').filter((a) => a.tier >= 2);
    const sets = new Set<string>();
    let mg = 0;
    for (const s of SEEDS) {
      const types = chooseKinds(offer, 5, mix(s));
      expect(types).toHaveLength(5);
      expect(new Set(types).size).toBe(5);
      expect(types.filter((a) => weaponCategory(a.id) === 'explosive').length, s).toBeLessThanOrEqual(1);
      expect(types.slice(0, 2).some((a) => weaponCategory(a.id) === 'explosive'), s).toBe(false);
      expect(types.slice(0, 2).some((a) => isAutomatic(a.id)), `${s}: ${types.map((a) => a.id)}`).toBe(true);
      if (types.some((a) => weaponCategory(a.id) === 'mg')) mg++;
      // No category more than twice in five.
      const per = new Map<string, number>();
      for (const a of types) per.set(weaponCategory(a.id), (per.get(weaponCategory(a.id)) ?? 0) + 1);
      expect(Math.max(...per.values()), s).toBeLessThanOrEqual(2);
      sets.add(types.map((a) => a.id).join());
      // The same seed: the same kinds.
      expect(chooseKinds(offer, 5, mix(s)).map((a) => a.id)).toEqual(types.map((a) => a.id));
    }
    expect(mg).toBe(SEEDS.length);
    expect(sets.size, 'different maps, different sets').toBeGreaterThanOrEqual(SEEDS.length * 0.8);
  });

  it('open maps lean to precision rifles, close ones to shotguns; crowds to automatic weapons', () => {
    const offer = armsOf('military').filter((a) => a.tier >= 2);
    const count = (o: Partial<MixLeanings>, f: (a: Arm) => boolean) =>
      SEEDS.reduce((n, s) => n + chooseKinds(offer, 4, mix(s, o)).filter(f).length, 0);
    const precise = (a: Arm) => weaponCategory(a.id) === 'precision';
    const shot = (a: Arm) => weaponCategory(a.id) === 'shotgun';
    expect(count({ open: 0.8 }, precise)).toBeGreaterThan(count({ open: 0 }, precise));
    expect(count({ open: 0 }, shot)).toBeGreaterThan(count({ open: 0.8 }, shot));
    const auto = (a: Arm) => AUTOMATIC.has(weaponCategory(a.id));
    expect(count({ crowd: 2 }, auto)).toBeGreaterThanOrEqual(count({ crowd: 0 }, auto));
  });

  it('the secret weapon: a strong one not handed out on the way, varied', () => {
    const arms = armsOf('military');
    const offer = arms.filter((a) => a.tier >= 2);
    const got = new Set<string>();
    for (const s of SEEDS) {
      const types = chooseKinds(offer, 4, mix(s));
      const sec = chooseSecretArm(arms, types, undefined, mix(s))!;
      expect(sec.tier).toBeGreaterThanOrEqual(3);
      expect(types).not.toContain(sec);
      got.add(sec.id);
    }
    expect(got.size).toBeGreaterThanOrEqual(5);
  });

  it('horde and deathmatch sets: by weight, one explosive at most, a different set from map to map', () => {
    const strong = armsOf('military').filter((a) => a.tier >= 3);
    const sets = new Set<string>();
    for (const s of SEEDS) {
      const out = spreadArms(strong, 3, mix(s), 'strong');
      expect(out).toHaveLength(3);
      expect(out.filter((a) => weaponCategory(a.id) === 'explosive').length).toBeLessThanOrEqual(1);
      sets.add(out.map((a) => a.id).join());
    }
    expect(sets.size).toBeGreaterThanOrEqual(SEEDS.length * 0.7);
    // Fewer arms than asked: all of them, none twice.
    expect(spreadArms(strong.slice(0, 2), 3, mix('x'), 'k')).toHaveLength(2);
  });
});

const things = (o: Partial<GenOptions>) => generateMap({ music: false, size: 'medium', mode: 'campaign', ...o }).level.floors.flatMap((f) => f.things);
const weapons = (o: Partial<GenOptions>) => things(o).filter((t) => t.type.startsWith('weapon_'));

describe('WPV: weapons on generated maps', () => {
  const CODES = ['WPVT-0001', 'WPVT-0002', 'WPVT-0003', 'WPVT-0004', 'WPVT-0005', 'WPVT-0006'];

  it('scale with the fighting: heavy enemy density more weapons than sparse, large maps more than small', () => {
    let sparse = 0;
    let heavy = 0;
    for (const code of CODES) {
      sparse += weapons({ code, theme: 'military', enemyDensity: 'sparse' }).length;
      heavy += weapons({ code, theme: 'military', enemyDensity: 'heavy' }).length;
    }
    expect(heavy).toBeGreaterThan(sparse * 1.2);
    const small = CODES.slice(0, 3).reduce((n, code) => n + weapons({ code, theme: 'military', size: 'small', enemyDensity: 'sparse' }).length, 0);
    const large = CODES.slice(0, 3).reduce((n, code) => n + weapons({ code, theme: 'military', size: 'large', enemyDensity: 'heavy' }).length, 0);
    expect(large).toBeGreaterThan(small * 2.5);
    // A small sparse map is not overloaded: on the way, about six for ten enemies (two at least), and a secret closet's.
    for (const code of CODES) {
      const ts = things({ code, theme: 'military', size: 'small', enemyDensity: 'sparse' });
      const foes = ts.filter((t) => t.type.startsWith('enemy_')).length;
      expect(ts.filter((t) => t.type.startsWith('weapon_')).length, `${code}: ${foes} enemies`).toBeLessThanOrEqual(Math.max(2, Math.ceil(foes * 0.6)) + 1);
    }
  }, 60_000);

  it('machine guns and automatic weapons regularly; no same weapon close together; the same code, the same weapons', () => {
    let mg = 0;
    for (const code of CODES) {
      const ws = weapons({ code, theme: 'military' });
      const ids = ws.map((t) => t.type.slice(7));
      expect(ids.some((id) => isAutomatic(id)), code).toBe(true);
      if (ids.some((id) => weaponCategory(id) === 'mg')) mg++;
      for (const [k, a] of ws.entries())
        for (const b of ws.slice(k + 1))
          if (a.type === b.type) expect(Math.hypot(a.x - b.x, a.y - b.y), `${code} ${a.type}`).toBeGreaterThanOrEqual(REPEAT_GAP * 0.5);
      expect(weapons({ code, theme: 'military' }).map((t) => `${t.type}@${t.x},${t.y}`)).toEqual(ws.map((t) => `${t.type}@${t.x},${t.y}`));
    }
    expect(mg).toBeGreaterThanOrEqual(CODES.length - 1);
  }, 60_000);

  it('horde maps: a different set of weapons from code to code (was the same for every map of a theme)', () => {
    const sets = new Set(CODES.map((code) => [...new Set(weapons({ code, theme: 'military', mode: 'horde', size: 'small' }).map((t) => t.type))].sort().join()));
    expect(sets.size).toBeGreaterThanOrEqual(4);
  }, 60_000);

  it('health keeps pace with the extra weapons, and Breadcrumbs adds vials', () => {
    for (const code of CODES.slice(0, 3)) {
      const plain = things({ code, theme: 'horror', size: 'large', enemyDensity: 'heavy' });
      const crumbs = things({ code, theme: 'horror', size: 'large', enemyDensity: 'heavy', breadcrumbs: true });
      const n = (ts: typeof plain, re: RegExp) => ts.filter((t) => re.test(t.type)).length;
      expect(n(plain, /^pickup_(health|medkit)$/), code).toBeGreaterThan(0);
      expect(n(crumbs, /^pickup_vial$/), code).toBeGreaterThan(n(plain, /^pickup_vial$/));
    }
  }, 60_000);
});
