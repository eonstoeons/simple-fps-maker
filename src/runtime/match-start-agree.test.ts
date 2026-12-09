/**
 * The start of an online map: the host's game and every guest's game place everyone themselves, and must agree, each
 * player on their own spot. A guest's own player standing on the map's start before the match made its game place
 * everyone differently (found with split-screen: player 3 started inside player 1; online play had it too).
 */
import { expect, test } from 'vitest';
import { createLevel } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { DEFAULT_MULTIPLAYER, type MatchMode } from '../project/multiplayer';
import { createRoom } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import type { MatchSetup } from './match';
import { LOOK } from './spwnqa-oracle.test';

/** One room, one player start: every other spot is made up round it. */
function oneStartRoom() {
  const base = createLevel('agree', 64, 64);
  const f = createRoom({ ...base.floors[0], things: [] }, { x: 4, y: 4, w: 24, h: 12 }, { ...LOOK, ceilingHeight: 32 });
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 6, y: 8 }, 0);
}

const where = (mode: MatchMode, people: number, local: number) => {
  const roster = Array.from({ length: people }, (_, i) => ({ slot: i, name: `P${i + 1}`, color: i, team: mode === 'team' ? i % 2 : -1, bot: false }));
  const setup: MatchSetup = {
    mode,
    role: local ? 'guest' : 'host',
    online: true,
    localSlot: local,
    roster,
    seed: 1234,
    settings: { ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true },
  } as MatchSetup;
  const g = headlessGame(oneStartRoom(), { match: setup });
  return g.matchInfo().fighters.map((f) => `${f.slot}@${f.x.toFixed(2)},${f.y.toFixed(2)}`);
};

for (const mode of ['coop', 'horde'] as const)
  for (const people of [2, 3, 4])
    test(`${mode}, ${people} players on a map with one start: every game puts everyone on the same spots, nobody on another`, () => {
      const host = where(mode, people, 0);
      expect(new Set(host.map((s) => s.split('@')[1])).size, host.join(' ')).toBe(people);
      for (let local = 1; local < people; local++) expect(where(mode, people, local), `player ${local + 1}'s game`).toEqual(host);
    });
