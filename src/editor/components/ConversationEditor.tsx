/**
 * What someone says, written in their Properties panel: a person to talk to, or a friendly creature from the
 * library. Their name, their lines one after another, then the player's answers; an answer can have them say
 * something back and do one thing. Their speaker (the name over their lines) is made from their name and look.
 * It is a dialogue underneath: "Open in the full editor" shows it in the Dialogues window, and one given more
 * there (conditions, jumps between lines) is shown as a list with that button.
 */
import { MessageSquarePlus, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { ANSWER_DOES, readSimple, speakerFor, talkerName, writeSimple, type SimpleTalk, type TalkAnswer } from '../../project/conversation';
import { newChoice, newDialogue, newLine, newSpeaker, type Dialogue } from '../../project/dialogue';
import { blankStep, type EventAction } from '../../project/story';
import type { Thing } from '../../project/types';
import { commands } from '../commands';
import { store, useEditor } from '../store';
import { Field } from './controls';
import { DialoguePreview } from './DialogueDialogs';
import { ActionFields, usePreview } from './StoryDialogs';
import { CommitText, DialoguePick } from './storyControls';

const DOES: readonly { id: (typeof ANSWER_DOES)[number] | ''; name: string }[] = [
  { id: '', name: 'Nothing else' },
  { id: 'give', name: 'Give the player something' },
  { id: 'flag', name: 'Turn a flag on or off' },
  { id: 'goto', name: 'Go to another map or episode' },
];

/** Focus a box once React has drawn it (a new line or answer: type at once). */
const focusSoon = (testId: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)?.focus());

/** The speaker their lines use: the first line's. */
const speakerOf = (d: Dialogue | null) => d?.lines.find((l) => l.speaker)?.speaker ?? null;

/**
 * Rename someone; the speaker made for them (the one with their old name) is renamed too. A speaker other dialogues use
 * as well (two guards both called "Guard") is not: this one gets a speaker of their own with the new name, the others
 * keep theirs.
 */
export function renameTalker(thing: Thing, name: string): void {
  const before = talkerName(thing);
  const id = typeof thing.props.dialogue === 'string' ? thing.props.dialogue : null;
  commands.setThingProps(thing.id, { name: name.trim() || undefined }, 'Rename person');
  const after = talkerName({ type: thing.type, props: { ...thing.props, name: name.trim() } });
  const story = store.getState().project?.story;
  const spk = speakerOf(story?.dialogues.find((d) => d.id === id) ?? null);
  const was = story?.speakers.find((s) => s.id === spk);
  if (!spk || !was || after === before || was.name !== before) return;
  const shared = story!.dialogues.some((d) => d.id !== id && d.lines.some((l) => l.speaker === spk));
  if (!shared) {
    store.editStory('Rename speaker', (s) => ({ ...s, speakers: s.speakers.map((x) => (x.id === spk ? { ...x, name: after } : x)) }));
    return;
  }
  // Their look and voice as before, under a new id and the new name.
  const { id: _old, ...look } = was;
  void _old;
  const own = newSpeaker(after, { ...look, name: after });
  store.editStory('Rename speaker', (s) => ({
    ...s,
    speakers: [...s.speakers, own],
    dialogues: s.dialogues.map((d) => (d.id === id ? { ...d, lines: d.lines.map((l) => (l.speaker === spk ? { ...l, speaker: own.id } : l)) } : d)),
  }));
}

/** Their name: shown as "Talk to …" and over what they say. */
export function TalkerName({ thing, placeholder }: { thing: Thing; placeholder: string }) {
  const name = typeof thing.props.name === 'string' ? thing.props.name : '';
  return (
    <Field label="Name" stacked hint="Shown as “Talk to …” when the player is close, and over what they say.">
      <CommitText value={name} maxLength={40} placeholder={placeholder} testId="prop-npc-name" onCommit={(v) => renameTalker(thing, v)} />
    </Field>
  );
}

