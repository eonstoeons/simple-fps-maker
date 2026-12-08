/**
 * ARENA: arena layouts over many codes, every theme and size: playable (every floor cell reached and left again), no
 * dead ends, at least three separate routes between the major parts, more than one floor level, horde gates that
 * work for the theme's biggest enemy; and, through the whole generator, the starts, the entries, team fairness and how
 * unlike a campaign map an arena is.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Rng, hashString } from '../../../music/rng';
import { createLevel } from '../../defaults';
import { allThemes, themeKit } from '../catalog';
import { DEFAULT_CONTEXT, buildOnce, generateMap, normalizeOptions, type GenOptions } from '../index';
import type { SizeId } from '../rules';
import { arenaSetup } from './setup';
import { generateArena } from './index';
import { deadEnds, entryWatch, fewestRoutes, levels, routes, startsInSight, teamFairness } from './measure';
import type { ArenaMode } from './layouts';

const THEMES = allThemes()
  .slice(0, 13)
  .map((t) => t.id);
const SIZES: SizeId[] = ['small', 'medium', 'large', 'huge'];
const MODES: ArenaMode[] = ['deathmatch', 'team', 'horde'];

function setupFor(mode: ArenaMode, theme: string, size: SizeId, code: string) {
  const t = allThemes().find((x) => x.id === theme)!;
  const rng = new Rng(hashString(`test|${code}|${mode}|${theme}|${size}`));
  return arenaSetup({ mode, size, theme: t, kit: themeKit(t), setting: 'arena', code, rng, dark: 0 });
}

describe('arena layouts (many codes, every theme and size)', () => {
  for (const mode of MODES)
    it(`${mode}: playable, no dead ends, 3+ routes, 2+ levels${mode === 'horde' ? ', gates for the biggest enemy' : ''}`, () => {
      const bad: string[] = [];
      let n = 0;
      let routeSum = 0;
      let levelSum = 0;
      for (const theme of THEMES)
        for (const size of SIZES)
          for (let k = 0; k < 2; k++) {
            const code = `T${k}${theme.slice(0, 2).toUpperCase()}-${size[0]}${mode[0]}`;
            const a = setupFor(mode, theme, size, code);
            const b = a.layout.board;
            const tag = `${mode}/${theme}/${size}/${code} ${a.layout.shape}`;
            n++;
            const from = b.middle!;
            const stranded = b.stranded(from);
            if (stranded.length) bad.push(`${tag}: ${stranded.length} cells cut off`);
            const dead = deadEnds(a.plan);
            if (dead.length) bad.push(`${tag}: dead ends ${dead.map((id) => b.regions[id].label).join(', ')}`);
            const level = createLevel('t', a.plan.W, a.plan.H);
            const built = a.build(level.floors[0]);
            const lv = levels(built.floor);
            levelSum += lv.length;
            if (lv.length < 2) bad.push(`${tag}: one floor level`);
            if (mode === 'team') {
              const red = new Set(a.plan.areas.filter((x) => x.role === 'base' && x.side === 0).map((x) => x.id));
              const blue = new Set(a.plan.areas.filter((x) => x.role === 'base' && x.side === 1).map((x) => x.id));
              const r = routes(a.plan, red, blue);
              routeSum += r;
              if (r < 3) bad.push(`${tag}: ${r} routes between the bases`);
            } else {
              const r = fewestRoutes(a.plan);
              routeSum += r.routes;
              if (r.routes < 3) bad.push(`${tag}: ${r.routes} routes ${r.between}`);
            }
            if (mode === 'horde') {
              const g = b.gates;
              if (g.length < 2 || g.length > 6) bad.push(`${tag}: ${g.length} gates`);
              const tallest = Math.max(...themeKit(allThemes().find((x) => x.id === theme)!).foes.map((f) => f.height), 0);
              for (const e of g) {
                if (e.clear < tallest + 1) bad.push(`${tag}: ${e.side} gate too low (${e.clear}) for ${tallest}`);
                const c = built.floor.cells[e.y * a.plan.W + e.x];
                if (c.kind !== 'floor') bad.push(`${tag}: ${e.side} gate's entry is not floor`);
              }
            }
          }
      console.log(`${mode}: ${n} layouts, mean routes ${(routeSum / n).toFixed(2)}, mean levels ${(levelSum / n).toFixed(2)}`);
      expect(bad).toEqual([]);
    });
});

/** QA2's own fingerprint and similarity (its tool, so the number is the critic's), when its folder is there. */
type Qa2 = { analyze: (m: unknown) => { signature: unknown }; similarity: (a: unknown, b: unknown) => { total: number } };
async function qa2(): Promise<Qa2 | null> {
  const path = join(process.cwd(), '.agents', 'qa2', 'tools', 'lib.mjs');
  return existsSync(path) ? ((await import(/* @vite-ignore */ pathToFileURL(path).href)) as Qa2) : null;
}
function dump(r: ReturnType<typeof generateMap>) {
  const lv = r.level;
  return {
    W: lv.width,
    H: lv.height,
    opts: r.options,
    floors: lv.floors.map((f) => ({
      elevation: f.elevation,
      cells: {
        k: f.cells.map((c) => (c.kind === 'wall' ? 1 : c.kind === 'floor' ? 2 : 0)),
        fh: f.cells.map((c) => c.floorHeight),
        ch: f.cells.map((c) => c.ceilingHeight),
        li: f.cells.map((c) => c.light),
        fl: f.cells.map((c) => {
          let s = '';
          if (c.door) s += c.door.key ? 'D' : c.door.remote ? 'R' : 'd';
          if (c.window) s += 'w';
          if (c.ceiling === 'sky') s += 'k';
          if (c.stairs != null) s += 't';
          return s || 0;
        }),
      },
      things: f.things.map((t) => ({ type: t.type, x: t.x, y: t.y, a: t.angle, p: t.props })),
    })),
  };
}

