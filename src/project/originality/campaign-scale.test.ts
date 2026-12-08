/**
 * The originality check on real generated campaigns of 1, 10, 50 and 100 missions across every genre and Random
 * Everything, through the campaign generator's own pipeline (planCampaign, and writeAll for the shorter ones), with
 * the redesign loop and a growing originality memory as in the app. Each campaign must come out clear, or flagged for
 * a person to look at with every finding in plain words. The counts are printed for the coordinator.
 */
import { describe, expect, it } from 'vitest';
import { planCampaign, writeAll } from '../campaigngen/bible';
import { GENRE_IDS, type GenreChoice } from '../campaigngen/types';
import { checkCampaign, redesign, remember, seedFor, type OriginalityMemory } from './index';

const ALL: GenreChoice[] = [...GENRE_IDS, 'random'];
const RUNS: { length: number; genres: GenreChoice[]; write: boolean }[] = [
  { length: 1, genres: ALL, write: true },
  { length: 10, genres: ALL, write: true },
  { length: 50, genres: ALL.filter((_, i) => i % 2 === 0), write: false },
  { length: 100, genres: ALL.filter((_, i) => i % 2 === 1), write: false },
];

describe('originality check on generated campaigns', () => {
  for (const run of RUNS)
    it(`${run.length}-mission campaigns, ${run.genres.length} genres: clear, or flagged with plain reasons`, () => {
      let memory: OriginalityMemory | null = null;
      const lines: string[] = [];
      let review = 0;
      for (const genre of run.genres) {
        const seed = `orig-${genre}-${run.length}`;
        const r = redesign(
          (a) => planCampaign({ length: run.length, genre, seed: seedFor(seed, a) }).bible,
          (b) => {
            const c = checkCampaign(b, { memory, id: seed, missions: run.write ? writeAll(b).stories : undefined });
            // Why a version was set aside (shown in the log, so a pattern of false alarms is easy to see).
            for (const f of c.ok ? [] : c.findings.filter((x) => x.severity !== 'low'))
              lines.push(`   set aside: ${f.area}/${f.severity}: ${f.why.slice(0, 160)}`);
            return c;
          },
          4,
        );
        // Accepted (or kept for review): remembered, as the app does once the campaign is kept.
        memory = remember(memory, checkCampaign(r.value, { id: seed }).entry);
        if (r.review) review++;
        for (const f of r.result.findings) {
          expect(f.why.length, JSON.stringify(f)).toBeGreaterThan(20);
          expect(f.suggestion.length, JSON.stringify(f)).toBeGreaterThan(10);
          expect(f.why).not.toMatch(/copyright|cleared|legal/i);
        }
        if (!r.result.ok) expect(r.review).toBe(true);
        lines.push(`${genre}: ${r.attempts} version(s), ${r.result.ok ? 'clear' : `flagged (${r.result.findings.map((f) => f.area).join(', ')})`}`);
        for (const f of r.result.findings.filter((x) => x.area !== 'review')) lines.push(`   ${f.area}/${f.severity}: ${f.why.slice(0, 160)}`);
      }
      console.log(`Originality, ${run.length}-mission campaigns: ${run.genres.length - review} clear, ${review} flagged for review\n${lines.join('\n')}`);
      expect(memory!.campaigns.length).toBe(run.genres.length);
    }, 600_000);
});
