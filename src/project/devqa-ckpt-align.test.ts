/**
 * DEVQA (DQA-27 follow-up): the checkpoint checker and the authoritative order agree on what is off the main way. A
 * checkpoint the checker calls "off the main way (in a side room or dead end)" by distance is numbered as a side
 * branch by checkpointOrder ('branch', numbered where its branch leaves the way), and every 'branch' one is called off
 * the main way by the checker. Both use the same BRANCH (CKGEN, 08:5x). Independent of CKGEN's tests: generated maps
 * (no area hints, as the editor checks them) with checkpoints scattered over their open floor, near and far from the
 * way through.
 */
import { describe, expect, it } from 'vitest';
import { checkCheckpoints } from './checkpointgen/check';
import { checkpointOrder } from './checkpointgen/order';
import { generateMap } from './generator';
import type { Level, Thing } from './types';

const OFF = 'off the main way (in a side room or dead end)';

/** The map with checkpoints on every k-th open floor cell of the ground floor (up to `most`), numbered as placed. */
function scatter(level: Level, k: number, most: number): Level {
  const f = level.floors[0];
  const used = new Set(f.things.map((t) => `${Math.floor(t.x)},${Math.floor(t.y)}`));
  const add: Thing[] = [];
  let seen = 0;
  f.cells.forEach((c, i) => {
    const x = i % f.width;
    const y = Math.floor(i / f.width);
    if (add.length >= most || c.kind !== 'floor' || c.door || c.lift || c.secret || used.has(`${x},${y}`)) return;
    if (seen++ % k) return;
    add.push({ id: `dqa_cp_${x}_${y}`, type: 'checkpoint', x: x + 0.5, y: y + 0.5, angle: 0, props: { order: add.length + 1 } } as Thing);
  });
  const others = f.things.filter((t) => t.type !== 'checkpoint');
  return { ...level, floors: [{ ...f, things: [...others, ...add] }, ...level.floors.slice(1)] };
}

describe('DEVQA: checker "off the main way" and order "branch" agree', () => {
  const cases: [string, string, 'small' | 'medium' | 'large', 'campaign' | 'coop'][] = [
    ['DQAL-0001', 'horror', 'medium', 'campaign'],
    ['DQAL-0002', 'industrial', 'large', 'campaign'],
    ['DQAL-0003', 'fantasy', 'medium', 'coop'],
    ['DQAL-0004', 'scifi', 'small', 'campaign'],
    ['DQAL-0005', 'military', 'large', 'coop'],
    ['DQAL-0006', 'ancient', 'medium', 'campaign'],
  ];
  let branches = 0;
  let mains = 0;
  for (const [code, theme, size, mode] of cases)
    it(`${code} ${theme} ${size} ${mode}`, () => {
      const r = generateMap({ theme, size, complexity: 3, code, mode, music: false, checkpoints: 'off' });
      expect(r.ok).toBe(true);
      const level = scatter(r.level, 23, 40);
      const order = checkpointOrder(level, { mode });
      const check = checkCheckpoints(level, { mode });
      if (!order.ok || !check.routed) return; // no way through to follow: nothing to compare (reported elsewhere)
      const offByCheck = new Set(
        check.warnings
          .concat(check.failed)
          .filter((w) => w.rule === 'side' && w.message.includes(OFF))
          .map((w) => w.thing),
      );
      const rows = order.order.filter((c) => c.place === 'main' || c.place === 'branch');
      const disagree = rows.filter((c) => (c.place === 'branch') !== offByCheck.has(c.id)).map((c) => `${c.id} ${c.place} checker:${offByCheck.has(c.id)}`);
      branches += rows.filter((c) => c.place === 'branch').length;
      mains += rows.filter((c) => c.place === 'main').length;
      expect(disagree, `${code}: checker and order disagree`).toEqual([]);
    });
  it('the sample had checkpoints both on and off the way', () => {
    console.log(`[DQA] align: ${mains} main, ${branches} branch`);
    expect(mains).toBeGreaterThan(0);
    expect(branches).toBeGreaterThan(0);
  });
});
