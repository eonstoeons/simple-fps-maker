/**
 * SWX (owner, 2026-12-11): switches "a little easier to find depending on the complexity of the map". Up to normal
 * complexity (3, the default) a shortcut's switch is the free spot nearest the door it opens (before: the first spot
 * along the corridor, up to 3 cells away: 6 of 22 were 3 steps off in a sample of 40 maps); complex maps keep theirs.
 */
import { describe, expect, it } from 'vitest';
import { generateMap } from './index';

function switchSteps(complexity: number, maps: number): { steps: number[]; ok: number } {
  const steps: number[] = [];
  let ok = 0;
  for (let k = 0; k < maps; k++) {
    const r = generateMap({ code: `SWX-${String(k).padStart(4, '0')}`, size: 'medium', complexity, mode: 'campaign' });
    if (r.ok) ok++;
    for (const f of r.level.floors)
      for (const t of f.things)
        if (t.type === 'switch' && t.links?.length) steps.push(Math.abs(Math.floor(t.x) - t.links[0].x) + Math.abs(Math.floor(t.y) - t.links[0].y));
  }
  return { steps, ok };
}

describe('SWX: shortcut switches by their doors', () => {
  it('normal complexity: (almost) every switch right by the door it opens, never 3 steps off; the maps pass their checks', () => {
    const { steps, ok } = switchSteps(3, 20);
    expect(ok).toBe(20);
    expect(steps.length).toBeGreaterThan(5);
    expect(Math.max(...steps)).toBeLessThanOrEqual(2);
    expect(steps.filter((d) => d === 1).length / steps.length).toBeGreaterThanOrEqual(0.9);
  });

  it('complex maps still pass their checks, their switches within the 3 steps as before', () => {
    const { steps, ok } = switchSteps(5, 12);
    expect(ok).toBe(12);
    expect(Math.max(...steps)).toBeLessThanOrEqual(3);
  });
});
