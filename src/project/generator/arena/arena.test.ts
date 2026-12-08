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
import { walkDistance } from '../horde';
import { deadEnds, entryWatch, fewestRoutes, flatSight, levels, routes, startsInSight, teamFairness } from './measure';
import { FLOOR, type Board } from './board';
import { gatherSupplies } from './supplies';
import { fitBudget, thingBudget } from './budget';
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

/** A gate chamber's cells that some arena cell (not a gate or a passage) sees, top-down (rays every half degree). */
function chamberSeen(b: Board, chamber: number): number {
  const gateish = new Set(b.regions.filter((r) => r.gate || r.label.includes('gate passage')).map((r) => r.id));
  let seen = 0;
  for (const c of b.cellsOf(chamber)) {
    let hit = false;
    for (let a = 0; a < 720 && !hit; a++) {
      const dx = Math.cos((a * Math.PI) / 360) * 0.25;
      const dy = Math.sin((a * Math.PI) / 360) * 0.25;
      for (let x = c.x + 0.5, y = c.y + 0.5; ; x += dx, y += dy) {
        const i = b.i(Math.floor(x), Math.floor(y));
        if (x < 0 || y < 0 || x >= b.W || y >= b.H || b.k[i] !== FLOOR) break;
        if (!gateish.has(b.reg[i])) {
          hit = true;
          break;
        }
      }
    }
    if (hit) seen++;
  }
  return seen;
}

describe('arena layouts (many codes, every theme and size)', () => {
  for (const mode of MODES)
    it(`${mode}: playable, no dead ends, 3+ routes, 2+ levels${mode === 'horde' ? ', gates for the biggest enemy' : ''}`, () => {
      const bad: string[] = [];
      let n = 0;
      let routeSum = 0;
      let levelSum = 0;
      const forms = new Map<string, number>();
      const outlines = new Map<string, number>();
      for (const theme of THEMES)
        for (const size of SIZES)
          for (let k = 0; k < 2; k++) {
            const code = `T${k}${theme.slice(0, 2).toUpperCase()}-${size[0]}${mode[0]}`;
            const a = setupFor(mode, theme, size, code);
            const b = a.layout.board;
            const tag = `${mode}/${theme}/${size}/${code} ${a.layout.shape}`;
            n++;
            const form = a.layout.shape.split('/')[1].replace(/^(rect|round|octagon|cross)$/, 'hub');
            forms.set(form, (forms.get(form) ?? 0) + 1);
            // (Grid forms: their outline too.)
            const outline = ['warren', 'blocks', 'terraces'].includes(form) ? a.layout.shape.split('/')[3] : '';
            if (outline) outlines.set(outline, (outlines.get(outline) ?? 0) + 1);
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
                // Nothing in the arena sees into a gate's chamber (the way out turns twice).
                const seen = chamberSeen(b, e.region);
                if (seen) bad.push(`${tag}: ${seen} cells of the ${e.side} gate's chamber seen from the arena`);
              }
              if (a.layout.supply.length < 3) bad.push(`${tag}: ${a.layout.supply.length} supply points`);
            }
          }
      console.log(
        `${mode}: ${n} layouts, mean routes ${(routeSum / n).toFixed(2)}, mean levels ${(levelSum / n).toFixed(2)}, forms ${[...forms].map(([f, k]) => `${f} ${k}`).join(', ')}; grid outlines ${[...outlines].map(([f, k]) => `${f} ${k}`).join(', ')}`,
      );
      // Several forms per mode, none most of the maps.
      if (forms.size < 3 || Math.max(...forms.values()) > n * 0.6) bad.push(`forms: ${[...forms].map(([f, k]) => `${f} ${k}`).join(', ')}`);
      expect(bad).toEqual([]);
    }, 120000);
});

