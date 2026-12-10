import { describe, expect, it } from 'vitest';
import { CATEGORIES, fieldsFor, newDesign, normalizeDesign, statsFor } from './def';
import { applyChanges, readEdit, readWeapon, splitLook } from './read';

const BASES = ['knife', 'axe', 'pistol', 'magnum', 'shotgun', 'double', 'rifle', 'smg', 'minigun', 'rocket', 'grenade', 'sniper', 'plasma', 'longbow', 'crossbow'];

describe('weapon design', () => {
  it('every kind works like one of the game weapons and has sane numbers', () => {
    for (const c of CATEGORIES) {
      expect(BASES).toContain(c.base);
      const s = statsFor(c.id);
      expect(s.damage).toBeGreaterThan(0);
      if (c.family === 'melee') expect(s.magazine).toBe(0);
      else expect(s.magazine).toBeGreaterThan(0);
    }
  });

  it('offers only numbers that fit the kind (a battle axe has no magazine; a bow draws)', () => {
    expect(fieldsFor('battle-axe')).not.toContain('magazine');
    expect(fieldsFor('battle-axe')).toContain('heavyDamage');
    expect(fieldsFor('bow')).toContain('draw');
    expect(fieldsFor('assault-rifle')).not.toContain('draw');
    // Full auto / semi-automatic / burst, and aiming down the sights, are offered where the game reads them.
    for (const c of ['smg', 'assault-rifle', 'pistol', 'shotgun', 'energy']) expect(fieldsFor(c), c).toEqual(expect.arrayContaining(['fireMode', 'ads']));
    expect(fieldsFor('knife')).not.toContain('fireMode');
  });

  it('repairs a damaged design and refuses one with no studio id', () => {
    expect(normalizeDesign({ id: 'pistol' }, BASES)).toBeNull();
    expect(normalizeDesign('x', BASES)).toBeNull();
    const d = normalizeDesign({ id: 'ws_a', category: 'nope', base: 'laser', stats: { damage: 1e9, magazine: -4, fireMode: 'zz', tags: ['a', 'a', 3] }, look: { scale: 99 } }, BASES)!;
    expect(d.category).toBe('pistol');
    expect(d.base).toBe('pistol');
    expect(d.stats.damage).toBe(1000);
    expect(d.stats.magazine).toBe(0);
    expect(d.stats.fireMode).toBe('semi');
    expect(d.stats.tags).toEqual(['a']);
    expect(d.look.scale).toBe(3);
    // A good one survives a round trip unchanged.
    const good = newDesign('shotgun', 'Boom', 'ws_boom');
    expect(normalizeDesign(JSON.parse(JSON.stringify(good)), BASES)).toEqual(good);
  });
});

describe('reading a description', () => {
  it('keeps the kind apart from the look', () => {
    expect(splitLook('a shotgun that looks like an alien artifact').look).toBe('alien artifact');
    const r = readWeapon('Create a shotgun that looks like an alien artifact');
    expect(r.design.category).toBe('shotgun');
    expect(r.design.look.words).toContain('alien artifact');
    expect(r.design.base).toBe('shotgun');
  });

  it('reads the numbers words ask for', () => {
    const r = readWeapon('Create a futuristic military assault rifle with high damage, moderate recoil, a 30-round magazine and fast reload speed');
    expect(r.design.category).toBe('assault-rifle');
    const base = statsFor('assault-rifle');
    expect(r.design.stats.damage).toBeGreaterThan(base.damage);
    expect(r.design.stats.magazine).toBe(30);
    expect(r.design.stats.reload).toBeLessThan(base.reload);
    expect(r.design.look.words).toContain('futuristic');
    expect(r.changes.find((c) => c.path === 'stats.damage')?.because).toMatch(/high damage/);
  });

  it('a heavy slow medieval battle axe', () => {
    const r = readWeapon('Create a heavy medieval battle axe with very high damage and slow attack speed');
    expect(r.design.category).toBe('battle-axe');
    const base = statsFor('battle-axe');
    expect(r.design.stats.damage).toBeGreaterThan(base.damage * 1.5);
    expect(r.design.stats.shotsPerSecond).toBeLessThan(base.shotsPerSecond);
    expect(r.design.stats.magazine).toBe(0);
  });

  it('says so when no kind is named, and takes a quoted name', () => {
    const r = readWeapon('something "Widowmaker" with rapid fire');
    expect(r.design.name).toBe('Widowmaker');
    expect(r.notes.join(' ')).toMatch(/pistol/);
  });
});

