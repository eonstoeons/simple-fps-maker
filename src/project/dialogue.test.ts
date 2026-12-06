/** Dialogues: lines, choices, branches, conditions and flags; saving and loading; the game's Talk. */
import { describe, expect, it } from 'vitest';
import { DialogueRun, flagName, newChoice, newDialogue, newLine, newSpeaker, type DialogueWorld } from './dialogue';
import { createProject } from './defaults';
import { normalizeProject, serializeProject } from './normalize';
import { buildTemplateLevel } from './templates';
import { emptyStory, type EventAction } from './story';
import { Talk, type DialogueView } from '../runtime/talk';

function world(start: string[] = [], keys: string[] = [], dead: string[] = []) {
  const flags = new Set(start);
  const acts: EventAction[] = [];
  const w: DialogueWorld = {
    flag: (f) => flags.has(f),
    hasKey: (k) => keys.includes(k),
    killed: (t) => dead.includes(t),
    setFlag: (f, on) => (on ? flags.add(f) : flags.delete(f)),
    act: (a) => acts.push(a),
  };
  return { w, flags, acts };
}

/** Intercom: "Hello" → choice (Yes → yes line, No → no line) → both end. */
function branching() {
  const hello = newLine({ text: 'Hello. Will you help?' });
  const yes = newLine({ text: 'Good. The door is open.', set: [{ flag: 'agreed', on: true }], actions: [{ do: 'message', text: 'Door open' }], next: 'end' });
  const no = newLine({ text: 'Then you are on your own.', next: 'end' });
  hello.choices = [newChoice('Yes', { goto: yes.id, set: [{ flag: 'said_yes', on: true }] }), newChoice('No', { goto: no.id })];
  return { d: newDialogue('Help', { lines: [hello, yes, no] }), hello, yes, no };
}

describe('dialogue runs', () => {
  it('goes line by line to the end', () => {
    const d = newDialogue('Two', { lines: [newLine({ text: 'One' }), newLine({ text: 'Two' })] });
    const r = new DialogueRun(d, world().w);
    expect(r.line?.text).toBe('One');
    r.next();
    expect(r.line?.text).toBe('Two');
    r.next();
    expect(r.done).toBe(true);
  });

  it('branches on a choice, sets flags and does actions', () => {
    const { d, yes } = branching();
    const { w, flags, acts } = world();
    const r = new DialogueRun(d, w);
    expect(r.choices.map((c) => c.text)).toEqual(['Yes', 'No']);
    r.next(); // waits for a choice
    expect(r.line?.text).toBe('Hello. Will you help?');
    expect(r.choose(0)).toBe(true);
    expect(r.line?.id).toBe(yes.id);
    expect([...flags].sort()).toEqual(['agreed', 'said_yes']);
    expect(acts).toEqual([{ do: 'message', text: 'Door open' }]);
    r.next();
    expect(r.done).toBe(true);
  });

  it('takes the other branch', () => {
    const { d, no } = branching();
    const { w, flags } = world();
    const r = new DialogueRun(d, w);
    r.choose(1);
    expect(r.line?.id).toBe(no.id);
    expect(flags.size).toBe(0);
    expect(r.said.length).toBe(2);
  });

  it('skips lines and hides choices whose conditions are not met', () => {
    const a = newLine({ text: 'Have you got the key?', when: { if: 'key', key: 'red' } });
    const b = newLine({ text: 'Is the guard dead?', when: { if: 'killed', thing: 'thg_guard' } });
    const c = newLine({ text: 'Pick one' });
    c.choices = [newChoice('Secret', { when: { if: 'flag', flag: 'knows' } }), newChoice('Plain', { when: { if: 'no_flag', flag: 'knows' } })];
    const d = newDialogue('Cond', { lines: [a, b, c] });
    let r = new DialogueRun(d, world([], [], ['thg_guard']).w);
    expect(r.line?.text).toBe('Is the guard dead?');
    r.next();
    expect(r.choices.map((x) => x.text)).toEqual(['Plain']);
    r = new DialogueRun(d, world(['knows'], ['red']).w);
    expect(r.line?.text).toBe('Have you got the key?');
    r.next();
    r.next();
    expect(r.choices.map((x) => x.text)).toEqual(['Secret']);
  });

  it('a line with no choices left goes on as usual', () => {
    const a = newLine({ text: 'A' });
    a.choices = [newChoice('Only with a flag', { when: { if: 'flag', flag: 'x' } })];
    const d = newDialogue('X', { lines: [a, newLine({ text: 'B' })] });
    const r = new DialogueRun(d, world().w);
    expect(r.choices).toEqual([]);
    r.next();
    expect(r.line?.text).toBe('B');
  });

  it('stops a loop with no way out', () => {
    const a = newLine({ text: 'Again', when: { if: 'flag', flag: 'never' } });
    a.next = a.id;
    const r = new DialogueRun(newDialogue('Loop', { lines: [a] }), world().w);
    expect(r.done).toBe(true);
  });

  it('makes tidy flag names', () => {
    expect(flagName('  Door Opened! ')).toBe('door_opened');
    expect(flagName('__a__')).toBe('a');
  });
});

