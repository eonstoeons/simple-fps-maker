/**
 * DEVQA (checkpoint spec, Agent 10): a save made before CKRT's change (doors and lifts as plain lists, no floor/x/y, in the
 * game's own list order; HEAD's Game.snapshot) must still restore every door and lift onto the same one, and a new save
 * must restore by place even if its lists come back in another order. Real generated maps (many doors), with lifts
 * added on two floor cells, so both lists are exercised. Independent of CKRT's own tests in persistentWorld.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { generateMap } from './generator';
import { headlessGame } from './playable/headless';
import type { Level } from './types';

/** A generated map with a lift on two plain floor cells away from doors (generated maps have none). */
function withLifts(level: Level): Level {
  const f0 = level.floors[0];
  const picks: number[] = [];
  for (let i = 0; i < f0.cells.length && picks.length < 2; i += 97) {
    const c = f0.cells[i];
    if (c.kind === 'floor' && !c.door && !c.lift) picks.push(i);
  }
  const cells = f0.cells.map((c, i) => (picks.includes(i) ? { ...c, lift: { to: c.floorHeight + 4, wait: 2, speed: 4 } } : c));
  return { ...level, floors: [{ ...f0, cells }, ...level.floors.slice(1)] };
}

/** The pre-change save shape: the same lists, without floor/x/y. */
function oldShape<T extends { doors: object[]; lifts: object[] }>(save: T): T {
  const strip = <U extends object>(q: U) => {
    const { floor: _f, x: _x, y: _y, ...rest } = q as U & { floor?: number; x?: number; y?: number };
    return rest as U;
  };
  return { ...save, doors: save.doors.map(strip), lifts: save.lifts.map(strip) };
}

describe('DEVQA: quick saves from before the by-place change still restore doors and lifts onto the same ones', () => {
  for (const code of ['DQSV-0001', 'DQSV-0002']) {
    it(code, () => {
      const r = generateMap({ theme: 'industrial', size: 'medium', complexity: 4, code, mode: 'campaign', music: false });
      const level = withLifts(r.level);
      const g = headlessGame(level);
      expect(g.doors.length, 'the map has several doors').toBeGreaterThan(3);
      expect(g.lifts.length, 'the map has the two lifts').toBe(2);
      // A distinct state per door and lift: every other door fully open, the lifts at different heights.
      g.doors.forEach((d, i) => {
        if (i % 2 === 0) {
          d.open = 1;
          d.target = 1;
        }
      });
      g.lifts[0].pos = g.lifts[0].pos + 3;
      const save = g.snapshot()!;
      expect(save).toBeTruthy();
      const want = g.doors.map((d) => `${d.floor}:${d.x},${d.y}=${d.open}/${d.target}`);
      const wantLift = g.lifts.map((l) => `${l.floor}:${l.cells[0].x},${l.cells[0].y}=${l.pos}`);

      // Old shape, same order: by index onto the same doors and lifts.
      const g1 = headlessGame(level);
      expect(g1.restore(oldShape(save))).toBe(true);
      expect(g1.doors.map((d) => `${d.floor}:${d.x},${d.y}=${d.open}/${d.target}`)).toEqual(want);
      expect(g1.lifts.map((l) => `${l.floor}:${l.cells[0].x},${l.cells[0].y}=${l.pos}`)).toEqual(wantLift);

      // New shape, lists reversed: by place.
      const g2 = headlessGame(level);
      expect(g2.restore({ ...save, doors: [...save.doors].reverse(), lifts: [...save.lifts].reverse() })).toBe(true);
      expect(g2.doors.map((d) => `${d.floor}:${d.x},${d.y}=${d.open}/${d.target}`)).toEqual(want);
      expect(g2.lifts.map((l) => `${l.floor}:${l.cells[0].x},${l.cells[0].y}=${l.pos}`)).toEqual(wantLift);
    });
  }
});
