/**
 * SPWNQA verdict on SPW-17 (Persistent World Respawn comeback grace, SPWN-RT 12:30): played in the REAL game (headless).
 * The promise: after a Persistent comeback, no damage within 3 s unless the player fires (or uses something) first;
 * enemies keep their health, place and number. Cases: the chokepoint corridor (CKGEN's), and near variants: firing at
 * once, an awake enemy just round a corner (out of sight), ten deaths in a row, and Normal Checkpoints for comparison.
 * Written to .agents/spwnqa/grace.jsonl (when that folder exists).
 */
import { appendFileSync, existsSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../project/defaults';
import { headlessGame } from '../project/playable/headless';
import { emptyStory } from '../project/story';
import type { Floor, GameSettings, ThingType } from '../project/types';
import type { Game } from './game';
import { hall, push, setCells } from './spwnqa-oracle.test';

const OUT = '.agents/spwnqa/grace.jsonl';
const record = (name: string, data: unknown) => {
  if (existsSync('.agents/spwnqa')) appendFileSync(OUT, JSON.stringify({ name, at: new Date().toISOString(), data }) + '\n');
};
afterEach(() => vi.restoreAllMocks());
function seedRandom(seed: number) {
  let s = seed >>> 0;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  });
}
type Foe = { id: string; health: number; mode: string; x: number; y: number; awake: boolean };
const foes = (g: Game) => (g as unknown as { enemies: Foe[] }).enemies.filter((e) => e.mode !== 'dead');

/** The hall narrowed to a corridor 2 cells wide (y 4..5) from x 8 to 30; the pad at (15, 4); enemies asleep far off at x 36. `more`: extra openings. */
function corridor(kinds: ThingType[], more: (f: Floor) => Floor = (f) => f) {
  return hall((f) => {
    const wall: [number, number][] = [];
    for (let x = 8; x <= 30; x++) for (let y = 1; y <= 10; y++) if (y !== 4 && y !== 5) wall.push([x, y]);
    f = setCells(f, wall, { kind: 'wall' });
    f = more(f);
    f = push(f, { id: 'cp1', type: 'checkpoint', x: 15.5, y: 4.5, props: { order: 1 } });
    kinds.forEach((k, i) => (f = push(f, { id: `e${i}`, type: k, x: 36.5, y: 2.5 + i * 3, angle: 180 })));
    return f;
  });
}
function game(level: ReturnType<typeof corridor>, mode: 'normal' | 'persistent'): Game {
  const settings: GameSettings = { ...defaultSettings('', 'x'), checkpointRespawn: mode };
  delete settings.preventResourceSoftlocks;
  const g = headlessGame(level, { settings, story: emptyStory() });
  g.simulate({}, 0.2);
  g.teleport(15.5, 4.5, 0);
  g.simulate({}, 0.2);
  expect(g.state().checkpoint).toBe(1);
  g.teleport(24.5, 4.5, 0);
  g.simulate({}, 0.2);
  return g;
}
/** Put the enemies (awake, as if they had chased the player) at `spots`, then the player dies and comes back. */
function dieWith(g: Game, spots: [number, number][]): { back: boolean; before: Foe[] } {
  spots.forEach(([x, y], i) => g.moveEnemy(`e${i}`, x, y));
  g.wakeAll();
  g.simulate({}, 0.05);
  const before = foes(g).map((e) => ({ ...e }));
  g.damage(100000);
  return { back: g.backToCheckpoint(), before };
}
const KINDS: ThingType[][] = [['enemy_zombie'], ['enemy_soldier'], ['enemy_zombie', 'enemy_soldier']];

describe('SPWNQA SPW-17 verdict: Persistent comeback in a chokepoint corridor, the player does nothing for 3 s', () => {
  for (const kinds of KINDS)
    for (const d of [2, 4, 6])
      it(`${kinds.join('+')} ${d} cells from the pad: no health lost in 3 s; enemies keep health, place and number`, () => {
        seedRandom(1000 + d);
        const g = game(corridor(kinds), 'persistent');
        const { back, before } = dieWith(
          g,
          kinds.map((_, i) => [15.5 + d + i * 0.5, i % 2 ? 5.5 : 4.5]),
        );
        const h0 = g.state().health;
        const at0 = foes(g).map((e) => ({ id: e.id, health: e.health, x: +e.x.toFixed(2), y: +e.y.toFixed(2) }));
        g.simulate({}, 3);
        const s = g.state();
        const lost = s.dead ? h0 : h0 - s.health;
        const kept = before.every((b) => at0.some((a) => a.id === b.id && a.health === b.health && Math.hypot(a.x - b.x, a.y - b.y) < 0.05));
        record(`chokepoint pwr ${kinds.join('+')} ${d}`, { back, h0, lost, dead: s.dead, kept, before: before.length, after: at0.length });
        expect({ back, lost, dead: s.dead, kept, count: at0.length }).toEqual({ back: true, lost: 0, dead: false, kept: true, count: kinds.length });
      });
});

