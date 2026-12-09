/**
 * The owner asked for supplies that follow the difficulty on generated maps: Easy much more and close together (with
 * a weapon near the start), Hard and Insane fewer and further apart; horde in the middle; deathmatch and team the same.
 */
import { describe, expect, it } from 'vitest';
import { generateMap, type GenOptions } from './index';
import { allThemes, themeKit } from './catalog';
import { RULES, suppliesFor } from './rules';
import type { Difficulty, Thing } from '../types';

const D: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];
const SUPPLY = /^(ammo_|pickup_|weapon_)/;
const CODES = ['AAAA-AAAA', 'K7QM-29XA', 'BCDE-2345', 'MNPQ-RSTU'];

const supplies = (things: Thing[]) => things.filter((t) => SUPPLY.test(t.type));
/** The mean distance from each supply pickup to the nearest other one. */
function meanGap(things: Thing[]): number {
  const s = supplies(things);
  const gaps = s.map((t) => Math.min(...s.filter((u) => u !== t).map((u) => Math.hypot(u.x - t.x, u.y - t.y))));
  return gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length);
}
function tally(mode: GenOptions['mode'], d: Difficulty, size: GenOptions['size'] = 'medium') {
  let count = 0;
  let gap = 0;
  for (const code of CODES) {
    const r = generateMap({ mode, size, difficulty: d, code, theme: 'military', complexity: 3, music: false });
    expect(r.ok, `${mode} ${d} ${code}: ${r.check.failures.join(' | ')}`).toBe(true);
    const th = r.level.floors[0].things;
    count += supplies(th).length;
    gap += meanGap(th);
  }
  return { count: count / CODES.length, gap: gap / CODES.length };
}

