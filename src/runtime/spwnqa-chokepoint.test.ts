/**
 * SPWNQA, for CKGEN and the coordinator (chokepoint checkpoint pads): a measurement, not a verdict. A checkpoint pad
 * in a corridor 2 cells wide; after it is reached, one or two awake enemies are put in the corridor 2, 4 or 6 cells
 * from the pad; the player dies and comes back (Persistent World Respawn, and Normal for comparison). Recorded in the
 * REAL game: each enemy's distance from the player and whether it can see them (the game's own line of sight, eye to
 * eye) at the comeback and 3 s later, and the health lost in those 3 s. Written to .agents/spwnqa/chokepoint.jsonl.
 */
import { appendFileSync, existsSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../project/defaults';
import { headlessGame } from '../project/playable/headless';
import { emptyStory } from '../project/story';
import type { GameSettings, ThingType } from '../project/types';
import type { Game } from './game';
import { EYE_HEIGHT } from './player';
import { hall, push, setCells } from './spwnqa-oracle.test';

const OUT = '.agents/spwnqa/chokepoint.jsonl';
afterEach(() => vi.restoreAllMocks());
function seedRandom(seed: number) {
  let s = seed >>> 0;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  });
}

/** The hall narrowed to a corridor 2 cells wide (y 4..5) from x 8 to 30; the pad at (15, 4); enemies asleep far off at x 36. */
function corridor(kinds: ThingType[]) {
  return hall((f) => {
    const wall: [number, number][] = [];
    for (let x = 8; x <= 30; x++) for (let y = 1; y <= 10; y++) if (y !== 4 && y !== 5) wall.push([x, y]);
    f = setCells(f, wall, { kind: 'wall' });
    f = push(f, { id: 'cp1', type: 'checkpoint', x: 15.5, y: 4.5, props: { order: 1 } });
    kinds.forEach((k, i) => (f = push(f, { id: `e${i}`, type: k, x: 36.5, y: 2.5 + i * 3, angle: 180 })));
    return f;
  });
}

function measure(g: Game) {
  const s = g.state();
  return s.enemies
    .filter((e) => e.mode !== 'dead')
    .map((e) => ({
      id: e.id,
      dist: Math.round(Math.hypot(e.x - s.x, e.y - s.y) * 100) / 100,
      inSight: g.lineClear(s.x, s.y, s.z + EYE_HEIGHT, e.x, e.y, e.z + EYE_HEIGHT),
      awake: e.awake,
    }));
}

const KINDS: ThingType[][] = [['enemy_zombie'], ['enemy_soldier'], ['enemy_zombie', 'enemy_soldier']];
const DISTS = [2, 4, 6];

describe('SPWNQA chokepoint pads: enemies near a checkpoint in a corridor 2 cells wide at the comeback', () => {
  for (const mode of ['persistent', 'normal'] as const)
    for (const kinds of KINDS)
      for (const d of DISTS)
        it(`${mode}: ${kinds.join('+')} put ${d} cells from the pad`, () => {
          seedRandom(1000 + d);
          const settings: GameSettings = { ...defaultSettings('', 'x'), checkpointRespawn: mode };
          delete settings.preventResourceSoftlocks;
          const g = headlessGame(corridor(kinds), { settings, story: emptyStory() });
          g.simulate({}, 0.2);
          g.teleport(15.5, 4.5, 0);
          g.simulate({}, 0.2);
          expect(g.state().checkpoint).toBe(1);
          // On past the pad, then the enemies come into the corridor (awake, as if they had chased the player).
          g.teleport(24.5, 4.5, 0);
          g.simulate({}, 0.2);
          kinds.forEach((_, i) => g.moveEnemy(`e${i}`, 15.5 + d + i * 0.5, i % 2 ? 5.5 : 4.5));
          g.wakeAll();
          g.damage(100000);
          const back = g.backToCheckpoint();
          const s0 = g.state();
          const at0 = measure(g);
          const h0 = s0.health;
          g.simulate({}, 3);
          const s3 = g.state();
          const row = {
            mode,
            kinds,
            putAt: d,
            back,
            spawned: `${s0.x.toFixed(2)},${s0.y.toFixed(2)}`,
            atComeback: at0,
            after3s: measure(g),
            healthAtComeback: h0,
            healthLost3s: s3.dead ? `${h0} (died)` : h0 - s3.health,
            died: s3.dead,
          };
          if (existsSync('.agents/spwnqa')) appendFileSync(OUT, JSON.stringify(row) + '\n');
          expect(back).toBe(true);
        });
});
