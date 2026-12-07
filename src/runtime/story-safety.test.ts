/**
 * Story safety: dialogues started from a dialogue's first line, actions in
 * order after cutscenes, flag events that turn each other on, skipped
 * cutscenes, "every enemy is defeated", long dialogues, and the manual's
 * word on how long a tune is.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compose, MOODS, MUSIC_GENRES } from '../music/index';
import { MUSIC_LIBRARY } from '../music/library';
import { createLevel } from '../project/defaults';
import { DialogueRun, newChoice, newDialogue, newLine, type DialogueWorld } from '../project/dialogue';
import { editFloor, setMapPlayerStart } from '../project/maps';
import { createCorridor, createRoom, placeDoor, placeThing } from '../project/ops';
import { emptyStory, newCutscene, newEvent, type Cutscene, type EventAction, type GameEvent } from '../project/story';
import { buildTemplateLevel } from '../project/templates';
import type { Floor, Level } from '../project/types';
import { validateAll, validateStory } from '../project/validate';
import { StoryRunner, type StoryHost } from './storyRunner';
import { Talk, type DialogueView } from './talk';

describe('Talk: a dialogue started while the first line of another is being said', () => {
  it('a flag set on the first line starts another dialogue (through a flag event): it waits behind the first', () => {
    const story = emptyStory();
    const a = newDialogue('Guard', { lines: [newLine({ text: 'A1', set: [{ flag: 'met_guard', on: true }] }), newLine({ text: 'A2' })] });
    const b = newDialogue('Radio', { lines: [newLine({ text: 'B1' })] });
    story.dialogues = [a, b];
    const flags = new Set<string>();
    // eslint-disable-next-line prefer-const
    let talk: Talk;
    const world: DialogueWorld = {
      flag: (f) => flags.has(f),
      hasKey: () => false,
      killed: () => false,
      // As Game.setFlag does: turning a flag on runs the events waiting for it; this one starts dialogue B.
      setFlag: (f, on) => {
        const had = flags.has(f);
        if (on) flags.add(f);
        else flags.delete(f);
        if (on && !had && f === 'met_guard') talk.start(b.id);
      },
      act: () => {},
    };
    talk = new Talk(
      () => story,
      world,
      (_v: DialogueView | null) => {},
    );
    talk.start(a.id);
    for (let i = 0; i < 10 && talk.active; i++) talk.next();
    expect(talk.log.map((l) => l.text)).toEqual(['A1', 'A2', 'B1']);
  });

  it('a first line whose action starts another dialogue: the other waits behind it', () => {
    const story = emptyStory();
    const b = newDialogue('Second', { lines: [newLine({ text: 'B1' })] });
    const a = newDialogue('First', { lines: [newLine({ text: 'A1', actions: [{ do: 'dialogue', id: b.id }] })] });
    story.dialogues = [a, b];
    // eslint-disable-next-line prefer-const
    let talk: Talk;
    const world: DialogueWorld = {
      flag: () => false,
      hasKey: () => false,
      killed: () => false,
      setFlag: () => {},
      act: (x: EventAction) => {
        if (x.do === 'dialogue') talk.start(x.id);
      },
    };
    talk = new Talk(
      () => story,
      world,
      () => {},
    );
    talk.start(a.id);
    for (let i = 0; i < 10 && talk.active; i++) talk.next();
    expect(talk.log.map((l) => l.text)).toEqual(['A1', 'B1']);
  });

  it('the first line\'s actions see the dialogue as being said (so "end the map" waits for it)', () => {
    const story = emptyStory();
    const d = newDialogue('Last words', { lines: [newLine({ text: 'This is it.', actions: [{ do: 'end' }] }), newLine({ text: 'Goodbye.' })] });
    story.dialogues = [d];
    let activeAtEnd: boolean | null = null;
    // eslint-disable-next-line prefer-const
    let talk: Talk;
    const world: DialogueWorld = {
      flag: () => false,
      hasKey: () => false,
      killed: () => false,
      setFlag: () => {},
      act: (x) => {
        if (x.do === 'end') activeAtEnd = talk.active;
      },
    };
    talk = new Talk(
      () => story,
      world,
      () => {},
    );
    talk.start(d.id);
    expect(activeAtEnd).toBe(true);
  });

  it('a long dialogue (a hub the player goes round) is not cut off after 500 lines', () => {
    const hub = newLine({ text: 'Again?' });
    hub.next = hub.id;
    const d = newDialogue('Hub', { lines: [hub] });
    const w: DialogueWorld = { flag: () => false, hasKey: () => false, killed: () => false, setFlag: () => {}, act: () => {} };
    const r = new DialogueRun(d, w);
    for (let i = 0; i < 800; i++) r.next();
    expect(r.done).toBe(false);
    expect(r.said.length).toBe(801);
  });
});

/** A story runner with a host that records what it does. Flag actions turn flags on and off as Game.setFlag does. */
function runner(events: GameEvent[], cutscenes: Cutscene[], enemies = { left: 1 }) {
  const done: string[] = [];
  const flags = new Set<string>();
  const walks: string[] = [];
  const host: StoryHost = {
    playerAt: () => ({ x: 0, y: 0, floor: 0 }),
    floorIndex: () => 0,
    enemiesLeft: () => enemies.left,
    act: (a) => {
      if (a.do === 'message') done.push(`message:${a.text}`);
      if (a.do === 'end') done.push('end');
      if (a.do === 'flag') {
        const had = flags.has(a.flag);
        if (a.on) flags.add(a.flag);
        else flags.delete(a.flag);
        if (a.on && !had) r.notify('flag', { flag: a.flag });
      }
    },
    camera: () => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }),
    eyeAt: () => 0,
    walk: (thing) => walks.push(`walk:${thing}`),
    talking: () => false,
    stopTalk: () => {},
    walksDone: (skipped) => walks.push(skipped ? 'skipped' : 'ended'),
  };
  const r = new StoryRunner(host, events, cutscenes);
  return { r, done, flags, walks };
}
const scene = (id: string, name: string, seconds = 1): Cutscene => ({ id, name, skippable: true, steps: [{ do: 'wait', seconds }] });