describe('generated supplies follow the difficulty', () => {
  for (const mode of ['campaign', 'coop'] as const)
    it(`${mode}: more and closer on Easy, fewer and further apart on Hard and Insane`, () => {
      const t = Object.fromEntries(D.map((d) => [d, tally(mode, d)])) as Record<Difficulty, { count: number; gap: number }>;
      expect(t.easy.count).toBeGreaterThan(t.medium.count * 1.5);
      expect(t.hard.count).toBeLessThan(t.medium.count * 0.9);
      expect(t.insane.count).toBeLessThan(t.hard.count);
      expect(t.easy.gap).toBeLessThan(t.medium.gap);
      expect(t.medium.gap).toBeLessThan(t.hard.gap);
      expect(t.hard.gap).toBeLessThan(t.insane.gap);
    }, 120000);

  it('horde: Easy has more than Medium, but less than the campaign gets on Easy', () => {
    const easy = tally('horde', 'easy');
    const medium = tally('horde', 'medium');
    expect(easy.count).toBeGreaterThan(medium.count);
    expect(tally('horde', 'insane').count).toBeLessThan(medium.count);
    expect(suppliesFor('horde', 'easy')!.amount).toBeGreaterThan(suppliesFor('horde', 'medium')!.amount);
    expect(suppliesFor('horde', 'easy')!.amount).toBeLessThan(suppliesFor('campaign', 'easy')!.amount);
    expect(suppliesFor('deathmatch', 'easy')).toBeNull();
    expect(suppliesFor('team', 'insane')).toBeNull();
  }, 120000);

  it('Easy: a weapon near the start, no big hitters and no boss unless asked', () => {
    const damage = new Map(
      allThemes()
        .flatMap((t) => [...themeKit(t).foes, ...themeKit(t).bosses])
        .map((f) => [f.type, f.damage]),
    );
    for (const theme of ['prehistoric', 'fantasy', 'horror', 'military'])
      for (const code of CODES.slice(0, 2)) {
        const r = generateMap({ mode: 'campaign', size: 'large', difficulty: 'easy', code, theme, music: false });
        const th = r.level.floors[0].things;
        const start = th.find((t) => t.type === 'player_start')!;
        const near = Math.min(...th.filter((t) => t.type.startsWith('weapon_')).map((t) => Math.hypot(t.x - start.x, t.y - start.y)));
        expect(near, `${theme} ${code}`).toBeLessThanOrEqual(6);
        const foes = th.filter((t) => t.type.startsWith('enemy_'));
        expect(
          foes.some((t) => t.props.boss),
          `${theme} ${code}: no boss`,
        ).toBe(false);
        for (const t of foes) expect(damage.get(t.type) ?? 0, `${theme} ${code}: ${t.type}`).toBeLessThanOrEqual(RULES.easyFoes.damage);
      }
  }, 120000);

  it('the same code and settings make the same map', () => {
    for (const o of [
      { mode: 'campaign', difficulty: 'easy', code: 'K7QM-29XA' },
      { mode: 'horde', difficulty: 'insane', code: 'BCDE-2345' },
    ] as const) {
      const a = generateMap({ ...o, size: 'small', music: false });
      const b = generateMap({ ...o, size: 'small', music: false });
      expect(JSON.stringify(b.level)).toBe(JSON.stringify(a.level));
    }
  });

  // Fingerprints of the things on these maps, made with the generator before supplies followed the difficulty: deathmatch
  // and team maps must not change (the owner: "keep deathmatch the same"). If the generator is changed on purpose in a
  // way that moves things on versus maps, make these again.
  // MPH: fair spawn placement, 2026-12-07: starts moved out of foes' sight, dead ends and strong weapons' reach (spawns.ts),
  // cover blocks breaking the longest sight lines (versus.ts): the pins were made again. Difficulty still changes nothing
  // on these maps but the monsters (checked below: Easy and Insane give the same map).
  // MPH 2026-12-08: objective markers (hill, 3 control points, 2 flags) on DM/Team maps.
  // ARENA 2026-12-08: deathmatch and team maps are arenas made for the mode (generator/arena/): the pins were made again.
  // ARENA 2026-12-08 (later): grid arena forms and outlines, and the things budget (generator/arena/budget.ts): made again.
  // ARENA 2026-12-08 (MPH-15): clearWays takes standing props from beside stairs and doorways and the wide ones that spill into the way (bots got pinned): fewer things.
  // WPV 2026-12-09 (owner: "especially machine guns"): the urban theme's arsenal gained a light machine gun, which is now
  // one of the urban team map's three strong weapons (the same places and count): its pin was made again. The others
  // are unchanged.
  it('deathmatch and team maps are the same as before', () => {
    const CASES = [
      [{ mode: 'deathmatch', difficulty: 'easy', theme: 'military', code: 'K7QM-29XA', monsters: true }, '87951868', 103],
      [{ mode: 'deathmatch', difficulty: 'insane', theme: 'horror', code: 'AAAA-AAAA' }, '6aaeab46', 113],
      [{ mode: 'team', difficulty: 'easy', theme: 'urban', code: 'BCDE-2345' }, '48a1e667', 103],
      [{ mode: 'team', difficulty: 'hard', theme: 'military', code: 'ZZZZ-9999', monsters: true }, '312fc597', 122],
    ] as const;
    const fnv = (s: string) => {
      let h = 0x811c9dc5;
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
      return h.toString(16);
    };
    const got = CASES.map(([o]) => {
      const th = generateMap({ ...o, size: 'small', music: false }).level.floors[0].things;
      return [fnv(th.map((t) => `${t.type}@${t.x},${t.y}`).join(';')), th.length];
    });
    expect(got).toEqual(CASES.map(([, hash, n]) => [hash, n]));
    // Deathmatch and team maps without monsters do not change with the difficulty at all.
    for (const [o] of CASES.filter(([c]) => !('monsters' in c))) {
      const easy = generateMap({ ...o, difficulty: 'easy', size: 'small', music: false }).level;
      const insane = generateMap({ ...o, difficulty: 'insane', size: 'small', music: false }).level;
      expect(JSON.stringify(insane.floors), JSON.stringify(o)).toBe(JSON.stringify(easy.floors));
    }
  }, 60000);
});