/** Weapons lying on the map to pick up. */
const weaponsIn = (f: { things: { type: string }[] }) => f.things.filter((t) => t.type.startsWith('weapon_')).length;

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
      const sigs: unknown[] = [];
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
          // No entry is seen (top-down) from anywhere more than 14 steps' walk from it.
          for (const e of f.things.filter((t) => t.type === 'horde_spawn')) {
            const walk = walkDistance(f, Math.floor(e.x), Math.floor(e.y));
            let far = 0;
            for (let y = 0; y < f.height; y++)
              for (let x = 0; x < f.width; x++) {
                const d = walk[y * f.width + x];
                if (d > 14 && d < 1e8 && flatSight(f, { x: x + 0.5, y: y + 0.5 }, e)) far++;
              }
            if (far) bad.push(`${tag}: entry (${e.x},${e.y}) seen from ${far} cells far from it`);
          }
          // Health and ammunition in a few piles (the supply points), not over the whole floor.
          const supplies = f.things.filter((t) => /^(pickup_health|pickup_medkit|ammo_)/.test(t.type) && !t.id.startsWith('thg_fallback'));
          const pile = supplies.map((_, k) => k);
          const root = (k: number): number => (pile[k] === k ? k : (pile[k] = root(pile[k])));
          for (let p = 0; p < supplies.length; p++)
            for (let q = p + 1; q < supplies.length; q++)
              if (Math.hypot(supplies[p].x - supplies[q].x, supplies[p].y - supplies[q].y) <= 2.5) pile[root(p)] = root(q);
          const piles = new Set(supplies.map((_, k) => root(k))).size;
          if (piles > 8) bad.push(`${tag}: ${supplies.length} health and ammunition in ${piles} piles`);
          const g = weaponsIn(f);
          if (g < 2) bad.push(`${tag}: ${g} weapons to pick up`);
        }
        // Unlike the campaign map the same code makes (QA2's fingerprint).
        if (lib) {
          const camp = generateMap({ ...opts, mode: 'campaign' });
          const sig = lib.analyze(dump(r)).signature;
          sigs.push(sig);
          const sim = lib.similarity(sig, lib.analyze(dump(camp)).signature).total;
          sims.push(sim);
          // Before: 0.82 to 0.96 (horde maps were the campaign map). Now: under 0.7 on average (below), none 0.85 or more.
          if (sim >= 0.85) bad.push(`${tag}: ${sim} like the campaign map`);
        }
      }
      const mean = (a: number[]) => (a.length ? (a.reduce((s, v) => s + v, 0) / a.length).toFixed(2) : '-');
      console.log(`${mode}: similarity to campaign mean ${mean(sims)} max ${sims.length ? Math.max(...sims).toFixed(2) : '-'}; sight ${mean(seen)}`);
      if (sims.length && Number(mean(sims)) >= 0.7) bad.push(`similarity to the campaign maps ${mean(sims)} on average`);
      // Unlike each other: two arenas of one mode (QA2's measure). Before the forms (one template a mode): deathmatch
      // 0.81, team 0.89, horde 0.77 on average here. With the forms and outlines: deathmatch 0.77, horde under 0.75;
      // team stays near 0.87, as a team map is mirrored and its footprint a full rectangle whatever its form (the
      // guard below only keeps it from getting worse).
      if (lib) {
        const pairs: number[] = [];
        for (let p = 0; p < sigs.length; p++) for (let q = p + 1; q < sigs.length; q++) pairs.push(lib.similarity(sigs[p], sigs[q]).total);
        console.log(`${mode}: arenas alike mean ${mean(pairs)} max ${Math.max(...pairs).toFixed(2)}`);
        const most = mode === 'team' ? 0.9 : mode === 'deathmatch' ? 0.8 : 0.77;
        if (Number(mean(pairs)) >= most) bad.push(`arenas of one mode ${mean(pairs)} alike on average`);
      }
      if (mode === 'deathmatch' && Number(mean(seen)) >= 0.06) bad.push(`${mean(seen)} of start pairs in sight on average`);
      expect(bad).toEqual([]);
    }, 240_000);

  it('generateArena reinterprets a campaign place, named after it, deterministic', () => {
    const a = generateArena({
      mode: 'deathmatch',
      theme: 'zombie',
      code: 'PACK-0001',
      size: 'medium',
      place: { kind: 'hospital', name: 'St. Norovawick Hospital', theme: 'zombie' },
      music: false,
    });
    const b = generateArena({
      mode: 'deathmatch',
      theme: 'zombie',
      code: 'PACK-0001',
      size: 'medium',
      place: { kind: 'hospital', name: 'St. Norovawick Hospital', theme: 'zombie' },
      music: false,
    });
    expect(a.ok).toBe(true);
    expect(a.level.name).toMatch(/^St\. Norovawick Hospital: /);
    expect(JSON.stringify(a.level.floors)).toBe(JSON.stringify(b.level.floors));
    const h = generateArena({ mode: 'horde', theme: 'scifi', code: 'PACK-0002', size: 'medium', place: 'lab', music: false });
    expect(h.ok).toBe(true);
    expect(h.level.modes?.horde).toBe(true);
  });

  it('horde supplies are gathered at the supply points, none added or lost; sci-fi horde maps have weapons (QA2-3)', () => {
    const lv = createLevel('t', 30, 30);
    const f0 = lv.floors[0];
    const cells = f0.cells.map((c, i) => (i % 30 > 0 && i % 30 < 29 && i > 30 && i < 870 ? { ...c, kind: 'floor' as const } : c));
    const things = Array.from({ length: 24 }, (_, k) => ({
      id: `s${k}`,
      type: k % 3 ? 'pickup_health' : 'ammo_shells',
      x: 2.5 + (k % 6) * 4,
      y: 2.5 + Math.floor(k / 6) * 6,
      angle: 0,
      props: {},
    }));
    const f = gatherSupplies({ ...f0, cells, things } as typeof f0, [
      { x: 5, y: 5 },
      { x: 24, y: 24 },
      { x: 5, y: 24 },
    ]);
    expect(f.things.length).toBe(24);
    expect(f.things.filter((t) => t.type === 'ammo_shells').length).toBe(8);
    for (const t of f.things)
      expect(Math.min(Math.hypot(t.x - 5.5, t.y - 5.5), Math.hypot(t.x - 24.5, t.y - 24.5), Math.hypot(t.x - 5.5, t.y - 24.5))).toBeLessThanOrEqual(5.1);
    expect(new Set(f.things.map((t) => `${t.x},${t.y}`)).size).toBe(24);
    for (const [code, size] of [
      ['QA2H-301W', 'medium'],
      ['QA2H-302W', 'small'],
    ] as const) {
      const r = generateMap({ theme: 'scifi', mode: 'horde', size, complexity: 3, code, music: false });
      // Before: one (the strong weapons went to gates, where nothing can lie).
      expect(weaponsIn(r.level.floors[0])).toBeGreaterThanOrEqual(3);
    }
  });

  it('arena maps keep within the things budget (PROG: small Horde on Easy and Team on Insane were refused), health kept', () => {
    const lv = createLevel('t', 40, 40);
    const f0 = lv.floors[0];
    const thing = (id: string, type: string, x: number, y: number) => ({ id, type, x, y, angle: 0, props: {} });
    const things = [
      ...Array.from({ length: 20 }, (_, k) => thing(`h${k}`, 'pickup_health', 3.5 + (k % 10) * 3, 3.5 + Math.floor(k / 10))),
      ...Array.from({ length: 20 }, (_, k) => thing(`d${k}`, 'decoration', 3.5 + (k % 10) * 3, 20.5 + Math.floor(k / 10) * 3)),
      ...Array.from({ length: 8 }, (_, k) => thing(`s${k}`, 'start_dm', 2.5 + k * 4, 35.5)),
      thing('w0', 'weapon_shotgun', 10.5, 10.5),
    ];
    const f = { ...f0, things } as typeof f0;
    expect(fitBudget(f, 60)).toBe(f);
    const out = fitBudget(f, 30);
    expect(out.things.length).toBe(30);
    const health = (fl: typeof f0) => fl.things.reduce((t, x) => t + (x.type === 'pickup_health' ? 25 : x.type === 'pickup_medkit' ? 50 : 0), 0);
    expect(health(out)).toBe(health(f));
    expect(out.things.filter((t) => t.type === 'start_dm').length).toBe(8);
    expect(out.things.some((t) => t.type === 'weapon_shotgun')).toBe(true);
    // The PROG refusals: every one now within the budget and passing its checks.
    const refused: Partial<GenOptions>[] = [
      { theme: 'scifi', mode: 'horde', setting: 'random', complexity: 2, difficulty: 'easy', weapons: 'any', hybrid: true, code: 'ZFTQ-RSA2' },
      { theme: 'horror', mode: 'horde', setting: 'random', complexity: 5, difficulty: 'easy', weapons: 'theme', boss: true, maze: true, code: 'W7XM-6SB2' },
      { theme: 'urban', mode: 'team', setting: 'arena', complexity: 4, difficulty: 'insane', weapons: 'any', monsters: true, hybrid: true, code: 'B4MT-9LD2' },
      { theme: 'wilderness', mode: 'team', setting: 'mixed', complexity: 2, difficulty: 'insane', weapons: 'theme', monsters: true, code: 'MKA9-UPA2' },
    ];
    for (const o of refused) {
      const r = generateMap({ ...o, size: 'small', music: false });
      expect(r.level.floors[0].things.length).toBeLessThanOrEqual(thingBudget('small'));
      expect(r.ok).toBe(true);
    }
  });

  it('the same options and code give the same arena; buildOnce agrees with generateMap', () => {
    const o = normalizeOptions({ theme: 'military', mode: 'horde', size: 'large', code: 'SAME-0001', music: false });
    const r = generateMap(o);
    const again = buildOnce(o, DEFAULT_CONTEXT, r.attempt);
    expect(JSON.stringify(again.level.floors[0].cells)).toBe(JSON.stringify(r.level.floors[0].cells));
  });
});
