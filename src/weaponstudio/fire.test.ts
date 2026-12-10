/** Weapon Studio fire modes in the real game (headless): full auto keeps shooting while fire is held; semi-automatic fires once a press. */
import { afterEach, describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom } from '../project/ops';
import { emptyStory } from '../project/story';
import type { Level } from '../project/types';
import { headlessGame } from '../project/playable/headless';
import type { WeaponId } from '../project/types';
import type { Game } from '../runtime/game';
import { newDesign, type FireMode } from './def';
import { fitToRate, registerProjectWeapons, type WeaponArtSource } from './engine';
import { readEdit, readWeapon } from './read';

const art: WeaponArtSource = { frame: () => null, version: () => '' };
afterEach(() => registerProjectWeapons(null, art));

/** A plain 12 × 8 room with the player in it. */
function room(): Level {
  const base = createLevel('fire', 14, 10);
  const f = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 12, h: 8 }, { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels', ceilingHeight: 16 });
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 4 }, 0);
}

const shots = (g: Game) => (g as unknown as { shots: number }).shots;

/** A game holding a Weapon Studio rifle of this fire mode, 10 shots a second, 30 rounds. */
function holding(mode: FireMode): Game {
  const d = newDesign('assault-rifle', 'R', 'ws_r');
  d.stats = { ...d.stats, fireMode: mode, shotsPerSecond: 10, magazine: 30, burst: 3 };
  registerProjectWeapons({ weapons: [d], assets: [] }, art);
  const l = room();
  const g = headlessGame(l, { settings: defaultSettings('', l.id), story: emptyStory() });
  g.giveWeapon('ws_r' as WeaponId);
  g.simulate({ weapon: 'ws_r' as WeaponId }, 1.5);
  return g;
}

describe('fire modes in the game', () => {
  it('full auto: holding fire keeps shooting at its rate', () => {
    const g = holding('auto');
    const before = shots(g);
    g.simulate({ fire: true }, 1);
    // 10 shots a second, held for a second (the first at once).
    expect(shots(g) - before).toBeGreaterThanOrEqual(9);
    expect(shots(g) - before).toBeLessThanOrEqual(11);
  });

  it('semi-automatic: one shot a press, however long it is held', () => {
    const g = holding('semi');
    const before = shots(g);
    g.simulate({ fire: true }, 1);
    expect(shots(g) - before).toBe(1);
    g.simulate({}, 0.2);
    g.simulate({ fire: true }, 0.5);
    expect(shots(g) - before).toBe(2);
  });

  it('burst: a press fires the whole burst', () => {
    const g = holding('burst');
    const before = shots(g);
    g.simulate({ fire: true }, 0.05);
    g.simulate({}, 0.6);
    expect(shots(g) - before).toBe(3);
  });
});

describe('full auto in words and pictures', () => {
  it('reads every way of saying it, and semi-automatic is not full auto', () => {
    for (const t of ['a full auto smg', 'a full-auto rifle', 'a fully automatic pistol', 'an automatic shotgun', 'a pistol with auto fire'])
      expect(readWeapon(t).design.stats.fireMode, t).toBe('auto');
    for (const t of ['a semi-automatic rifle', 'a semi-auto shotgun', 'a single-shot pistol']) expect(readWeapon(t).design.stats.fireMode, t).toBe('semi');
    const marksman = newDesign('marksman', 'M', 'ws_m');
    expect(readEdit(marksman, 'make it full auto').design.stats.fireMode).toBe('auto');
    expect(readEdit(marksman, 'make it full auto').changes.find((c) => c.path === 'stats.fireMode')?.from).toBe('semi');
  });

  it('a full-auto firing animation fits between two shots; semi-automatic keeps its own timing', () => {
    const a: [string, number][] = [
      ['fire1', 0.06],
      ['fire2', 0.06],
      ['fire3', 0.06],
    ];
    const auto = newDesign('smg', 'S', 'ws_s');
    auto.stats.shotsPerSecond = 13;
    const fitted = fitToRate(a, auto);
    expect(fitted.reduce((t, [, s]) => t + s, 0)).toBeLessThan(1 / 13);
    const semi = { ...auto, stats: { ...auto.stats, fireMode: 'semi' as const } };
    expect(fitToRate(a, semi)).toEqual(a);
  });
});