describe('StoryRunner: actions in order after cutscenes', () => {
  it('one event: cutscene A, cutscene B, then "end the map": the map ends after B, not as B starts', () => {
    const ev: GameEvent = {
      id: 'e1',
      name: 'Ending',
      once: true,
      trigger: { kind: 'start' },
      actions: [{ do: 'cutscene', id: 'A' }, { do: 'cutscene', id: 'B' }, { do: 'end' }],
    };
    const { r, done } = runner([ev], [scene('A', 'A'), scene('B', 'B')]);
    r.start();
    expect(r.cutscene?.name).toBe('A');
    expect(done).toEqual([]);
    r.tickCutscene(1.01);
    expect(r.cutscene?.name).toBe('B');
    expect(done).toEqual([]);
    r.tickCutscene(1.01);
    expect(done).toEqual(['end']);
  });

  it('"end the map" before a cutscene in the same event: the cutscene still plays first', () => {
    const ev: GameEvent = { id: 'e1', name: 'Out', once: true, trigger: { kind: 'start' }, actions: [{ do: 'end' }, { do: 'cutscene', id: 'A' }] };
    const { r, done } = runner([ev], [scene('A', 'A')]);
    r.start();
    expect(r.cutscene?.name).toBe('A');
    expect(done).toEqual([]);
    r.tickCutscene(1.01);
    expect(r.cutscene).toBeNull();
    expect(done).toEqual(['end']);
  });

  it('a cutscene ends: its walks stop; skipped, the host walks them to their ends first', () => {
    const walk: Cutscene = {
      id: 'W',
      name: 'Walk',
      skippable: true,
      steps: [
        { do: 'walk', thing: 'z', x: 3, y: 3 },
        { do: 'wait', seconds: 5 },
      ],
    };
    const { r, walks } = runner([], [walk, scene('A', 'A')]);
    r.playById('W');
    r.skip();
    expect(walks).toEqual(['walk:z', 'skipped']);
    r.playById('A');
    r.tickCutscene(1.01);
    expect(walks).toEqual(['walk:z', 'skipped', 'ended']);
  });

  it('skipping a walk in legs: every leg goes to the host in order, and it walks them in turn when the cutscene ends', () => {
    const legs: Cutscene = {
      id: 'L',
      name: 'Round the wall',
      skippable: true,
      steps: [
        { do: 'walk', thing: 'z', x: 1, y: 0 },
        { do: 'wait', seconds: 4 },
        { do: 'walk', thing: 'z', x: 1, y: 1 },
        { do: 'wait', seconds: 4 },
        { do: 'walk', thing: 'z', x: 0, y: 1 },
        { do: 'wait', seconds: 4 },
      ],
    };
    const { r, walks } = runner([], [legs]);
    r.playById('L');
    r.tickCutscene(0.1);
    r.skip();
    expect(walks).toEqual(['walk:z', 'walk:z', 'walk:z', 'skipped']);
  });
});