describe('editing in words', () => {
  const rifle = newDesign('assault-rifle', 'R', 'ws_r');

  it('changes only what was asked, by the amount asked', () => {
    const r = readEdit(rifle, 'Increase damage by 20%');
    expect(r.changes).toHaveLength(1);
    expect(r.changes[0].path).toBe('stats.damage');
    expect(r.changes[0].to).toBeCloseTo(rifle.stats.damage * 1.2, 2);
    expect(r.art).toEqual([]);
    expect(rifle.stats.damage).toBe(statsFor('assault-rifle').damage); // the original is untouched
  });

  it('several changes, each listed, each can be left out', () => {
    const r = readEdit(rifle, 'Make the reload faster, reduce recoil and double the magazine');
    const paths = r.changes.map((c) => c.path).sort();
    // A faster reload takes the reload from empty along, by the same share (it is listed, and can be left out too).
    expect(paths).toEqual(['stats.magazine', 'stats.recoil', 'stats.reload', 'stats.reloadEmpty']);
    const kept = applyChanges(rifle, r.changes.filter((c) => c.path !== 'stats.recoil'));
    expect(kept.stats.recoil).toBe(rifle.stats.recoil);
    expect(kept.stats.magazine).toBe(rifle.stats.magazine * 2);
    expect(kept.stats.reload).toBeLessThan(rifle.stats.reload);
    expect(kept.stats.reloadEmpty / kept.stats.reload).toBeCloseTo(rifle.stats.reloadEmpty / rifle.stats.reload, 1);
  });

  it('the reload from empty: by name, alone, or in step with the reload', () => {
    const base = rifle.stats;
    expect(base.reloadEmpty).toBeGreaterThan(base.reload);
    const own = readEdit(rifle, 'empty reload 3 seconds');
    expect(own.changes.map((c) => [c.path, c.to])).toEqual([['stats.reloadEmpty', 3]]);
    const named = readEdit(rifle, 'make the reload from an empty magazine slower');
    expect(named.changes.map((c) => c.path)).toEqual(['stats.reloadEmpty']);
    expect(named.changes[0].to).toBeGreaterThan(base.reloadEmpty);
    const both = readEdit(rifle, 'reload to 1.2 and empty reload to 2');
    expect(Object.fromEntries(both.changes.map((c) => [c.path, c.to]))).toEqual({ 'stats.reload': 1.2, 'stats.reloadEmpty': 2 });
    // A new weapon described with a fast reload: both reloads faster, the gap kept.
    const fast = readWeapon('a pistol with fast reload').design.stats;
    const pistol = statsFor('pistol');
    expect(fast.reload).toBeLessThan(pistol.reload);
    expect(fast.reloadEmpty / fast.reload).toBeCloseTo(pistol.reloadEmpty / pistol.reload, 1);
    // Exact seconds for a new weapon: the plain reload does not take the empty one's number.
    const exact = readWeapon('an smg, reload 1.2 seconds, empty reload 2.6 seconds').design.stats;
    expect([exact.reload, exact.reloadEmpty]).toEqual([1.2, 2.6]);
  });

  it('changing the look changes no numbers; one animation regenerates alone', () => {
    const look = readEdit(rifle, 'Change the appearance to look like an alien weapon without changing the stats');
    expect(look.changes.every((c) => !c.path.startsWith('stats.'))).toBe(true);
    expect(look.art).toEqual(['look']);
    expect(look.design.look.words).toContain('alien weapon');
    const anim = readEdit(rifle, 'Regenerate the reload animation');
    expect(anim.art).toEqual(['reload']);
    expect(anim.changes).toEqual([]);
  });

  it('absolute words: make it automatic, give it a scope', () => {
    const r = readEdit(newDesign('marksman', 'M', 'ws_m'), 'make it fully automatic and give it a scope');
    expect(r.design.stats.fireMode).toBe('auto');
    expect(r.design.stats.ads.on).toBe(true);
    expect(r.design.stats.ads.zoom).toBeGreaterThanOrEqual(4);
  });

  it('says what it understood when nothing matched', () => {
    expect(readEdit(rifle, 'hmm').notes.join(' ')).toMatch(/Nothing to change/);
  });
});
