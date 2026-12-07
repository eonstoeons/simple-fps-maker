/**
 * The story editors: documents (pages of text), story sequences (slides with
 * pictures, music and narration), and the current map's events ("when this
 * happens, do these things") and cutscenes (camera moves and actions).
 * Every change is saved at once and can be undone.
 */
import { ArrowDown, ArrowUp, Copy, Eye, MapPin, Play, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ACTIONS,
  DOC_KINDS,
  DOC_STYLES,
  EPISODE_ACTIONS,
  EPISODE_TRIGGERS,
  GIVE_ITEMS,
  STEPS,
  TRIGGERS,
  blankStep,
  docKindInfo,
  newSlide,
  type ActionKind,
  type Cutscene,
  type CutsceneStep,
  type DocKind,
  type DocStyle,
  type EventAction,
  type GameEvent,
  type Slide,
  type StepKind,
  type StoryDocument,
  type StorySequence,
  type TriggerKind,
} from '../../project/story';
import { thingInfo } from '../../project/things';
import { eventWords } from '../../project/story-words';
import type { Level, Project } from '../../project/types';
import { findPlayerStart } from '../../project/maps';
import { makeId } from '../../project/ids';
import { DocumentReader } from '../../player/DocumentReader';
import { SequencePlayer, canSpeak, deviceVoices } from '../../player/SequencePlayer';
import { getActiveGame } from '../../player/active';
import { store, useEditor, type PickResult } from '../store';
import type { DialogState } from '../types';
import { Field, Segmented, Toggle } from './controls';
import { Modal } from './Dialogs';
import {
  CommitNumber,
  CommitText,
  PickButton,
  PicturePick,
  PlainSelect,
  ScopeField,
  SequencePick,
  SoundPick,
  thingLabel,
  withScope,
} from './storyControls';
import { flagName } from '../../project/dialogue';
import { CutsceneWords, DialogueWords, DocumentWords, SequenceWords } from './StoryWords';

const close = () => store.closeDialog();
/** Done in a window opened from another one (an event's "Edit lines"): back to that one. */
const closeTo = (back?: DialogState) => (back ? store.openDialog(back) : store.closeDialog());