describe('StoryRunner: flag events that turn each other on', () => {
  const ping = (): GameEvent[] => [
    {
      ...newEvent('Ping', 'flag'),
      trigger: { kind: 'flag', flag: 'ping' },
      once: false,
      actions: [
        { do: 'flag', flag: 'pong', on: false },
        { do: 'flag', flag: 'pong', on: true },
      ],
    },
    {
      ...newEvent('Pong', 'flag'),
      trigger: { kind: 'flag', flag: 'pong' },
      once: false,
      actions: [
        { do: 'flag', flag: 'ping', on: false },
        { do: 'flag', flag: 'ping', on: true },
      ],
    },
  ];

  it('never overflow the stack: they go round a little each step', () => {
    const { r } = runner(ping(), []);
    expect(() => r.notify('flag', { flag: 'ping' })).not.toThrow();
    const first = r.count;
    expect(first).toBeGreaterThan(2);
    expect(first).toBeLessThan(1000);
    for (let i = 0; i < 20; i++) expect(() => r.tick(1 / 60)).not.toThrow();
    // They keep going (the creator's loop), a bounded number of times each step.
    expect(r.count).toBeGreaterThan(first);
    expect(r.count).toBeLessThan(first + 21 * 1000);
  });

  it('a loop that branches stays bounded too', () => {
    const flags = ['a', 'b', 'c', 'd'];
    const events: GameEvent[] = flags.map((f) => ({
      ...newEvent(`On ${f}`, 'flag'),
      trigger: { kind: 'flag', flag: f },
      once: false,
      actions: flags.flatMap((g): EventAction[] => [
        { do: 'flag', flag: g, on: false },
        { do: 'flag', flag: g, on: true },
      ]),
    }));
    const { r } = runner(events, []);
    expect(() => r.notify('flag', { flag: 'a' })).not.toThrow();
    expect(() => r.tick(1 / 60)).not.toThrow();
    expect(r.count).toBeLessThan(1000);
  });

  it('a loop never keeps other flag events waiting for ever', () => {
    const flags = ['a', 'b', 'c', 'd'];
    const loop: GameEvent[] = flags.map((f) => ({
      ...newEvent(`On ${f}`, 'flag'),
      trigger: { kind: 'flag', flag: f },
      once: false,
      actions: flags.flatMap((g): EventAction[] => [
        { do: 'flag', flag: g, on: false },
        { do: 'flag', flag: g, on: true },
      ]),
    }));
    const other: GameEvent = { ...newEvent('Other', 'flag'), trigger: { kind: 'flag', flag: 'x' }, actions: [{ do: 'message', text: 'later_ran' }] };
    const go: GameEvent = {
      ...newEvent('Go', 'time'),
      trigger: { kind: 'time', seconds: 1 },
      actions: [
        { do: 'flag', flag: 'a', on: true },
        { do: 'flag', flag: 'x', on: true },
      ],
    };
    const { r, done } = runner([...loop, other, go], []);
    for (let i = 0; i < 6 * 60; i++) r.tick(1 / 60);
    expect(done).toContain('message:later_ran');
    // Set while the loop is going round, between steps: it still gets its turn.
    const late: GameEvent = { ...newEvent('Late', 'flag'), trigger: { kind: 'flag', flag: 'y' }, actions: [{ do: 'message', text: 'late_ran' }] };
    const second = runner([...loop, late], []);
    second.r.notify('flag', { flag: 'a' });
    second.r.notify('flag', { flag: 'y' });
    for (let i = 0; i < 60; i++) second.r.tick(1 / 60);
    expect(second.done).toContain('message:late_ran');
  });

  it('a chain of flag events still runs at once', () => {
    const chain: GameEvent[] = ['a', 'b', 'c', 'd', 'e'].map((f, i, all) => ({
      ...newEvent(f, 'flag'),
      trigger: { kind: 'flag', flag: f },
      actions: i + 1 < all.length ? [{ do: 'flag', flag: all[i + 1], on: true }] : [{ do: 'message', text: 'done' }],
    }));
    const { r, done } = runner(chain, []);
    r.notify('flag', { flag: 'a' });
    expect(done).toEqual(['message:done']);
  });

  it('the map checker warns about them', () => {
    const level = buildTemplateLevel('empty', 'Loop');
    level.story.events = ping();
    const loops = validateStory(level, emptyStory()).filter((p) => p.id.startsWith('event-flag-loop'));
    expect(loops.length).toBe(1);
    expect(loops[0].severity).toBe('warning');
    expect(loops[0].message).toContain('"Ping"');
    // Only the first time: no warning.
    level.story.events = ping().map((e) => ({ ...e, once: true }));
    expect(validateStory(level, emptyStory()).filter((p) => p.id.startsWith('event-flag-loop'))).toEqual([]);
  });
});

