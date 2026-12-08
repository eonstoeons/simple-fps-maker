/**
 * DEVQA (owner spec Part 14, the editor's Check map): the editor checks hand-made maps with checkPlayable non-strict
 * (src/editor/playableFix.ts checkOpenMap -> project.ts checkMapIn, no strict). Non-strict may soften advice for
 * hand-made maps, but a map whose exit can never be reached must never be called finishable: "This map can be finished
 * on every difficulty" would then be a false claim to the creator. Fixtures: ADV's hand-made stuck maps.
 */
import { describe, expect, it } from 'vitest';
import { ADV_FIXTURES } from './devqa-adv-fixtures';
import { checkPlayable } from './playable';

// Stuck maps (every one is stuck by construction; ADV's claims prove it) where the exit lies behind the trouble.
const STUCK_EXIT = ['key-on-high-ledge', 'remote-door-no-switch', 'key-upstairs-no-way-up', 'twenty-levers-trap-last'];

describe('DEVQA: the editor check (non-strict) never calls a stuck map finishable', () => {
  for (const id of STUCK_EXIT) {
    it(id, () => {
      const fx = ADV_FIXTURES.find((f) => f.id === id);
      expect(fx, `fixture ${id} exists`).toBeTruthy();
      const b = fx!.build();
      expect(fx!.expect).toBe('stuck');
      const r = checkPlayable(b.level, { mode: 'campaign', story: b.story });
      const said = [...r.failures, ...r.warnings].map((f) => `${f.code}: ${f.message}`).join(' || ');
      expect(r.ok, `non-strict says ok for a stuck map; it said: ${said}`).toBe(false);
    });
  }
});
