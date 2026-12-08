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
import { PLACE_LIST } from './places';
import { checkName } from '../originality';

const THEMES = ['horror', 'zombie', 'military', 'scifi', 'fantasy', 'ancient', 'industrial', 'postapoc', 'urban', 'western', 'hell'];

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

  it('Epic and Complex places lock three zones (DQA-8); doors are written as a reopened file writes them (DQA-4)', () => {
    let three = 0;
    let n = 0;
    for (const complexity of [4, 5])
      for (let k = 0; k < 12; k++) {
        const b = buildOnce(
          normalizeOptions({ theme: THEMES[k % THEMES.length], size: 'medium', complexity, code: `EPIC-${String(1000 + k * 7 + complexity)}`, music: false, route: 'complex' }),
          DEFAULT_CONTEXT,
          0,
        );
        n++;
        if (Math.max(...b.plan.areas.map((a) => a.zone)) >= 3) three++;
      }
    expect(three / n).toBeGreaterThanOrEqual(0.9);
    const r = map({ theme: 'industrial', complexity: 5, code: 'QGNC-0005', route: 'complex' });
    expect(r.summary.line).toMatch(/3 keys/);
    for (const c of r.level.floors[0].cells) if (c.door) expect(Object.keys(c.door).slice(0, 2)).toEqual(['key', 'texture']);
  }, 120000);

  it('Layout: straightforward by default (few keys, each by the room before its door, no maze); complex keeps every key', () => {
    expect(normalizeOptions({}).route).toBe('straightforward');
    expect(normalizeOptions({ maze: true }).maze).toBe(false);
    expect(normalizeOptions({ maze: true, route: 'complex' }).maze).toBe(true);
    for (let k = 0; k < 16; k++) {
      const size = k % 4 === 3 ? ('large' as const) : ('medium' as const);
      const o = normalizeOptions({ theme: THEMES[k % THEMES.length], size, complexity: 5, code: `ROUT-${String(1000 + k)}`, music: false });
      const b = buildOnce(o, DEFAULT_CONTEXT, 0);
      expect(b.plan.keys.length, `${o.code} ${size}`).toBeLessThanOrEqual(size === 'large' ? 2 : 1);
      // Each key is in the room before its door or a room off it.
      for (const key of b.plan.keys) {
        const gate = b.plan.links.find((l) => l.kind === 'gate' && l.key === key.key)!;
        const room = b.plan.areas[gate.a].zone < b.plan.areas[gate.b].zone ? gate.a : gate.b;
        const next = b.plan.links.some((l) => l.kind === 'open' && ((l.a === room && l.b === key.area) || (l.b === room && l.a === key.area)));
        expect(key.area === room || next, `${o.code} key ${key.key}`).toBe(true);
      }
    }
    const complex = buildOnce(normalizeOptions({ theme: 'industrial', complexity: 5, code: 'QGNC-0005', music: false, route: 'complex' }), DEFAULT_CONTEXT, 0);
    expect(complex.plan.keys.length).toBe(3);
  }, 120000);

  it('place, map and people names pass the originality check', () => {
    for (const p of PLACE_LIST) expect(checkName(p.name), p.name).toEqual([]);
    for (let k = 0; k < 40; k++) {
      const r = map({ theme: THEMES[k % THEMES.length], size: 'small', complexity: 2, code: `NAME-${String(1000 + k)}` });
      expect(checkName(r.level.name), r.level.name).toEqual([]);
    }
    // A name the check stops is made again from the next seed stream: still the same name for the same code.
    expect(map({ theme: 'scifi', code: 'NAME-2000' }).level.name).toBe(map({ theme: 'scifi', code: 'NAME-2000' }).level.name);
  }, 120000);
});