describe('SPWNQA SPW-17 verdict: near variants', () => {
  it('firing at once ends the grace: the zombie 2 cells away wakes (gunfire), as promised', () => {
    seedRandom(7);
    const g = game(corridor(['enemy_zombie']), 'persistent');
    dieWith(g, [[17.5, 4.5]]);
    const calmed = !foes(g)[0].awake;
    // A gun in hand (not a quiet melee weapon), then one shot.
    const G = g as unknown as { giveWeapon: (w: string) => void; selectWeapon: (w: string) => void };
    G.giveWeapon('pistol');
    G.selectWeapon('pistol');
    g.simulate({}, 0.6);
    const shots0 = g.state().shots;
    g.simulate({ fire: true }, 0.2);
    g.simulate({}, 0.3);
    const fired = g.state().shots > shots0;
    const awake = foes(g)[0].awake;
    record('fire at once', { calmed, weapon: g.state().weapon, fired, awake });
    expect({ calmed, fired, awake }).toEqual({ calmed: true, fired: true, awake: true });
  });

  it('an awake zombie just round a corner (3.6 cells, out of sight) at the comeback: no health lost in 3 s', () => {
    seedRandom(11);
    // A side passage north from the corridor at x 17..18 (y 1..3): the zombie in it is out of sight of the pad.
    const level = corridor(['enemy_zombie'], (f) =>
      setCells(
        f,
        [17, 18].flatMap((x) => [1, 2, 3].map((y) => [x, y] as [number, number])),
        { kind: 'floor' },
      ),
    );
    const g = game(level, 'persistent');
    dieWith(g, [[17.5, 1.5]]);
    const s0 = g.state();
    const z = foes(g)[0];
    const sight = g.lineClear(s0.x, s0.y, s0.z + 5, z.x, z.y, 5);
    const h0 = s0.health;
    g.simulate({}, 3);
    const s = g.state();
    const lost = s.dead ? h0 : h0 - s.health;
    record('zombie round a corner', { sight, awakeAtComeback: z.awake, lost, dead: s.dead, zAfter: [+foes(g)[0].x.toFixed(2), +foes(g)[0].y.toFixed(2)] });
    expect({ sight, lost }).toEqual({ sight: false, lost: 0 });
  });

  it('ten deaths in a row with a zombie and a soldier 2 cells from the pad: no health lost in the 2.9 s after each comeback', () => {
    seedRandom(13);
    const g = game(corridor(['enemy_zombie', 'enemy_soldier']), 'persistent');
    dieWith(g, [
      [17.5, 4.5],
      [18, 5.5],
    ]);
    const losses: number[] = [];
    for (let k = 0; k < 10; k++) {
      const h0 = g.state().health;
      g.simulate({}, 2.9);
      const s = g.state();
      losses.push(s.dead ? h0 : h0 - s.health);
      // Die again where they are (the enemies stay where they are), and come back.
      g.wakeAll();
      g.damage(100000);
      g.backToCheckpoint();
    }
    record('ten deaths in a row', { losses });
    expect(losses).toEqual(Array(10).fill(0));
  });

  it('Normal Checkpoints for comparison: the enemies go back to their places (unchanged by SPW-17)', () => {
    seedRandom(17);
    const g = game(corridor(['enemy_zombie']), 'normal');
    dieWith(g, [[17.5, 4.5]]);
    const z = foes(g)[0];
    const far = Math.hypot(z.x - 15.5, z.y - 4.5) > 15;
    const h0 = g.state().health;
    g.simulate({}, 3);
    record('normal comparison', { far, lost: h0 - g.state().health });
    expect({ far, lost: h0 - g.state().health }).toEqual({ far: true, lost: 0 });
  });
});
