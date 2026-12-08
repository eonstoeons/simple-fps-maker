/**
 * An enemy or creature made friendly in its Properties ("Friendly"): one rule (isFoe, canTalk) for every check.
 * It talks, counts as no enemy for "every enemy is defeated", and the difficulty's enemy count never leaves it out.
 */
import { describe, expect, it } from 'vitest';
import { CREATURE_LIST } from '../assets/library';
import { canTalk } from './conversation';
import { createLevel, createProject } from './defaults';
import { newDialogue, newLine } from './dialogue';
import { editFloor } from './maps';
import { normalizeProject } from './normalize';
import { createRoom, placeThing } from './ops';
import { isBossThing, isFoe, isFriendly, thinnedEnemies } from './rules';
import { emptyLevelStory, emptyStory, newEvent } from './story';
import type { Thing } from './types';
import { validateStory } from './validate';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const thing = (type: string, props: Thing['props'] = {}) => ({ type: type as Thing['type'], props });

describe('Friendly: one rule for foes and talkers', () => {
  const hostile = CREATURE_LIST.find((c) => c.temper === 'hostile')!;
  const calm = CREATURE_LIST.find((c) => c.temper === 'skittish' || c.temper === 'passive')!;

  it('a classic enemy or a hostile creature is a foe until made friendly; then it can talk', () => {
    for (const type of ['enemy_zombie', 'enemy_soldier', 'enemy_boss', `enemy_${hostile.id}`]) {
      expect(isFoe(thing(type)), type).toBe(true);
      expect(canTalk(thing(type)), type).toBe(false);
      const friend = thing(type, { friendly: true });
      expect(isFriendly(friend)).toBe(true);
      expect(isFoe(friend), `${type} made friendly`).toBe(false);
      expect(canTalk(friend), `${type} made friendly`).toBe(true);
    }
    // Animals, people from the library and objects are no foes; an unknown creature neither.
    expect(isFoe(thing(`enemy_${calm.id}`))).toBe(false);
    expect(isFoe(thing('enemy_ppl_scientist'))).toBe(false);
    expect(isFoe(thing('npc', { friendly: true }))).toBe(false);
    expect(isFriendly(thing('npc', { friendly: true }))).toBe(false);
    expect(isFoe(thing('enemy_no_such_creature'))).toBe(false);
    // A friend is never a boss, even the Warlord or one marked as a boss.
    const boss = { id: 'b', x: 1, y: 1, angle: 0, type: 'enemy_boss', props: { friendly: true, boss: true } } as Thing;
    expect(isBossThing(boss)).toBe(false);
  });

  function crowd(): ReturnType<typeof createLevel> {
    let level = createLevel('t', 24, 16);
    level = editFloor(level, level.floors[0].id, (f) => {
      let g = createRoom(f, { x: 2, y: 2, w: 20, h: 10 }, tex);
      for (let i = 0; i < 6; i++) g = placeThing(g, 'enemy_zombie', { x: 4 + i, y: 6 }, 0, `z${i}`);
      g = placeThing(g, 'enemy_zombie', { x: 4, y: 9 }, 0, 'friend-zombie', { friendly: true });
      g = placeThing(g, 'enemy_soldier', { x: 6, y: 9 }, 0, 'friend-soldier', { friendly: true });
      return g;
    });
    return level;
  }

  it("the difficulty's enemy count never leaves out a friend; the one kept for every enemy defeated is an enemy", () => {
    const level = crowd();
    const out = thinnedEnemies(level, null, 'easy', 0);
    expect(out.size).toBe(6);
    expect(out.has('friend-zombie') || out.has('friend-soldier')).toBe(false);
    const waits = { ...level, story: { ...emptyLevelStory(), events: [newEvent('Cleared', 'all_killed')] } };
    const kept = thinnedEnemies(waits, null, 'easy', 0);
    expect(kept.size, 'one enemy stays').toBe(5);
    expect(kept.has('z0'), 'the first enemy placed stays (not a friend)').toBe(false);
  });

  it('"every enemy is defeated" on a map with only friends: the map check says it happens at once', () => {
    const level = crowd();
    const friendsOnly = editFloor(level, level.floors[0].id, (f) => ({ ...f, things: f.things.filter((t) => t.props.friendly === true) }));
    friendsOnly.story.events = [{ ...newEvent('Cleared', 'all_killed'), actions: [{ do: 'message', text: 'clear' }] }];
    const warn = validateStory(friendsOnly, emptyStory()).filter((p) => p.id.startsWith('event-no-enemies'));
    expect(warn.length).toBe(1);
    expect(warn[0].message).toContain('animals and friends do not count');
    level.story.events = friendsOnly.story.events;
    expect(validateStory(level, emptyStory()).filter((p) => p.id.startsWith('event-no-enemies'))).toEqual([]);
  });

  it('a friend keeps what it says when the project is read back; an enemy keeps it unsaid, for when it is made a friend again (STY-55)', () => {
    const p = createProject('Friends');
    const talk = newDialogue('Gus talks', { lines: [newLine({ text: 'Stay close.' })] });
    p.story = { ...p.story, dialogues: [talk] };
    p.levels[0] = editFloor(p.levels[0], p.levels[0].floors[0].id, (f) => {
      let g = createRoom(f, { x: 2, y: 2, w: 10, h: 8 }, tex);
      g = placeThing(g, 'enemy_zombie', { x: 4, y: 4 }, 0, 'gus', { friendly: true, dialogue: talk.id });
      g = placeThing(g, 'enemy_zombie', { x: 6, y: 4 }, 0, 'mute', { dialogue: talk.id });
      return g;
    });
    const back = normalizeProject(JSON.parse(JSON.stringify(p))).project;
    const things = back.levels[0].floors[0].things;
    expect(things.find((t) => t.id === 'gus')!.props).toMatchObject({ friendly: true, dialogue: talk.id });
    const mute = things.find((t) => t.id === 'mute')!;
    expect(mute.props.dialogue).toBe(talk.id);
    expect(canTalk(mute)).toBe(false);
    expect(canTalk({ ...mute, props: { ...mute.props, friendly: true } })).toBe(true);
  });
});
