// DEVQA: fail-closed delivery (owner spec Part 6.4). A map the generator could not get to pass its checks must never be
// played, added to a campaign, added to a pack or added to Endless. Here every generateMap call is made to fail (ok: false,
// as when all of its tries fail), and each path that delivers maps must refuse it (or deliver a checked fallback).
import { describe, expect, it, vi } from 'vitest';

vi.mock('./generator', async (importOriginal) => {
  const real = await importOriginal<typeof import('./generator')>();
  return {
    ...real,
    generateMap: (...a: Parameters<typeof real.generateMap>) => {
      const r = real.generateMap(...a);
      return { ...r, ok: false, check: { ...r.check, ok: false, failures: ['DEVQA: forced failure'] } };
    },
  };
});

const { createProjectFromTemplate } = await import('./templates');
const { endlessMap } = await import('./endless');
const { planCampaign } = await import('./campaigngen/bible');
const { buildCampaign } = await import('./campaigngen/build');
const { generateMap } = await import('./generator');
const { generatePack, packMaps } = await import('./pack/generate');

describe('DEVQA: fail-closed delivery when the generator cannot make a map that passes', () => {
  it('the forced failure is in place', () => {
    expect(generateMap({ theme: 'horror', size: 'small', code: 'DQFC-0001', music: false }).ok).toBe(false);
  });

  it('Endless never plays a map that failed: endlessMap says so honestly, and its only caller (EndlessRun) holds it back', async () => {
    const p = createProjectFromTemplate('DQA fail-closed', 'starter-room');
    let r: ReturnType<typeof endlessMap> | null = null;
    let threw = false;
    try {
      r = endlessMap(p, 'DQFC-0002', 0);
    } catch {
      threw = true;
    }
    // endlessMap may hand back a failed result, but must never call it good.
    expect(threw || r !== null, 'endlessMap answered').toBe(true);
    if (r) expect(r.ok, 'a map that failed every try is not reported as ok').toBe(false);
    // The delivery point (2026-12-08 03:20, LVL): EndlessRun.tsx checks ok before addGenerated and ends the run ("endless-held").
    // A static guard, as a React effect cannot be driven here: the check must come before the map is added and played.
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../player/EndlessRun.tsx', import.meta.url), 'utf8');
    const guard = src.indexOf('if (!r.ok)');
    const add = src.indexOf('addGenerated(project, r)');
    expect(guard > 0 && add > guard, 'EndlessRun checks r.ok before adding the map').toBe(true);
    expect(src.includes('endless-held'), 'EndlessRun shows the held-back note').toBe(true);
    // Only EndlessRun calls endlessMap (if another caller appears, it needs the same check: update this test).
    const callers = ['../player/EndlessRun.tsx', '../api/automation.ts', '../api/generatorApi.ts', '../player/GameShell.tsx'].filter((f) =>
      readFileSync(new URL(f, import.meta.url), 'utf8').includes('endlessMap('),
    );
    expect(callers).toEqual(['../player/EndlessRun.tsx']);
  });

  it('a game pack never includes a map that failed (pack/generate.ts): arenas left out, a campaign refused', () => {
    for (const campaign of [false, true]) {
      const p0 = createProjectFromTemplate('DQA fail-closed', 'starter-room');
      let maps = -1;
      let threw = false;
      try {
        const r = generatePack(p0, {
          title: 'DQA pack',
          seed: 'DQFC-PACK',
          campaign: { enabled: campaign, count: 2, story: false, coop: false },
          horde: 1,
          deathmatch: 1,
          team: 0,
          size: 'small',
          music: false,
        });
        maps = packMaps(r.pack).length;
      } catch {
        threw = true;
      }
      expect(threw || maps === 0, `campaign ${campaign}: maps in the pack from failed generations: ${maps}`).toBe(true);
    }
  });

  it('a campaign never keeps a map that failed (campaigngen/build.ts buildMission)', () => {
    const p0 = createProjectFromTemplate('DQA fail-closed', 'starter-room');
    const before = p0.levels.length;
    const bible = planCampaign({ length: 2, seed: 'DQFC-CAMP', mapSize: 'small' }).bible;
    let added = -1;
    let threw = false;
    try {
      const r = buildCampaign(p0, bible);
      added = r.project.levels.length - before;
    } catch {
      threw = true;
    }
    // Acceptable: it refuses (throws or adds nothing that failed). Not acceptable: failed maps added to the campaign.
    expect(threw || added === 0, `maps added from failed generations: ${added}`).toBe(true);
  });
});
