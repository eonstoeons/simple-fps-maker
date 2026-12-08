/**
 * The dialogue editors: speakers (a name, a portrait or an intercom look, and
 * a voice) and dialogues (lines, choices, conditions and flags). Every change
 * is saved at once and can be undone. "Play it" plays the dialogue over the
 * editor as players will see it.
 */
import { GripVertical, MessageSquareText, Play, Plus, Trash2, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  CONDITIONS,
  SPEAKER_STYLES,
  dialogueProblems,
  flagName,
  newChoice,
  newLine,
  type Condition,
  type ConditionKind,
  type Dialogue,
  type DialogueChoice,
  type DialogueLine,
  type FlagSet,
  type Speaker,
  type SpeakerStyle,
} from '../../project/dialogue';
import { ACTIONS, blankStep, type ActionKind, type EventAction } from '../../project/story';
import { makeId } from '../../project/ids';
import { DialogueBox } from '../../player/DialogueBox';
import { canSpeak, deviceVoices } from '../../player/SequencePlayer';
import { speakLine } from '../../player/voice';
import { usePrefs } from '../../player/prefs';
import { Talk, type DialogueView } from '../../runtime/talk';
import { store, useEditor } from '../store';
import type { DialogState } from '../types';
import { Field, Segmented, Toggle } from './controls';
import { Modal } from './Dialogs';
import { ActionFields, GotoOptions, ListButtons, gotoKey, gotoOf, move, useCloseWhenGone, usePreview, useThingName } from './StoryDialogs';
import { CommitNumber, CommitText, PickButton, PicturePick, PlainSelect, ScopeField, SoundPick, withScope } from './storyControls';
export { DialoguePick } from './storyControls';

const close = () => store.closeDialog();

/** A flag name box: letters, digits and underscores, saved on leaving it. */
function FlagInput({ value, onCommit, testId }: { value: string; onCommit: (v: string) => void; testId?: string }) {
  return <CommitText value={value} maxLength={40} placeholder="flag_name" testId={testId} onCommit={(v) => onCommit(flagName(v))} />;
}

// ---------------------------------------------------------------- speakers

const SAMPLE = 'This is how I sound. Can you hear me?';