describe('StoryRunner: every enemy is defeated', () => {
  const cleared = (): GameEvent => ({ ...newEvent('Cleared', 'all_killed'), actions: [{ do: 'message', text: 'clear' }] });

  it('goes off at the start of a map with no enemies (so an exit it opens still opens), and the map checker warns', () => {
    const { r, done } = runner([cleared()], [], { left: 0 });
    r.start();
    for (let i = 0; i < 5; i++) r.tick(0.1);
    expect(done).toEqual(['message:clear']);
    const room = buildTemplateLevel('starter-room', 'No enemies');
    const level = editFloor(room, room.floors[0].id, (f) => ({ ...f, things: f.things.filter((t) => !t.type.startsWith('enemy_')) }));
    level.story.events = [cleared()];
    const warn = validateStory(level, emptyStory()).filter((p) => p.id.startsWith('event-no-enemies'));
    expect(warn.length).toBe(1);
    expect(warn[0].message).toContain('"Cleared"');
    // With an enemy that counts: no warning.
    const floor = level.floors[0];
    const spot = floor.cells.findIndex((c, i) => c.kind === 'floor' && !floor.things.some((t) => Math.floor(t.y) * floor.width + Math.floor(t.x) === i));
    const withEnemy = editFloor(level, floor.id, (f) => placeThing(f, 'enemy_zombie', { x: spot % floor.width, y: Math.floor(spot / floor.width) }));
    expect(withEnemy.floors[0].things.some((t) => t.type === 'enemy_zombie')).toBe(true);
    expect(validateStory(withEnemy, emptyStory()).filter((p) => p.id.startsWith('event-no-enemies'))).toEqual([]);
    // Only on Hard and Insane: on Easy and Medium the map has no enemies, and there the event happens at once.
    const hardOnly = editFloor(level, floor.id, (f) =>
      placeThing(f, 'enemy_zombie', { x: spot % floor.width, y: Math.floor(spot / floor.width) }, 0, 'hard_zombie', { easy: false, medium: false }),
    );
    const hard = validateStory(hardOnly, emptyStory()).filter((p) => p.id.startsWith('event-no-enemies'));
    expect(hard.length).toBe(1);
    expect(hard[0].message).toContain('on Easy and Medium this map has no enemies');
  });

  it('goes off when the last enemy falls', () => {
    const enemies = { left: 2 };
    const { r, done } = runner([cleared()], [], enemies);
    r.start();
    r.tick(0.1);
    enemies.left = 0;
    r.tick(0.1);
    expect(done).toEqual(['message:clear']);
  });
});

describe('Skipping a cutscene with a dialogue', () => {
  function setup() {
    const story = emptyStory();
    const said = newDialogue('In the cutscene', {
      lines: [newLine({ text: 'S1' }), newLine({ text: 'S2', set: [{ flag: 'heard_s2', on: true }], actions: [{ do: 'message', text: 'from S2' }] })],
    });
    const later = newDialogue('Later in it', { lines: [newLine({ text: 'L1', set: [{ flag: 'heard_l1', on: true }] })] });
    const other = newDialogue('Radio', { pause: false, lines: [newLine({ text: 'R1' }), newLine({ text: 'R2' })] });
    story.dialogues = [said, later, other];
    const flags = new Set<string>();
    const acted: string[] = [];
    // eslint-disable-next-line prefer-const
    let talk: Talk;
    const act = (a: EventAction) => {
      if (a.do === 'dialogue') talk.start(a.id);
      else if (a.do === 'message') acted.push(a.text);
    };
    talk = new Talk(
      () => story,
      { flag: (f) => flags.has(f), hasKey: () => false, killed: () => false, setFlag: (f, on) => (on ? flags.add(f) : flags.delete(f)), act },
      () => {},
    );
    const cut: Cutscene = {
      ...newCutscene('Talk'),
      steps: [
        { do: 'dialogue', id: said.id },
        { do: 'dialogue', id: later.id },
      ],
    };
    const host: StoryHost = {
      playerAt: () => ({ x: 0, y: 0, floor: 0 }),
      floorIndex: () => 0,
      enemiesLeft: () => 1,
      act,
      camera: () => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }),
      eyeAt: () => 0,
      walk: () => {},
      talking: () => talk.active,
      stopTalk: (id, started) => talk.hurry(id, started),
    };
    const r = new StoryRunner(host, [], [cut]);
    return { r, talk, flags, acted, cut, other };
  }

  it("still sets its lines' flags and does their actions", () => {
    const { r, talk, flags, acted, cut } = setup();
    r.playById(cut.id);
    expect(talk.view()?.line.text).toBe('S1');
    r.skip();
    expect(r.cutscene).toBeNull();
    expect(talk.active).toBe(false);
    expect([...flags].sort()).toEqual(['heard_l1', 'heard_s2']);
    expect(acted).toEqual(['from S2']);
    // Nothing was shown from the skipped lines.
    expect(talk.log.map((l) => l.text)).toEqual(['S1']);
  });

  it('leaves other dialogues waiting their turn', () => {
    const { r, talk, cut, other } = setup();
    r.playById(cut.id);
    talk.start(other.id); // waits behind the cutscene's dialogue
    r.skip();
    expect(talk.view()?.line.text).toBe('R1');
  });
});

