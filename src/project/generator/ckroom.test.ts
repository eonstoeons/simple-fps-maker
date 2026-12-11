/**
 * DQA-30 and QA2-6 (coordinator's ruling 2026-12-10: a map type that wants checkpoints keeps a safe spot on the main
 * way; make room, never loosen the checkpoint rules). Where only enemies crowd the spots a checkpoint could take, the
 * generator moves those enemies a few steps within their own area, by the enemy placer's own rules (enemyCheck.ts
 * foeSpotProblem, the quiet patches), and places the checkpoints again. These pin down that:
 * - the three DEVQA maps that had no checkpoint at Normal (DQCD-9000, 9041, 9048) now have one;
 * - nothing else changes: the same enemies (count, kinds, settings), each moved one in its own area within reach, on a
 *   spot the enemy placer allows; every other thing where it was;
 * - the placer's room requests change nothing it places (it only asks);
 * - foeCrowds, which the room is made by, is the analyser's own enemy rule, cell for cell.
 */
import { describe, expect, it } from 'vitest';
import { enemyDef } from '../../runtime/enemies';
import { checkpointsOf } from '../checkpoints';
import { analyse, BAD } from '../checkpointgen/analyse';
import { foeCrowds, placeCheckpoints, type CheckpointDensity } from '../checkpointgen';
import { isFoe } from '../rules';
import type { EnemyId, Level, Thing } from '../types';
import { CK_ROOM } from './ckroom';
import { byQuietPatch, foeHeadroom, foeRadius, foeSpotProblem } from './enemyCheck';
import { buildOnce, DEFAULT_CONTEXT, generateMap, normalizeOptions, type GenOptions } from './index';

const opts = (theme: string, mode: 'campaign' | 'coop', code: string, checkpoints: CheckpointDensity = 'normal') =>
  normalizeOptions({ theme, size: 'small', complexity: 3, code, mode, music: false, checkpoints });

/** Build one variation with the room on or off (the switch put back after). */
function build(o: GenOptions, attempt: number, on: boolean) {
  const was = CK_ROOM.on;
  CK_ROOM.on = on;
  try {
    return buildOnce(o, DEFAULT_CONTEXT, attempt);
  } finally {
    CK_ROOM.on = was;
  }
}

const byId = (ts: readonly Thing[]) => [...ts].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

describe('DQA-30: room for a checkpoint', () => {
  const cases: [string, 'campaign' | 'coop', string][] = [
    ['horror', 'campaign', 'DQCD-9000'],
    ['military', 'coop', 'DQCD-9041'],
    ['urban', 'coop', 'DQCD-9048'],
  ];
  for (const [theme, mode, code] of cases)
    it(`${code} (${theme} small ${mode}, Normal) has a checkpoint; only enemies moved, by the enemy placer's rules`, () => {
      const o = opts(theme, mode, code);
      const r = generateMap(o);
      expect(r.ok).toBe(true);
      expect(checkpointsOf(r.level).length, `${code}: checkpoints`).toBeGreaterThanOrEqual(1);
      expect(r.checkpointNotes ?? [], `${code}: notes`).toContainEqual(expect.stringMatching(/^To make room for a checkpoint, \d+ enem/));
      expect(r.attempt).toBeLessThan(100);

      // The same variation without the room: the map as it was (no checkpoint), to compare thing by thing.
      const off = build(o, r.attempt, false);
      const on = build(o, r.attempt, true);
      expect(checkpointsOf(on.level).length).toBeGreaterThan(checkpointsOf(off.level).length);
      expect(on.level.floors.length).toBe(off.level.floors.length);
      for (let f = 1; f < on.level.floors.length; f++) expect(on.level.floors[f].things).toEqual(off.level.floors[f].things);
      const g0 = on.level.floors[0];
      const W = g0.width;
      const before = off.level.floors[0].things.filter((t) => t.type !== 'checkpoint');
      const after = g0.things.filter((t) => t.type !== 'checkpoint');
      // Everything but the enemies where it was; the very same enemies.
      expect(byId(after.filter((t) => !isFoe(t)))).toEqual(byId(before.filter((t) => !isFoe(t))));
      const was = new Map(before.filter(isFoe).map((t) => [t.id, t]));
      const now = after.filter(isFoe);
      expect(now.length).toBe(was.size);
      const quiet = on.placed.stats.quiet ?? [];
      const starts = after.filter((t) => t.type === 'player_start' || t.type === 'start_coop').map((t) => ({ x: t.x, y: t.y }));
      let moved = 0;
      for (const t of now) {
        const w = was.get(t.id)!;
        expect(w, t.id).toBeDefined();
        expect({ ...t, x: 0, y: 0 }).toEqual({ ...w, x: 0, y: 0 });
        if (t.x === w.x && t.y === w.y) continue;
        moved++;
        const x = Math.floor(t.x);
        const y = Math.floor(t.y);
        const x0 = Math.floor(w.x);
        const y0 = Math.floor(w.y);
        expect([t.x, t.y], `${t.id}: on a cell's middle`).toEqual([x + 0.5, y + 0.5]);
        expect(t.type === 'enemy_boss' || t.props.boss === true, `${t.id}: a boss never moves`).toBe(false);
        expect(Math.hypot(x - x0, y - y0), `${t.id}: within reach`).toBeLessThanOrEqual(12);
        expect(on.built.owner[y * W + x], `${t.id}: in its own area`).toBe(on.built.owner[y0 * W + x0]);
        // The enemy placer's own rules for the spot (populate's safety pass), with every other enemy where it is now.
        const head = Math.min((enemyDef(t.type.slice(6) as EnemyId)?.height ?? 7) + 0.5, foeHeadroom(g0.cells[y0 * W + x0]));
        const others = now.filter((u) => u.id !== t.id).map((u) => ({ x: u.x, y: u.y, r: foeRadius(u.type) }));
        expect(foeSpotProblem(g0, x, y, foeRadius(t.type), head, others, starts), `${t.id} at ${x},${y}`).toBe('');
        expect(byQuietPatch(g0, x, y, quiet), `${t.id} at ${x},${y}: by a quiet patch`).toBe(false);
      }
      expect(moved, `${code}: enemies moved`).toBeGreaterThan(0);
    }, 60_000);

  it('the same code makes the same map with the room made', () => {
    const o = opts('horror', 'campaign', 'DQCD-9000');
    expect(JSON.stringify(generateMap(o).level)).toBe(JSON.stringify(generateMap(o).level));
  }, 60_000);
});

