/**
 * Properties of story objects: wall signs and signs on posts, documents,
 * wall computers and consoles, artifacts, and people to talk to.
 */
import { FilePlus2, MessageSquarePlus, Pencil } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { newDialogue, newLine } from '../../project/dialogue';
import { PLAYER_COLORS, PLAYER_COLOR_NAMES } from '../../project/multiplayer';
import {
  ARTIFACT_ARTS,
  SIGN_FONTS,
  SIGN_ICONS,
  SIGN_TEMPLATES,
  artifactInfo,
  docKindInfo,
  newDocument,
  signStyle,
  signTemplateOf,
  type SignSize,
} from '../../project/story';
import { thingInfo } from '../../project/things';
import type { Thing } from '../../project/types';
import { commands } from '../commands';
import { store, useEditor } from '../store';
import { Field, Segmented, Toggle } from './controls';
import { SpriteThumb } from './SpriteThumb';
import { CommitText, DialoguePick, DocumentPick, PicturePick, SequencePick, SignPreview, SoundPick } from './storyControls';
import { AppearsOn, AppearsInModes, Compass, DeleteButton, HiddenToggle, Position } from './ThingProps';

type Patch = Record<string, string | number | boolean | undefined>;
const set = (thing: Thing, patch: Patch, label: string) => commands.setThingProps(thing.id, patch, label);

export function StoryThingProps({ thing }: { thing: Thing }) {
  const info = thingInfo(thing.type);
  return (
    <div className="prop-sections">
      <section className="prop-section">
        <p className="prop-summary">{info.hint}</p>
        <Position thing={thing} />
        {info.wall && <Compass thing={thing} hint="Which wall it hangs on (only walls beside it can be picked)." />}
        {thing.type === 'npc' && <Compass thing={thing} hint="Which way they face until the player talks to them." />}
      </section>
      {(thing.type === 'sign' || thing.type === 'sign_post') && <SignProps thing={thing} />}
      {(thing.type === 'document' || thing.type === 'terminal' || thing.type === 'computer') && <DocProps thing={thing} />}
      {thing.type === 'artifact' && <ArtifactProps thing={thing} />}
      {thing.type === 'npc' && <NpcProps thing={thing} />}
      <section className="prop-section">
        <AppearsOn thing={thing} />
        <AppearsInModes thing={thing} />
        <HiddenToggle thing={thing} />
      </section>
      <DeleteButton thing={thing} />
    </div>
  );
}