export function move<T>(list: T[], i: number, d: number): T[] {
  const j = i + d;
  if (j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

export function ListButtons({
  i,
  n,
  onMove,
  onDelete,
  onCopy,
  label,
}: {
  i: number;
  n: number;
  onMove: (d: number) => void;
  onDelete: () => void;
  onCopy?: () => void;
  label: string;
}) {
  return (
    <span className="list-btns">
      <button className="icon-btn" aria-label={`Move ${label} up`} disabled={i === 0} onClick={() => onMove(-1)}>
        <ArrowUp size={14} />
      </button>
      <button className="icon-btn" aria-label={`Move ${label} down`} disabled={i >= n - 1} onClick={() => onMove(1)}>
        <ArrowDown size={14} />
      </button>
      {onCopy && (
        <button className="icon-btn" aria-label={`Copy ${label}`} onClick={onCopy}>
          <Copy size={14} />
        </button>
      )}
      <button className="icon-btn danger" aria-label={`Delete ${label}`} onClick={onDelete}>
        <Trash2 size={14} />
      </button>
    </span>
  );
}

/** Show a player screen (a document or a story sequence) over the editor to try it. */
export function usePreview() {
  const [node, setNode] = useState<React.ReactNode>(null);
  const show = (render: (done: () => void) => React.ReactNode) => setNode(render(() => setNode(null)));
  const el = node ? createPortal(<div className="story-preview play-view">{node}</div>, document.body) : null;
  return { show, el };
}

/**
 * A story window whose item is not there (it was on the map left behind, or undone) closes
 * itself, rather than staying open unseen and stopping every key shortcut.
 */
export function useCloseWhenGone(gone: boolean): void {
  useEffect(() => {
    if (gone) store.closeDialog();
  }, [gone]);
}

// ---------------------------------------------------------------- documents

export function DocumentDialog({ id, back }: { id: string; back?: DialogState }) {
  const doc = useEditor((s) => s.project?.story.documents.find((d) => d.id === id));
  const preview = usePreview();
  useCloseWhenGone(!doc);
  if (!doc) return null;
  const edit = (label: string, fn: (d: StoryDocument) => StoryDocument) =>
    store.editStory(label, (s) => ({ ...s, documents: s.documents.map((d) => (d.id === id ? fn(d) : d)) }));
  const set = (label: string, patch: Partial<StoryDocument>) => edit(label, (d) => ({ ...d, ...patch }));
  const pages = doc.pages;
  const setPages = (label: string, next: StoryDocument['pages']) => set(label, { pages: next });
  return (
    <Modal
      title={`Document: ${doc.name}`}
      wide
      onClose={() => closeTo(back)}
      testId="story-doc-dialog"
      footer={
        <>
          <button
            className="btn"
            data-testid="story-doc-preview"
            onClick={() => preview.show((done) => <DocumentReader bundle={store.bundle()} doc={doc} screen={doc.style === 'screen'} onClose={done} />)}
          >
            <Eye size={14} /> See it as players will
          </button>
          <button className="btn btn-primary" data-testid="story-doc-done" onClick={() => closeTo(back)}>
            Done
          </button>
        </>
      }
    >
      <div className="story-form">
        <div className="story-grid">
          <Field label="Name (for you)" stacked>
            <CommitText value={doc.name} maxLength={80} testId="doc-name" onCommit={(v) => set('Rename document', { name: v || 'Document' })} />
          </Field>
          <ScopeField scope={doc.scope} testId="doc-scope" onChange={(scope) => edit('Set where it plays', (d) => withScope(d, scope))} />
          <Field label="Kind" stacked hint="Changes its picture in the game and its paper style.">
            <PlainSelect<DocKind>
              value={doc.kind}
              options={DOC_KINDS}
              testId="doc-kind"
              onChange={(v) => set('Change document kind', { kind: v, style: docKindInfo(v).style })}
            />
          </Field>
          <Field label="Title" stacked>
            <CommitText value={doc.title} maxLength={120} testId="doc-title-input" onCommit={(v) => set('Change document title', { title: v })} />
          </Field>
          <Field label="Written by" stacked>
            <CommitText value={doc.author} maxLength={80} testId="doc-author" onCommit={(v) => set('Change document author', { author: v })} />
          </Field>
          <Field label="Date" stacked>
            <CommitText
              value={doc.date}
              maxLength={60}
              placeholder="e.g. 3 March 1987"
              testId="doc-date"
              onCommit={(v) => set('Change document date', { date: v })}
            />
          </Field>
          <Field label="Paper" stacked>
            <PlainSelect<DocStyle> value={doc.style} options={DOC_STYLES} testId="doc-style" onChange={(v) => set('Change document paper', { style: v })} />
          </Field>
          <Field label="Your own paper picture" stacked>
            <PicturePick value={doc.background} testId="doc-background" onChange={(v) => set('Change document paper', { background: v })} />
          </Field>
          <Field label="Recording (audio log)" stacked hint="The player can play it while reading.">
            <SoundPick value={doc.audio} testId="doc-audio" onChange={(v) => set('Change document recording', { audio: v })} />
          </Field>
        </div>
        <p className="panel-note">
          Formatting: start a line with <code># </code> for a heading, wrap words in <code>**stars**</code> for bold or <code>*one star*</code> for italic. A
          blank line starts a new paragraph.
        </p>
        {pages.map((p, i) => (
          <div className="story-card" key={i} data-testid={`doc-page-${i}`}>
            <div className="story-card-head">
              <strong>Page {i + 1}</strong>
              <ListButtons
                i={i}
                n={pages.length}
                label="page"
                onMove={(d) => setPages('Move page', move(pages, i, d))}
                onDelete={() =>
                  pages.length > 1 &&
                  setPages(
                    'Delete page',
                    pages.filter((_, j) => j !== i),
                  )
                }
              />
            </div>
            <CommitText
              multiline
              rows={7}
              value={p.text}
              placeholder="Write the text here."
              testId={`doc-page-text-${i}`}
              onCommit={(v) =>
                setPages(
                  'Change page text',
                  pages.map((q, j) => (j === i ? { ...q, text: v } : q)),
                )
              }
            />
            <Field label="Picture on this page" stacked>
              <PicturePick
                value={p.image}
                onChange={(v) =>
                  setPages(
                    'Change page picture',
                    pages.map((q, j) => (j === i ? { ...q, image: v } : q)),
                  )
                }
              />
            </Field>
          </div>
        ))}
        <button
          className="btn btn-small"
          data-testid="doc-add-page"
          disabled={pages.length >= 50}
          onClick={() => setPages('Add page', [...pages, { text: '', image: null }])}
        >
          <Plus size={13} /> Add a page
        </button>
      </div>
      {preview.el}
    </Modal>
  );
}

// ---------------------------------------------------------------- story sequences

export function SequenceDialog({ id, back }: { id: string; back?: DialogState }) {
  const seq = useEditor((s) => s.project?.story.sequences.find((q) => q.id === id));
  const preview = usePreview();
  const [voices] = useState(() => deviceVoices());
  useCloseWhenGone(!seq);
  if (!seq) return null;
  const edit = (label: string, fn: (q: StorySequence) => StorySequence) =>
    store.editStory(label, (s) => ({ ...s, sequences: s.sequences.map((q) => (q.id === id ? fn(q) : q)) }));
  const set = (label: string, patch: Partial<StorySequence>) => edit(label, (q) => ({ ...q, ...patch }));
  const setSlide = (i: number, label: string, patch: Partial<Slide>) =>
    edit(label, (q) => ({ ...q, slides: q.slides.map((sl, j) => (j === i ? { ...sl, ...patch } : sl)) }));
  const slides = seq.slides;
  return (
    <Modal
      title={`Story sequence: ${seq.name}`}
      wide
      onClose={() => closeTo(back)}
      testId="story-seq-dialog"
      footer={
        <>
          <button
            className="btn"
            data-testid="story-seq-preview"
            onClick={() => preview.show((done) => <SequencePlayer bundle={store.bundle()} sequence={seq} onDone={done} />)}
          >
            <Play size={14} /> Play it
          </button>
          <button className="btn btn-primary" data-testid="story-seq-done" onClick={() => closeTo(back)}>
            Done
          </button>
        </>
      }
    >
      <div className="story-form">
        <div className="story-grid">
          <Field label="Name (for you)" stacked>
            <CommitText value={seq.name} maxLength={80} testId="seq-name" onCommit={(v) => set('Rename story sequence', { name: v || 'Story' })} />
          </Field>
          <ScopeField scope={seq.scope} testId="seq-scope" onChange={(scope) => edit('Set where it plays', (q) => withScope(q, scope))} />
          <Field label="Goes on" stacked hint="How the player moves to the next slide.">
            <Segmented<StorySequence['advance']>
              value={seq.advance}
              testId="seq-advance"
              options={[
                { value: 'click', label: 'On a click', tip: 'The player clicks, taps or presses Enter.' },
                { value: 'timed', label: 'By itself', tip: 'Each slide stays for its seconds.' },
                { value: 'narration', label: 'After the voice', tip: 'When each slide’s narration ends.' },
              ]}
              onChange={(v) => set('Change how slides go on', { advance: v })}
            />
          </Field>
          <Field label="Music" stacked>
            <SoundPick value={seq.music} testId="seq-music" onChange={(v) => set('Change story music', { music: v })} />
          </Field>
          <Field label="One narration for all slides" stacked hint="A single recording that plays from the first slide. Slides can also have their own.">
            <SoundPick value={seq.narration} testId="seq-narration" onChange={(v) => set('Change narration', { narration: v })} />
          </Field>
        </div>
        <div className="story-row">
          <Toggle checked={seq.skippable} testId="seq-skippable" label="Players can skip it" onChange={(v) => set('Change skipping', { skippable: v })} />
          <Toggle
            checked={seq.speak}
            testId="seq-speak"
            label="Read the text aloud with the device voice (where a slide has no recording)"
            onChange={(v) => set('Change read aloud', { speak: v })}
          />
        </div>
        {seq.speak && (
          <div className="story-grid">
            <Field label="Voice" stacked hint="Voices differ from device to device; this one is used where it exists.">
              <select className="select" value={seq.voice} data-testid="seq-voice" onChange={(e) => set('Change voice', { voice: e.target.value })}>
                <option value="">The device's usual voice</option>
                {voices.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Speed" stacked>
              <CommitNumber
                value={seq.rate}
                min={0.5}
                max={2}
                step={0.1}
                suffix="×"
                testId="seq-rate"
                onCommit={(v) => set('Change voice speed', { rate: v })}
              />
            </Field>
            {!canSpeak() && <p className="panel-note warn">This browser cannot read aloud, so you will not hear it here.</p>}
          </div>
        )}
        {slides.map((sl, i) => (
          <div className="story-card" key={sl.id} data-testid={`seq-slide-${i}`}>
            <div className="story-card-head">
              <strong>Slide {i + 1}</strong>
              <ListButtons
                i={i}
                n={slides.length}
                label="slide"
                onMove={(d) => set('Move slide', { slides: move(slides, i, d) })}
                onCopy={() => set('Copy slide', { slides: [...slides.slice(0, i + 1), { ...sl, id: makeId('sld') }, ...slides.slice(i + 1)] })}
                onDelete={() => slides.length > 1 && set('Delete slide', { slides: slides.filter((_, j) => j !== i) })}
              />
            </div>
            <div className="story-grid">
              <Field label="Title" stacked>
                <CommitText value={sl.title} maxLength={120} testId={`slide-title-${i}`} onCommit={(v) => setSlide(i, 'Change slide title', { title: v })} />
              </Field>
              <Field label="Small line above" stacked hint="A place and date, a speaker's name…">
                <CommitText
                  value={sl.subtext}
                  maxLength={120}
                  testId={`slide-subtext-${i}`}
                  onCommit={(v) => setSlide(i, 'Change slide line', { subtext: v })}
                />
              </Field>
            </div>
            <Field label="Text" stacked>
              <CommitText multiline rows={4} value={sl.text} testId={`slide-text-${i}`} onCommit={(v) => setSlide(i, 'Change slide text', { text: v })} />
            </Field>
            <div className="story-grid">
              <Field label="Background picture" stacked>
                <PicturePick value={sl.image} testId={`slide-image-${i}`} onChange={(v) => setSlide(i, 'Change slide picture', { image: v })} />
              </Field>
              <Field label="Portrait (a face beside the text)" stacked>
                <PicturePick value={sl.portrait} testId={`slide-portrait-${i}`} onChange={(v) => setSlide(i, 'Change slide portrait', { portrait: v })} />
              </Field>
              <Field label="Sound when it appears" stacked>
                <SoundPick value={sl.sound} onChange={(v) => setSlide(i, 'Change slide sound', { sound: v })} />
              </Field>
              <Field label="Narration for this slide" stacked>
                <SoundPick value={sl.narration} onChange={(v) => setSlide(i, 'Change slide narration', { narration: v })} />
              </Field>
              <Field label="Seconds on screen" stacked hint="Used when the sequence goes on by itself, or has no voice to wait for.">
                <CommitNumber value={sl.seconds} min={0.5} max={120} step={0.5} suffix="s" onCommit={(v) => setSlide(i, 'Change slide time', { seconds: v })} />
              </Field>
              <Field label="Fade" plain>
                <Toggle checked={sl.fade} label={sl.fade ? 'Fades in' : 'Appears at once'} onChange={(v) => setSlide(i, 'Change slide fade', { fade: v })} />
              </Field>
            </div>
          </div>
        ))}
        <button
          className="btn btn-small"
          data-testid="seq-add-slide"
          disabled={slides.length >= 100}
          onClick={() => set('Add slide', { slides: [...slides, newSlide()] })}
        >
          <Plus size={13} /> Add a slide
        </button>
      </div>
      {preview.el}
    </Modal>
  );
}

// ---------------------------------------------------------------- events

export function useThingName() {
  const level = useEditor((s) => s.project?.levels.find((l) => l.id === s.levelId));
  return (id: string | undefined): string => {
    if (!id) return 'Any';
    for (const f of level?.floors ?? []) {
      const t = f.things.find((x) => x.id === id);
      if (t) return `${thingLabel(thingInfo(t.type).name, t.x, t.y)}${level!.floors.length > 1 ? ` (${f.name})` : ''}`;
    }
    return 'An object that is no longer on this map';
  };
}

function floorName(floorId: string): string {
  const f = store.level?.floors.find((x) => x.id === floorId);
  return f && (store.level?.floors.length ?? 0) > 1 ? ` on ${f.name}` : '';
}

/** A "go to" as a drop-down value: 'episode:<id>', 'map:<id>' or '' (nothing picked). */
export function gotoKey(a: { episode: string | null; level: string | null }): string {
  return a.episode ? `episode:${a.episode}` : a.level ? `map:${a.level}` : '';
}

/** A drop-down value (gotoKey) as where a "go to" leads. */
export function gotoOf(v: string): { episode: string | null; level: string | null } {
  if (v.startsWith('episode:')) return { episode: v.slice(8), level: null };
  if (v.startsWith('map:')) return { episode: null, level: v.slice(4) };
  return { episode: null, level: null };
}

/** The places a "go to" can lead, for a drop-down: "Go to episode…" (its first map) and "Go to map…". */
export function GotoOptions() {
  const episodes = useEditor((s) => s.project?.episodes);
  const maps = useEditor((s) => s.project?.levels);
  return (
    <>
      {!!episodes?.length && (
        <optgroup label="Go to episode…">
          {episodes.map((e) => (
            <option key={e.id} value={`episode:${e.id}`}>
              Go to episode: {e.name}
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label="Go to map…">
        {(maps ?? []).map((l) => (
          <option key={l.id} value={`map:${l.id}`}>
            Go to map: {l.name}
          </option>
        ))}
      </optgroup>
    </>
  );
}

/** The fields of one action (also cutscene steps that are actions). */
export function ActionFields({
  a,
  onChange,
  testPrefix,
}: {
  a: EventAction | CutsceneStep;
  onChange: (next: EventAction | CutsceneStep, label: string) => void;
  testPrefix: string;
}) {
  const thingName = useThingName();
  switch (a.do) {
    case 'message':
      return (
        <CommitText
          value={a.text}
          maxLength={300}
          placeholder="What the player reads at the top of the screen"
          testId={`${testPrefix}-text`}
          onCommit={(v) => onChange({ ...a, text: v }, 'Change message')}
        />
      );
    case 'sequence':
      return <SequenceWords id={a.id} testPrefix={testPrefix} onLink={(id, label) => onChange({ ...a, id }, label)} />;
    case 'document':
      return <DocumentWords id={a.id} testPrefix={testPrefix} onLink={(id, label) => onChange({ ...a, id }, label)} />;
    case 'cutscene':
      return <CutsceneWords id={a.id} testPrefix={testPrefix} onLink={(id, label) => onChange({ ...a, id }, label)} />;
    case 'door':
      return (
        <span className="pick-row">
          <span className="pick-value">{a.floor ? `Door at ${a.x}, ${a.y}${floorName(a.floor)}` : 'No door picked'}</span>
          <PickButton
            kind="cell"
            prompt="Click the door this action opens or closes."
            label="Pick the door"
            testId={`${testPrefix}-door`}
            onPick={(p) => {
              const f = store.level?.floors.find((x) => x.id === p.floorId);
              if (!f?.cells[p.y * f.width + p.x]?.door) store.log('warning', 'There is no door there. Pick a door cell.', true);
              onChange({ ...a, floor: p.floorId, x: p.x, y: p.y }, 'Pick door');
            }}
          />
          <Segmented<string>
            value={a.open ? 'open' : 'close'}
            options={[
              { value: 'open', label: 'Open' },
              { value: 'close', label: 'Close' },
            ]}
            onChange={(v) => onChange({ ...a, open: v === 'open' }, 'Change door action')}
          />
        </span>
      );
    case 'show':
    case 'hide':
      return (
        <span className="pick-row">
          <span className="pick-value">{a.thing ? thingName(a.thing) : 'Nothing picked'}</span>
          <PickButton
            kind="thing"
            prompt={a.do === 'show' ? 'Click the hidden object or enemy to show (tick "Hidden" in its properties).' : 'Click the object to hide.'}
            label="Pick on the map"
            testId={`${testPrefix}-thing`}
            onPick={(p) => p.thing && onChange({ ...a, thing: p.thing.id }, 'Pick object')}
          />
        </span>
      );
    case 'sound':
      return (
        <SoundPick
          value={a.sound}
          game
          none={null}
          testId={`${testPrefix}-sound`}
          onChange={(v) => onChange({ ...a, sound: v ?? 'game:switch' }, 'Choose sound')}
        />
      );
    case 'music':
      return <SoundPick value={a.asset} none="Silence" testId={`${testPrefix}-music`} onChange={(v) => onChange({ ...a, asset: v }, 'Choose music')} />;
    case 'light':
      return (
        <span className="pick-row" title="0% dark: the map's own light. 100% dark: black, but the flashlight, lamps and gunfire still light things.">
          <input
            type="range"
            min={0}
            max={100}
            value={a.level}
            aria-label="How dark"
            data-testid={`${testPrefix}-light`}
            onChange={(e) => onChange({ ...a, level: Number(e.target.value) }, 'Change darkness')}
          />
          <span className="pick-value">{a.level === 0 ? '0% dark (the map as built)' : `${a.level}% dark`}</span>
        </span>
      );
    case 'give':
      return <PlainSelect value={a.item} options={GIVE_ITEMS} testId={`${testPrefix}-give`} onChange={(v) => onChange({ ...a, item: v }, 'Choose item')} />;
    case 'dialogue':
      return <DialogueWords id={a.id} testPrefix={testPrefix} onLink={(id, label) => onChange({ ...a, id }, label)} />;
    case 'flag':
      return (
        <span className="pick-row">
          <Segmented<string>
            value={a.on ? 'on' : 'off'}
            options={[
              { value: 'on', label: 'Turn on' },
              { value: 'off', label: 'Turn off' },
            ]}
            onChange={(v) => onChange({ ...a, on: v === 'on' }, 'Change flag')}
          />
          <CommitText
            value={a.flag}
            maxLength={40}
            placeholder="flag_name"
            testId={`${testPrefix}-flag`}
            onCommit={(v) => onChange({ ...a, flag: flagName(v) }, 'Change flag')}
          />
        </span>
      );
    case 'end':
      return <span className="panel-note">The map ends as if the player reached the exit.</span>;
    case 'goto':
      return (
        <span className="pick-row wrap">
          <select
            className="select"
            value={gotoKey(a)}
            data-testid={`${testPrefix}-goto`}
            onChange={(e) => onChange({ ...a, ...gotoOf(e.target.value) }, 'Choose where to go')}
          >
            <option value="">Choose…</option>
            <GotoOptions />
          </select>
          <span className="field-label">Story in between</span>
          <SequencePick
            value={a.transition}
            none="None"
            testId={`${testPrefix}-transition`}
            onChange={(v) => onChange({ ...a, transition: v }, 'Choose the story in between')}
          />
          <span className="panel-note">
            The map ends as at its exit. In another episode, this episode's ending plays, then the story in between, then the new episode's card and intro.
          </span>
        </span>
      );
    default:
      return null;
  }
}

/** The darkness slider of a new action: added when the slider is let go (not on every step of a drag). */
function DraftDarkness({ onAdd, testId = 'event-draft-light' }: { onAdd: (level: number) => void; testId?: string }) {
  const [level, setLevel] = useState(50);
  const ref = useRef<HTMLInputElement>(null);
  const add = useRef(onAdd);
  add.current = onAdd;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // The browser's own "change" comes once, when the slider is let go or a key moves it.
    const done = () => add.current(Number(el.value));
    el.addEventListener('change', done);
    return () => el.removeEventListener('change', done);
  }, []);
  return (
    <span className="pick-row" title="0% dark: the map's own light. 100% dark: black, but the flashlight, lamps and gunfire still light things.">
      <input
        ref={ref}
        type="range"
        min={0}
        max={100}
        value={level}
        aria-label="How dark"
        data-testid={testId}
        onChange={(e) => setLevel(Number(e.target.value))}
      />
      <span className="pick-value">{level === 0 ? '0% dark (the map as built)' : `${level}% dark`}</span>
    </span>
  );
}

/** What the event does, in words, as saved: "When an enemy is defeated → show "…" (saved)"; amber when it does nothing yet. */
function EventSummary({ ev, project, level }: { ev: GameEvent; project: Project; level?: Level }) {
  const w = eventWords(ev, project, level);
  if (w.empty)
    return (
      <p className="event-summary empty" data-testid="event-summary">
        Does nothing yet: choose what happens below and fill it in.
      </p>
    );
  return (
    <p className="event-summary" data-testid="event-summary">
      {w.text} <span className="event-saved">(saved)</span>
    </p>
  );
}

/** Kinds of action that are complete as they are made (nothing has to be typed or picked): Add is the way to add one. */
const READY_AS_IS: ReadonlySet<StepKind> = new Set<StepKind>(['end', 'give', 'sound', 'music', 'light', 'wait', 'fade']);

/** An action (or a cutscene step) turned into another kind: its words kept when both kinds have words. */
function changeKind(a: CutsceneStep, kind: StepKind, steps?: readonly CutsceneStep[]): CutsceneStep {
  if (a.do === kind) return a;
  const next = steps ? newStep(kind, steps) : blankStep(kind);
  const words = a.do === 'message' || a.do === 'text' ? a.text : null;
  if (words !== null && (next.do === 'message' || next.do === 'text')) return { ...next, text: words };
  return next;
}

/** What an episode's event (on every map of it) can wait for and do: nothing in one map's places or objects. */
const EPISODE_TRIGGER_LIST = TRIGGERS.filter((t) => EPISODE_TRIGGERS.includes(t.id));
const EPISODE_ACTION_LIST = ACTIONS.filter((a) => (EPISODE_ACTIONS as readonly string[]).includes(a.id));

export function EventDialog({ id, episode }: { id: string; episode?: string }) {
  const ev = useEditor((s) =>
    episode
      ? s.project?.episodes.find((e) => e.id === episode)?.story?.events.find((e) => e.id === id)
      : s.project?.levels.find((l) => l.id === s.levelId)?.story.events.find((e) => e.id === id),
  );
  const thingName = useThingName();
  const project = useEditor((s) => s.project);
  const level = useEditor((s) => s.project?.levels.find((l) => l.id === s.levelId));
  const episodeName = useEditor((s) => (episode ? s.project?.episodes.find((e) => e.id === episode)?.name : undefined));
  const [adding, setAdding] = useState<ActionKind>('message');
  // The chosen action's boxes show at once (the owner looked for the message box before pressing Add): filling one in adds the action.
  const [draft, setDraft] = useState(0);
  useCloseWhenGone(!ev);
  if (!ev) return null;
  const edit = (label: string, fn: (e: GameEvent) => GameEvent) =>
    episode
      ? store.editEpisodes(label, (list) =>
          list.map((x) => (x.id === episode && x.story ? { ...x, story: { ...x.story, events: x.story.events.map((e) => (e.id === id ? fn(e) : e)) } } : x)),
        )
      : store.editLevelStory(label, (ls) => ({ ...ls, events: ls.events.map((e) => (e.id === id ? fn(e) : e)) }));
  const t = ev.trigger;
  const need = TRIGGERS.find((x) => x.id === t.kind)?.needs;
  const setTrigger = (label: string, patch: Partial<GameEvent['trigger']>) => edit(label, (e) => ({ ...e, trigger: { ...e.trigger, ...patch } }));
  const pickedArea = (p: PickResult) => setTrigger('Pick area', { area: { floor: p.floorId, x: p.x, y: p.y, w: p.w, h: p.h } });
  return (
    <Modal
      title={`Event: ${ev.name}`}
      wide
      onClose={close}
      testId="story-event-dialog"
      footer={
        <button
          className="btn btn-primary"
          data-testid="story-event-done"
          // Keep the typing box focused while the button is pressed: its blur would add the typed action and grow the window
          // under the pointer, so the click would miss. The click then lets go of the box (which keeps what was typed) and closes.
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            close();
          }}
        >
          Done
        </button>
      }
    >
      <div className="story-form">
        <p className="event-where" data-testid="event-where">
          {episode ? (
            <>
              <MapPin size={13} /> Episode: <b>{episodeName}</b>. It runs on every map of it.
            </>
          ) : (
            <>
              <MapPin size={13} /> On map: <b>{level?.name}</b>. It runs only on this map.
            </>
          )}
        </p>
        <div className="story-grid">
          <Field label="Name (for you)" stacked>
            <CommitText value={ev.name} maxLength={80} testId="event-name" onCommit={(v) => edit('Rename event', (e) => ({ ...e, name: v || 'Event' }))} />
          </Field>
          <Field label="How often" plain>
            <Toggle
              checked={ev.once}
              testId="event-once"
              label={ev.once ? 'Only the first time' : 'Every time it happens'}
              onChange={(v) => edit('Change event', (e) => ({ ...e, once: v }))}
            />
          </Field>
        </div>
        <h3 className="sub-head">When…</h3>
        {episode && (
          <p className="panel-note" data-testid="event-episode-note">
            This event belongs to the episode: it runs on each of its maps. It waits for nothing in one map (a place, a door, an object) and does nothing to one
            map's things (make those events on the map).
          </p>
        )}
        <PlainSelect<TriggerKind>
          value={t.kind}
          options={episode ? EPISODE_TRIGGER_LIST : TRIGGERS}
          testId="event-trigger"
          onChange={(kind) =>
            edit('Change event trigger', (e) => ({ ...e, trigger: { kind, seconds: kind === 'time' ? (e.trigger.seconds ?? 10) : undefined } }))
          }
        />
        {need === 'area' && (
          <div className="pick-row">
            <span className="pick-value" data-testid="event-area">
              {t.area ? `Area ${t.area.w} × ${t.area.h} at ${t.area.x}, ${t.area.y}${floorName(t.area.floor)}` : 'No area yet'}
            </span>
            <PickButton
              kind="area"
              prompt="Drag over the area the player walks into."
              label="Drag an area on the map"
              testId="event-pick-area"
              onPick={pickedArea}
            />
          </div>
        )}
        {need === 'thing' && (
          <div className="pick-row">
            <span className="pick-value" data-testid="event-thing">
              {thingName(t.thing)}
            </span>
            <PickButton
              kind="thing"
              prompt="Click the object or enemy this event watches."
              label="Pick on the map"
              testId="event-pick-thing"
              onPick={(p) => p.thing && setTrigger('Pick object', { thing: p.thing.id })}
            />
            {t.thing && (
              <button className="btn btn-small" onClick={() => setTrigger('Any object', { thing: undefined })}>
                Any one
              </button>
            )}
          </div>
        )}
        {need === 'door' && (
          <div className="pick-row">
            <span className="pick-value" data-testid="event-door">
              {t.door ? `Door at ${t.door.x}, ${t.door.y}${floorName(t.door.floor)}` : 'No door picked'}
            </span>
            <PickButton
              kind="cell"
              prompt="Click the door."
              label="Pick the door"
              testId="event-pick-door"
              onPick={(p) => setTrigger('Pick door', { door: { floor: p.floorId, x: p.x, y: p.y } })}
            />
          </div>
        )}
        {need === 'flag' && (
          <div className="pick-row">
            <CommitText
              value={t.flag ?? ''}
              maxLength={40}
              placeholder="flag_name"
              testId="event-flag"
              onCommit={(v) => setTrigger('Change flag', { flag: flagName(v) })}
            />
            <span className="panel-note tiny">Dialogue lines, choices and other events turn flags on.</span>
          </div>
        )}
        {need === 'seconds' && (
          <div className="pick-row">
            <CommitNumber
              value={t.seconds ?? 10}
              min={0}
              max={3600}
              step={0.5}
              suffix="seconds"
              testId="event-seconds"
              onCommit={(v) => setTrigger('Change time', { seconds: v })}
            />
          </div>
        )}
        <h3 className="sub-head">…do this</h3>
        {ev.actions.map((a, i) => (
          <div className="story-card compact" key={i} data-testid={`event-action-${i}`}>
            <div className="story-card-head">
              <PlainSelect<ActionKind>
                value={a.do}
                options={episode ? EPISODE_ACTION_LIST : ACTIONS}
                testId={`event-action-${i}-kind`}
                onChange={(k) => edit('Change action', (e) => ({ ...e, actions: e.actions.map((x, j) => (j === i ? (changeKind(x, k) as EventAction) : x)) }))}
              />
              <ListButtons
                i={i}
                n={ev.actions.length}
                label="action"
                onMove={(d) => edit('Move action', (e) => ({ ...e, actions: move(e.actions, i, d) }))}
                onDelete={() => edit('Delete action', (e) => ({ ...e, actions: e.actions.filter((_, j) => j !== i) }))}
              />
            </div>
            <ActionFields
              a={a}
              testPrefix={`event-action-${i}`}
              onChange={(next, label) => edit(label, (e) => ({ ...e, actions: e.actions.map((x, j) => (j === i ? (next as EventAction) : x)) }))}
            />
          </div>
        ))}
        {project && <EventSummary ev={ev} project={project} level={episode ? undefined : level} />}
        <div className="pick-row event-add-row">
          <span className="field-label" data-testid="event-add-label">
            {ev.actions.length ? 'Add another:' : 'Add what happens:'}
          </span>
          <PlainSelect<ActionKind>
            value={adding}
            options={episode ? EPISODE_ACTION_LIST : ACTIONS}
            testId="event-add-kind"
            onChange={(k) => {
              setAdding(k);
              setDraft((n) => n + 1);
            }}
          />
          <button
            className={`btn btn-small${READY_AS_IS.has(adding) ? ' btn-primary' : ''}`}
            data-testid="event-add-action"
            onClick={() => {
              edit('Add action', (e) => ({ ...e, actions: [...e.actions, blankStep(adding) as EventAction] }));
              setDraft((n) => n + 1);
            }}
          >
            <Plus size={13} /> Add
          </button>
        </div>
        <div className="event-draft" key={`draft-${adding}-${draft}`} data-testid="event-draft">
          <div className="event-draft-fields">
            {adding === 'end' ? null : adding === 'light' ? (
              <DraftDarkness
                onAdd={(level) => {
                  edit('Add action', (e) => ({ ...e, actions: [...e.actions, { do: 'light', level }] }));
                  setDraft((n) => n + 1);
                }}
              />
            ) : (
              <ActionFields
                a={blankStep(adding)}
                testPrefix="event-draft"
                onChange={(next) => {
                  edit('Add action', (e) => ({ ...e, actions: [...e.actions, next as EventAction] }));
                  setDraft((n) => n + 1);
                }}
              />
            )}
          </div>
          <p className="panel-note tiny" data-testid="event-draft-note">
            {adding === 'end'
              ? `“${ACTIONS.find((x) => x.id === adding)?.name}” needs nothing else: press Add.`
              : READY_AS_IS.has(adding)
                ? 'Change it and it is added to the list above, or press Add to use it as it is.'
                : 'Fill this in and it is added to the list above (or press Add).'}
          </p>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- cutscenes

/** The fields of one cutscene step (in the list, and the new step's draft). */
function StepFields({ s, onChange: change, testPrefix }: { s: CutsceneStep; onChange: (next: CutsceneStep, label: string) => void; testPrefix: string }) {
  const thingName = useThingName();
  const onChange = (label: string, next: CutsceneStep) => change(next, label);
  return (
    <>
    {s.do === 'camera' && (
      <div className="pick-row wrap">
        <span className="pick-value">{s.floor ? `At ${s.x.toFixed(1)}, ${s.y.toFixed(1)}${floorName(s.floor)}` : 'No place picked'}</span>
        <PickButton
          kind="cell"
          prompt="Click where the camera stands."
          label="Pick the place"
          testId={`${testPrefix}-place`}
          onPick={(p) => onChange('Pick camera place', { ...s, floor: p.floorId, x: Math.round(p.fx * 4) / 4, y: Math.round(p.fy * 4) / 4 })}
        />
        <label className="mini-field">
          Looks
          <select
            className="select"
            value={Math.round(s.angle / 45) * 45}
            onChange={(e) => onChange('Turn camera', { ...s, angle: Number(e.target.value) })}
          >
            {[
              [0, 'East'],
              [45, 'South-east'],
              [90, 'South'],
              [135, 'South-west'],
              [180, 'West'],
              [225, 'North-west'],
              [270, 'North'],
              [315, 'North-east'],
            ].map(([a, n]) => (
              <option key={a} value={a}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="mini-field">
          Up/down
          <CommitNumber value={s.pitch} min={-60} max={60} step={5} suffix="°" onCommit={(v) => onChange('Tilt camera', { ...s, pitch: v })} />
        </label>
        <label className="mini-field">
          Over
          <CommitNumber
            value={s.seconds}
            min={0}
            max={60}
            step={0.5}
            suffix="s"
            onCommit={(v) => onChange('Change camera time', { ...s, seconds: v })}
          />
        </label>
      </div>
    )}
    {s.do === 'wait' && (
      <CommitNumber value={s.seconds} min={0} max={60} step={0.5} suffix="seconds" onCommit={(v) => onChange('Change wait', { ...s, seconds: v })} />
    )}
    {s.do === 'fade' && (
      <div className="pick-row">
        <Segmented<string>
          value={s.out ? 'out' : 'in'}
          options={[
            { value: 'out', label: 'To black' },
            { value: 'in', label: 'Back from black' },
          ]}
          onChange={(v) => onChange('Change fade', { ...s, out: v === 'out' })}
        />
        <CommitNumber
          value={s.seconds}
          min={0}
          max={20}
          step={0.25}
          suffix="s"
          onCommit={(v) => onChange('Change fade time', { ...s, seconds: v })}
        />
      </div>
    )}
    {s.do === 'text' && (
      <div className="pick-row wrap">
        <CommitText
          value={s.text}
          maxLength={300}
          placeholder="Caption across the bottom"
          testId={`${testPrefix}-text`}
          onCommit={(v) => onChange('Change caption', { ...s, text: v })}
        />
        <CommitNumber
          value={s.seconds}
          min={0.5}
          max={60}
          step={0.5}
          suffix="s"
          onCommit={(v) => onChange('Change caption time', { ...s, seconds: v })}
        />
      </div>
    )}
    {s.do === 'walk' && (
      <div className="pick-row wrap">
        <span className="pick-value">{s.thing ? thingName(s.thing) : 'No enemy picked'}</span>
        <PickButton
          kind="thing"
          prompt="Click the enemy that walks."
          label="Pick the enemy"
          onPick={(p) => p.thing && onChange('Pick enemy', { ...s, thing: p.thing.id })}
        />
        <span className="pick-value">
          <MapPin size={12} /> to {s.x.toFixed(1)}, {s.y.toFixed(1)}
        </span>
        <PickButton
          kind="cell"
          prompt="Click where the enemy walks to."
          label="Pick where"
          onPick={(p) => onChange('Pick walk target', { ...s, x: p.x + 0.5, y: p.y + 0.5 })}
        />
      </div>
    )}
    {s.do !== 'camera' && s.do !== 'wait' && s.do !== 'fade' && s.do !== 'text' && s.do !== 'walk' && (
      <ActionFields a={s} testPrefix={testPrefix} onChange={(next, label) => onChange(label, next as CutsceneStep)} />
    )}
    </>
  );
}

/** A new cutscene step of a kind: a camera starts where the last one is, else where the player begins, looking their way. */
function newStep(kind: StepKind, steps: readonly CutsceneStep[]): CutsceneStep {
  const step = blankStep(kind);
  if (step.do === 'camera') {
    // The shot shows the map from the first moment (0.5, 0.5 is outside it), ready to adjust.
    const last = steps.filter((x): x is Extract<CutsceneStep, { do: 'camera' }> => x.do === 'camera').at(-1);
    const start = store.level ? findPlayerStart(store.level) : null;
    const floor = store.floor;
    if (last) Object.assign(step, { floor: last.floor, x: last.x, y: last.y, angle: last.angle, pitch: last.pitch });
    else if (start) Object.assign(step, { floor: start.floor.id, x: start.thing.x, y: start.thing.y, angle: start.thing.angle });
    else if (floor) Object.assign(step, { floor: floor.id, x: floor.width / 2, y: floor.height / 2 });
  }
  return step;
}

export function CutsceneDialog({ id, back }: { id: string; back?: DialogState }) {
  const cut = useEditor((s) => s.project?.levels.find((l) => l.id === s.levelId)?.story.cutscenes.find((c) => c.id === id));
  const [adding, setAdding] = useState<StepKind>('camera');
  const [draft, setDraft] = useState(0);
  useCloseWhenGone(!cut);
  if (!cut) return null;
  const edit = (label: string, fn: (c: Cutscene) => Cutscene) =>
    store.editLevelStory(label, (ls) => ({ ...ls, cutscenes: ls.cutscenes.map((c) => (c.id === id ? fn(c) : c)) }));
  const setStep = (i: number, label: string, next: CutsceneStep) => edit(label, (c) => ({ ...c, steps: c.steps.map((s, j) => (j === i ? next : s)) }));
  const tryIt = () => {
    store.closeDialog();
    // Straight into the map (no episode title card or intro first): the cutscene plays at once.
    if (!store.startPlay(undefined, false, false)) return;
    const until = Date.now() + 10_000;
    const wait = () => {
      const g = getActiveGame();
      if (g && g.frames > 0) g.playCutscene(id);
      else if (Date.now() < until) setTimeout(wait, 50);
    };
    wait();
  };
  const name = (s: CutsceneStep) => STEPS.find((x) => x.id === s.do)?.name ?? ACTIONS.find((x) => x.id === s.do)?.name ?? s.do;
  return (
    <Modal
      title={`Cutscene: ${cut.name}`}
      wide
      onClose={() => closeTo(back)}
      testId="story-cutscene-dialog"
      footer={
        <>
          <button className="btn" data-testid="cutscene-try" onClick={tryIt}>
            <Play size={14} /> Try it in the game
          </button>
          <button className="btn btn-primary" data-testid="story-cutscene-done" onClick={() => closeTo(back)}>
            Done
          </button>
        </>
      }
    >
      <div className="story-form">
        <div className="story-grid">
          <Field label="Name (for you)" stacked>
            <CommitText
              value={cut.name}
              maxLength={80}
              testId="cutscene-name"
              onCommit={(v) => edit('Rename cutscene', (c) => ({ ...c, name: v || 'Cutscene' }))}
            />
          </Field>
          <Field label="Skipping" plain>
            <Toggle
              checked={cut.skippable}
              testId="cutscene-skippable"
              label="Players can skip it"
              onChange={(v) => edit('Change skipping', (c) => ({ ...c, skippable: v }))}
            />
          </Field>
        </div>
        <p className="panel-note">
          A cutscene plays inside the map: the player stops, the camera moves, and things happen one after another. Start it from an event (Story tab → Events →
          "Play a cutscene").
        </p>
        {cut.steps.map((s, i) => (
          <div className="story-card compact" key={i} data-testid={`cutscene-step-${i}`}>
            <div className="story-card-head">
              <span className="step-kind">
                <strong>{i + 1}.</strong>
                <PlainSelect<StepKind>
                  value={s.do}
                  options={STEPS.some((x) => x.id === s.do) ? STEPS : [...STEPS, { id: s.do, name: name(s) }]}
                  testId={`cutscene-step-${i}-kind`}
                  onChange={(k) => setStep(i, 'Change step', changeKind(s, k, cut.steps))}
                />
              </span>
              <ListButtons
                i={i}
                n={cut.steps.length}
                label="step"
                onMove={(d) => edit('Move step', (c) => ({ ...c, steps: move(c.steps, i, d) }))}
                onCopy={() => edit('Copy step', (c) => ({ ...c, steps: [...c.steps.slice(0, i + 1), structuredClone(s), ...c.steps.slice(i + 1)] }))}
                onDelete={() => edit('Delete step', (c) => ({ ...c, steps: c.steps.filter((_, j) => j !== i) }))}
              />
            </div>
            <StepFields s={s} testPrefix={`cutscene-step-${i}`} onChange={(next, label) => setStep(i, label, next)} />
          </div>
        ))}
        <div className="pick-row event-add-row">
          <span className="field-label">{cut.steps.length ? 'Add another step:' : 'Add the first step:'}</span>
          <PlainSelect<StepKind>
            value={adding}
            options={STEPS}
            testId="cutscene-add-kind"
            onChange={(k) => {
              setAdding(k);
              setDraft((n) => n + 1);
            }}
          />
          <button
            className={`btn btn-small${READY_AS_IS.has(adding) ? ' btn-primary' : ''}`}
            data-testid="cutscene-add-step"
            onClick={() => {
              edit('Add step', (c) => ({ ...c, steps: [...c.steps, newStep(adding, c.steps)] }));
              setDraft((n) => n + 1);
            }}
          >
            <Plus size={13} /> Add
          </button>
        </div>
        <div className="event-draft" key={`draft-${adding}-${draft}`} data-testid="cutscene-draft">
          <div className="event-draft-fields">
            {adding === 'light' ? (
              <DraftDarkness
                testId="cutscene-draft-light"
                onAdd={(level) => {
                  edit('Add step', (c) => ({ ...c, steps: [...c.steps, { do: 'light', level }] }));
                  setDraft((n) => n + 1);
                }}
              />
            ) : (
              <StepFields
                s={newStep(adding, cut.steps)}
                testPrefix="cutscene-draft"
                onChange={(next) => {
                  edit('Add step', (c) => ({ ...c, steps: [...c.steps, next] }));
                  setDraft((n) => n + 1);
                }}
              />
            )}
          </div>
          <p className="panel-note tiny">
            {READY_AS_IS.has(adding)
              ? 'Change it and it is added to the list above, or press Add to use it as it is.'
              : 'Fill this in and it is added to the list above (or press Add).'}
          </p>
        </div>
      </div>
    </Modal>
  );
}
