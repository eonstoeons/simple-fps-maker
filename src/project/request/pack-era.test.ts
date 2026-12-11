/**
 * DESC + ERA: the game pack window's description (applyToPack, its checks, further campaigns) and weapons that fit
 * the world's era (a world's own weapons always fit its own era; only borrowed ones are left out).
 */
import { describe, expect, it } from 'vitest';
import { createProject } from '../defaults';
import { WEAPON_AMMO } from '../rules';
import { planCampaign } from '../campaigngen/bible';
import { buildCampaign } from '../campaigngen/build';
import { STUB_STORY } from '../campaigngen/storyEntry';
import { WORLDS } from '../campaigngen/worlddata';
import { themeById, themeKit } from '../generator/catalog';
import { armsForEra, eraOfTech, fitsEra } from '../generator/eraArms';
import { campaignSettingsFor } from '../pack/generate';
import { DEFAULT_PACK_OPTIONS, normalizePackOptions } from '../pack/save';
import type { GamePack } from '../pack/types';
import { applyToPack } from './apply';
import { checkPackParts, scanLevels, type CheckLine } from './check';
import { extraCampaign } from './extra';
import { interpret } from './interpret';

describe('ERA: weapons that fit the era', () => {
  it('old worlds hand out no firearms, black powder keeps early guns, modern keeps everything', () => {
    expect(fitsEra('bullets', 'old')).toBe(false);
    expect(fitsEra('shells', 'old')).toBe(false);
    expect(fitsEra(null, 'old')).toBe(true);
    expect(fitsEra('bullets', 'powder')).toBe(true);
    expect(fitsEra('rockets', 'powder')).toBe(false);
    expect(fitsEra('cells', 'modern')).toBe(true);
    expect(fitsEra('cells', undefined)).toBe(true);
  });

  it("every genre's own weapons are kept in every era of its own (nothing removed from its kit)", () => {
    for (const [id, g] of Object.entries(WORLDS))
      for (const e of g.eras) {
        const t = themeById(id);
        if (!t) continue;
        const arms = themeKit(t).arms;
        const own = new Set(arms.map((a) => a.id));
        expect(armsForEra(arms, eraOfTech(e.tech), arms, own).map((a) => a.id), `${id} in ${e.id}`).toEqual(arms.map((a) => a.id));
      }
  });

  it('fantasy has thrown and slung weapons of its own', () => {
    const ids = themeKit(themeById('fantasy')!).arms.map((a) => a.id);
    expect(ids).toContain('shepherds_sling');
  });

  it('a fantasy campaign built end to end hands out no firearms, explosives or energy weapons', () => {
    const { bible } = planCampaign({ length: 3, genre: 'fantasy', seed: 'ERA-FANTASY' }, STUB_STORY);
    const r = buildCampaign(createProject('Era'), bible, { story: STUB_STORY });
    const scan = scanLevels(
      r.project,
      r.record.built.map((b) => b.levelId),
    );
    const all = scan.weapons.flat();
    expect(all.length).toBeGreaterThan(0);
    const kit = themeKit(themeById('fantasy')!).arms;
    const era = eraOfTech(bible.world.tech?.level);
    const ownAmmo = new Set(kit.map((a) => a.ammo));
    for (const w of all) {
      const ammo = (WEAPON_AMMO as Record<string, string | null>)[w] ?? null;
      // Its own weapon, or a borrowed one of the era that shoots what the fantasy weapons shoot.
      expect(kit.some((a) => a.id === w) || (fitsEra(ammo, era) && (!ammo || ownAmmo.has(ammo as never))), `${w} (${ammo}) in ${era}`).toBe(true);
      expect(fitsEra(ammo, 'powder'), w).toBe(true);
    }
  });
});