/** A dialogue whose second line asks a question; "Open it" turns on the flag the exit waits for. */
function gated() {
  const story = emptyStory();
  const ask = newLine({ text: 'Open the exit?' });
  ask.choices = [newChoice('Open it', { set: [{ flag: 'exit_open', on: true }] }), newChoice('Not yet')];
  const guard = newDialogue('Guard', {
    lines: [newLine({ text: 'Hello.' }), ask, newLine({ text: 'Bye.', set: [{ flag: 'said_bye', on: true }] })],
  });
  const radio = newDialogue('Radio', { lines: [newLine({ text: 'Copy.' })] });
  story.dialogues = [guard, radio];
  const flags = new Set<string>();
  const done: string[] = [];
  // eslint-disable-next-line prefer-const
  let talk: Talk;
  // eslint-disable-next-line prefer-const
  let r: StoryRunner;
  const act = (a: EventAction) => {
    if (a.do === 'dialogue') talk.start(a.id);
    else if (a.do === 'end') done.push('end');
  };
  talk = new Talk(
    () => story,
    {
      flag: (f) => flags.has(f),
      hasKey: () => false,
      killed: () => false,
      setFlag: (f, on) => {
        const had = flags.has(f);
        if (on) flags.add(f);
        else flags.delete(f);
        if (on && !had) r.notify('flag', { flag: f });
      },
      act,
    },
    () => {},
  );
  const exit: GameEvent = { ...newEvent('Exit opens', 'flag'), trigger: { kind: 'flag', flag: 'exit_open' }, actions: [{ do: 'end' }] };
  const cut: Cutscene = { ...newCutscene('Meeting'), steps: [{ do: 'dialogue', id: guard.id }] };
  const later: Cutscene = {
    ...newCutscene('Later'),
    steps: [
      { do: 'wait', seconds: 1 },
      { do: 'dialogue', id: guard.id },
    ],
  };
  const host: StoryHost = {
    playerAt: () => ({ x: 0, y: 0, floor: 0 }),
    floorIndex: () => 0,
    enemiesLeft: () => 1,
    act,
    camera: () => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }),
    eyeAt: () => 0,
    walk: () => {},
    talking: () => talk.active,
    stopTalk: (id, started) => talk.hurry(id, started),
  };
  r = new StoryRunner(host, [exit], [cut, later]);
  return { r, talk, flags, done, guard, radio, cut, later };
}

describe('Skipping never skips a question', () => {
  it("a skipped cutscene's dialogue still asks its question: the answer opens the exit", () => {
    const { r, talk, flags, done, cut } = gated();
    r.playById(cut.id);
    expect(talk.view()?.line.text).toBe('Hello.');
    r.skip();
    expect(r.cutscene).toBeNull();
    expect(talk.view()?.line.text).toBe('Open the exit?');
    expect(talk.view()?.choices).toEqual(['Open it', 'Not yet']);
    talk.choose(0);
    expect(flags.has('exit_open')).toBe(true);
    // As when watched: the exit's event waits for the rest of the cutscene (here nothing), then the map ends.
    r.tick(1 / 60);
    expect(done).toEqual(['end']);
  });

  it('a dialogue the skipped cutscene had not reached yet asks its question too, after the one being said', () => {
    const { r, talk, flags, radio, later } = gated();
    talk.start(radio.id); // being said when the cutscene is skipped
    r.playById(later.id);
    r.skip();
    expect(talk.view()?.line.text).toBe('Copy.');
    talk.next();
    r.tick(1 / 60); // the cutscene's rest goes on once the dialogue said first is over
    expect(talk.view()?.line.text).toBe('Open the exit?');
    talk.choose(1); // "Not yet" ends it
    expect(talk.active).toBe(false);
    expect(flags.has('exit_open')).toBe(false);
  });

  it('Esc on a dialogue: the skipped lines still set their flags and do their actions, and a question is still asked', () => {
    const { talk, flags, done, guard } = gated();
    talk.start(guard.id);
    expect(talk.skip()).toBe(true);
    expect(talk.view()?.line.text).toBe('Open the exit?');
    // A question cannot be skipped.
    expect(talk.skip()).toBe(false);
    talk.choose(0);
    expect(flags.has('exit_open')).toBe(true);
    expect(done).toEqual(['end']);
  });

  it('Esc on a dialogue whose third line opens the only door: the door still opens', () => {
    const story = emptyStory();
    const d = newDialogue('Keeper', {
      lines: [newLine({ text: 'One.' }), newLine({ text: 'Two.' }), newLine({ text: 'Three.', actions: [{ do: 'door', floor: 'f', x: 3, y: 4, open: true }] })],
    });
    story.dialogues = [d];
    const acted: EventAction[] = [];
    const talk = new Talk(
      () => story,
      { flag: () => false, hasKey: () => false, killed: () => false, setFlag: () => {}, act: (a) => acted.push(a) },
      () => {},
    );
    talk.start(d.id);
    talk.skip();
    expect(talk.active).toBe(false);
    expect(acted).toEqual([{ do: 'door', floor: 'f', x: 3, y: 4, open: true }]);
    expect(talk.log.map((l) => l.text)).toEqual(['One.']);
  });
});

