/**
 * GF: the owner: "if the entire generation is set to random including the theme just make the weapons random for
 * that". With the theme left to chance (theme 'random', Surprise me or sfm.randomMap picking it, Endless with any
 * theme) and Weapons = Theme, the map's weapons and the start weapons are a random mix from every theme, picked by
 * the code; the ammunition follows them; the start always has something that shoots.
 */
import { describe, expect, it } from 'vitest';
import { generateMap, DEFAULT_CONTEXT, type GenOptions } from './index';
import { THEMES } from './themes';
import { themeKit } from './catalog';
import { randomOptions } from './randomize';
import { endlessStep, ENDLESS_DEFAULTS } from '../endless';
import { WEAPON_AMMO } from '../rules';
import type { WeaponId } from '../types';

const ammoOf = (id: string) => WEAPON_AMMO[id as WeaponId] ?? null;
const CODES = ['K7QM-29XA', 'BCDE-2345', 'AAAA-AAAA', 'RAND-0001', 'ZZ9P-LURL', 'MIXW-0042'];

function weaponsOf(o: Partial<GenOptions>) {
  const r = generateMap({ size: 'small', music: false, ...o });
  const th = r.level.floors[0].things;
  const start = r.level.startWeapons ?? DEFAULT_CONTEXT.startArms;
  const placed = th.filter((t) => t.type.startsWith('weapon_')).map((t) => t.type.slice(7));
  return { r, start, placed, all: new Set([...start, ...placed]), ammo: th.filter((t) => t.type.startsWith('ammo_')).map((t) => t.type.slice(5)) };
}

/** Whether one hand-made theme has every one of these weapons. */
const oneTheme = (ids: Set<string>) => THEMES.some((t) => [...ids].every((w) => themeKit(t).arms.some((a) => a.id === w)));

describe('GF: weapons when the theme is left to chance', () => {
  it("theme 'random': weapons from more than one theme across a few codes, ammunition that fits them, a start that shoots", () => {
    const union = new Set<string>();
    let mixedMaps = 0;
    for (const code of CODES) {
      const w = weaponsOf({ theme: 'random', weapons: 'theme', code });
      expect(w.r.ok, `${code}: ${w.r.check.failures[0]}`).toBe(true);
      for (const id of w.all) union.add(id);
      if (!oneTheme(w.all)) mixedMaps++;
      // Fair: a melee weapon and an easy one that shoots from the start (the game gives it two pickups' worth of ammunition).
      expect(w.start.filter((id) => !ammoOf(id)).length, `${code}: starts with ${w.start.join(', ')}`).toBe(1);
      expect(
        w.start.some((id) => ['bullets', 'cells', 'arrows', 'bolts'].includes(ammoOf(id) ?? '')),
        `${code}: starts with ${w.start.join(', ')}`,
      ).toBe(true);
      expect(w.placed.length, `${code}: weapons on the map`).toBeGreaterThan(0);
      // Ammunition follows the weapons.
      const fits = new Set([...w.all].map(ammoOf).filter(Boolean));
      for (const a of w.ammo) expect(fits.has(a as never), `${code}: ammo_${a}`).toBe(true);
    }
    expect(oneTheme(union), [...union].join(', ')).toBe(false);
    expect(mixedMaps).toBeGreaterThanOrEqual(CODES.length / 2);
  });

  it('the same code makes the same map; another code other weapons', () => {
    const a = generateMap({ theme: 'random', weapons: 'theme', size: 'small', code: 'SAME-0001', music: false });
    const b = generateMap({ theme: 'random', weapons: 'theme', size: 'small', code: 'SAME-0001', music: false });
    expect(JSON.stringify(b.level)).toBe(JSON.stringify(a.level));
    const starts = new Set(CODES.map((code) => weaponsOf({ theme: 'random', code }).start.join('+')));
    expect(starts.size).toBeGreaterThan(1);
  });

  it('a theme picked on purpose keeps its own weapons; a theme left to chance mixes them', () => {
    for (const theme of ['ancient', 'scifi', 'western']) {
      const kit = themeKit(THEMES.find((t) => t.id === theme)!);
      const plain = weaponsOf({ theme, code: 'K7QM-29XA' });
      const picked = weaponsOf({ theme, code: 'K7QM-29XA', themeByChance: false });
      expect(JSON.stringify(picked.r.level)).toBe(JSON.stringify(plain.r.level));
      for (const w of plain.all)
        expect(
          kit.arms.some((a) => a.id === w),
          `${theme}: ${w}`,
        ).toBe(true);
    }
    const chance = CODES.map((code) => weaponsOf({ theme: 'ancient', themeByChance: true, code }));
    const ancient = themeKit(THEMES.find((t) => t.id === 'ancient')!);
    expect(chance.some((w) => [...w.all].some((id) => !ancient.arms.some((a) => a.id === id)))).toBe(true);
  });

  it("My game's and Anything stay as they were with the Random theme", () => {
    for (const weapons of ['game', 'any'] as const)
      for (const code of CODES.slice(0, 3)) {
        expect(weaponsOf({ theme: 'random', weapons, code }).r.level.startWeapons).toBeUndefined();
        const a = generateMap({ theme: 'random', weapons, code, size: 'small', music: false });
        const b = generateMap({ theme: 'random', weapons, code, size: 'small', music: false, themeByChance: true });
        expect(JSON.stringify(b.level)).toBe(JSON.stringify(a.level));
      }
  });

  it('Surprise me, sfm.randomMap and Endless: left to chance unless the theme is locked or chosen', () => {
    expect(randomOptions({ code: 'SURP-0001' }, [], 20).themeByChance).toBe(true);
    expect(randomOptions({ code: 'SURP-0001', theme: 'horror' }, ['theme'], 20).themeByChance).toBe(false);
    expect(randomOptions({ code: 'SURP-0001', theme: 'random' }, ['theme'], 20).theme).toBe('random');
    // Surprise me's map with Weapons = Theme: a random mix (the start is not the picked theme's own start).
    const o = randomOptions({ code: 'SURP-0002', weapons: 'theme' }, ['weapons'], 20);
    const mixed = generateMap({ ...o, size: 'small', music: false });
    const themed = generateMap({ ...o, themeByChance: false, size: 'small', music: false });
    expect(JSON.stringify(mixed.level.floors[0].things.filter((t) => t.type.startsWith('weapon_')))).not.toBe(
      JSON.stringify(themed.level.floors[0].things.filter((t) => t.type.startsWith('weapon_'))),
    );
    expect(endlessStep({ ...ENDLESS_DEFAULTS, on: true, themes: [] }, 'RUNX-0001', 0).themeByChance).toBe(true);
    expect(endlessStep({ ...ENDLESS_DEFAULTS, on: true, themes: ['military'] }, 'RUNX-0001', 0).themeByChance).toBe(false);
  });
});