describe('arena maps through the whole generator', () => {
  for (const mode of MODES)
    it(`${mode}: every theme passes the checks; starts, entries, fairness; unlike the campaign map of the same code`, async () => {
      const lib = await qa2();
      const bad: string[] = [];
      const sims: number[] = [];
      const seen: number[] = [];
      for (const [k, theme] of THEMES.entries()) {
        const size: SizeId = SIZES[k % 3];
        const code = `AR${k}${mode[0].toUpperCase()}-${theme.slice(0, 3).toUpperCase()}`;
        const opts: Partial<GenOptions> = { theme, mode, size, code, music: false };
        const r = generateMap(opts);
        const tag = `${mode}/${theme}/${size}/${code} "${r.level.name}"`;
        if (!r.ok) bad.push(`${tag}: ${r.check.failures.slice(0, 3).join('; ')}`);
        const f = r.level.floors[0];
        const count = (t: string) => f.things.filter((x) => x.type === t).length;
        if (mode === 'deathmatch') {
          if (count('start_dm') < 8) bad.push(`${tag}: ${count('start_dm')} starts`);
          const s = startsInSight(f);
          seen.push(s);
          // QA2's base maps: 7% to 29% (median 9%). Arenas: at most 20% on any map, under 6% on average (below).
          if (s > 0.2) bad.push(`${tag}: ${(s * 100).toFixed(0)}% of start pairs in sight`);
          if (f.things.some((t) => t.type.startsWith('enemy_'))) bad.push(`${tag}: monsters without "Add monsters"`);
        }
        if (mode === 'team') {
          const fair = teamFairness(r.level);
          if (!fair.ok) bad.push(`${tag}: ${fair.unfair.join(' ')}`);
          if (count('start_red') < 2 || count('start_blue') < 2) bad.push(`${tag}: team starts`);
        }
        if (mode === 'horde') {
          const w = entryWatch(f);
          seen.push(w.most / Math.max(1, w.entries));
          if (w.entries < 2 || w.entries > 7) bad.push(`${tag}: ${w.entries} entries`);
          if (w.most > Math.ceil(w.entries / 2)) bad.push(`${tag}: one spot sees ${w.most} of ${w.entries} entries`);
          if (count('exit')) bad.push(`${tag}: has an exit`);
        }
        // Unlike the campaign map the same code makes (QA2's fingerprint).
        if (lib) {
          const camp = generateMap({ ...opts, mode: 'campaign' });
          const sim = lib.similarity(lib.analyze(dump(r)).signature, lib.analyze(dump(camp)).signature).total;
          sims.push(sim);
          // Before: 0.82 to 0.96 (horde maps were the campaign map). Now: under 0.7 on average (below), none 0.85 or more.
          if (sim >= 0.85) bad.push(`${tag}: ${sim} like the campaign map`);
        }
      }
      const mean = (a: number[]) => (a.length ? (a.reduce((s, v) => s + v, 0) / a.length).toFixed(2) : '-');
      console.log(`${mode}: similarity to campaign mean ${mean(sims)} max ${sims.length ? Math.max(...sims).toFixed(2) : '-'}; sight ${mean(seen)}`);
      if (sims.length && Number(mean(sims)) >= 0.7) bad.push(`similarity to the campaign maps ${mean(sims)} on average`);
      if (mode === 'deathmatch' && Number(mean(seen)) >= 0.06) bad.push(`${mean(seen)} of start pairs in sight on average`);
      expect(bad).toEqual([]);
    }, 240_000);

  it('generateArena reinterprets a campaign place, named after it, deterministic', () => {
    const a = generateArena({ mode: 'deathmatch', theme: 'zombie', code: 'PACK-0001', size: 'medium', place: { kind: 'hospital', name: 'St. Norovawick Hospital', theme: 'zombie' }, music: false });
    const b = generateArena({ mode: 'deathmatch', theme: 'zombie', code: 'PACK-0001', size: 'medium', place: { kind: 'hospital', name: 'St. Norovawick Hospital', theme: 'zombie' }, music: false });
    expect(a.ok).toBe(true);
    expect(a.level.name).toMatch(/^St\. Norovawick Hospital: /);
    expect(JSON.stringify(a.level.floors)).toBe(JSON.stringify(b.level.floors));
    const h = generateArena({ mode: 'horde', theme: 'scifi', code: 'PACK-0002', size: 'medium', place: 'lab', music: false });
    expect(h.ok).toBe(true);
    expect(h.level.modes?.horde).toBe(true);
  });

  it('the same options and code give the same arena; buildOnce agrees with generateMap', () => {
    const o = normalizeOptions({ theme: 'military', mode: 'horde', size: 'large', code: 'SAME-0001', music: false });
    const r = generateMap(o);
    const again = buildOnce(o, DEFAULT_CONTEXT, r.attempt);
    expect(JSON.stringify(again.level.floors[0].cells)).toBe(JSON.stringify(r.level.floors[0].cells));
  });
});
