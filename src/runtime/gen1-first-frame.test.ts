/** GEN-1: the frame loop never hands a negative time step on (the first frame's time can be before start() read the clock). */
import { afterEach, expect, test, vi } from 'vitest';
import { createLevel } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom } from '../project/ops';
import { headlessGame } from '../project/playable/headless';

afterEach(() => vi.unstubAllGlobals());

test('the first frame, stamped before start(), gets a time step of 0, not less', () => {
  const base = createLevel('gen1', 12, 10);
  const f = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 10, h: 8 }, { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' });
  const g = headlessGame(setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 3 }, 0));
  let frame: ((now: number) => void) | null = null;
  vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => ((frame = cb), 1));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  const steps: number[] = [];
  g.onFrame = (dt) => steps.push(dt);
  g.start();
  const t0 = performance.now();
  frame!(t0 - 40); // stamped 40 ms before start() read the clock
  frame!(t0 + 16);
  expect(steps[0]).toBe(0);
  expect(steps[1]).toBeGreaterThan(0);
  g.stop();
});