describe('Skipping a cutscene at a question: what comes after waits for the answer', () => {
  /** "Ask" asks; "Reward" then gives the red key only if the player said yes. The event ends the map after the cutscene. */
  function asked() {
    const story = emptyStory();
    const q = newLine({ text: 'Will you help us?' });
    q.choices = [newChoice('Yes', { set: [{ flag: 'helps', on: true }] }), newChoice('No')];
    const ask = newDialogue('Ask', { lines: [q] });
    const reward = newDialogue('Reward', {
      lines: [
        newLine({ text: 'Take this.', when: { if: 'flag', flag: 'helps' }, actions: [{ do: 'give', item: 'key_red' }], set: [{ flag: 'got_key', on: true }] }),
        newLine({ text: 'Then go.', when: { if: 'no_flag', flag: 'helps' }, set: [{ flag: 'sent_away', on: true }] }),
      ],
    });
    const radio = newDialogue('Radio', { lines: [newLine({ text: 'Be careful.', set: [{ flag: 'warned', on: true }] })] });
    const warned = newDialogue('Warned', {
      lines: [newLine({ text: 'You were warned.', when: { if: 'flag', flag: 'warned' }, set: [{ flag: 'knew', on: true }] })],
    });
    story.dialogues = [ask, reward, radio, warned];
    const flags = new Set<string>();
    const done: string[] = [];
    // eslint-disable-next-line prefer-const
    let talk: Talk;
    const act = (a: EventAction) => {
      if (a.do === 'dialogue') talk.start(a.id);
      else if (a.do === 'give') done.push(`give:${a.item}`);
      else if (a.do === 'end') done.push('end');
    };
    talk = new Talk(
      () => story,
      { flag: (f) => flags.has(f), hasKey: () => false, killed: () => false, setFlag: (f, on) => (on ? flags.add(f) : flags.delete(f)), act },
      () => {},
    );
    const cut: Cutscene = {
      ...newCutscene('Meeting'),
      steps: [
        { do: 'dialogue', id: ask.id },
        { do: 'dialogue', id: reward.id },
      ],
    };
    const told: Cutscene = { ...newCutscene('Told'), steps: [{ do: 'dialogue', id: warned.id }] };
    const meet: GameEvent = { ...newEvent('Meet', 'start'), actions: [{ do: 'cutscene', id: cut.id }, { do: 'end' }] };
    const host: StoryHost = {
      playerAt: () => ({ x: 0, y: 0, floor: 0 }),
      floorIndex: () => 0,
      enemiesLeft: () => 1,
      act,
      camera: () => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }),
      eyeAt: () => 0,
      walk: () => {},
      talking: () => talk.active,
      stopTalk: (id, started) => talk.hurry(id, started),
    };
    const r = new StoryRunner(host, [meet], [cut, told]);
    return { r, talk, flags, done, radio, told };
  }

  for (const [answer, flagsAfter, doneAfter] of [
    [0, ['got_key', 'helps'], ['give:key_red', 'end']],
    [1, ['sent_away'], ['end']],
  ] as const)
    it(`answered ${answer === 0 ? 'yes' : 'no'}: the later dialogue goes with the answer, as when watched`, () => {
      // Watched.
      const w = asked();
      w.r.start();
      expect(w.talk.view()?.choices).toEqual(['Yes', 'No']);
      w.talk.choose(answer);
      w.r.tickCutscene(0.1);
      while (w.talk.active) w.talk.next();
      w.r.tickCutscene(0.1);
      expect(w.r.busy).toBe(false);
      // Skipped while the question is on screen.
      const s = asked();
      s.r.start();
      s.r.skip();
      expect(s.r.cutscene).toBeNull();
      expect(s.r.busy).toBe(true);
      expect(s.talk.view()?.line.text).toBe('Will you help us?');
      expect([...s.flags]).toEqual([]);
      expect(s.done).toEqual([]); // nothing after the question yet, not even "end the map"
      s.r.tick(1 / 60);
      expect(s.done).toEqual([]);
      s.talk.choose(answer);
      s.r.tick(1 / 60);
      expect(s.r.busy).toBe(false);
      expect(s.talk.active).toBe(false);
      expect([...s.flags].sort()).toEqual([...flagsAfter]);
      expect(s.done).toEqual([...doneAfter]);
      expect([...w.flags].sort()).toEqual([...flagsAfter]);
      expect(w.done).toEqual([...doneAfter]);
    });

  it('a dialogue being said first goes first: the skipped one hears its flags', () => {
    const { r, talk, flags, radio, told } = asked();
    talk.start(radio.id);
    r.playById(told.id); // its dialogue waits behind the radio
    r.skip();
    expect(talk.view()?.line.text).toBe('Be careful.');
    expect(flags.has('knew')).toBe(false);
    talk.next();
    r.tick(1 / 60);
    expect([...flags].sort()).toEqual(['knew', 'warned']);
    expect(r.busy).toBe(false);
    // Nothing of the skipped dialogue was shown.
    expect(talk.log.map((l) => l.text)).toEqual(['Be careful.']);
  });
});