function SignProps({ thing }: { thing: Thing }) {
  const st = signStyle(thing.props);
  const post = thing.type === 'sign_post';
  // With no kind picked, the one its words give it (EXIT, or a plain board once they say something else).
  const template = signTemplateOf(thing.props).id;
  const placed = useEditor((s) => s.justPlaced === thing.id);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!placed) return;
    // A sign just placed with the mouse: the cursor goes in its words, ready to type over them.
    // Wait for the click to finish first, or it puts the focus back on the map.
    const t = setTimeout(() => {
      store.notePlaced(null);
      const box = ref.current?.querySelector<HTMLTextAreaElement>('[data-testid="prop-sign-text"]');
      box?.focus();
      box?.select();
    }, 0);
    return () => clearTimeout(t);
  }, [placed]);
  return (
    <section className="prop-section" ref={ref}>
      <div className="sign-preview-wrap">
        <SignPreview style={st} post={post} image={st.image} />
      </div>
      <Field label="Kind" stacked hint="A ready-made sign. You can still change its words and colours below.">
        <select
          className="select"
          value={template}
          data-testid="prop-sign-template"
          onChange={(e) => {
            const t = SIGN_TEMPLATES.find((x) => x.id === e.target.value)!;
            set(
              thing,
              { template: t.id, text: t.style.text, fg: t.style.fg, bg: t.style.bg, border: t.style.border, font: t.style.font, icon: t.style.icon },
              'Change sign kind',
            );
          }}
        >
          {SIGN_TEMPLATES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Words" stacked hint="Up to 80 letters. Press Enter for a second line.">
        <CommitText multiline rows={2} maxLength={80} value={st.text} testId="prop-sign-text" onCommit={(v) => set(thing, { text: v }, 'Change sign words')} />
      </Field>
      <div className="color-row">
        <label className="color-field">
          <input type="color" value={st.fg} data-testid="prop-sign-fg" onChange={(e) => set(thing, { fg: e.target.value }, 'Change sign letters colour')} />
          Letters
        </label>
        <label className="color-field">
          <input type="color" value={st.bg} data-testid="prop-sign-bg" onChange={(e) => set(thing, { bg: e.target.value }, 'Change sign colour')} />
          Board
        </label>
      </div>
      <Field label="Letters" stacked>
        <select className="select" value={st.font} data-testid="prop-sign-font" onChange={(e) => set(thing, { font: e.target.value }, 'Change sign letters')}>
          {SIGN_FONTS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Symbol" stacked>
        <select className="select" value={st.icon} data-testid="prop-sign-icon" onChange={(e) => set(thing, { icon: e.target.value }, 'Change sign symbol')}>
          {SIGN_ICONS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Size" plain>
        <Segmented<SignSize>
          value={st.size}
          testId="prop-sign-size"
          options={[
            { value: 'small', label: 'Small' },
            { value: 'medium', label: 'Medium' },
            { value: 'large', label: 'Large' },
          ]}
          onChange={(v) => set(thing, { size: v }, 'Change sign size')}
        />
      </Field>
      <Field label="Border" plain>
        <Toggle
          checked={st.border}
          label={st.border ? 'A line round the edge' : 'No border'}
          testId="prop-sign-border"
          onChange={(v) => set(thing, { border: v }, 'Change sign border')}
        />
      </Field>
      <Field label="Your own picture" stacked hint="Use one of your pictures as the whole sign instead (twice as wide as tall works best).">
        <PicturePick
          value={st.image}
          testId="prop-sign-image"
          none="No (draw the sign)"
          onChange={(v) => set(thing, { image: v ?? undefined }, 'Change sign picture')}
        />
      </Field>
    </section>
  );
}

function DocProps({ thing }: { thing: Thing }) {
  const docs = useEditor((s) => s.project?.story.documents ?? []);
  const id = typeof thing.props.doc === 'string' ? thing.props.doc : null;
  const doc = docs.find((d) => d.id === id) ?? null;
  const computer = thing.type !== 'document';
  const create = () => {
    const d = newDocument(computer ? 'Computer message' : 'New note', computer ? 'computer' : 'note', '');
    store.editStory('New document', (s) => ({ ...s, documents: [...s.documents, d] }));
    set(thing, { doc: d.id }, 'Choose document');
    store.openDialog({ kind: 'story-doc', id: d.id });
  };
  return (
    <section className="prop-section">
      {thing.type === 'document' && doc && (
        <div className="pickup-head">
          <span className="thing-card-pic">
            <SpriteThumb id={docKindInfo(doc.kind).art} size={64} />
          </span>
          <p className="prop-summary">Its picture follows the kind of document: {docKindInfo(doc.kind).name.toLowerCase()}.</p>
        </div>
      )}
      <Field
        label={computer ? 'Shows' : 'Document'}
        stacked
        hint={computer ? 'What the screen shows when the player uses it.' : 'What the player reads when they press E (or tap Use) next to it.'}
      >
        <DocumentPick value={id} testId="prop-doc" none="Nothing yet" onChange={(v) => set(thing, { doc: v ?? undefined }, 'Choose document')} />
      </Field>
      <div className="btn-row">
        {doc && (
          <button className="btn btn-small" data-testid="prop-doc-edit" onClick={() => store.openDialog({ kind: 'story-doc', id: doc.id })}>
            <Pencil size={13} /> Edit the text
          </button>
        )}
        <button className="btn btn-small" data-testid="prop-doc-new" onClick={create}>
          <FilePlus2 size={13} /> Write a new one
        </button>
      </div>
      {!doc && <p className="panel-note warn">Choose a document or write a new one, or the player finds it empty.</p>}
    </section>
  );
}

function NpcProps({ thing }: { thing: Thing }) {
  const dialogues = useEditor((s) => s.project?.story.dialogues ?? []);
  const assets = useEditor((s) => s.project?.assets ?? []);
  const ownSprites = assets.filter((x) => x.kind === 'sprite');
  const id = typeof thing.props.dialogue === 'string' ? thing.props.dialogue : null;
  const dlg = dialogues.find((d) => d.id === id) ?? null;
  const name = typeof thing.props.name === 'string' ? thing.props.name : '';
  const art = typeof thing.props.art === 'string' ? thing.props.art : '';
  const color = typeof thing.props.color === 'number' ? thing.props.color : 7;
  const create = () => {
    const d = newDialogue(`${name || 'Someone'} talks`, { lines: [newLine({ text: 'Hello there.' })] });
    store.editStory('New dialogue', (s) => ({ ...s, dialogues: [...s.dialogues, d] }));
    set(thing, { dialogue: d.id }, 'Choose dialogue');
    store.openDialog({ kind: 'story-dialogue', id: d.id });
  };
  return (
    <section className="prop-section">
      <Field label="Name" stacked hint="Shown as “Talk to …” when the player is close.">
        <CommitText
          value={name}
          maxLength={40}
          placeholder="Someone"
          testId="prop-npc-name"
          onCommit={(v) => set(thing, { name: v.trim() || undefined }, 'Rename person')}
        />
      </Field>
      <Field label="Says" stacked hint="The dialogue that plays when the player presses E (or taps Use) next to them.">
        <DialoguePick value={id} testId="prop-npc-dialogue" none="Nothing yet" onChange={(v) => set(thing, { dialogue: v ?? undefined }, 'Choose dialogue')} />
      </Field>
      <div className="btn-row">
        {dlg && (
          <button className="btn btn-small" data-testid="prop-npc-edit" onClick={() => store.openDialog({ kind: 'story-dialogue', id: dlg.id })}>
            <Pencil size={13} /> Edit what they say
          </button>
        )}
        <button className="btn btn-small" data-testid="prop-npc-new" onClick={create}>
          <MessageSquarePlus size={13} /> Write a new dialogue
        </button>
      </div>
      <Field label="Looks" stacked>
        <select
          className="select"
          value={art}
          data-testid="prop-npc-art"
          onChange={(e) => set(thing, { art: e.target.value || undefined }, 'Change how they look')}
        >
          <option value="">The built-in person</option>
          {ownSprites.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} (yours)
            </option>
          ))}
        </select>
      </Field>
      {!art && (
        <Field label="Clothes" stacked>
          <span className="swatch-row" data-testid="prop-npc-color">
            {PLAYER_COLORS.map((c, i) => (
              <button
                key={c}
                className={`swatch${color === i ? ' on' : ''}`}
                style={{ background: c }}
                aria-label={PLAYER_COLOR_NAMES[i]}
                aria-pressed={color === i}
                onClick={() => set(thing, { color: i }, 'Change clothes')}
              />
            ))}
          </span>
        </Field>
      )}
    </section>
  );
}

