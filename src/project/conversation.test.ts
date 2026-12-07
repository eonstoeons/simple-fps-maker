import { describe, expect, it } from 'vitest';
import { canTalk, readSimple, speakerFor, talkerName, writeSimple, type SimpleTalk } from './conversation';
import { newChoice, newDialogue, newLine } from './dialogue';

describe('a conversation written in the Properties panel', () => {
  it('lines, then answers: one with a reply and an action, one that ends; read back as written', () => {
    const d = newDialogue('Mara talks');
    const talk: SimpleTalk = {
      lines: [
        { id: 'l1', text: 'You made it.' },
        { id: 'l2', text: 'The lift is dead.' },
        { id: 'l3', text: 'Will you help?' },
      ],
      answers: [
        { id: 'c1', text: 'Yes.', reply: 'Take this.', replyId: null, actions: [{ do: 'give', item: 'health' }] },
        { id: 'c2', text: 'No.', reply: '', replyId: null, actions: [] },
      ],
    };
    const out = writeSimple(d, talk, 'spk_mara');
    expect(out.lines.map((l) => l.text)).toEqual(['You made it.', 'The lift is dead.', 'Will you help?', 'Take this.']);
    expect(out.lines.every((l) => l.speaker === 'spk_mara')).toBe(true);
    const asked = out.lines[2];
    expect(asked.choices.map((c) => c.text)).toEqual(['Yes.', 'No.']);
    expect(asked.choices[0].goto).toBe(out.lines[3].id);
    expect(asked.choices[1].goto).toBeNull();
    expect(out.lines[3].next).toBe('end');
    const back = readSimple(out)!;
    expect(back.lines).toEqual(talk.lines);
    expect(back.answers.map((a) => [a.text, a.reply, a.actions])).toEqual([
      ['Yes.', 'Take this.', [{ do: 'give', item: 'health' }]],
      ['No.', '', []],
    ]);
    // Written again unchanged: the same dialogue.
    expect(writeSimple(out, back, 'spk_mara')).toEqual(out);
  });

  it('a reply taken away removes its line; a line taken away keeps the rest', () => {
    const out = writeSimple(
      newDialogue('x'),
      { lines: [{ id: 'a', text: 'One' }], answers: [{ id: 'c', text: 'Hi', reply: 'Hello', replyId: null, actions: [] }] },
      null,
    );
    const back = readSimple(out)!;
    const less = writeSimple(out, { ...back, answers: [{ ...back.answers[0], reply: '' }] }, null);
    expect(less.lines.map((l) => l.text)).toEqual(['One']);
    expect(less.lines[0].choices[0].goto).toBeNull();
  });

  it('a dialogue with more than lines and answers (a condition, a jump, answers part way) is left to the full editor', () => {
    const jump = newDialogue('j', { lines: [newLine({ id: 'a', text: 'A', next: 'c' }), newLine({ id: 'b', text: 'B' }), newLine({ id: 'c', text: 'C' })] });
    expect(readSimple(jump)).toBeNull();
    const when = newDialogue('w', { lines: [newLine({ text: 'A', when: { if: 'flag', flag: 'x' } })] });
    expect(readSimple(when)).toBeNull();
    const early = newDialogue('e', { lines: [newLine({ text: 'A', choices: [newChoice('Hi')] }), newLine({ text: 'B' })] });
    expect(readSimple(early)).toBeNull();
    // Today's "Write a new dialogue": one line, said by nobody. Shown in the panel.
    expect(readSimple(newDialogue('n', { lines: [newLine({ text: 'Hello there.' })] }))).toMatchObject({ lines: [{ text: 'Hello there.' }], answers: [] });
  });

  it('who can talk, their name, and the speaker made for them', () => {
    expect(canTalk({ type: 'npc', props: {} })).toBe(true);
    expect(canTalk({ type: 'enemy_ppl_scientist', props: {} })).toBe(true);
    expect(canTalk({ type: 'enemy_ppl_rifleman', props: {} })).toBe(false);
    expect(canTalk({ type: 'enemy_soldier', props: {} })).toBe(false);
    // An enemy made friendly in its Properties, by the enemy's name until it has its own.
    expect(canTalk({ type: 'enemy_soldier', props: { friendly: true } })).toBe(true);
    expect(canTalk({ type: 'enemy_ppl_rifleman', props: { friendly: true } })).toBe(true);
    expect(talkerName({ type: 'enemy_zombie', props: { friendly: true } })).toBe('Zombie');
    expect(talkerName({ type: 'enemy_zombie', props: { friendly: true, name: 'Gus' } })).toBe('Gus');
    expect(talkerName({ type: 'npc', props: {} })).toBe('Someone');
    expect(talkerName({ type: 'npc', props: { name: ' Mara ' } })).toBe('Mara');
    expect(talkerName({ type: 'enemy_ppl_scientist', props: {} })).toBe('Scientist');
    const s = speakerFor({ type: 'npc', props: { name: 'Mara', color: 1, art: 'spr_mara' } });
    expect(s).toMatchObject({ name: 'Mara', color: '#ff4d4d', portrait: 'spr_mara', style: 'box' });
  });
});
