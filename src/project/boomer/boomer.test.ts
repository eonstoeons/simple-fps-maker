/**
 * PBS: Pure Boomer Shooter maps. Evidence, not existence: real maps from every theme and from Random everything,
 * checked by the review passes and by the editor's own map checks, the same seed twice, different seeds compared,
 * and every id in the theme tables looked up in the library.
 */
import { existsSync, writeFileSync } from 'node:fs';
import { afterAll, describe, expect, test } from 'vitest';
import { checkGenerated } from '../playable/gate';
import { modesOf } from '../playable/project';
import { getTexture } from '../../assets/builtin';
import { themeById } from '../generator/catalog';
import { placeKindById } from '../generator/places';
import { POWER_IDS } from '../powers';
import { boomerIntoProject, boomerVariation, generateBoomer, heldBackNote, pickNovelSeed, resolveWorld, type BoomerResult } from './generate';
import { similarity } from './history';
import { foeInfo, reachOf, themeCast, themePowers } from './passes';
import { computeSeal } from './record';
import { BOOMER_THEMES, CLASSIC_POWERS } from './themes';
import { createProjectFromTemplate } from '../templates';
import type { BoomerSize } from './settings';

const seedOf = (n: number) => `PB${String(n).padStart(2, '0')}-${['K7QM', 'X2RA', 'TT9C', 'M4NE', 'Q8LZ'][n % 5]}`;

/** Every map a batch made, checked the same way. */
function expectPlayable(r: BoomerResult, label: string) {
  const fails = r.review.passes.filter((p) => [1, 2, 3, 8].includes(p.n) && !p.ok).map((p) => `${p.name}: ${p.notes.join('; ')}`);
  expect(fails, `${label}: ${fails.join(' | ')}`).toEqual([]);
  expect(r.review.fatal, label).toEqual([]);
  const f = r.level.floors[0];
  // No unreachable pickups (exact reach: doors opened only as the game allows).
  const reach = reachOf(r.level);
  for (const t of f.things)
    if (/^(pickup_|ammo_|power_|weapon_|key_|exit)/.test(t.type)) expect(reach.reachable(t.x, t.y), `${label}: ${t.type} at ${t.x},${t.y}`).toBe(true);
  // Every creature of the theme (or its partner's), every power-up of the theme.
  const cast = themeCast(r.world.theme, r.world.partner);
  const powers = themePowers(r.world.theme);
  for (const t of f.things) {
    if (t.type.startsWith('enemy_')) expect(cast.has(t.type.slice(6)), `${label}: ${t.type}`).toBe(true);
    if (t.type.startsWith('power_')) expect(powers.has(t.type), `${label}: ${t.type}`).toBe(true);
  }
  expect(f.things.some((t) => t.type === 'player_start')).toBe(true);
  expect(f.things.some((t) => t.type === 'exit')).toBe(true);
  expect(f.things.filter((t) => t.type.startsWith('enemy_')).length).toBeGreaterThan(4);
  expect(f.things.some((t) => t.type === 'document')).toBe(false);
  // PROG's strict playability gate (owner spec Part 6), on the map exactly as it lands in a project (and is locked).
  expect(r.ok, label).toBe(true);
  const put = boomerIntoProject(createProjectFromTemplate('PBS gate', 'empty'), r);
  const final = put.project.levels.find((l) => l.id === put.levelId)!;
  for (const mode of modesOf(final).length ? modesOf(final) : (['campaign'] as const)) {
    const strict = checkGenerated(final, mode);
    expect(strict.ok, `${label} (${mode}): ${strict.failures.map((x) => x.message).join(' | ')}`).toBe(true);
  }
  gateStats.push({ label, variation: r.variation, fallback: r.fallback });
}

/** Which variation each map needed (written out for the report). */
const gateStats: { label: string; variation: number; fallback: boolean }[] = [];
afterAll(() => {
  // Only where the builder's notes folder exists (never fails a run elsewhere).
  if (gateStats.length && existsSync('.agents/pbs'))
    writeFileSync(
      '.agents/pbs/gate-stats.txt',
      `${gateStats.length} maps; first try ${gateStats.filter((g) => g.variation === 0).length}; later variation ${gateStats.filter((g) => g.variation > 0 && !g.fallback).length}; fallback ${gateStats.filter((g) => g.fallback).length}\n` +
        gateStats.map((g) => `${g.label}: v${g.variation}`).join('\n'),
    );
});