function ArtifactProps({ thing }: { thing: Thing }) {
  const a = artifactInfo(thing.props);
  const assets = useEditor((s) => s.project?.assets ?? []);
  const ownSprites = assets.filter((x) => x.kind === 'sprite');
  const builtin = ARTIFACT_ARTS.some((x) => x.id === a.art);
  return (
    <section className="prop-section">
      <div className="pickup-head">
        <span className="thing-card-pic">
          <SpriteThumb id={builtin ? a.art : 'artifact_idol'} size={64} />
        </span>
        <p className="prop-summary">The player looks at it up close, reads about it and can take it.</p>
      </div>
      <Field label="Name" stacked>
        <CommitText value={a.name} maxLength={60} testId="prop-artifact-name" onCommit={(v) => set(thing, { name: v }, 'Rename artifact')} />
      </Field>
      <Field label="Short text" stacked hint="One or two lines under its name.">
        <CommitText
          multiline
          rows={2}
          maxLength={400}
          value={a.text}
          testId="prop-artifact-text"
          onCommit={(v) => set(thing, { text: v }, 'Change artifact text')}
        />
      </Field>
      <Field label="More about it" stacked hint="Longer text. # starts a heading, **bold**, *italic*.">
        <CommitText multiline rows={4} value={a.detail} testId="prop-artifact-detail" onCommit={(v) => set(thing, { detail: v }, 'Change artifact text')} />
      </Field>
      <Field label="Looks like" stacked>
        <select
          className="select"
          value={a.art}
          data-testid="prop-artifact-art"
          onChange={(e) => set(thing, { art: e.target.value }, 'Change artifact picture')}
        >
          <optgroup label="Built in">
            {ARTIFACT_ARTS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </optgroup>
          {ownSprites.length > 0 && (
            <optgroup label="Your sprites">
              {ownSprites.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </Field>
      <Field label="Close-up picture" stacked hint="A bigger picture of yours for the close-up (optional).">
        <PicturePick
          value={a.image}
          testId="prop-artifact-image"
          none="Use its sprite"
          onChange={(v) => set(thing, { image: v ?? undefined }, 'Change artifact picture')}
        />
      </Field>
      <Field label="Can be taken" plain>
        <Toggle
          checked={a.collect}
          label={a.collect ? 'The player can take it' : 'Only to look at'}
          testId="prop-artifact-collect"
          onChange={(v) => set(thing, { collect: v ? undefined : false }, 'Change artifact')}
        />
      </Field>
      {a.collect && (
        <>
          <Field label="Opens doors" plain hint="Taking it works like a key for doors locked with that colour.">
            <Segmented<string>
              value={a.key ?? ''}
              testId="prop-artifact-key"
              options={[
                { value: '', label: 'No' },
                { value: 'red', label: 'Red' },
                { value: 'blue', label: 'Blue' },
                { value: 'yellow', label: 'Yellow' },
              ]}
              onChange={(v) => set(thing, { key: v || undefined }, 'Change artifact key')}
            />
          </Field>
          <Field label="Story when taken" stacked>
            <SequencePick
              value={a.sequence}
              testId="prop-artifact-sequence"
              onChange={(v) => set(thing, { sequence: v ?? undefined }, 'Change artifact story')}
            />
          </Field>
          <Field label="Sound when taken" stacked>
            <SoundPick
              value={a.sound}
              testId="prop-artifact-sound"
              none="The key sound"
              onChange={(v) => set(thing, { sound: v ?? undefined }, 'Change artifact sound')}
            />
          </Field>
        </>
      )}
    </section>
  );
}