describe('Skipping a cutscene whose dialogue starts another with a question (a chain)', () => {
  /**
   * The cutscene says "Intro", then turns on after_answer. Intro's line starts "Middle" (depth 2) or "Question"
   * (depth 1); Middle's line starts Question. Question asks yes or no; yes turns on said_yes.
   */
  function chain(depth: 1 | 2) {
    const story = emptyStory();
    const q = newLine({ text: 'Yes or no?' });
    q.choices = [newChoice('Yes', { set: [{ flag: 'said_yes', on: true }] }), newChoice('No')];
    const question = newDialogue('Question', { lines: [q] });
    const middle = newDialogue('Middle', {
      lines: [newLine({ text: 'Hold on.', set: [{ flag: 'heard_middle', on: true }], actions: [{ do: 'dialogue', id: question.id }] })],
    });
    const intro = newDialogue('Intro', {
      lines: [newLine({ text: 'Hello.', actions: [{ do: 'dialogue', id: depth === 2 ? middle.id : question.id }] }), newLine({ text: 'Listen.' })],
    });
    story.dialogues = [intro, middle, question];
    const flags = new Set<string>();
    const order: string[] = [];
    // eslint-disable-next-line prefer-const
    let talk: Talk;
    const act = (a: EventAction) => {
      if (a.do === 'dialogue') talk.start(a.id);
      else if (a.do === 'flag') {
        flags.add(a.flag);
        order.push(`flag:${a.flag}:${[...flags].includes('said_yes') ? 'after yes' : 'before'}`);
      }
    };
    talk = new Talk(
      () => story,
      { flag: (f) => flags.has(f), hasKey: () => false, killed: () => false, setFlag: (f, on) => (on ? flags.add(f) : flags.delete(f)), act },
      () => {},
    );
    const cut: Cutscene = {
      ...newCutscene('Talk'),
      steps: [
        { do: 'dialogue', id: intro.id },
        { do: 'flag', flag: 'after_answer', on: true },
        { do: 'wait', seconds: 1 },
      ],
    };
    const host: StoryHost = {
      playerAt: () => ({ x: 0, y: 0, floor: 0 }),
      floorIndex: () => 0,
      enemiesLeft: () => 1,
      act,
      camera: () => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }),
      eyeAt: () => 0,
      walk: () => {},
      talking: () => talk.active,
      stopTalk: (id, started) => talk.hurry(id, started),
    };
    const r = new StoryRunner(host, [], [cut]);
    return { r, talk, flags, order, cut };
  }

  for (const depth of [1, 2] as const) {
    it(`a chain of ${depth}: the steps after the dialogue wait for the answer, skipped or watched`, () => {
      // Watched.
      const w = chain(depth);
      w.r.playById(w.cut.id);
      for (let i = 0; i < 10 && !w.talk.view()?.choices.length; i++) {
        w.talk.next();
        w.r.tickCutscene(0.1);
      }
      expect(w.talk.view()?.line.text).toBe('Yes or no?');
      expect(w.flags.has('after_answer')).toBe(false);
      w.talk.choose(0);
      w.r.tickCutscene(0.1);
      expect(w.order).toEqual(['flag:after_answer:after yes']);
      // Skipped while Intro is said: the chain goes through quietly, up to the question.
      const s = chain(depth);
      s.r.playById(s.cut.id);
      expect(s.talk.view()?.line.text).toBe('Hello.');
      s.r.skip();
      expect(s.r.cutscene).toBeNull();
      expect(s.talk.view()?.line.text).toBe('Yes or no?');
      expect(s.flags.has('after_answer')).toBe(false);
      expect(s.flags.has('heard_middle')).toBe(depth === 2);
      s.r.tick(1 / 60);
      expect(s.flags.has('after_answer')).toBe(false);
      s.talk.choose(0);
      s.r.tick(1 / 60);
      expect(s.order).toEqual(['flag:after_answer:after yes']);
      expect(s.r.busy).toBe(false);
      // Only the first line and the question were shown.
      expect(s.talk.log.map((l) => l.text)).toEqual(['Hello.', 'Yes or no?']);
      // Skipped once the question is up (Intro is over, the cutscene still waits for it): the same.
      const q = chain(depth);
      q.r.playById(q.cut.id);
      for (let i = 0; i < 10 && !q.talk.view()?.choices.length; i++) q.talk.next();
      q.r.skip();
      expect(q.flags.has('after_answer')).toBe(false);
      q.talk.choose(1);
      q.r.tick(1 / 60);
      expect(q.order).toEqual(['flag:after_answer:before']);
    });
  }
});

