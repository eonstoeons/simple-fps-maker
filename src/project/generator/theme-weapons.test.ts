/**
 * The owner: "the weapons that spawn on the map and that the player spawns with need to match the theme, e.g. ancient
 * bows and arrows and ancient melee weapons and swords, sci-fi weapons for sci-fi". With Weapons = Theme, every weapon
 * pickup, its ammunition and the start weapons come from the theme.
 */
import { describe, expect, it } from 'vitest';
import { generateMap, DEFAULT_CONTEXT, type GenOptions } from './index';
import { THEMES } from './themes';
import { themeKit, themeLoadout } from './catalog';
import { WEAPON_AMMO } from '../rules';
import { normalizeProject, serializeProject } from '../normalize';
import { addGenerated } from './project';
import { createProject } from '../defaults';
import type { WeaponId } from '../types';

const ammoOf = (id: string) => WEAPON_AMMO[id as WeaponId] ?? null;

describe('theme weapons', () => {
  for (const theme of THEMES)
    it(`${theme.name}: pickups, ammunition and start weapons all fit the theme`, () => {
      const kit = themeKit(theme);
      const ids = new Set(kit.arms.map((a) => a.id));
      for (const o of [
        { mode: 'campaign', difficulty: 'easy', code: 'K7QM-29XA' },
        { mode: 'campaign', difficulty: 'hard', code: 'BCDE-2345' },
        { mode: 'deathmatch', difficulty: 'medium', code: 'AAAA-AAAA' },
      ] as Partial<GenOptions>[]) {
        const r = generateMap({ ...o, theme: theme.id, size: 'small', weapons: 'theme', music: false });
        const th = r.level.floors[0].things;
        const start = r.level.startWeapons ?? DEFAULT_CONTEXT.startArms;
        for (const w of start) expect(ids.has(w), `${theme.id}: starts with ${w}`).toBe(true);
        const have = new Set([...start, ...th.filter((t) => t.type.startsWith('weapon_')).map((t) => t.type.slice(7))]);
        for (const w of have) expect(ids.has(w), `${theme.id} ${o.mode}: ${w}`).toBe(true);
        const ammo = new Set([...have].map(ammoOf).filter(Boolean));
        for (const t of th.filter((x) => x.type.startsWith('ammo_'))) expect(ammo.has(t.type.slice(5) as never), `${theme.id}: ${t.type}`).toBe(true);
      }
    });

  it('ancient, fantasy and prehistoric: bows, thrown weapons and melee only; the start is a melee weapon and a bow', () => {
    for (const id of ['ancient', 'fantasy', 'prehistoric']) {
      const kit = themeKit(THEMES.find((t) => t.id === id)!);
      for (const a of kit.arms) expect(['bullets', 'shells', 'heavy', 'rockets', 'grenades', 'cells'].includes(a.ammo ?? ''), `${id}: ${a.id}`).toBe(false);
      const start = themeLoadout(kit, DEFAULT_CONTEXT.startArms);
      expect(
        start.some((w) => !ammoOf(w)),
        `${id}: a melee weapon`,
      ).toBe(true);
      expect(
        start.some((w) => ['arrows', 'bolts'].includes(ammoOf(w) ?? '')),
        `${id}: a bow`,
      ).toBe(true);
      expect(start).not.toContain('pistol');
    }
  });

  it('sci-fi: energy weapons with cells; western: revolvers, lever guns and shotguns', () => {
    const sci = themeKit(THEMES.find((t) => t.id === 'scifi')!);
    for (const a of sci.arms) expect(a.ammo === null || a.ammo === 'cells', a.id).toBe(true);
    expect(themeLoadout(sci, DEFAULT_CONTEXT.startArms)).toEqual(['knife', 'energy_pistol']);
    const west = themeKit(THEMES.find((t) => t.id === 'western')!);
    for (const a of west.arms) expect(['pistol', 'rifle', 'smg', 'rocket', 'plasma'].includes(a.id), a.id).toBe(false);
    expect(west.arms.map((a) => a.id)).toEqual(expect.arrayContaining(['lever_rifle', 'lever_shotgun', 'antique_revolver']));
    expect(themeLoadout(west, DEFAULT_CONTEXT.startArms)).toEqual(['bowie_knife', 'antique_revolver']);
  });

  it("My game's and Anything keep the game's start weapons", () => {
    for (const weapons of ['game', 'any'] as const)
      expect(generateMap({ theme: 'ancient', weapons, size: 'small', code: 'K7QM-29XA', music: false }).level.startWeapons).toBeUndefined();
    // A theme whose weapons include the game's own start weapons needs no start weapons of its own.
    expect(generateMap({ theme: 'military', size: 'small', code: 'K7QM-29XA', music: false }).level.startWeapons).toBeUndefined();
  });

  it('a map keeps its start weapons through save and load; unknown ones are dropped and old maps have none', () => {
    const r = generateMap({ theme: 'ancient', size: 'small', code: 'K7QM-29XA', music: false });
    expect(r.level.startWeapons).toEqual(['short_sword', 'shortbow']);
    const { project: p, levelId } = addGenerated(createProject('Test'), r);
    const back = normalizeProject(JSON.parse(serializeProject(p))).project;
    const lv = back.levels.find((l) => l.id === levelId)!;
    expect(lv.startWeapons).toEqual(['short_sword', 'shortbow']);
    const raw = JSON.parse(serializeProject(p));
    raw.levels.find((l: { id: string }) => l.id === lv.id).startWeapons = ['short_sword', 'no_such_weapon', 7];
    expect(normalizeProject(raw).project.levels.find((l) => l.id === lv.id)!.startWeapons).toEqual(['short_sword']);
    expect(back.levels.find((l) => l.id !== lv.id)?.startWeapons).toBeUndefined();
  });
});
