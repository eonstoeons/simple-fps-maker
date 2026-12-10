/**
 * COOP-1 (found by tests/e2e/weapon-library.spec.ts in the final release pass, 2026-12-10): on a co-op map with one
 * player start, every player after the first was placed on that start too, inside the player standing there (pushed
 * apart a moment later, and in the way). Now they start beside it, and the host's game and each guest's own game
 * agree where (both place everyone themselves).
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { DEFAULT_MULTIPLAYER } from '../project/multiplayer';
import { createRoom } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import type { Floor, Level } from '../project/types';
import type { MatchSetup, RosterEntry } from './match';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

function room(): Level {
  const base = createLevel('coop-spawn', 24, 16);
  const f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 4, y: 4, w: 14, h: 9 }, LOOK);
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 6, y: 6 }, 90);
}

const person = (slot: number): RosterEntry => ({ slot, name: slot ? `Guest ${slot}` : 'Host', color: slot, team: -1, bot: false });
const setup = (people: number, localSlot: number): MatchSetup => ({
  mode: 'coop',
  role: localSlot ? 'guest' : 'host',
  online: true,
  localSlot,
  roster: Array.from({ length: people }, (_, i) => person(i)),
  settings: { ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true },
});
type Placed = { slot: number; p: { x: number; y: number } };
const where = (g: unknown) =>
  (g as { fighters: Placed[] }).fighters.map((f) => ({ slot: f.slot, x: f.p.x, y: f.p.y })).sort((a, b) => a.slot - b.slot);

describe('co-op starts on a map with one player start', () => {
  it('each player starts on open floor of their own, the first on the start; host and guests agree', () => {
    const level = room();
    const host = headlessGame(level, { match: setup(3, 0) });
    const spots = where(host);
    expect(spots[0]).toMatchObject({ x: 6.5, y: 6.5 });
    for (let i = 0; i < spots.length; i++)
      for (let j = i + 1; j < spots.length; j++) expect(Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y)).toBeGreaterThanOrEqual(0.99);
    // Beside the start (within a cell or two), not across the room.
    for (const s of spots) expect(Math.hypot(s.x - 6.5, s.y - 6.5)).toBeLessThan(2);
    // Each guest's own game places everyone the same way.
    for (const slot of [1, 2]) {
      const guest = headlessGame(level, { match: setup(3, slot) });
      expect(where(guest)).toEqual(spots);
      const me = guest.state();
      expect({ x: me.x, y: me.y }).toEqual({ x: spots[slot].x, y: spots[slot].y });
    }
  });
});
