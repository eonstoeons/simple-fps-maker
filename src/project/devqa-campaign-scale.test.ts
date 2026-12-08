/**
 * DEVQA: the campaign planner at the owner's largest size (100 missions): how long planning and writing take and how big
 * the saved bible gets; and DQA-1 (world naming looped for ever when a name template held a forbidden word, e.g.
 * "the {root} Vault"): every name now comes back, quickly, without the forbidden word.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { Rng } from '../music/rng';
import { Namer, hasForbidden } from './campaigngen/names';
import { planCampaign, writeAll } from './campaigngen/bible';

describe('DEVQA: campaign planner at 100 missions', () => {
  const rows: string[] = [];
  afterAll(() => console.log(`[DQA] campaign scale\n${rows.join('\n')}`));

  it('DQA-1: a name from a template holding a forbidden word comes back at once, without it', () => {
    const n = new Namer(new Rng(12345));
    const t = performance.now();
    const names = ['the {root} Vault', 'the {root} Data Vault', 'the {word} Combine Holdings', 'the {root} Vaults'].flatMap((tpl) => [
      n.from(tpl, 'old'),
      n.from(tpl, 'future'),
    ]);
    rows.push(`DQA-1 names: ${names.join(', ')} (${Math.round(performance.now() - t)} ms)`);
    expect(performance.now() - t).toBeLessThan(2000);
    for (const x of names) expect(hasForbidden(x), x).toBeNull();
    expect(new Set(names.map((x) => x.toLowerCase())).size, 'all different').toBe(names.length);
  });

  for (const genre of ['zombie', 'horror', 'fantasy', 'scifi', 'random'] as const) {
    it(`${genre}: 100 missions planned and written in reasonable time and size`, () => {
      const t0 = performance.now();
      const { bible } = planCampaign({ length: 100, genre, seed: `DQA-${genre}` });
      const t1 = performance.now();
      const written = writeAll(bible);
      const t2 = performance.now();
      const bibleBytes = JSON.stringify(bible).length;
      const storyBytes = JSON.stringify(written.stories).length;
      rows.push(
        `${genre}: missions ${bible.outline.length}, plan ${Math.round(t1 - t0)} ms, write ${Math.round(t2 - t1)} ms, bible ${(bibleBytes / 1024).toFixed(0)} KB, stories ${(storyBytes / 1024).toFixed(0)} KB`,
      );
      expect(bible.outline.length).toBe(100);
      expect(t2 - t0, 'plan + write under 20 s').toBeLessThan(20_000);
      expect(bibleBytes + storyBytes, 'bible + stories under 8 MB').toBeLessThan(8 * 1024 * 1024);
    }, 120_000);
  }

  it('DQA-1: 480 small campaigns (12 genres x 40 seeds) all plan, quickly, with no forbidden place names', () => {
    const t = performance.now();
    const bad: string[] = [];
    for (const genre of [
      'zombie',
      'horror',
      'military',
      'scifi',
      'fantasy',
      'ancient',
      'industrial',
      'postapoc',
      'urban',
      'western',
      'hell',
      'wilderness',
    ] as const)
      for (let s = 0; s < 40; s++) {
        const { bible } = planCampaign({ length: 8, genre, seed: `S${s}` });
        const text = JSON.stringify((bible as unknown as { world?: { places?: { name: string }[] } }).world?.places?.map((p) => p.name) ?? []);
        const f = hasForbidden(text);
        if (f) bad.push(`${genre}/S${s}: ${f}`);
      }
    rows.push(`480 small campaigns: ${Math.round(performance.now() - t)} ms, forbidden place names: ${bad.length}`);
    expect(bad).toEqual([]);
  }, 300_000);
});
