/**
 * ENM-16: a quick save forgot an enemy that was killed and then hidden by an event: loaded back, the enemy was hidden
 * alive, so when an event showed it again it stood up alive. The save now keeps hidden enemies as they were hidden.
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeThing } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { emptyStory, type GameEvent } from '../project/story';
import type { Level } from '../project/types';
import type { Game, QuickSave } from './game';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

/** One map for every game here (a save belongs to its map's id). */
const MAP = makeMap();
const map = (): Level => MAP;

function makeMap(): Level {
  const base = createLevel('enm16', 24, 10);
  let f = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 22, h: 10 }, LOOK);
  f = placeThing(f, 'enemy_zombie', { x: 18, y: 4 }, 180, 'z1');
  f = placeThing(f, 'exit', { x: 20, y: 8 }, 0, 'exit');
  const level = setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 2, y: 4 }, 0);
  const events: GameEvent[] = [
    { id: 'hide', name: 'hide the body', trigger: { kind: 'kill', thing: 'z1' }, actions: [{ do: 'hide', thing: 'z1' }], once: true },
    { id: 'show', name: 'show it again', trigger: { kind: 'flag', flag: 'back' }, actions: [{ do: 'show', thing: 'z1' }], once: true },
  ];
  return { ...level, story: { ...level.story, events } };
}

const zombie = (g: Game) => g.state().enemies.find((e) => e.id === 'z1');
const kill = (g: Game) => {
  const e = (g as unknown as { enemies: { id: string }[] }).enemies.find((q) => q.id === 'z1');
  (g as unknown as { hurtEnemy(e: unknown, n: number): void }).hurtEnemy(e, 100000);
  g.simulate({}, 0.5);
};

describe('ENM-16: a killed enemy an event hid, through a quick save', () => {
  it('shown again after loading the save, it is still dead (as without saving)', () => {
    // Without saving: the control.
    const plain = headlessGame(map(), { story: emptyStory() });
    kill(plain);
    expect(zombie(plain)).toBeUndefined(); // hidden
    plain.setFlag('back', true);
    plain.simulate({}, 0.3);
    expect(zombie(plain)?.mode).toBe('dead');

    // Saved while hidden, loaded (as F9 or a reload does), then shown again.
    const g = headlessGame(map(), { story: emptyStory() });
    kill(g);
    const save = JSON.parse(JSON.stringify(g.snapshot())) as QuickSave;
    expect(save.hiddenEnemies?.find((e) => e.id === 'z1')?.mode).toBe('dead');
    const h = headlessGame(map(), { story: emptyStory() });
    expect(h.restore(save)).toBe(true);
    expect(zombie(h)).toBeUndefined(); // still hidden
    h.setFlag('back', true);
    h.simulate({}, 0.3);
    expect(zombie(h)?.mode).toBe('dead');
    expect(h.state().kills).toBe(plain.state().kills);
  });

  it('an older save without hidden enemies still loads (the enemy comes back as the map has it)', () => {
    const g = headlessGame(map(), { story: emptyStory() });
    kill(g);
    const save = JSON.parse(JSON.stringify(g.snapshot())) as QuickSave;
    delete save.hiddenEnemies;
    const h = headlessGame(map(), { story: emptyStory() });
    expect(h.restore(save)).toBe(true);
    expect(zombie(h)).toBeUndefined();
  });
});
