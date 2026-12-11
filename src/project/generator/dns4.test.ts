/**
 * DNS-4: the enemy safety pass left an enemy where it stood when its own area had no spot that kept every rule, even
 * with its body in a wall or inside a prop (DNRM-0023: one in a prop, one in a wall; DNRM-0046: one in a wall). Now
 * such an enemy goes to the nearest good spot in a neighbouring area; one that only stands too close to another or by
 * the start stays as before, so other maps come out the same.
 */
import { describe, expect, it } from 'vitest';
import { generateMap, type GenOptions } from './index';
import { enemyFindings } from './enemyCheck';
import { isFoe } from '../rules';

const MAPS: [string, Partial<GenOptions>][] = [
  ['DNRM-0023', { mode: 'coop', size: 'huge', theme: 'western', difficulty: 'medium', complexity: 4, code: 'DNRM-0023', music: false }],
  ['DNRM-0046', { mode: 'campaign', size: 'huge', theme: 'prehistoric', difficulty: 'insane', complexity: 2, code: 'DNRM-0046', music: false }],
];

describe('DNS-4: no generated enemy is left in a wall or a prop', () => {
  for (const [name, o] of MAPS)
    it(`${name}: every enemy kept, none in a wall or a prop`, () => {
      const r = generateMap(o);
      expect(r.ok).toBe(true);
      const f = enemyFindings(r.level);
      expect({ inProp: f.inProp, wall: f.wall, badCell: f.badCell }).toEqual({ inProp: 0, wall: 0, badCell: 0 });
      // Moved, not removed: as many enemies as before the fix (79 and 85). THEMEV (2026-12-11): DNRM-0046's squads now mix
      // more kinds of dinosaur and animal, and one more of them fits on the map: 86 (the safety pass, settleFoes, moves
      // an enemy or leaves it, never removes one).
      expect(r.level.floors.flatMap((fl) => fl.things.filter((t) => isFoe(t))).length).toBe(name === 'DNRM-0023' ? 79 : 86);
    }, 300_000);
});
