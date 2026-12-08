// LVL (DQA-26, PROG's 10,401-map run): a small Insane mission with one small fight was refused, first for no
// ammunition at all (0.00x), then, once topped up, for one box of bullets being "too much". Supplies now reach the
// check's minimum, and a single pickup is never called a flood.
import { describe, expect, it } from 'vitest';
import { planCampaign, writeAll } from '../campaigngen/bible';
import { missionBrief, missionOptions } from '../campaigngen/build';
import { STUB_STORY } from '../campaigngen/storyEntry';
import { generateMap } from './index';

describe('ammunition between the minimum and a flood', () => {
  it('4EYT-ZMB2 mission 2 (small, Insane, one small fight) passes its checks', () => {
    const { bible } = planCampaign({ length: 3, genre: 'random', seed: '4EYT-ZMB2', mapSize: 'small', difficulty: 'insane' } as never, STUB_STORY);
    const written = writeAll(bible, STUB_STORY, 3);
    const r = generateMap(missionOptions(bible, 1, missionBrief(bible, 1, written.stories[1])));
    expect(r.check.failures.filter((f) => /ammunition/.test(f))).toEqual([]);
    expect(r.ok).toBe(true);
  }, 60000);
});
