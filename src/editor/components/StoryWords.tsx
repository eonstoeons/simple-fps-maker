/**
 * What the player will read, typed right where it is set up: the words of an event's (or a cutscene step's) dialogue,
 * document, story sequence or cutscene, and a document object's text. With nothing chosen yet, typing the words makes a
 * new one, linked at once (one undo step). With one chosen, its words show right there (a document's or a sequence's can
 * be changed there too), and "Edit…" opens it whole; Done there comes back to the window it was opened from.
 */
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { MUSIC_LIBRARY } from '../../music';
import { newDialogue, newLine, newSpeaker } from '../../project/dialogue';
import { newCutscene, newDocument, newSequence, newSlide, type DocKind, type StoryDocument, type StorySequence } from '../../project/story';
import { actionWords } from '../../project/story-words';
import { store, useEditor } from '../store';
import type { DialogState } from '../types';
import { CommitText, DialoguePick, DocumentPick, PlainSelect, SequencePick } from './storyControls';

/** The window open now, to come back to after "Edit…". */
const backHere = (): DialogState | undefined => store.getState().dialog ?? undefined;

/** `base`, or "base 2", "base 3"… when that name is taken. */
function fresh(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base;
  let i = 2;
  while (taken.includes(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

type Link = (id: string, label: string) => void;

/** "Start a dialogue": who speaks and what they say (a new dialogue), or the chosen one's first lines. */
export function DialogueWords({ id, onLink, testPrefix }: { id: string; onLink: Link; testPrefix: string }) {
  const story = useEditor((s) => s.project?.story);
  const [speaker, setSpeaker] = useState('');
  const d = story?.dialogues.find((x) => x.id === id);
  if (d && story) {
    const said = d.lines.slice(0, 3);
    return (
      <div className="inline-words" data-testid={`${testPrefix}-lines`}>
        {said.map((l) => {
          const who = story.speakers.find((s) => s.id === l.speaker)?.name;
          return (
            <p key={l.id} className="inline-line">
              {who && <b>{who}: </b>}
              {l.text.trim() ? clip(l.text, 160) : <i>(no words yet)</i>}
            </p>
          );
        })}
        {d.lines.length > said.length && <p className="panel-note tiny">…and {d.lines.length - said.length} more</p>}
        {!d.lines.length && <p className="panel-note warn">It has no lines yet: the player sees nothing.</p>}
        <div className="pick-row wrap">
          <button
            className="btn btn-small"
            data-testid={`${testPrefix}-edit`}
            onClick={() => store.openDialog({ kind: 'story-dialogue', id: d.id, back: backHere() })}
          >
            <Pencil size={13} /> Edit lines
          </button>
          <DialoguePick value={d.id} testId={`${testPrefix}-dialogue`} none="Choose…" onChange={(v) => onLink(v ?? '', 'Choose dialogue')} />
        </div>
      </div>
    );
  }
  const make = (text: string) => {
    const rows = text
      .split('\n')
      .map((r) => r.trim())
      .filter(Boolean);
    const now = store.getState().project?.story;
    if (!rows.length || !now) return;
    const who = speaker.trim().slice(0, 40);
    const known = who ? now.speakers.find((s) => s.name === who) : undefined;
    const spk = who && !known ? newSpeaker(who) : null;
    const speakerId = known?.id ?? spk?.id ?? null;
    const dlg = newDialogue(
      fresh(
        who || 'Dialogue',
        now.dialogues.map((x) => x.name),
      ),
      { lines: rows.map((t) => newLine({ text: t.slice(0, 2000), speaker: speakerId })) },
    );
    store.runApart('New dialogue', () => {
      store.editStory('New dialogue', (s) => ({ ...s, speakers: spk ? [...s.speakers, spk] : s.speakers, dialogues: [...s.dialogues, dlg] }));
      onLink(dlg.id, 'New dialogue');
    });
  };
  return (
    <div className="inline-words">
      <label className="mini-field wide">
        Who speaks
        <input
          className="text-input"
          value={speaker}
          maxLength={40}
          placeholder="Leave empty for a narrator"
          data-testid={`${testPrefix}-speaker`}
          onChange={(e) => setSpeaker(e.target.value)}
        />
      </label>
      <CommitText
        multiline
        rows={3}
        value=""
        maxLength={4000}
        placeholder="What they say. Each row is a line, shown one after another."
        testId={`${testPrefix}-say`}
        onCommit={make}
      />
      {!!story?.dialogues.length && (
        <span className="pick-row">
          <span className="field-label">or use one you made</span>
          <DialoguePick value={null} testId={`${testPrefix}-dialogue`} none="Choose…" onChange={(v) => v && onLink(v, 'Choose dialogue')} />
        </span>
      )}
    </div>
  );
}

/**
 * "Show a document" (and a document object, a wall computer): its title and the text of its first page, typed right
 * here. `pick`: also the drop-down of the project's documents and "Edit the document".
 */
export function DocumentWords({
  id,
  onLink,
  testPrefix,
  kind = 'note',
  pick = true,
}: {
  id: string;
  onLink: Link;
  testPrefix: string;
  kind?: DocKind;
  pick?: boolean;
}) {
  const docs = useEditor((s) => s.project?.story.documents ?? []);
  const [title, setTitle] = useState('');
  const doc = docs.find((d) => d.id === id);
  const picker = pick && !!(doc || docs.length) && (
    <span className="pick-row wrap">
      {doc && (
        <button
          className="btn btn-small"
          data-testid={`${testPrefix}-edit`}
          onClick={() => store.openDialog({ kind: 'story-doc', id: doc.id, back: backHere() })}
        >
          <Pencil size={13} /> Edit the document
        </button>
      )}
      {!doc && <span className="field-label">or use one you made</span>}
      <DocumentPick value={doc?.id ?? null} testId={`${testPrefix}-doc`} none="Choose…" onChange={(v) => (v || doc) && onLink(v ?? '', 'Choose document')} />
    </span>
  );
  if (doc) {
    const edit = (label: string, fn: (d: StoryDocument) => StoryDocument) =>
      store.editStory(label, (s) => ({ ...s, documents: s.documents.map((d) => (d.id === doc.id ? fn(d) : d)) }));
    return (
      <div className="inline-words">
        <label className="mini-field wide">
          Title
          <CommitText
            value={doc.title}
            maxLength={120}
            testId={`${testPrefix}-title`}
            onCommit={(v) => edit('Change document title', (d) => ({ ...d, title: v }))}
          />
        </label>
        <CommitText
          multiline
          rows={4}
          value={doc.pages[0]?.text ?? ''}
          placeholder="What the player reads"
          testId={`${testPrefix}-words`}
          onCommit={(v) =>
            edit('Change document text', (d) => ({
              ...d,
              pages: d.pages.length ? [{ ...d.pages[0], text: v }, ...d.pages.slice(1)] : [{ text: v, image: null }],
            }))
          }
        />
        {doc.pages.length > 1 && (
          <p className="panel-note tiny">
            This is page 1 of {doc.pages.length}: {pick ? '"Edit the document"' : '"Edit the text"'} for the others.
          </p>
        )}
        {picker}
      </div>
    );
  }
  const make = (text: string) => {
    const now = store.getState().project?.story;
    if (!text.trim() || !now) return;
    const t = title.trim().slice(0, 120);
    const d = {
      ...newDocument(
        fresh(
          t || (kind === 'computer' ? 'Computer message' : 'Note'),
          now.documents.map((x) => x.name),
        ),
        kind,
        text,
      ),
      title: t,
    };
    store.runApart('New document', () => {
      store.editStory('New document', (s) => ({ ...s, documents: [...s.documents, d] }));
      onLink(d.id, 'New document');
    });
  };
  return (
    <div className="inline-words">
      <label className="mini-field wide">
        Title
        <input
          className="text-input"
          value={title}
          maxLength={120}
          placeholder="(optional)"
          data-testid={`${testPrefix}-title`}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <CommitText multiline rows={4} value="" placeholder="What the player reads" testId={`${testPrefix}-words`} onCommit={make} />
      {picker}
    </div>
  );
}

/**
 * "Play a story sequence": its first card's title and text typed right here, or the chosen one's. `pickTestId` and
 * `none`: the drop-down's test id and empty choice (a "go to"'s optional story in between: "None").
 */
export function SequenceWords({
  id,
  onLink,
  testPrefix,
  pickTestId,
  none = 'Choose…',
}: {
  id: string;
  onLink: Link;
  testPrefix: string;
  pickTestId?: string;
  none?: string;
}) {
  const seqs = useEditor((s) => s.project?.story.sequences ?? []);
  const [title, setTitle] = useState('');
  const q = seqs.find((x) => x.id === id);
  const picker = !!(q || seqs.length) && (
    <span className="pick-row wrap">
      {q && (
        <button
          className="btn btn-small"
          data-testid={`${testPrefix}-edit`}
          onClick={() => store.openDialog({ kind: 'story-seq', id: q.id, back: backHere() })}
        >
          <Pencil size={13} /> Edit the cards
        </button>
      )}
      {!q && <span className="field-label">or use one you made</span>}
      <SequencePick
        value={q?.id ?? null}
        testId={pickTestId ?? `${testPrefix}-seq`}
        none={none}
        onChange={(v) => (v || q) && onLink(v ?? '', 'Choose story sequence')}
      />
    </span>
  );
  if (q) {
    const edit = (label: string, fn: (x: StorySequence) => StorySequence) =>
      store.editStory(label, (s) => ({ ...s, sequences: s.sequences.map((x) => (x.id === q.id ? fn(x) : x)) }));
    const first = q.slides[0];
    const setFirst = (label: string, patch: { title?: string; text?: string }) =>
      edit(label, (x) => ({ ...x, slides: x.slides.length ? [{ ...x.slides[0], ...patch }, ...x.slides.slice(1)] : [newSlide(patch)] }));
    return (
      <div className="inline-words">
        <label className="mini-field wide">
          Title
          <CommitText value={first?.title ?? ''} maxLength={120} testId={`${testPrefix}-title`} onCommit={(v) => setFirst('Change card title', { title: v })} />
        </label>
        <CommitText
          multiline
          rows={3}
          value={first?.text ?? ''}
          placeholder="What the card says"
          testId={`${testPrefix}-words`}
          onCommit={(v) => setFirst('Change card text', { text: v })}
        />
        {q.slides.length > 1 && <p className="panel-note tiny">This is card 1 of {q.slides.length}: "Edit the cards" for the others.</p>}
        {picker}
      </div>
    );
  }
  const make = (text: string) => {
    const now = store.getState().project?.story;
    if (!text.trim() || !now) return;
    const t = title.trim().slice(0, 120);
    const base = newSequence(
      fresh(
        t || 'Story',
        now.sequences.map((x) => x.name),
      ),
    );
    const seq = { ...base, slides: [newSlide({ title: t, text })] };
    store.runApart('New story sequence', () => {
      store.editStory('New story sequence', (s) => ({ ...s, sequences: [...s.sequences, seq] }));
      onLink(seq.id, 'New story sequence');
    });
  };
  return (
    <div className="inline-words">
      <label className="mini-field wide">
        Title
        <input
          className="text-input"
          value={title}
          maxLength={120}
          placeholder="(optional)"
          data-testid={`${testPrefix}-title`}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <CommitText multiline rows={3} value="" placeholder="What the card says" testId={`${testPrefix}-words`} onCommit={make} />
      {picker}
    </div>
  );
}

/** "Play a cutscene": a caption typed here makes one (over the player's view), or the chosen one's steps in words. */
export function CutsceneWords({ id, onLink, testPrefix }: { id: string; onLink: Link; testPrefix: string }) {
  const level = useEditor((s) => s.project?.levels.find((l) => l.id === s.levelId));
  const project = useEditor((s) => s.project);
  const cuts = level?.story.cutscenes ?? [];
  const c = cuts.find((x) => x.id === id);
  const picker = !!(c || cuts.length) && (
    <span className="pick-row wrap">
      {c && (
        <button
          className="btn btn-small"
          data-testid={`${testPrefix}-edit`}
          onClick={() => store.openDialog({ kind: 'story-cutscene', id: c.id, back: backHere() })}
        >
          <Pencil size={13} /> Edit the steps
        </button>
      )}
      {!c && <span className="field-label">or use one you made</span>}
      <PlainSelect
        value={c?.id ?? ''}
        testId={`${testPrefix}-cut`}
        options={[{ id: '', name: 'Choose…' }, ...cuts.map((x) => ({ id: x.id, name: x.name }))]}
        onChange={(v) => (v || c) && onLink(v, 'Choose cutscene')}
      />
    </span>
  );
  if (c && project) {
    return (
      <div className="inline-words" data-testid={`${testPrefix}-steps`}>
        {c.steps.slice(0, 4).map((s, i) => (
          <p key={i} className="inline-line">
            {i + 1}. {actionWords(s, project, level)}
          </p>
        ))}
        {c.steps.length > 4 && <p className="panel-note tiny">…and {c.steps.length - 4} more steps</p>}
        {!c.steps.length && <p className="panel-note warn">It has no steps yet: it ends at once.</p>}
        {picker}
      </div>
    );
  }
  const make = (text: string) => {
    if (!text.trim() || !level) return;
    const cut = {
      ...newCutscene(
        fresh(
          'Cutscene',
          cuts.map((x) => x.name),
        ),
      ),
      steps: [{ do: 'text' as const, text: text.trim().slice(0, 300), seconds: 4 }],
    };
    store.runApart('New cutscene', () => {
      store.editLevelStory('New cutscene', (ls) => ({ ...ls, cutscenes: [...ls.cutscenes, cut] }));
      onLink(cut.id, 'New cutscene');
    });
  };
  return (
    <div className="inline-words">
      <CommitText
        value=""
        maxLength={300}
        placeholder="A caption across the screen (makes a new cutscene; add camera moves in it later)"
        testId={`${testPrefix}-caption`}
        onCommit={make}
      />
      {picker}
    </div>
  );
}

/**
 * "Play music": the project's own sounds and tunes, and the built-in tunes as well (a new project has none of its own,
 * which left only "Silence"). A built-in tune picked here joins the project (Files / Creation Studio) and is used, as one undo step.
 */
export function MusicPick({ value, onPick, testId }: { value: string | null; onPick: (id: string | null, label: string) => void; testId: string }) {
  const assets = useEditor((s) => s.project?.assets ?? []);
  const own = assets.filter((a) => a.kind === 'sound' || a.kind === 'music');
  const pick = (v: string) => {
    if (!v) return onPick(null, 'Stop the music');
    if (!v.startsWith('tune:')) return onPick(v, 'Choose music');
    const track = MUSIC_LIBRARY.find((t) => `tune:${t.id}` === v);
    if (!track) return;
    store.runApart(`Music: ${track.name}`, () => {
      const id = store.addMadeMusic(track.recipe, track.name);
      if (id) onPick(id, `Music: ${track.name}`);
    });
  };
  return (
    <select className="select" value={value ?? ''} data-testid={testId} onChange={(e) => pick(e.target.value)}>
      <option value="">Silence</option>
      {own.length > 0 && (
        <optgroup label="Yours">
          {own.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label="Built-in tunes">
        {MUSIC_LIBRARY.map((t) => (
          <option key={t.id} value={`tune:${t.id}`}>
            {t.name}
          </option>
        ))}
      </optgroup>
      {value && !own.some((a) => a.id === value) && <option value={value}>(missing)</option>}
    </select>
  );
}