describe('The map checker and doors that dialogues open', () => {
  const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
  const on = (l: Level, fn: (fl: Floor) => Floor) => editFloor(l, l.floors[0].id, fn);
  /** Two rooms joined by a switch-only door at (10, 4); the exit is behind it. */
  const twoRooms = () => {
    let l = on(createLevel('t', 24, 10), (f) => {
      f = createRoom(f, { x: 0, y: 0, w: 8, h: 8 }, tex);
      f = createRoom(f, { x: 13, y: 0, w: 8, h: 8 }, tex);
      f = createCorridor(f, { x: 7, y: 4 }, { x: 13, y: 4 }, { width: 1, bend: 'horizontal-first', ...tex });
      return placeDoor(f, { x: 10, y: 4 }, { texture: 'door_metal', key: null, remote: true });
    });
    l = setMapPlayerStart(l, l.floors[0].id, { x: 2, y: 2 });
    return on(l, (f) => placeThing(f, 'exit', { x: 17, y: 4 }));
  };
  const ids = (l: Level, story = emptyStory()) => validateAll(l, () => true, story).map((p) => p.id.split(':')[0]);

  it('counts a door a dialogue line opens as opened, once something on the map starts that dialogue', () => {
    const l = twoRooms();
    expect(ids(l)).toContain('remote-unlinked');
    expect(ids(l)).toContain('exit-unreachable');
    const story = emptyStory();
    const keeper = newDialogue('Keeper', { lines: [newLine({ text: 'There.', actions: [{ do: 'door', floor: l.floors[0].id, x: 10, y: 4, open: true }] })] });
    const hello = newDialogue('Hello', { lines: [newLine({ text: 'Ask the keeper.', actions: [{ do: 'dialogue', id: keeper.id }] })] });
    story.dialogues = [keeper, hello];
    // Nothing starts it: in the game the door never opens, so the checker still says so.
    let found = ids(l, story);
    expect(found).toContain('remote-unlinked');
    expect(found).toContain('exit-unreachable');
    // A person on the map says it.
    const withPerson = on(l, (f) => placeThing(f, 'npc', { x: 3, y: 3 }, 0, 'keeper_npc', { dialogue: keeper.id }));
    found = ids(withPerson, story);
    expect(found).not.toContain('remote-unlinked');
    expect(found).not.toContain('exit-unreachable');
    // An event starts another dialogue, whose line starts it.
    const withEvent: Level = {
      ...l,
      story: { ...l.story, events: [{ ...newEvent('Greet', 'start'), actions: [{ do: 'dialogue', id: hello.id }] }] },
    };
    found = ids(withEvent, story);
    expect(found).not.toContain('remote-unlinked');
    expect(found).not.toContain('exit-unreachable');
  });
});

describe('The manual on how long a tune is', () => {
  const seconds = (r: Parameters<typeof compose>[0]) => {
    const s = compose(r);
    return (s.bars * s.beatsPerBar * 60) / s.bpm;
  };

  it('matches what Speed and Length allow, over every style, mood and beat (3 or 4 to a bar)', () => {
    let shortest = Infinity;
    let longest = 0;
    const beats = new Set<number>();
    for (const g of MUSIC_GENRES)
      for (const m of MOODS)
        for (let seed = 1; seed <= 6; seed++)
          for (const tempo of [40, 220])
            for (const bars of [8, 32]) {
              const sc = compose({ v: 1, name: 't', seed, mood: m.id, genre: g.id, intensity: 0.5, tempo, bars });
              beats.add(sc.beatsPerBar);
              const s = (sc.bars * sc.beatsPerBar * 60) / sc.bpm;
              shortest = Math.min(shortest, s);
              longest = Math.max(longest, s);
            }
    // Both beats occur (fantasy tunes can be in three), so the extremes are 8 bars of 3 at 220 and 32 bars of 4 at 40.
    expect([...beats].sort()).toEqual([3, 4]);
    expect(shortest).toBeCloseTo((8 * 3 * 60) / 220, 5); // 6.5 s
    expect(longest).toBeCloseTo((32 * 4 * 60) / 40, 5); // 192 s
    const all = MUSIC_LIBRARY.map((t) => Math.round(seconds(t.recipe)));
    expect(Math.min(...all)).toBeGreaterThanOrEqual(20);
    expect(Math.max(...all)).toBeLessThanOrEqual(60);
    const manual = readFileSync(new URL('../../MANUAL.md', import.meta.url), 'utf8');
    // TDY (GEN-18): the manual words the range as 'about N seconds to M minutes' (192 s is about 3 minutes), as critic-story also reads it.
    expect(manual).toContain('A tune is a loop of about 6 seconds to 3 minutes');
    expect(manual).toContain('the built-in tunes are 20 to 60 seconds');
  }, 120_000); // thousands of tunes composed: slow on a busy machine
});