describe('PBS: the theme tables use only real library items', () => {
  test('creatures, places, textures, power-ups and base kits all exist', () => {
    const bad: string[] = [];
    for (const t of BOOMER_THEMES) {
      if (!themeById(t.base)) bad.push(`${t.id}: base ${t.base}`);
      for (const id of [...t.creatures.common, ...t.creatures.rare, ...t.creatures.boss]) if (!foeInfo(id)) bad.push(`${t.id}: creature ${id}`);
      for (const id of t.places) if (!placeKindById(id)) bad.push(`${t.id}: place ${id}`);
      for (const id of [...(t.look?.ground ?? []), ...(t.look?.groundWall ?? [])]) if (!getTexture(id)) bad.push(`${t.id}: texture ${id}`);
      for (const p of [...t.powers, ...CLASSIC_POWERS]) if (!POWER_IDS.includes(p)) bad.push(`${t.id}: power ${p}`);
      for (const id of t.partners ?? []) if (!BOOMER_THEMES.some((x) => x.id === id)) bad.push(`${t.id}: partner ${id}`);
      if (t.creatures.common.length < 4 || !t.creatures.boss.length) bad.push(`${t.id}: too few creatures`);
    }
    expect(bad).toEqual([]);
    // The spec's themes are all there (25 with Random everything), plus two original combinations.
    expect(BOOMER_THEMES.length).toBeGreaterThanOrEqual(26);
  });
});

describe('PBS: 30 maps across the themes', () => {
  const sizes: BoomerSize[] = ['small', 'medium', 'small', 'medium', 'large'];
  const runs = Array.from({ length: 30 }, (_, k) => ({
    theme: BOOMER_THEMES[k % BOOMER_THEMES.length].id,
    seed: seedOf(k),
    size: sizes[k % sizes.length],
    intensity: (['calm', 'normal', 'intense'] as const)[k % 3],
    mix: (['auto', 'indoor', 'outdoor', 'mixed'] as const)[k % 4],
    difficulty: (['easy', 'medium', 'hard', 'insane'] as const)[k % 4],
  }));
  test.each(runs)('$theme $size $intensity $mix ($seed)', (s) => {
    const r = generateBoomer(s);
    expectPlayable(r, `${s.theme} ${s.seed}`);
    expect(r.world.theme.id).toBe(s.theme);
  });
});

describe('PBS: 20 Random everything maps', () => {
  const runs = Array.from({ length: 20 }, (_, k) => ({ theme: 'everything', seed: seedOf(100 + k), difficulty: 'medium' as const }));
  test.each(runs)('Random everything ($seed)', (s) => {
    const r = generateBoomer(s);
    expectPlayable(r, `everything ${s.seed}`);
    // A compatible world: the partner (if any) is one the theme lists.
    if (r.world.partner) expect(r.world.theme.partners).toContain(r.world.partner.id);
  });
});

describe('PBS: seeds', () => {
  test('the same settings and seed make the same map (and the name plays no part)', () => {
    const s = { theme: 'arctic', seed: 'SAME-0001', size: 'medium' as const };
    const a = generateBoomer(s);
    const b = generateBoomer(s);
    expect(JSON.stringify(b.level)).toBe(JSON.stringify(a.level));
    const p = createProjectFromTemplate('PBS', 'empty');
    const one = boomerIntoProject(p, a, { name: 'Cold Front' });
    const two = boomerIntoProject(p, b, { name: 'Another name' });
    const la = one.project.levels.find((l) => l.id === one.levelId)!;
    const lb = two.project.levels.find((l) => l.id === two.levelId)!;
    expect(computeSeal(la)).toBe(computeSeal(lb));
    expect(la.generated!.seal).toBe(lb.generated!.seal);
  });

  test('different seeds make meaningfully different maps (similarity reported)', () => {
    const maps = ['DIFF-0001', 'DIFF-0002', 'DIFF-0003', 'DIFF-0004', 'DIFF-0005', 'DIFF-0006'].map((seed) =>
      generateBoomer({ theme: 'hell', seed, size: 'medium' }),
    );
    const scores: number[] = [];
    for (let i = 0; i < maps.length; i++) for (let j = i + 1; j < maps.length; j++) scores.push(similarity(maps[i].entry, maps[j].entry));
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
    const max = Math.max(...scores);
    console.log(`PBS similarity, 6 Hell maps, 15 pairs: mean ${mean.toFixed(3)}, max ${max.toFixed(3)}, min ${Math.min(...scores).toFixed(3)}`);
    expect(max).toBeLessThan(0.85);
    expect(mean).toBeLessThan(0.7);
    expect(new Set(maps.map((m) => computeSeal(m.level))).size).toBe(maps.length);
    // The same map compared with itself is 1.
    expect(similarity(maps[0].entry, maps[0].entry)).toBe(1);
  });

  test('a new seed steers away from maps already in the history', () => {
    const history = [generateBoomer({ theme: 'military', seed: 'HIST-0001' }).entry];
    const got = pickNovelSeed({ theme: 'military' }, 12345, undefined, history);
    expect(got.result.settings.seed).not.toBe('HIST-0001');
    expect(got.alike).toBeLessThan(0.85);
    // The seed it picked makes the same map again from the seed alone.
    expect(JSON.stringify(generateBoomer({ theme: 'military', seed: got.result.settings.seed }).level)).toBe(JSON.stringify(got.result.level));
  });

  test('Random theme and Random everything resolve from the seed alone', () => {
    const a = resolveWorld({ theme: 'everything', seed: 'RAND-0001', size: 'small', difficulty: 'easy', intensity: 'calm', mix: 'auto' });
    const b = resolveWorld({ theme: 'everything', seed: 'RAND-0001', size: 'large', difficulty: 'hard', intensity: 'intense', mix: 'indoor' });
    expect([b.theme.id, b.place, b.size, b.intensity, b.mix]).toEqual([a.theme.id, a.place, a.size, a.intensity, a.mix]);
    const themes = new Set(
      Array.from(
        { length: 12 },
        (_, k) => resolveWorld({ theme: 'random', seed: `RAND-${k}`, size: 'small', difficulty: 'easy', intensity: 'calm', mix: 'auto' }).theme.id,
      ),
    );
    expect(themes.size).toBeGreaterThan(5);
  });
});

