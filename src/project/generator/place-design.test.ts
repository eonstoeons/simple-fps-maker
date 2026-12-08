/**
 * Campaign and co-op maps are maps of a place (places.ts): an outline that suits it (plan.ts formPlots), rooms that
 * fill it (no hollow middle), designed fights (beats, varied encounters and triggers), notes about the place, and
 * layouts that do not repeat the maps made just before (signature.ts).
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../../music/rng';
import { DEFAULT_CONTEXT, buildOnce, generateMap, normalizeOptions, type GenOptions } from './index';
import { generateRun } from './project';
import { FORM_IDS, formPlots } from './plan';
import { CAMPAIGN_PRESETS, campaignPresetOptions } from './campaignPresets';
import { layoutAlike } from './signature';
import { RULES } from './rules';
import { isEnemy } from '../things';

const map = (o: Partial<GenOptions>) => generateMap({ mode: 'campaign', size: 'medium', complexity: 3, music: false, ...o });

describe('place maps', () => {
  it('every outline is one connected piece on every grid', () => {
    for (const f of FORM_IDS)
      for (let cols = 2; cols <= 8; cols++)
        for (let rows = 2; rows <= 8; rows++)
          for (let seed = 1; seed <= 4; seed++) {
            const S = formPlots(f, cols, rows, new Rng(seed * 977 + cols * 31 + rows));
            expect(S.size, `${f} ${cols}x${rows}`).toBeGreaterThan(0);
            const first = [...S][0];
            const seen = new Set([first]);
            const todo = [first];
            while (todo.length) {
              const [c, r] = todo.pop()!.split(',').map(Number);
              for (const n of [`${c + 1},${r}`, `${c - 1},${r}`, `${c},${r + 1}`, `${c},${r - 1}`])
                if (S.has(n) && !seen.has(n)) {
                  seen.add(n);
                  todo.push(n);
                }
            }
            expect(seen.size, `${f} ${cols}x${rows} seed ${seed}`).toBe(S.size);
          }
  });

  it('a campaign map is of a place, with a name, not a code', () => {
    for (const theme of ['zombie', 'horror', 'fantasy', 'scifi', 'western']) {
      const r = map({ theme, code: 'PLCE-0001' });
      expect(r.resolved.place, theme).toBeTruthy();
      expect(r.level.name, theme).not.toContain('PLCE');
      expect(r.summary.place, theme).toBeTruthy();
      expect(r.ok, `${theme}: ${r.check.failures.join(' | ')}`).toBe(true);
    }
  });

  it('the weather, the light, the difficulty and the music never move a wall', () => {
    const a = map({ theme: 'military', code: 'WALL-0001', difficulty: 'easy', weather: 'none', mood: 'day' });
    const b = map({ theme: 'military', code: 'WALL-0001', difficulty: 'hard', weather: 'storm', mood: 'night', music: true });
    const shape = (r: ReturnType<typeof map>) => r.level.floors[0].cells.map((c) => `${c.kind}${c.floorHeight}`).join('');
    expect(a.attempt).toBe(b.attempt);
    expect(shape(a)).toBe(shape(b));
  });

  it('fights are designed: quiet rooms, set pieces, varied encounters and different things that set ambushes off', () => {
    const triggers = new Set<string>();
    const encounters = new Set<string>();
    let rooms = 0;
    let fought = 0;
    for (let k = 1; k <= 8; k++) {
      const theme = ['zombie', 'horror', 'military', 'fantasy'][k % 4];
      const b = buildOnce(normalizeOptions({ mode: 'campaign', size: 'medium', complexity: 3, music: false, theme, code: `FGHT-000${k}` }), DEFAULT_CONTEXT, 0);
      for (const e of b.level.story.events) triggers.add(e.trigger.kind);
      const foes = b.level.floors[0].things.filter((t) => isEnemy(t.type));
      expect(foes.length, `FGHT-000${k}`).toBeGreaterThanOrEqual(10);
      const beats = b.placed.stats.beats ?? [];
      expect(beats.some((x) => x.beat === 'set' || x.beat === 'climax')).toBe(true);
      expect(beats.some((x) => x.beat === 'calm' || x.beat === 'rest')).toBe(true);
      for (const e of b.placed.stats.encounters) encounters.add(e.encounter);
      for (const a of b.plan.areas) {
        if (a.id === b.plan.start) continue;
        rooms++;
        if (foes.some((t) => b.built.owner[Math.floor(t.y) * b.level.width + Math.floor(t.x)] === a.id)) fought++;
      }
    }
    expect(fought / rooms).toBeLessThan(0.65);
    expect(encounters.size).toBeGreaterThanOrEqual(5);
    expect(triggers.size).toBeGreaterThanOrEqual(3);
  });

  it('notes are written about the place: no two alike on a map, each with an author and a date', () => {
    const texts: string[] = [];
    for (let k = 1; k <= 6; k++) {
      const r = map({ theme: ['zombie', 'horror', 'scifi'][k % 3], code: `NOTE-000${k}` });
      const own = r.documents.map((d) => d.pages[0].text);
      expect(new Set(own).size, `NOTE-000${k}`).toBe(own.length);
      for (const d of r.documents) {
        expect(d.author, d.title).not.toBe('');
        expect(d.date, d.title).not.toBe('');
      }
      texts.push(...own);
    }
    expect(texts.length).toBeGreaterThan(6);
    expect(new Set(texts).size).toBeGreaterThan(texts.length * 0.9);
  });

  it('every map preset makes a map that passes every check', () => {
    for (const p of CAMPAIGN_PRESETS) {
      const r = generateMap({ theme: 'industrial', music: false, code: 'PRST-0001', ...campaignPresetOptions(p.id, 'campaign') });
      expect(r.ok, `${p.id}: ${r.check.failures.join(' | ')}`).toBe(true);
    }
  });

  it('layouts repeat less: 30 codes of one theme, and a run avoids its own earlier layouts', () => {
    const sigs = Array.from({ length: 30 }, (_, k) => map({ theme: 'zombie', code: `REPT-${String(k).padStart(4, '0')}` }).signature!);
    let sum = 0;
    let pairs = 0;
    let twins = 0;
    for (let a = 0; a < sigs.length; a++) {
      let best = 0;
      for (let b = 0; b < sigs.length; b++) {
        if (a === b) continue;
        const s = layoutAlike(sigs[a], sigs[b]);
        best = Math.max(best, s);
        if (b > a) {
          sum += s;
          pairs++;
        }
      }
      if (best >= 0.85) twins++;
    }
    const mean = sum / pairs;
    console.log(`repetition (zombie, 30 codes): mean likeness ${mean.toFixed(3)}, maps with a near-twin (>= 0.85): ${twins}`);
    expect(mean).toBeLessThan(0.75);
    const run = generateRun(
      { theme: 'horror', size: 'small', complexity: 2, music: false, code: 'RUNS-0001' },
      { count: 4, varyThemes: false, sameMusic: false },
    );
    for (let k = 1; k < run.length; k++)
      for (let j = Math.max(0, k - 6); j < k; j++)
        if (run[k].attempt < 100) expect(layoutAlike(run[k].signature!, run[j].signature!), `${k} vs ${j}`).toBeLessThan(RULES.alike + 0.05);
  }, 120000);
});