describe('dialogue data', () => {
  it('keeps speakers, dialogues, branches and people through save and load', () => {
    const p = createProject('Talk', buildTemplateLevel('two-rooms', 'One'));
    const sp = newSpeaker('Control', { style: 'radio', radio: true, pitch: 0.8, rate: 1.2, color: '#7dff9a' });
    const { d, yes } = branching();
    d.lines[0].speaker = sp.id;
    d.lines[0].when = { if: 'no_flag', flag: 'agreed' };
    p.story = { ...emptyStory(), speakers: [sp], dialogues: [d] };
    p.levels[0].story.events.push({
      id: 'evt_1',
      name: 'Say hello',
      trigger: { kind: 'flag', flag: 'agreed' },
      actions: [
        { do: 'dialogue', id: d.id },
        { do: 'flag', flag: 'met', on: true },
      ],
      once: true,
    });
    p.levels[0].floors[0].things.push({ id: 'thg_npc', type: 'npc', x: 3, y: 3, angle: 0, props: { name: 'Ann', dialogue: d.id, color: 2 } });
    const back = normalizeProject(JSON.parse(serializeProject(p))).project;
    expect(back.story.speakers).toEqual([sp]);
    expect(back.story.dialogues).toEqual([d]);
    expect(back.story.dialogues[0].lines[0].choices[0].goto).toBe(yes.id);
    expect(back.levels[0].story.events[0].trigger).toEqual({ kind: 'flag', flag: 'agreed' });
    expect(back.levels[0].story.events[0].actions).toEqual([
      { do: 'dialogue', id: d.id },
      { do: 'flag', flag: 'met', on: true },
    ]);
    expect(back.levels[0].floors[0].things.find((t) => t.id === 'thg_npc')?.props).toEqual({ name: 'Ann', dialogue: d.id, color: 2 });
  });

  it('repairs broken references', () => {
    const p = createProject('Talk', buildTemplateLevel('two-rooms', 'One'));
    const raw = JSON.parse(serializeProject(p));
    raw.story.speakers = [{ id: 'spk_a', name: '', pitch: 9, style: 'odd', color: 'red' }];
    raw.story.dialogues = [
      {
        id: 'dlg_a',
        name: 'Broken',
        lines: [
          { id: 'l1', speaker: 'spk_gone', text: 'Hi', next: 'l_gone', choices: [{ text: 'Go', goto: 'l_gone', when: { if: 'nonsense' } }] },
          {
            id: 'l2',
            speaker: 'spk_a',
            text: 'Bye',
            actions: [
              { do: 'cutscene', id: 'x' },
              { do: 'dialogue', id: 'dlg_gone' },
              { do: 'message', text: 'ok' },
            ],
          },
        ],
      },
    ];
    raw.levels[0].story.events = [{ id: 'e1', name: 'E', trigger: { kind: 'start' }, actions: [{ do: 'dialogue', id: 'dlg_gone' }], once: true }];
    raw.levels[0].floors[0].things.push({ id: 'thg_npc', type: 'npc', x: 2, y: 2, angle: 0, props: { dialogue: 'dlg_gone', art: 'ast_gone' } });
    const back = normalizeProject(raw).project;
    const sp = back.story.speakers[0];
    expect(sp).toMatchObject({ name: 'Someone', pitch: 2, style: 'box', color: '#ffcf5a' });
    const [l1, l2] = back.story.dialogues[0].lines;
    expect(l1.speaker).toBeNull();
    expect(l1.next).toBe('next');
    expect(l1.choices[0]).toMatchObject({ goto: null, when: null });
    expect(l2.speaker).toBe('spk_a');
    expect(l2.actions).toEqual([{ do: 'message', text: 'ok' }]);
    expect(back.levels[0].story.events[0].actions).toEqual([]);
    expect(back.levels[0].floors[0].things.find((t) => t.id === 'thg_npc')?.props).toEqual({});
  });
});

describe('talk in the game', () => {
  it('shows lines, waits for choices and queues dialogues', () => {
    const { d } = branching();
    const second = newDialogue('After', { lines: [newLine({ text: 'Later' })], pause: false });
    const story = { ...emptyStory(), dialogues: [d, second] };
    const views: (DialogueView | null)[] = [];
    const t = new Talk(
      () => story,
      world().w,
      (v) => views.push(v),
    );
    expect(t.start('dlg_missing')).toBe(false);
    expect(t.start(d.id)).toBe(true);
    expect(t.start(second.id)).toBe(true); // queued
    expect(t.holds).toBe(true);
    expect(t.view()?.choices).toEqual(['Yes', 'No']);
    t.next(); // a choice is needed
    expect(t.view()?.line.text).toBe('Hello. Will you help?');
    expect(t.choose(1)).toBe(true);
    t.next();
    expect(t.view()?.name).toBe('After');
    expect(t.holds).toBe(false); // plays over the action
    t.next();
    expect(t.active).toBe(false);
    expect(views.at(-1)).toBeNull();
    expect(t.log.map((l) => l.text)).toEqual(['Hello. Will you help?', 'Then you are on your own.', 'Later']);
  });

  it('never holds an online game, except for the host to answer', () => {
    const { d } = branching();
    const plain = newDialogue('Plain', { lines: [newLine({ text: 'Hi' })] });
    const t = new Talk(
      () => ({ ...emptyStory(), dialogues: [plain, d] }),
      world().w,
      () => {},
      () => true,
    );
    t.start(plain.id);
    expect(t.holds).toBe(false);
    expect(t.view()?.pause).toBe(false);
    t.next();
    t.start(d.id);
    expect(t.holds).toBe(true); // choices: the host answers
    t.choose(0);
    expect(t.holds).toBe(false);
  });

  it('skips only when allowed', () => {
    const d = newDialogue('Must hear', { lines: [newLine({ text: 'Listen' })], skippable: false });
    const t = new Talk(
      () => ({ ...emptyStory(), dialogues: [d] }),
      world().w,
      () => {},
    );
    t.start(d.id);
    expect(t.skip()).toBe(false);
    expect(t.active).toBe(true);
    t.stopAll();
    expect(t.active).toBe(false);
  });
});
