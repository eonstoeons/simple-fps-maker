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

describe('DEVQA: fail-closed delivery when the generator cannot make a map that passes', () => {
  it('the forced failure is in place', () => {
    expect(generateMap({ theme: 'horror', size: 'small', code: 'DQFC-0001', music: false }).ok).toBe(false);
  });

  it('Endless never hands over a map that failed (endless.ts endlessMap)', () => {
    const p = createProjectFromTemplate('DQA fail-closed', 'starter-room');
    let r: ReturnType<typeof endlessMap> | null = null;
    let threw = false;
    try {
      r = endlessMap(p, 'DQFC-0002', 0);
    } catch {
      threw = true;
    }
    // Acceptable: it throws / refuses, or what it returns passed (a checked fallback). Not acceptable: ok false handed back to be played.
    expect(threw || (r !== null && r.ok), `endlessMap returned ok ${r?.ok}`).toBe(true);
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
