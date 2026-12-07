/**
 * Events in plain words (the event window's summary, the Story tab's list) and the map check's warnings for an event that
 * does nothing yet or shows a message with no words.
 */
import { describe, expect, it } from 'vitest';
import { newEpisode } from './campaign';
import { createProject } from './defaults';
import { newDialogue, newLine } from './dialogue';
import { placeThing } from './ops';
import { newEvent, type GameEvent } from './story';
import { actionWords, eventWords, triggerWords } from './story-words';
import { buildTemplateLevel } from './templates';
import { validateGame, validateStory } from './validate';

function project() {
  const p = createProject('Words', buildTemplateLevel('two-rooms', 'Gate'));
  const level = p.levels[0];
  level.floors[0] = placeThing(level.floors[0], 'enemy_zombie', { x: 30, y: 20 }, 0, 'zed');
  return { p, level };
}

const ev = (patch: Partial<GameEvent>): GameEvent => ({ ...newEvent('Test'), ...patch });

describe('an event in plain words', () => {
  it('says when it happens, naming what it watches', () => {
    const { level } = project();
    expect(triggerWords({ kind: 'kill', thing: 'zed' }, level)).toBe('When the Zombie at 30, 20 is defeated');
    expect(triggerWords({ kind: 'kill' }, level)).toBe('When any enemy is defeated');
    expect(triggerWords({ kind: 'kill', thing: 'gone' }, level)).toBe('When an object no longer on this map is defeated');
    expect(triggerWords({ kind: 'all_killed' })).toBe('When every enemy is defeated');
    expect(triggerWords({ kind: 'time', seconds: 1 })).toBe('1 second after the map starts');
    expect(triggerWords({ kind: 'flag' })).toBe('When a flag turns on (none named yet)');
  });

  it('says what each action does, with the words the player reads', () => {
    const { p, level } = project();
    const d = newDialogue('Guard', { lines: [newLine({ text: 'Halt! Who goes there?' })] });
    p.story.dialogues.push(d);
    expect(actionWords({ do: 'message', text: 'The first one is down.', seconds: 4 }, p, level)).toBe('show "The first one is down."');
    expect(actionWords({ do: 'message', text: '  ', seconds: 4 }, p, level)).toBe('show a message (no words yet)');
    expect(actionWords({ do: 'dialogue', id: d.id }, p, level)).toBe('start the dialogue "Guard" ("Halt! Who goes there?")');
    expect(actionWords({ do: 'dialogue', id: '' }, p, level)).toBe('start the dialogue (none chosen yet)');
    expect(actionWords({ do: 'document', id: 'nope' }, p, level)).toBe('show the document that was deleted');
    expect(actionWords({ do: 'light', level: 60 }, p, level)).toBe('make it 60% dark');
    expect(actionWords({ do: 'give', item: 'weapon_shotgun' }, p, level)).toBe('give the player shotgun');
    expect(actionWords({ do: 'flag', flag: 'gate', on: true }, p, level)).toBe('turn the flag "gate" on');
    expect(actionWords({ do: 'end' }, p, level)).toBe('finish the map');
    expect(actionWords({ do: 'goto', episode: null, level: level.id, transition: null }, p, level)).toBe('go to the map "Gate"');
    expect(actionWords({ do: 'hide', thing: 'zed' }, p, level)).toBe('hide the Zombie at 30, 20');
    expect(actionWords({ do: 'text', text: 'Later…', seconds: 3 }, p, level)).toBe('caption "Later…"');
  });

  it('puts it together, and an event with no actions is empty', () => {
    const { p, level } = project();
    const full = ev({ trigger: { kind: 'all_killed' }, actions: [{ do: 'message', text: 'Clear.', seconds: 4 }, { do: 'end' }] });
    expect(eventWords(full, p, level)).toMatchObject({ empty: false, text: 'When every enemy is defeated → show "Clear.", then finish the map' });
    expect(eventWords({ ...full, once: false }, p, level).text).toMatch(/\(every time\)$/);
    expect(eventWords(ev({}), p, level)).toMatchObject({ empty: true, text: 'When the map starts → nothing yet' });
  });
});

describe('the map check: events that show nothing', () => {
  it('warns about an event with no actions, and one whose message has no words', () => {
    const { p, level } = project();
    const empty = ev({ name: 'Ambush' });
    const mute = ev({ name: 'Radio', actions: [{ do: 'message', text: '', seconds: 4 }] });
    const fine = ev({ name: 'Hello', actions: [{ do: 'message', text: 'Hi', seconds: 4 }] });
    level.story.events.push(empty, mute, fine);
    const probs = validateStory(level, p.story);
    expect(probs.find((x) => x.id === `event-empty:${empty.id}`)?.message).toBe('The event "Ambush" does nothing yet: it has no actions.');
    expect(probs.find((x) => x.id === `event-blank:${mute.id}`)?.message).toBe('The event "Radio" shows a message with no words: the player sees nothing.');
    expect(probs.some((x) => x.id.endsWith(fine.id))).toBe(false);
  });

  it("says an episode's empty event once, on the episode's first map", () => {
    const { p, level } = project();
    const yard = buildTemplateLevel('two-rooms', 'Yard');
    p.levels.push(yard);
    const empty = ev({ name: 'Every map' });
    p.episodes = [{ ...newEpisode('One', [level.id, yard.id]), story: { events: [empty] } }];
    expect(validateGame(level, p).filter((x) => x.id === `episode-event-empty:${empty.id}`)).toHaveLength(1);
    expect(validateGame(yard, p).some((x) => x.id.startsWith('episode-event-empty'))).toBe(false);
  });
});
