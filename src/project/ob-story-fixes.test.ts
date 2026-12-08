/**
 * OLDBUG fixes: STY-41 (a key a person gives counts once the player can get to that person), ACC-4 (a landmark, a
 * decoration, is something to get to).
 */
import { describe, expect, it } from 'vitest';
import { textureExists } from '../assets/builtin';
import { createLevel, createProject } from './defaults';
import { newDialogue, newLine } from './dialogue';
import { objectiveTargets } from './objective-targets';
import { createCorridor, createRoom, placeDoor, placeThing } from './ops';
import { emptyStory, type Story } from './story';
import type { Floor, Level } from './types';
import { validateLevel } from './validate';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

/** Two rooms joined by a corridor with a red-key door at (15, 5); the exit in the second room; a guard whose line gives the red key at `guard`. */
function locked(guard: { x: number; y: number }): { level: Level; story: Story } {
  const give = newDialogue('Guard talks', { lines: [newLine({ text: 'Need this?', actions: [{ do: 'give', item: 'key_red' }] })] });
  const story: Story = { ...emptyStory(), dialogues: [give] };
  const level = createLevel('Keys', 40, 16);
  let f: Floor = { ...level.floors[0], things: [] };
  f = createRoom(f, { x: 2, y: 2, w: 10, h: 8 }, LOOK);
  f = createRoom(f, { x: 20, y: 2, w: 10, h: 8 }, LOOK);
  f = createCorridor(f, { x: 11, y: 5 }, { x: 20, y: 5 }, { ...LOOK, width: 1, bend: 'horizontal-first' });
  f = placeDoor(f, { x: 15, y: 5 }, { texture: 'door_metal', key: 'red' });
  f = { ...f, things: [{ id: 'start', type: 'player_start', x: 4.5, y: 4.5, angle: 0, props: {} }] };
  f = placeThing(f, 'exit', { x: 27, y: 7 });
  f = placeThing(f, 'npc', guard, 0, 'guard', { name: 'Guard', dialogue: give.id });
  return { level: { ...level, floors: [f] }, story };
}
const keyWarnings = (l: { level: Level; story: Story }) =>
  validateLevel(l.level, textureExists, l.story)
    .map((p) => p.id.split(':')[0])
    .filter((id) => id === 'locked-no-key' || id === 'exit-unreachable');

describe('STY-41: a key a person gives', () => {
  it('counts when the player can get to the person', () => {
    expect(keyWarnings(locked({ x: 8, y: 6 }))).toEqual([]);
  });

  it('does not count for a guard behind the very door his key opens', () => {
    expect(keyWarnings(locked({ x: 25, y: 6 }))).toEqual(['locked-no-key', 'exit-unreachable']);
  });

  it('counts whoever holds it when an event at the start plays the same dialogue', () => {
    const l = locked({ x: 25, y: 6 });
    const level = {
      ...l.level,
      story: { ...l.level.story, events: [{ id: 'ev', name: 'Start', trigger: { on: 'start' }, actions: [{ do: 'dialogue', id: l.story.dialogues[0].id }] }] },
    } as unknown as Level;
    expect(keyWarnings({ level, story: l.story })).toEqual([]);
  });
});

describe('ACC-4: a landmark to get to', () => {
  it('a decoration is listed for "get to an object" only, by its picture’s name', () => {
    const p = createProject('Landmark');
    let f = createRoom(p.levels[0].floors[0], { x: 2, y: 2, w: 10, h: 8 }, LOOK);
    f = placeThing(f, 'decoration', { x: 5, y: 5 }, 0, 'statue', { art: 'deco_chair', solid: true });
    f = placeThing(f, 'key_red', { x: 6, y: 5 }, 0, 'key');
    const level = { ...p.levels[0], floors: [f] };
    const reach = objectiveTargets(level, p.story, 'reach');
    expect(reach.map((t) => [t.id, t.group])).toEqual([
      ['key', 'key'],
      ['statue', 'landmark'],
    ]);
    expect(reach[1].label).toBe('Office chair · 5,5');
    for (const goal of ['take', 'kill', 'read', 'kill_all'] as const) expect(objectiveTargets(level, p.story, goal).map((t) => t.id)).not.toContain('statue');
  });
});