export function SpeakerDialog({ id }: { id: string }) {
  const sp = useEditor((s) => s.project?.story.speakers.find((x) => x.id === id));
  const [voices, setVoices] = useState(() => deviceVoices());
  const prefs = usePrefs();
  useEffect(() => {
    // Voices can arrive a moment after the page opens.
    if (!canSpeak()) return;
    const on = () => setVoices(deviceVoices());
    speechSynthesis.addEventListener('voiceschanged', on);
    return () => speechSynthesis.removeEventListener('voiceschanged', on);
  }, []);
  useCloseWhenGone(!sp);
  if (!sp) return null;
  const set = (label: string, patch: Partial<Speaker>) =>
    store.editStory(label, (s) => ({ ...s, speakers: s.speakers.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  return (
    <Modal
      title={`Speaker: ${sp.name}`}
      onClose={close}
      testId="story-speaker-dialog"
      footer={
        <>
          <button
            className="btn"
            data-testid="speaker-test"
            disabled={!sp.speak || !canSpeak()}
            onClick={() => speakLine(SAMPLE, { voice: sp.voice, pitch: sp.pitch, rate: sp.rate, volume: prefs.volVoice, radio: sp.radio }, () => {})}
          >
            <Volume2 size={14} /> Hear the voice
          </button>
          <button className="btn btn-primary" data-testid="story-speaker-done" onClick={close}>
            Done
          </button>
        </>
      }
    >
      <div className="story-form">
        <div className="story-grid">
          <Field label="Name (players see it)" stacked>
            <CommitText value={sp.name} maxLength={60} testId="speaker-name" onCommit={(v) => set('Rename speaker', { name: v.trim() || 'Someone' })} />
          </Field>
          <Field label="Name colour" stacked>
            <input
              type="color"
              className="color-input"
              value={sp.color}
              data-testid="speaker-color"
              onChange={(e) => set('Change name colour', { color: e.target.value })}
            />
          </Field>
          <Field label="Looks" stacked>
            <PlainSelect<SpeakerStyle>
              value={sp.style}
              options={SPEAKER_STYLES}
              testId="speaker-style"
              onChange={(v) => set('Change speaker look', { style: v })}
            />
          </Field>
          {sp.style === 'box' && (
            <Field label="Portrait" stacked hint="One of your own pictures, shown beside their lines.">
              <PicturePick value={sp.portrait} testId="speaker-portrait" none="No portrait" onChange={(v) => set('Change portrait', { portrait: v })} />
            </Field>
          )}
        </div>
        <h3 className="sub-head">Voice</h3>
        <div className="story-row">
          <Toggle
            checked={sp.speak}
            testId="speaker-speak"
            label="Read their lines aloud with the device voice (lines with a recording play that instead)"
            onChange={(v) => set('Change read aloud', { speak: v })}
          />
          <Toggle checked={sp.radio} testId="speaker-radio" label="Gritty radio sound" onChange={(v) => set('Change radio sound', { radio: v })} />
        </div>
        {sp.speak && (
          <div className="story-grid">
            <Field label="Device voice" stacked hint="Voices differ from device to device; this one is used where it exists.">
              <select className="select" value={sp.voice} data-testid="speaker-voice" onChange={(e) => set('Change voice', { voice: e.target.value })}>
                <option value="">The device's usual voice</option>
                {voices.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Pitch" stacked>
              <CommitNumber
                value={sp.pitch}
                min={0}
                max={2}
                step={0.1}
                suffix="×"
                testId="speaker-pitch"
                onCommit={(v) => set('Change pitch', { pitch: Math.round(v * 100) / 100 })}
              />
            </Field>
            <Field label="Speed" stacked>
              <CommitNumber
                value={sp.rate}
                min={0.5}
                max={2}
                step={0.1}
                suffix="×"
                testId="speaker-rate"
                onCommit={(v) => set('Change voice speed', { rate: Math.round(v * 100) / 100 })}
              />
            </Field>
          </div>
        )}
        {sp.radio && (
          <p className="panel-note">
            Browsers cannot change the sound of the device voice, so the radio sound adds static and clicks round it. Recorded lines get a real radio filter.
          </p>
        )}
        {!canSpeak() && <p className="panel-note warn">This browser cannot read aloud, so you will not hear the device voice here.</p>}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- dialogues

function ConditionFields({ value, onChange, testId }: { value: Condition | null; onChange: (c: Condition | null) => void; testId: string }) {
  const thingName = useThingName();
  const kinds: { id: ConditionKind | ''; name: string }[] = [{ id: '', name: 'Always' }, ...CONDITIONS];
  return (
    <span className="pick-row">
      <PlainSelect<ConditionKind | ''>
        value={value?.if ?? ''}
        options={kinds}
        testId={`${testId}-if`}
        onChange={(k) =>
          onChange(
            k === ''
              ? null
              : k === 'flag' || k === 'no_flag'
                ? { if: k, flag: value && 'flag' in value ? value.flag : '' }
                : k === 'key'
                  ? { if: 'key', key: 'red' }
                  : { if: 'killed', thing: '' },
          )
        }
      />
      {value && (value.if === 'flag' || value.if === 'no_flag') && (
        <FlagInput value={value.flag} testId={`${testId}-flag`} onCommit={(f) => onChange({ ...value, flag: f })} />
      )}
      {value?.if === 'key' && (
        <PlainSelect
          value={value.key}
          options={[
            { id: 'red', name: 'Red key' },
            { id: 'blue', name: 'Blue key' },
            { id: 'yellow', name: 'Yellow key' },
          ]}
          onChange={(k) => onChange({ if: 'key', key: k })}
        />
      )}
      {value?.if === 'killed' && (
        <>
          <span className="pick-value">{value.thing ? thingName(value.thing) : 'No enemy picked'}</span>
          <PickButton
            kind="thing"
            prompt="Click the enemy that must be defeated."
            label="Pick on the map"
            testId={`${testId}-thing`}
            onPick={(p) => p.thing && onChange({ if: 'killed', thing: p.thing.id })}
          />
        </>
      )}
    </span>
  );
}

function FlagSetFields({ value, onChange, testId }: { value: FlagSet[]; onChange: (v: FlagSet[]) => void; testId: string }) {
  return (
    <span className="pick-row wrap">
      {value.map((f, i) => (
        <span className="flag-chip" key={i}>
          <Segmented<string>
            value={f.on ? 'on' : 'off'}
            options={[
              { value: 'on', label: 'On' },
              { value: 'off', label: 'Off' },
            ]}
            onChange={(v) => onChange(value.map((x, j) => (j === i ? { ...x, on: v === 'on' } : x)))}
          />
          <FlagInput
            value={f.flag}
            testId={`${testId}-${i}`}
            onCommit={(name) => onChange(name ? value.map((x, j) => (j === i ? { ...x, flag: name } : x)) : value.filter((_, j) => j !== i))}
          />
        </span>
      ))}
      <button className="btn btn-small" data-testid={`${testId}-add`} onClick={() => onChange([...value, { flag: `flag_${value.length + 1}`, on: true }])}>
        <Plus size={12} /> Flag
      </button>
    </span>
  );
}

/** Where a line or choice goes: the next line, the end, or a line of this dialogue. */
function GotoSelect({
  d,
  value,
  onChange,
  testId,
  choice,
}: {
  d: Dialogue;
  value: string | null;
  onChange: (v: string) => void;
  testId: string;
  choice?: boolean;
}) {
  return (
    <select className="select" value={value ?? 'end'} data-testid={testId} onChange={(e) => onChange(e.target.value)}>
      {!choice && <option value="next">The next line</option>}
      <option value="end">The end</option>
      {d.lines.map((l, i) => (
        <option key={l.id} value={l.id}>
          Line {i + 1}: {(l.text || '(no words yet)').slice(0, 40)}
        </option>
      ))}
    </select>
  );
}

/** The dialogue played over the editor, as players see it (flags start off; keys and enemies count as not had). */
export function DialoguePreview({ dialogue, done }: { dialogue: Dialogue; done: () => void }) {
  const story = useEditor((s) => s.project!.story);
  const [view, setView] = useState<DialogueView | null>(null);
  const talk = useRef<Talk | null>(null);
  useEffect(() => {
    const flags = new Set<string>();
    const t = new Talk(
      () => ({ ...story, dialogues: story.dialogues.map((d) => (d.id === dialogue.id ? dialogue : d)) }),
      { flag: (f) => flags.has(f), hasKey: () => false, killed: () => false, setFlag: (f, on) => (on ? flags.add(f) : flags.delete(f)), act: () => {} },
      (v) => {
        setView(v);
        if (!v) done();
      },
    );
    talk.current = t;
    if (!t.start(dialogue.id) || !t.active) done();
    return () => {
      if (canSpeak()) speechSynthesis.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!view) return null;
  return (
    <div className="dlg-preview" onClick={done}>
      <DialogueBox
        view={{ ...view, holds: true, skippable: true }}
        bundle={store.bundle()}
        onNext={() => talk.current?.next()}
        onChoose={(i) => talk.current?.choose(i)}
        onSkip={() => {
          talk.current?.stopAll();
          done();
        }}
      />
    </div>
  );
}

const LINE_ACTIONS = ACTIONS.filter((a) => a.id !== 'cutscene' && a.id !== 'end');
/** A choice goes to another episode or map with its "goes to" drop-down, not here. */
const CHOICE_ACTIONS = LINE_ACTIONS.filter((a) => a.id !== 'goto');

/** Where a choice goes: a line of this dialogue, the end, or (a "go to" action) another episode or map of the game. */
function ChoiceGoes({ d, c, onChange, testId }: { d: Dialogue; c: DialogueChoice; onChange: (patch: Partial<DialogueChoice>) => void; testId: string }) {
  const go = (c.actions ?? []).find((a): a is Extract<EventAction, { do: 'goto' }> => a.do === 'goto');
  const rest = (c.actions ?? []).filter((a) => a.do !== 'goto');
  // A "go to" with nothing picked (its episode or map was deleted): the game does nothing there and the map check says
  // so, so the drop-down shows it too instead of "The end" (RR-1).
  const nowhere = !!go && !gotoKey(go) && !c.goto;
  return (
    <select
      className="select"
      value={go && gotoKey(go) ? gotoKey(go) : nowhere ? '' : (c.goto ?? 'end')}
      data-testid={testId}
      onChange={(e) => {
        const v = e.target.value;
        // Another episode or map: the dialogue ends there and the map is left (the action keeps its story in between).
        if (v.startsWith('episode:') || v.startsWith('map:'))
          onChange({ goto: null, actions: [...rest, { do: 'goto', ...gotoOf(v), transition: go?.transition ?? null }] });
        else onChange({ goto: v === 'end' ? null : v, actions: rest });
      }}
    >
      {nowhere && (
        <option value="" disabled>
          Go to: choose where (nothing picked)
        </option>
      )}
      <option value="end">The end</option>
      {d.lines.map((l, i) => (
        <option key={l.id} value={l.id}>
          Line {i + 1}: {(l.text || '(no words yet)').slice(0, 40)}
        </option>
      ))}
      <GotoOptions />
    </select>
  );
}

/** What a line or choice also does: its actions, each with its fields, and a menu to add one. */
function ActionList({
  actions,
  kinds,
  onChange,
  testPrefix,
}: {
  actions: EventAction[];
  kinds: readonly { id: ActionKind; name: string }[];
  onChange: (next: EventAction[], label: string) => void;
  testPrefix: string;
}) {
  const [adding, setAdding] = useState<ActionKind>(kinds.some((k) => k.id === 'door') ? 'door' : kinds[0].id);
  return (
    <div className="dlg-actions">
      {actions.map((a, k) => (
        <div className="story-card compact" key={k}>
          <div className="story-card-head">
            <strong>{ACTIONS.find((x) => x.id === a.do)?.name}</strong>
            <button
              className="icon-btn danger"
              aria-label="Delete action"
              onClick={() =>
                onChange(
                  actions.filter((_, q) => q !== k),
                  'Delete action',
                )
              }
            >
              <Trash2 size={13} />
            </button>
          </div>
          <ActionFields
            a={a}
            testPrefix={`${testPrefix}-action-${k}`}
            onChange={(next, label) =>
              onChange(
                actions.map((x, q) => (q === k ? (next as EventAction) : x)),
                label,
              )
            }
          />
        </div>
      ))}
      <span className="pick-row">
        <PlainSelect<ActionKind> value={adding} options={kinds} testId={`${testPrefix}-add-kind`} onChange={setAdding} />
        <button
          className="btn btn-small"
          data-testid={`${testPrefix}-add-action`}
          onClick={() => onChange([...actions, blankStep(adding) as EventAction], 'Add action')}
        >
          <Plus size={12} /> Add
        </button>
      </span>
    </div>
  );
}

function LineCard({
  d,
  line,
  i,
  speakers,
  edit,
  dragging,
  setDragging,
}: {
  d: Dialogue;
  line: DialogueLine;
  i: number;
  speakers: Speaker[];
  edit: (label: string, fn: (d: Dialogue) => Dialogue) => void;
  dragging: number | null;
  setDragging: (i: number | null) => void;
}) {
  const [more, setMore] = useState(!!(line.when || line.set.length || line.actions.length || line.audio));
  const setLine = (label: string, patch: Partial<DialogueLine>) =>
    edit(label, (x) => ({ ...x, lines: x.lines.map((l) => (l.id === line.id ? { ...l, ...patch } : l)) }));
  const setChoice = (j: number, label: string, patch: Partial<DialogueChoice>) =>
    setLine(label, { choices: line.choices.map((c, k) => (k === j ? { ...c, ...patch } : c)) });
  const t = `dlg-line-${i}`;
  return (
    <div
      className={`story-card dlg-line${dragging === i ? ' dragging' : ''}`}
      data-testid={t}
      onDragOver={(e) => {
        if (dragging !== null) e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (dragging === null || dragging === i) return;
        const from = dragging;
        edit('Move line', (x) => {
          const lines = [...x.lines];
          const [it] = lines.splice(from, 1);
          lines.splice(i, 0, it);
          return { ...x, lines };
        });
        setDragging(null);
      }}
    >
      <div className="story-card-head">
        <span
          className="dlg-grip"
          draggable
          aria-label="Drag to move the line"
          data-tip="Drag to move"
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            setDragging(i);
          }}
          onDragEnd={() => setDragging(null)}
        >
          <GripVertical size={14} />
        </span>
        <strong>Line {i + 1}</strong>
        <select
          className="select dlg-speaker-pick"
          value={line.speaker ?? ''}
          data-testid={`${t}-speaker`}
          onChange={(e) => setLine('Change speaker', { speaker: e.target.value || null })}
        >
          <option value="">Narrator (no name)</option>
          {speakers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <ListButtons
          i={i}
          n={d.lines.length}
          label="line"
          onMove={(dd) => edit('Move line', (x) => ({ ...x, lines: move(x.lines, i, dd) }))}
          onCopy={() =>
            edit('Copy line', (x) => ({
              ...x,
              lines: [
                ...x.lines.slice(0, i + 1),
                { ...structuredClone(line), id: makeId('lin'), choices: line.choices.map((c) => ({ ...c, id: makeId('chc') })) },
                ...x.lines.slice(i + 1),
              ],
            }))
          }
          onDelete={() =>
            edit('Delete line', (x) => ({
              ...x,
              lines: x.lines
                .filter((l) => l.id !== line.id)
                .map((l) => ({
                  ...l,
                  next: l.next === line.id ? 'next' : l.next,
                  choices: l.choices.map((c) => (c.goto === line.id ? { ...c, goto: null } : c)),
                })),
            }))
          }
        />
      </div>
      <CommitText
        value={line.text}
        multiline
        rows={2}
        maxLength={2000}
        placeholder="What they say"
        testId={`${t}-text`}
        onCommit={(v) => setLine('Change line', { text: v })}
      />
      {line.choices.map((c, j) => (
        <div className="dlg-choice-row" key={c.id} data-testid={`${t}-choice-${j}`}>
          <span className="dlg-choice-num">{j + 1}</span>
          <CommitText
            value={c.text}
            maxLength={200}
            placeholder="What the player answers"
            testId={`${t}-choice-${j}-text`}
            onCommit={(v) => setChoice(j, 'Change choice', { text: v })}
          />
          <span className="dlg-goes">goes to</span>
          <ChoiceGoes d={d} c={c} testId={`${t}-choice-${j}-goto`} onChange={(patch) => setChoice(j, 'Change where a choice goes', patch)} />
          <button
            className="icon-btn danger"
            aria-label={`Delete choice ${j + 1}`}
            onClick={() => setLine('Delete choice', { choices: line.choices.filter((_, k) => k !== j) })}
          >
            <Trash2 size={13} />
          </button>
          <span className="dlg-choice-more">
            <span className="field-label">Only if</span>
            <ConditionFields value={c.when} testId={`${t}-choice-${j}-when`} onChange={(w) => setChoice(j, 'Change choice condition', { when: w })} />
            <span className="field-label">Sets</span>
            <FlagSetFields value={c.set} testId={`${t}-choice-${j}-set`} onChange={(v) => setChoice(j, 'Change choice flags', { set: v })} />
            <span className="field-label">Also does</span>
            <ActionList
              actions={(c.actions ?? []).filter((a) => a.do !== 'goto')}
              kinds={CHOICE_ACTIONS}
              testPrefix={`${t}-choice-${j}`}
              onChange={(next, label) => setChoice(j, label, { actions: [...next, ...(c.actions ?? []).filter((a) => a.do === 'goto')] })}
            />
          </span>
        </div>
      ))}
      <div className="pick-row wrap">
        {line.choices.length < 6 && (
          <button
            className="btn btn-small"
            data-testid={`${t}-add-choice`}
            onClick={() => setLine('Add choice', { choices: [...line.choices, newChoice(line.choices.length ? 'Another answer' : 'An answer')] })}
          >
            <Plus size={12} /> Choice
          </button>
        )}
        {!line.choices.length && (
          <>
            <span className="dlg-goes">then</span>
            <GotoSelect d={d} value={line.next} testId={`${t}-next`} onChange={(v) => setLine('Change where the line goes', { next: v })} />
          </>
        )}
        <Toggle checked={line.voiced} testId={`${t}-voiced`} label="Spoken" onChange={(v) => setLine('Change spoken', { voiced: v })} />
        <button className="btn btn-small btn-ghost" data-testid={`${t}-more`} onClick={() => setMore((m) => !m)}>
          {more ? 'Less' : 'More…'}
        </button>
      </div>
      {more && (
        <div className="dlg-more">
          <Field label="Recording (instead of the device voice)" stacked>
            <SoundPick value={line.audio} testId={`${t}-audio`} onChange={(v) => setLine('Change recording', { audio: v })} />
          </Field>
          <Field label="Only said if" stacked plain>
            <ConditionFields value={line.when} testId={`${t}-when`} onChange={(w) => setLine('Change line condition', { when: w })} />
          </Field>
          <Field label="Sets flags" stacked plain>
            <FlagSetFields value={line.set} testId={`${t}-set`} onChange={(v) => setLine('Change line flags', { set: v })} />
          </Field>
          <Field label="Also does" stacked plain>
            <ActionList actions={line.actions} kinds={LINE_ACTIONS} testPrefix={t} onChange={(next, label) => setLine(label, { actions: next })} />
          </Field>
        </div>
      )}
    </div>
  );
}

export function DialogueDialog({ id, back }: { id: string; back?: DialogState }) {
  const d = useEditor((s) => s.project?.story.dialogues.find((x) => x.id === id));
  const speakers = useEditor((s) => s.project?.story.speakers);
  const preview = usePreview();
  const [dragging, setDragging] = useState<number | null>(null);
  useCloseWhenGone(!d);
  if (!d) return null;
  const edit = (label: string, fn: (x: Dialogue) => Dialogue) =>
    store.editStory(label, (s) => ({ ...s, dialogues: s.dialogues.map((x) => (x.id === id ? fn(x) : x)) }));
  const lastSpeaker = d.lines.length ? d.lines[d.lines.length - 1].speaker : (speakers?.[0]?.id ?? null);
  return (
    <Modal
      title={`Dialogue: ${d.name}`}
      wide
      onClose={() => (back ? store.openDialog(back) : close())}
      testId="story-dialogue-dialog"
      footer={
        <>
          <button
            className="btn"
            data-testid="story-dialogue-preview"
            disabled={!d.lines.length}
            onClick={() => preview.show((done) => <DialoguePreview dialogue={d} done={done} />)}
          >
            <Play size={14} /> Play it
          </button>
          <button className="btn btn-primary" data-testid="story-dialogue-done" onClick={() => (back ? store.openDialog(back) : close())}>
            Done
          </button>
        </>
      }
    >
      <div className="story-form">
        <div className="story-grid">
          <Field label="Name (for you)" stacked>
            <CommitText
              value={d.name}
              maxLength={80}
              testId="dialogue-name"
              onCommit={(v) => edit('Rename dialogue', (x) => ({ ...x, name: v.trim() || 'Dialogue' }))}
            />
          </Field>
          <ScopeField scope={d.scope} testId="dialogue-scope" onChange={(scope) => edit('Set where it plays', (x) => withScope(x, scope))} />
          <Field label="While it plays" stacked>
            <Segmented<string>
              value={d.pause ? 'pause' : 'over'}
              testId="dialogue-pause"
              options={[
                { value: 'pause', label: 'The game waits', tip: 'Players read at their own pace; Space goes on.' },
                { value: 'over', label: 'Over the action', tip: 'Lines go on by themselves while the game carries on (it waits for choices).' },
              ]}
              onChange={(v) => edit('Change dialogue pause', (x) => ({ ...x, pause: v === 'pause' }))}
            />
          </Field>
          <Field label="Skipping" plain>
            <Toggle
              checked={d.skippable}
              testId="dialogue-skippable"
              label="Players can skip it (Esc)"
              onChange={(v) => edit('Change skipping', (x) => ({ ...x, skippable: v }))}
            />
          </Field>
        </div>
        {!speakers?.length && (
          <p className="panel-note">
            Lines without a speaker are said by a narrator. Add speakers (people, an intercom, a radio) in the Story tab under <b>Speakers</b>.
          </p>
        )}
        {d.lines.length === 0 && <p className="panel-note">No lines yet. Add the first one below.</p>}
        {d.lines.map((line, i) => (
          <LineCard key={line.id} d={d} line={line} i={i} speakers={speakers ?? []} edit={edit} dragging={dragging} setDragging={setDragging} />
        ))}
        <button
          className="btn"
          data-testid="dialogue-add-line"
          onClick={() => edit('Add line', (x) => ({ ...x, lines: [...x.lines, newLine({ speaker: lastSpeaker })] }))}
        >
          <MessageSquareText size={14} /> <Plus size={12} /> Add a line
        </button>
        {dialogueProblems(d)
          .slice(0, 4)
          .map((m) => (
            <p className="panel-note warn" key={m}>
              {m}
            </p>
          ))}
      </div>
      {preview.el}
    </Modal>
  );
}
