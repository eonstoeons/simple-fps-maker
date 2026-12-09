/**
 * WPV (owner, 2026-12-09: "make the weapon fix apply to generated campaigns and their missions also"): campaign
 * missions are made by the map generator in campaign mode (build.ts → generateMap), so they get the same weapons:
 * by category and weight from each mission's code, automatic weapons and machine guns regularly, more with more
 * fighting, never the same set on every mission.
 */
import { describe, expect, it } from 'vitest';
import { createProject } from '../defaults';
import { isFoe } from '../rules';
import { isAutomatic, weaponCategory } from '../generator/weaponMix';
import { planCampaign } from './bible';
import { buildCampaign } from './build';
import { STUB_STORY } from './storyEntry';

function missions(genre: 'military' | 'zombie' | 'urban', seed: string) {
  const { bible } = planCampaign({ length: 5, genre, seed }, STUB_STORY);
  const r = buildCampaign(createProject('Weapons'), bible, { story: STUB_STORY });
  return r.record.built.map((b) => {
    const l = r.project.levels.find((x) => x.id === b.levelId)!;
    const things = l.floors.flatMap((f) => f.things);
    const ids = things.filter((t) => t.type.startsWith('weapon_')).map((t) => t.type.slice(7));
    return { ids, foes: things.filter((t) => isFoe(t)).length };
  });
}

describe('WPV: campaign missions get the varied, scaled weapons', () => {
  for (const [genre, seed] of [
    ['military', 'CWPN-MIL'],
    ['zombie', 'CWPN-ZOM'],
    ['urban', 'CWPN-URB'],
  ] as const)
    it(`a 5-mission ${genre} campaign: weapons on every mission, automatic ones on each, machine guns on most, varied sets`, () => {
      const ms = missions(genre, seed);
      expect(ms).toHaveLength(5);
      for (const [k, m] of ms.entries()) {
        expect(m.ids.length, `mission ${k + 1}`).toBeGreaterThanOrEqual(2);
        expect(m.ids.some((id) => isAutomatic(id)), `mission ${k + 1}: ${m.ids}`).toBe(true);
        // Not handed out twice: launchers and pistols.
        for (const c of ['explosive', 'sidearm'])
          expect(m.ids.filter((id) => weaponCategory(id) === c).length, `mission ${k + 1} ${c}`).toBeLessThanOrEqual(c === 'sidearm' ? 2 : 1);
      }
      expect(ms.filter((m) => m.ids.some((id) => weaponCategory(id) === 'mg')).length).toBeGreaterThanOrEqual(3);
      expect(new Set(ms.map((m) => [...new Set(m.ids)].sort().join())).size).toBeGreaterThanOrEqual(4);
      // More fighting, more weapons: the mission with the most enemies has at least as many as the one with the fewest.
      const byFoes = [...ms].sort((a, b) => a.foes - b.foes);
      expect(byFoes[byFoes.length - 1].ids.length).toBeGreaterThanOrEqual(byFoes[0].ids.length);
    }, 120_000);
});
