// AMMOPACK (owner, 2026-12-11): "a generalized 'ammo' pack that refills half depleted ammo for all guns".
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeThing } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { AMMO_MAX, AMMO_TYPES, THROWN_AMMO } from '../project/rules';
import { emptyStory } from '../project/story';
import { PLACEABLE, thingInfo } from '../project/things';
import type { AmmoType, Floor, GameSettings, Level } from '../project/types';
import type { Game } from './game';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

/** A hall with ammo packs in a row at x = 10, 14, 18 (row 5) and the exit at the far end. */
function hall(packs = 3): Level {
  const base = createLevel('ammo-pack', 30, 12);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 28, h: 12 }, LOOK);
  f = placeThing(f, 'exit', { x: 25, y: 5 }, 0, 'exit');
  for (let k = 0; k < packs; k++) f = placeThing(f, 'ammo_pack', { x: 10 + k * 4, y: 5 }, 0, `pack${k}`);
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 5 }, 0);
}

function game(level: Level, start: Partial<Record<AmmoType, number>>): Game {
  const s: GameSettings = { ...defaultSettings('', 'x') };
  s.player = { ...s.player, startAmmo: { ...s.player.startAmmo, ...start } };
  // The ammo the player starts with, exactly as set (no difficulty scaling).
  s.difficulty = { ...s.difficulty, default: 'medium' };
  const g = headlessGame(level, { settings: s, story: emptyStory() });
  g.simulate({}, 0.2);
  return g;
}
const reserve = (g: Game) => ({ ...(g.state().reserve as Record<AmmoType, number>) });
const taken = (g: Game, x: number) => !!g.state().pickups.find((p) => p.type === 'ammo_pack' && Math.floor(p.x) === x)?.taken;
function walkOver(g: Game, x: number): void {
  g.teleport(x + 0.5, 5.5, 0);
  g.simulate({}, 0.3);
}

describe('the ammo pack', () => {
  it('is placeable in the objects tab with its own picture, next to the Max ammo box', () => {
    const t = PLACEABLE.find((x) => x.type === 'ammo_pack');
    expect(t?.tab).toBe('objects');
    expect(t?.name).toBe('Ammo pack');
    expect(thingInfo('ammo_pack').sprite).toBe('ammo_pack');
    const order = PLACEABLE.map((x) => x.type);
    expect(order.indexOf('ammo_pack')).toBe(order.indexOf('ammo_all') + 1);
  });

  it('refills half of what each kind is missing, rounded up; a second pack half of what is left; full kinds stay full', () => {
    const g = game(hall(), { bullets: 0, shells: 10, rockets: 999, cells: 7 });
    const max = (a: AmmoType) => Math.round(AMMO_MAX[a]);
    const r0 = reserve(g);
    expect(r0.rockets).toBe(max('rockets'));
    walkOver(g, 10);
    expect(taken(g, 10)).toBe(true);
    const r1 = reserve(g);
    for (const a of AMMO_TYPES.filter((t) => !THROWN_AMMO.includes(t)))
      expect(r1[a], a).toBe(r0[a] + Math.ceil((max(a) - r0[a]) / 2));
    expect(r1.bullets).toBe(Math.ceil(max('bullets') / 2));
    expect(r1.rockets).toBe(max('rockets'));
    walkOver(g, 14);
    const r2 = reserve(g);
    for (const a of AMMO_TYPES.filter((t) => !THROWN_AMMO.includes(t))) expect(r2[a], a).toBe(r1[a] + Math.ceil((max(a) - r1[a]) / 2));
    // Thrown weapons' ammunition (rocks, javelins…) only for thrown weapons the player has: none here.
    for (const a of THROWN_AMMO) expect(r2[a], a).toBe(r0[a]);
  });

  it('is left on the floor when every kind is already full, and taken again once some is used', () => {
    const full = Object.fromEntries(AMMO_TYPES.map((a) => [a, 999])) as Record<AmmoType, number>;
    const g = game(hall(1), full);
    const before = reserve(g);
    walkOver(g, 10);
    expect(taken(g, 10)).toBe(false);
    expect(reserve(g)).toEqual(before);
    // Fire the pistol a few times (with its reloads): some bullets are used, and the pack is taken.
    for (let k = 0; k < 40; k++) g.simulate({ fire: true }, 0.1);
    g.simulate({}, 3);
    expect(reserve(g).bullets).toBeLessThan(before.bullets);
    walkOver(g, 10);
    expect(taken(g, 10)).toBe(true);
  });
});
