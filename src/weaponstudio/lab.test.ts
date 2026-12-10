/** The balance lab: its numbers are the game's (real fire, reloads, spread, falloff, armor), and it leaves no trace. */
import { describe, expect, it } from 'vitest';
import { PROJECT_WEAPON_LIST } from '../assets/weaponPacks';
import { newDesign, type WeaponDesign } from './def';
import { runBalanceLab, type LabResult } from './lab';

const design = (cat: string, over: Partial<WeaponDesign['stats']> = {}) => {
  const d = newDesign(cat, cat, `ws_lab_${cat}`);
  d.stats = { ...d.stats, ...over };
  return d;
};
const by = (r: LabResult[]) => Object.fromEntries(r.map((x) => [x.target, x])) as Record<LabResult['target'], LabResult>;

describe('balance lab', () => {
  it('an assault rifle held on a target: the game\'s rate with reloads, nearly every round on target, and armor slows the kill', () => {
    const t0 = Date.now();
    const r = by(runBalanceLab(design('assault-rifle')));
    const ms = Date.now() - t0;
    expect(Object.keys(r)).toEqual(['near', 'mid', 'far', 'moving', 'armored']);
    // 10 a second, 30 a magazine, 2.1 s to reload from empty: the first magazine and most of a second in 8 s.
    expect(r.mid.shots).toBeGreaterThanOrEqual(45);
    expect(r.mid.shots).toBeLessThanOrEqual(62);
    expect(r.mid.hits / r.mid.fired).toBeGreaterThan(0.8);
    // 11 damage a round (85% to 115%).
    expect(r.mid.damage / r.mid.hits).toBeGreaterThan(11 * 0.85 - 0.5);
    expect(r.mid.damage / r.mid.hits).toBeLessThan(11 * 1.15 + 0.5);
    expect(r.mid.ttk).not.toBeNull();
    expect(r.mid.ttk!).toBeLessThan(1.6);
    // Armor takes a third of each hit while it lasts: the same hits do less, and the kill takes longer.
    expect(r.armored.damage).toBeLessThan(r.mid.damage);
    expect(r.armored.ttk!).toBeGreaterThan(r.mid.ttk!);
    // Spread tells far away.
    expect(r.far.hits / r.far.fired).toBeLessThanOrEqual(r.near.hits / r.near.fired);
    expect(ms).toBeLessThan(20_000);
  }, 60_000);

  it('a shotgun falls off with distance; a semi-automatic sniper fires at its own rate', () => {
    const s = by(runBalanceLab(design('shotgun')));
    expect(s.near.dps).toBeGreaterThan(s.far.dps * 2);
    const sn = by(runBalanceLab(design('sniper')));
    // 0.77 a second, 5 a magazine, 3 s to reload from empty: at most 6 or 7 shots in 8 s, each a heavy hit.
    expect(sn.mid.shots).toBeGreaterThanOrEqual(4);
    expect(sn.mid.shots).toBeLessThanOrEqual(7);
    expect(sn.mid.ttk).not.toBeNull();
  }, 120_000);

  it('a slow energy shot misses a target walking across more than one standing still', () => {
    const r = by(runBalanceLab(design('energy', { projectileSpeed: 12 })));
    expect(r.mid.hits).toBeGreaterThan(0);
    expect(r.moving.hits / r.moving.fired).toBeLessThan(r.mid.hits / r.mid.fired);
  }, 60_000);

  it('a knife is tried in reach; a bow is drawn and loosed; a burning weapon counts its burn', () => {
    const k = by(runBalanceLab(design('knife')));
    expect(Object.keys(k)).toEqual(['near', 'moving', 'armored']);
    expect(k.near.hits).toBeGreaterThan(3);
    const b = by(runBalanceLab(design('bow')));
    expect(b.mid.shots).toBeGreaterThanOrEqual(3);
    expect(b.mid.hits).toBeGreaterThan(0);
    const plain = by(runBalanceLab(design('energy', { dotDamage: 0 })));
    const burns = by(runBalanceLab(design('energy', { dotDamage: 12, dotSeconds: 4 })));
    expect(burns.mid.damage).toBeGreaterThan(plain.mid.damage);
  }, 180_000);

  it('leaves the game\'s list of project weapons exactly as it was', () => {
    const before = [...PROJECT_WEAPON_LIST];
    runBalanceLab(design('pistol'), { seconds: 1 });
    expect([...PROJECT_WEAPON_LIST]).toEqual(before);
  }, 30_000);
});