describe('PBS: Regenerate keeps the project tidy', () => {
  test('the replaced map’s own tune goes with it; a tune something else uses stays; the id and place stay', () => {
    let p = createProjectFromTemplate('PBS tidy', 'starter-room');
    const first = boomerIntoProject(p, generateBoomer({ theme: 'industrial', seed: 'TIDY-0001', size: 'small' }));
    p = first.project;
    const id = first.levelId;
    const at = p.levels.findIndex((l) => l.id === id);
    const tunes = (q: typeof p) => q.assets.filter((a) => a.kind === 'music').length;
    const after1 = tunes(p);
    const tune1 = p.levels[at].generated!.music!;
    expect(p.levels[at].environment.music).toBe(tune1);
    for (let i = 2; i <= 5; i++) p = boomerIntoProject(p, generateBoomer({ theme: 'random', seed: `TIDY-000${i}`, size: 'small' }), { replaceId: id }).project;
    expect(tunes(p)).toBeLessThanOrEqual(after1);
    expect(p.levels.findIndex((l) => l.id === id)).toBe(at);
    expect(p.assets.some((a) => a.id === tune1)).toBe(false);
    // A tune another map uses is kept.
    const own = p.levels[at].generated!.music!;
    p = { ...p, levels: p.levels.map((l, k) => (k === 0 && k !== at ? { ...l, environment: { ...l.environment, music: own } } : l)) };
    p = boomerIntoProject(p, generateBoomer({ theme: 'hell', seed: 'TIDY-0009', size: 'small' }), { replaceId: id }).project;
    expect(p.assets.some((a) => a.id === own)).toBe(at === 0 ? false : true);
  });
});

describe('PBS: a map that cannot be proved playable never reaches a player', () => {
  test('boomerIntoProject refuses a held-back map, and the note says why', () => {
    const r = generateBoomer({ theme: 'military', seed: 'GATE-0001', size: 'small' });
    expect(r.ok).toBe(true);
    // The same map, as if the gate had failed: refused, with a plain reason.
    const failed = {
      ...r,
      ok: false,
      review: {
        ...r.review,
        fatal: ['playable'],
        passes: r.review.passes.map((p) => (p.n === 3 ? { ...p, ok: false, notes: ['cannot be finished properly: the red key is behind its own door'] } : p)),
      },
    };
    expect(heldBackNote(failed)).toContain("can't be finished properly: the red key is behind its own door");
    expect(() => boomerIntoProject(createProjectFromTemplate('PBS', 'empty'), failed)).toThrow(/held back/);
  });

  test('the simpler fallback is the same theme, simpler, deterministic, and passes the strict check', () => {
    for (const s of [
      { theme: 'hell', seed: 'FALL-0001', size: 'large' as const, intensity: 'intense' as const },
      { theme: 'everything', seed: 'FALL-0002' },
      { theme: 'swamp', seed: 'FALL-0003', size: 'medium' as const, mix: 'outdoor' as const },
    ]) {
      for (const v of [100, 101]) {
        const r = boomerVariation(s, v);
        expect(r.fallback).toBe(true);
        expect(r.gen.options.complexity).toBe(1);
        expect(r.gen.options.boss).toBe(false);
        expect(r.world.theme.id).toBe(generateBoomer(s).world.theme.id);
        expect(JSON.stringify(boomerVariation(s, v).level)).toBe(JSON.stringify(r.level));
        expectPlayable(r, `fallback ${s.theme} ${s.seed} v${v}`);
      }
    }
  });
});