describe('DQA-30: the placer only asks for room', () => {
  const gen = (o: Partial<GenOptions>): Level => generateMap({ mode: 'campaign', music: false, complexity: 3, ...o, checkpoints: 'off' }).level;
  const cases: [Partial<GenOptions>, CheckpointDensity][] = [
    [{ theme: 'horror', size: 'small', code: 'DQCD-9000' }, 'normal'],
    [{ theme: 'scifi', size: 'large', code: 'QA2K-301C', route: 'complex', complexity: 5 }, 'normal'],
    [{ theme: 'industrial', size: 'large', code: 'DQCD-9033' }, 'many'],
  ];
  for (const [o, density] of cases)
    it(`${o.code} ${density}: the same checkpoints with room asked for; each spot asked for is one only enemies crowd`, () => {
      const level = gen(o);
      const base = { mode: 'campaign' as const, density, size: o.size, seed: o.code };
      const plain = placeCheckpoints(level, { ...base, analysis: analyse(level, { mode: 'campaign' }) });
      const an = analyse(level, { mode: 'campaign' });
      const asked = placeCheckpoints(level, { ...base, analysis: an, room: true });
      expect(asked.placed).toEqual(plain.placed);
      expect(JSON.stringify(asked.level)).toBe(JSON.stringify(plain.level));
      expect(plain.crowded).toBeUndefined();
      for (const c of asked.crowded ?? []) {
        const fl = an.level.floors[c.floor];
        expect(an.bad[c.floor][c.y * fl.width + c.x] & BAD.enemy, `${c.x},${c.y}`).not.toBe(0);
        expect(c.foes.length).toBeGreaterThan(0);
        for (const f of c.foes) {
          const t = an.level.floors[f.floor].things.find((u) => u.id === f.id)!;
          expect(foeCrowds(an.level, !!an.upper, c.floor, c.x, c.y, f.floor, t), `${f.id} crowds ${c.x},${c.y}`).toBe(true);
        }
      }
    }, 60_000);
});

describe('DQA-30: foeCrowds is the analyser’s enemy rule', () => {
  it('cell for cell on a map with hidden enemies', () => {
    const level = generateMap({
      mode: 'campaign',
      music: false,
      theme: 'scifi',
      size: 'large',
      complexity: 5,
      route: 'complex',
      code: 'QA2K-301C',
      checkpoints: 'off',
    }).level;
    const an = analyse(level, { mode: 'campaign' });
    expect(an.level.floors.flatMap((f) => f.things).some((t) => isFoe(t) && t.props.hidden === true)).toBe(true);
    let marked = 0;
    an.level.floors.forEach((fl, f) => {
      for (let y = 0; y < fl.height; y++)
        for (let x = 0; x < fl.width; x++) {
          const bad = (an.bad[f][y * fl.width + x] & BAD.enemy) !== 0;
          const crowded = an.level.floors.some((g, k) => g.things.some((t) => foeCrowds(an.level, !!an.upper, f, x, y, k, t)));
          if (bad) marked++;
          if (bad !== crowded) expect({ f, x, y, bad, crowded }).toBe(null);
        }
    });
    expect(marked).toBeGreaterThan(0);
  }, 60_000);
});