describe('DESC: the game pack window', () => {
  const desc =
    'A sci-fi horror game called "Deep Signal": a 6-map campaign about a crew stranded on a mining station, 3 horde maps and 2 deathmatch arenas, co-op, no music.';

  it('sets the pack parts, the campaign count and the title from the description', () => {
    const it0 = interpret(desc, { mode: 'pack' });
    const a = applyToPack(DEFAULT_PACK_OPTIONS, it0);
    expect(a.options.horde).toBe(3);
    expect(a.options.deathmatch).toBe(2);
    expect(a.options.campaign.coop).toBe(true);
    expect(a.options.music).toBe(false);
    expect(a.options.campaign.count).toBe(6);
    expect(a.options.title).toBe('Deep Signal');
    expect(a.options.brief?.text).toBe(desc);
    expect(a.changed.length).toBeGreaterThan(0);
  });

  it('a choice made in the window wins, and the clash is said', () => {
    const it0 = interpret(desc, { mode: 'pack' });
    const a = applyToPack({ ...DEFAULT_PACK_OPTIONS, horde: 5 }, it0, { touched: new Set(['horde', 'campaign.count']) });
    expect(a.options.horde).toBe(5);
    expect(a.options.campaign.count).toBe(DEFAULT_PACK_OPTIONS.campaign.count);
    expect(a.kept.some((k) => /Horde maps/.test(k))).toBe(true);
  });

  it('an unticked item is left out', () => {
    const it0 = interpret(desc, { mode: 'pack' });
    const horde = it0.requirements.find((r) => r.id.startsWith('pack:') && r.id.includes('horde'))!;
    expect(horde).toBeTruthy();
    const a = applyToPack(DEFAULT_PACK_OPTIONS, it0, { dropped: new Set([horde.id]) });
    expect(a.options.horde).toBe(DEFAULT_PACK_OPTIONS.horde);
  });

  it('packs without a description read and plan exactly as before (no brief, no tune)', () => {
    const o = normalizePackOptions(JSON.parse(JSON.stringify(DEFAULT_PACK_OPTIONS)));
    expect('brief' in o).toBe(false);
    expect('tune' in o).toBe(false);
    expect(campaignSettingsFor(o)).toEqual({
      length: o.campaign.count,
      genre: campaignSettingsFor(o).genre,
      genre2: campaignSettingsFor(o).genre2,
      seed: o.seed,
      story: 0.6,
      documents: 0.5,
      mapSize: o.size,
      difficulty: o.campaign.difficulty,
      // GAMEPLAY (owner, 2026-12-11): a pack's campaign is always gameplay only (no story written).
      gameplayOnly: true,
    });
  });

  it('a description kept with the pack options survives saving and loading', () => {
    const a = applyToPack(DEFAULT_PACK_OPTIONS, interpret('A dark horror campaign with lots of documents, 2 horde maps.', { mode: 'pack' }));
    const back = normalizePackOptions(JSON.parse(JSON.stringify(a.options)));
    expect(back.brief?.text).toBe(a.options.brief?.text);
    expect(back.tune).toEqual(a.options.tune);
    expect(campaignSettingsFor(back).brief?.text).toBe(a.options.brief?.text);
  });

  it('checks the built pack: counts, co-op and music', () => {
    const lines: CheckLine[] = [
      { id: 'pack:3 horde maps', label: '3 horde maps', status: 'unchecked', how: '' },
      { id: 'pack:2 deathmatch arenas', label: '2 deathmatch arenas', status: 'unchecked', how: '' },
      { id: 'pack:coop', label: 'Co-op', status: 'unchecked', how: '' },
      { id: 'pack:music', label: 'No music', status: 'unchecked', how: '' },
    ];
    const map = { levelId: 'l', theme: 't', place: 'p', code: 'c' };
    const pack = {
      horde: [map, map],
      deathmatch: [map, map],
      team: [],
      campaign: { coop: true },
      options: { ...DEFAULT_PACK_OPTIONS, music: false },
    } as unknown as GamePack;
    const out = checkPackParts(lines, pack);
    expect(out.map((l) => l.status)).toEqual(['partly', 'done', 'done', 'done']);
  });

  it('a further campaign the description asked for is planned with its own length, seed and title', () => {
    const it0 = interpret('A 4-map western campaign, then a separate 3-map bonus campaign.', { mode: 'campaign' });
    expect(it0.campaigns).toHaveLength(2);
    const { bible } = planCampaign({ length: 4, genre: 'western', seed: 'EXTRA-1' }, STUB_STORY);
    const eb = extraCampaign(bible, it0.campaigns[1], 0);
    expect(eb.outline).toHaveLength(3);
    expect(eb.settings.seed).not.toBe(bible.settings.seed);
    expect(eb.plan.title).toMatch(/Bonus Campaign$/);
  });
});