export function ConversationEditor({ thing }: { thing: Thing }) {
  const dialogues = useEditor((s) => s.project?.story.dialogues ?? []);
  const speakers = useEditor((s) => s.project?.story.speakers ?? []);
  const preview = usePreview();
  const id = typeof thing.props.dialogue === 'string' ? thing.props.dialogue : null;
  const d = dialogues.find((x) => x.id === id) ?? null;
  const simple = d ? readSimple(d) : null;
  const who = talkerName(thing);
  /** Their own name (not "Someone" or the creature's): another person's speaker with it is theirs too. */
  const named = typeof thing.props.name === 'string' && !!thing.props.name.trim();
  const spk = speakerOf(d);

  /** Their first line: a dialogue for them (and a speaker with their name, if there is none yet). */
  const start = (text: string) => {
    if (!text.trim()) return;
    const speaker = (named && speakers.find((s) => s.name === who)) || speakerFor(thing);
    const made = newDialogue(`${who} talks`, { lines: [newLine({ speaker: speaker.id, text })] });
    store.editStory('Write what they say', (s) => ({
      ...s,
      speakers: s.speakers.some((x) => x.id === speaker.id) ? s.speakers : [...s.speakers, speaker],
      dialogues: [...s.dialogues, made],
    }));
    commands.setThingProps(thing.id, { dialogue: made.id }, 'Choose dialogue');
  };
  const save = (label: string, next: SimpleTalk) => {
    if (!d) return;
    store.editStory(label, (s) => ({ ...s, dialogues: s.dialogues.map((x) => (x.id === d.id ? writeSimple(x, next, spk) : x)) }));
  };
  const setAnswer = (t: SimpleTalk, j: number, label: string, patch: Partial<TalkAnswer>) =>
    save(label, { ...t, answers: t.answers.map((a, k) => (k === j ? { ...a, ...patch } : a)) });
  const giveSpeaker = () => {
    if (!d) return;
    const speaker = (named && speakers.find((s) => s.name === who)) || speakerFor(thing);
    store.editStory('Show their name', (s) => ({
      ...s,
      speakers: s.speakers.some((x) => x.id === speaker.id) ? s.speakers : [...s.speakers, speaker],
      dialogues: s.dialogues.map((x) => (x.id === d.id ? { ...x, lines: x.lines.map((l) => (l.speaker ? l : { ...l, speaker: speaker.id })) } : x)),
    }));
  };

  return (
    <section className="prop-section talk-section" data-testid="talk-section">
      <h3>What they say</h3>
      {!d && (
        <>
          <p className="panel-note">Type their first line. The player walks up and presses E (or taps Use) to hear it.</p>
          <CommitText multiline rows={2} maxLength={2000} value="" placeholder="What they say first" testId="talk-line-0" onCommit={start} />
        </>
      )}
      {d && !spk && d.lines.length > 0 && (
        <p className="panel-note">
          Their name is not shown over these lines.{' '}
          <button className="link-btn" data-testid="talk-show-name" onClick={giveSpeaker}>
            Show “{who}” over them
          </button>
        </p>
      )}
      {d && simple && (
        <>
          <ol className="talk-lines">
            {simple.lines.map((l, i) => (
              <li key={l.id} className="talk-line">
                <CommitText
                  multiline
                  rows={2}
                  maxLength={2000}
                  value={l.text}
                  placeholder={i === 0 ? 'What they say first' : 'What they say next'}
                  testId={`talk-line-${i}`}
                  onCommit={(v) => save('Change line', { ...simple, lines: simple.lines.map((x, k) => (k === i ? { ...x, text: v } : x)) })}
                />
                <button
                  className="icon-btn danger"
                  aria-label={`Delete line ${i + 1}`}
                  data-testid={`talk-line-${i}-delete`}
                  // The answers come after the last line: the only line goes only once they are gone (they would go with it).
                  disabled={simple.lines.length === 1 && simple.answers.length > 0}
                  data-tip={
                    simple.lines.length === 1 && simple.answers.length > 0
                      ? 'The answers come after this line: delete them first, or change its words'
                      : undefined
                  }
                  onClick={() => save('Delete line', { ...simple, lines: simple.lines.filter((_, k) => k !== i) })}
                >
                  <Trash2 size={13} />
                </button>
              </li>
            ))}
          </ol>
          <button
            className="btn btn-small"
            data-testid="talk-add-line"
            onClick={() => {
              save('Add line', { ...simple, lines: [...simple.lines, { id: newLine().id, text: '' }] });
              focusSoon(`talk-line-${simple.lines.length}`);
            }}
          >
            <Plus size={12} /> Line
          </button>
          {simple.lines.length > 0 && (
            <div className="talk-answers">
              <span className="field-label">
                {simple.answers.length ? 'The player answers (after the last line)' : 'Answers the player can pick (optional)'}
              </span>
              {simple.answers.map((a, j) => {
                const act = a.actions[0] ?? null;
                return (
                  <div className="story-card compact talk-answer" key={a.id} data-testid={`talk-answer-${j}`}>
                    <div className="pick-row">
                      <span className="dlg-choice-num">{j + 1}</span>
                      <CommitText
                        value={a.text}
                        maxLength={200}
                        placeholder="What the player says"
                        testId={`talk-answer-${j}-text`}
                        onCommit={(v) => setAnswer(simple, j, 'Change answer', { text: v })}
                      />
                      <button
                        className="icon-btn danger"
                        aria-label={`Delete answer ${j + 1}`}
                        data-testid={`talk-answer-${j}-delete`}
                        onClick={() => save('Delete answer', { ...simple, answers: simple.answers.filter((_, k) => k !== j) })}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <CommitText
                      multiline
                      rows={2}
                      maxLength={2000}
                      value={a.reply}
                      placeholder="What they say back (empty: the talk ends)"
                      testId={`talk-answer-${j}-reply`}
                      onCommit={(v) => setAnswer(simple, j, 'Change reply', { reply: v })}
                    />
                    <label className="mini-field">
                      Also
                      <select
                        className="select"
                        value={act?.do ?? ''}
                        data-testid={`talk-answer-${j}-does`}
                        onChange={(e) =>
                          setAnswer(simple, j, 'Change what an answer does', {
                            actions: e.target.value ? [blankStep(e.target.value as (typeof ANSWER_DOES)[number]) as EventAction] : [],
                          })
                        }
                      >
                        {DOES.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    {act && (
                      <ActionFields
                        a={act}
                        testPrefix={`talk-answer-${j}`}
                        onChange={(next, label) => setAnswer(simple, j, label, { actions: [next as EventAction] })}
                      />
                    )}
                  </div>
                );
              })}
              {simple.answers.length < 6 && (
                <button
                  className="btn btn-small"
                  data-testid="talk-add-answer"
                  onClick={() => {
                    const c = newChoice('');
                    save('Add answer', { ...simple, answers: [...simple.answers, { id: c.id, text: '', reply: '', replyId: null, actions: [] }] });
                    focusSoon(`talk-answer-${simple.answers.length}-text`);
                  }}
                >
                  <Plus size={12} /> Answer
                </button>
              )}
            </div>
          )}
        </>
      )}
      {d && !simple && (
        <>
          <p className="panel-note" data-testid="talk-branches">
            This conversation branches (made in the full editor). Its lines:
          </p>
          <ol className="talk-lines read">
            {d.lines.map((l) => (
              <li key={l.id}>{l.text || '…'}</li>
            ))}
          </ol>
        </>
      )}
      <div className="btn-row">
        {d && (
          <button
            className="btn btn-small"
            data-testid="talk-play"
            disabled={!d.lines.length}
            onClick={() => preview.show((done) => <DialoguePreview dialogue={d} done={done} />)}
          >
            <Play size={13} /> Play it
          </button>
        )}
        {d && (
          <button className="btn btn-small" data-testid="prop-npc-edit" onClick={() => store.openDialog({ kind: 'story-dialogue', id: d.id })}>
            <Pencil size={13} /> Open in the full editor
          </button>
        )}
      </div>
      <Field label="Or use a conversation from the Story tab" stacked>
        <DialoguePick
          value={id}
          testId="prop-npc-dialogue"
          none="None"
          onChange={(v) => commands.setThingProps(thing.id, { dialogue: v ?? undefined }, 'Choose dialogue')}
        />
      </Field>
      {d && (
        <button
          className="btn btn-small btn-ghost"
          data-testid="talk-new"
          onClick={() => {
            const made = newDialogue(`${who} talks`, { lines: [newLine({ speaker: spk, text: '' })] });
            store.editStory('New dialogue', (s) => ({ ...s, dialogues: [...s.dialogues, made] }));
            commands.setThingProps(thing.id, { dialogue: made.id }, 'Choose dialogue');
            focusSoon('talk-line-0');
          }}
        >
          <MessageSquarePlus size={13} /> Start a new conversation
        </button>
      )}
      {preview.el}
    </section>
  );
}
