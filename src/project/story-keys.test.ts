/**
 * STY-41: the map check counts keys the story gives (an event, a cutscene, a person's answer or line) as the
 * player's, as it counts doors the story opens: no "can never be opened" or "cannot get to any exit" for them.
 */
import { describe, expect, it } from 'vitest';
import { createLevel } from './defaults';
import { newChoice, newDialogue, newLine, type Dialogue } from './dialogue';
import { editFloor, setMapPlayerStart } from './maps';
import { createCorridor, createRoom, placeDoor, placeThing } from './ops';
import { emptyStory, newEvent, type EventAction, type Story } from './story';
import type { Floor, Level } from './types';
import { storyGivenKeys, validateAll } from './validate';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const on = (l: Level, fn: (fl: Floor) => Floor) => editFloor(l, l.floors[0].id, fn);
const ids = (l: Level, story?: Story) => validateAll(l, () => true, story).map((p) => p.id.split(':')[0]);
const giveRed: EventAction = { do: 'give', item: 'key_red' };

/** Two rooms joined by a red-key door; the start in the left one, the exit in the right one. */
function locked(): Level {
  let l = on(createLevel('t', 24, 10), (f) => {
    f = createRoom(f, { x: 0, y: 0, w: 8, h: 8 }, tex);
    f = createRoom(f, { x: 13, y: 0, w: 8, h: 8 }, tex);
    f = createCorridor(f, { x: 7, y: 4 }, { x: 13, y: 4 }, { width: 1, bend: 'horizontal-first', ...tex });
    f = placeDoor(f, { x: 10, y: 4 }, { texture: 'door_metal', key: 'red' });
    return placeThing(f, 'exit', { x: 17, y: 4 });
  });
  l = setMapPlayerStart(l, l.floors[0].id, { x: 2, y: 2 });
  return l;
}

/** Someone in the left room who says `talk`. */
const withTalker = (l: Level, type: 'npc' | 'enemy_zombie', talk: Dialogue, props: Record<string, string | boolean> = {}) =>
  on(l, (f) => placeThing(f, type, { x: 4, y: 4 }, 0, 'talker', { ...props, dialogue: talk.id }));

describe('STY-41: keys the story gives', () => {
  it('without a key anywhere the door and the exit are reported', () => {
    expect(ids(locked())).toEqual(expect.arrayContaining(['locked-no-key', 'exit-unreachable']));
  });

  it('an event that gives the key: no report', () => {
    const l = locked();
    l.story.events = [{ ...newEvent('Here', 'start'), actions: [giveRed] }];
    expect(storyGivenKeys(l)).toEqual(new Set(['red']));
    expect(ids(l)).not.toContain('locked-no-key');
    expect(ids(l)).not.toContain('exit-unreachable');
  });

  it("a person's answer, or a friendly zombie's line, that gives the key: no report", () => {
    const answer = newDialogue('Guard', { lines: [newLine({ text: 'Need this?', choices: [newChoice('Yes', { actions: [giveRed] })] })] });
    const story = { ...emptyStory(), dialogues: [answer] };
    const person = withTalker(locked(), 'npc', answer);
    expect(ids(person, story)).not.toContain('locked-no-key');
    expect(ids(person, story)).not.toContain('exit-unreachable');

    const line = newDialogue('Gus', { lines: [newLine({ text: 'Take my key.', actions: [giveRed] })] });
    const zombieStory = { ...emptyStory(), dialogues: [line] };
    const friend = withTalker(locked(), 'enemy_zombie', line, { friendly: true });
    expect(ids(friend, zombieStory)).not.toContain('locked-no-key');
    // The same zombie, not friendly: nobody can talk to it, so the key never comes.
    const enemy = withTalker(locked(), 'enemy_zombie', line);
    expect(ids(enemy, zombieStory)).toContain('locked-no-key');
  });

  it('still reported: a dialogue nothing starts, or another colour', () => {
    const unstarted = newDialogue('Nobody', { lines: [newLine({ text: 'Key.', actions: [giveRed] })] });
    expect(ids(locked(), { ...emptyStory(), dialogues: [unstarted] })).toContain('locked-no-key');
    const blue = locked();
    blue.story.events = [{ ...newEvent('Blue', 'start'), actions: [{ do: 'give', item: 'key_blue' }] }];
    expect(ids(blue)).toEqual(expect.arrayContaining(['locked-no-key', 'exit-unreachable']));
  });
});
