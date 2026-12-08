/**
 * DEVQA (opt-in: DQA_BUDGET=1): the small horde/team maps PROG's mass runs saw refused for "too many things"
 * (.agents/devqa/mass/budget-refused.json), generated again after ARENA's fitBudget. Each must now be made (ok)
 * and pass the strict check in its own mode; one line per map to .agents/devqa/mass/budget-recheck.jsonl.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createProject } from './defaults';
import { planCampaign } from './campaigngen/bible';
import { buildCampaign } from './campaigngen/build';
import { STUB_STORY } from './campaigngen/storyEntry';
import { generateMap, type GenOptions } from './generator';
import { checkPlayable } from './playable';

const ON = process.env.DQA_BUDGET === '1';
const DIR = resolve(process.cwd(), '.agents/devqa/mass');
const cases: (Partial<GenOptions> & { code: string; mode: string })[] = ON ? JSON.parse(readFileSync(resolve(DIR, 'budget-refused.json'), 'utf8')) : [];

describe.skipIf(!ON)('DEVQA: small horde/team maps inside the thing budget', () => {
  for (const o of cases) {
    it(`${o.code} ${o.mode} ${o.size} c${o.complexity} ${o.difficulty}`, { timeout: 300_000 }, () => {
      const r = generateMap(o);
      const things = r.level.floors.reduce((n, f) => n + f.things.length, 0);
      const c = r.ok ? checkPlayable(r.level, { mode: o.mode as never, strict: true }) : null;
      const row = { code: o.code, mode: o.mode, ok: r.ok, things, failures: r.ok ? [] : r.check.failures.slice(0, 3), strictOk: c?.ok ?? null };
      appendFileSync(resolve(DIR, 'budget-recheck.jsonl'), JSON.stringify(row) + '\n');
      expect(r.ok, JSON.stringify(row.failures)).toBe(true);
      expect(c?.ok).toBe(true);
    });
  }
});

// The one campaign PROG's run saw refused ("too little ammunition", mission 2), built again after LVL's 05:46 fix.
describe.skipIf(!ON)('DEVQA: the refused campaign seed builds', () => {
  it('4EYT-ZMB2 random small insane, 3 missions', { timeout: 600_000 }, () => {
    const settings = { length: 3, genre: 'random' as const, seed: '4EYT-ZMB2', mapSize: 'small' as const, difficulty: 'insane' as const };
    const { bible } = planCampaign(settings, STUB_STORY);
    const built = buildCampaign(createProject('DEVQA'), bible, { story: STUB_STORY });
    const fails = built.record.built.map((b) => {
      const level = built.project.levels.find((l) => l.id === b.levelId)!;
      return checkPlayable(level, { mode: 'campaign', strict: true }).ok;
    });
    appendFileSync(
      resolve(DIR, 'budget-recheck.jsonl'),
      JSON.stringify({ code: '4EYT-ZMB2', campaign: true, missions: fails.length, strictOk: fails }) + String.fromCharCode(10),
    );
    expect(fails.length).toBe(3);
    expect(fails.every(Boolean)).toBe(true);
  });
});
