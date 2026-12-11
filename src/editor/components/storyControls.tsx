/** Small controls shared by the story, episode and export editors. */
import { MousePointerClick } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { StoryScope } from '../../project/dialogue';
import type { SignStyle } from '../../project/story';
import { GAME_SOUNDS } from '../../project/media';
import { drawSign } from '../../runtime/signs';
import { store, useEditor, type PickKind, type PickResult } from '../store';
import { Field, escPutsBack, useBoxText } from './controls';

/** `item` playing in every episode (no scope), or in one only. */
export function withScope<T extends { scope?: StoryScope }>(item: T, scope: StoryScope | undefined): T {
  const out = { ...item };
  if (scope) out.scope = scope;
  else delete out.scope;
  return out;
}

/**
 * "Plays in": a dialogue, document or story sequence in every episode (shared by all), or in one episode only (in the
 * others it does not start). Shown once the project has episodes.
 */
export function ScopeField({ scope, onChange, testId }: { scope: StoryScope | undefined; onChange: (scope: StoryScope | undefined) => void; testId: string }) {
  const episodes = useEditor((s) => s.project?.episodes);
  if (!episodes?.length && !scope) return null;
  return (
    <Field label="Plays in" stacked hint="One episode only: in the other episodes it does not start (the map check says where it is still used).">
      <select
        className="select"
        value={scope?.episode ?? ''}
        data-testid={testId}
        onChange={(e) => onChange(e.target.value ? { episode: e.target.value } : undefined)}
      >
        <option value="">Every episode (shared)</option>
        {(episodes ?? []).map((e) => (
          <option key={e.id} value={e.id}>
            Only in {e.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** Text that is saved when you leave the box (or press Enter in a one-line box), so typing is one undo step. */
export function CommitText({
  value,
  onCommit,
  multiline,
  rows = 4,
  placeholder,
  testId,
  maxLength = 4000,
  className,
}: {
  value: string;
  onCommit: (v: string) => void;
  multiline?: boolean;
  rows?: number;
  placeholder?: string;
  testId?: string;
  maxLength?: number;
  className?: string;
}) {
  const [text, setText, ref] = useBoxText(value);
  const commit = () => {
    if (text !== value) onCommit(text);
  };
  if (multiline)
    return (
      <textarea
        ref={ref as RefObject<HTMLTextAreaElement>}
        className={`text-input${className ? ` ${className}` : ''}`}
        rows={rows}
        value={text}
        maxLength={maxLength}
        placeholder={placeholder}
        data-testid={testId}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => escPutsBack(e, () => setText(value))}
      />
    );
  return (
    <input
      ref={ref as RefObject<HTMLInputElement>}
      className={`text-input${className ? ` ${className}` : ''}`}
      value={text}
      maxLength={maxLength}
      placeholder={placeholder}
      data-testid={testId}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        escPutsBack(e, () => setText(value));
      }}
    />
  );
}

/** A number box saved on leaving it or Enter. */
export function CommitNumber({
  value,
  min,
  max,
  step = 1,
  onCommit,
  testId,
  suffix,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onCommit: (v: number) => void;
  testId?: string;
  suffix?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const v = Number(text);
    if (!Number.isFinite(v)) return setText(String(value));
    const c = Math.max(min, Math.min(max, Math.round(v / step) * step));
    setText(String(c));
    if (c !== value) onCommit(c);
  };
  return (
    <span className="num-commit">
      <input
        className="text-input num"
        type="number"
        min={min}
        max={max}
        step={step}
        value={text}
        data-testid={testId}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          escPutsBack(e, () => setText(String(value)));
        }}
      />
      {suffix && <span className="num-suffix">{suffix}</span>}
    </span>
  );
}

function Select({
  value,
  options,
  onChange,
  testId,
  none = 'None',
}: {
  value: string | null;
  options: { id: string; name: string }[];
  onChange: (v: string | null) => void;
  testId?: string;
  none?: string | null;
}) {
  return (
    <select className="select" value={value ?? ''} data-testid={testId} onChange={(e) => onChange(e.target.value || null)}>
      {none !== null && <option value="">{none}</option>}
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
      {value && !options.some((o) => o.id === value) && <option value={value}>(missing)</option>}
    </select>
  );
}

/** One of the project's own pictures (textures and sprites). */
export function PicturePick({
  value,
  onChange,
  testId,
  none = 'None',
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  testId?: string;
  none?: string;
}) {
  const assets = useEditor((s) => s.project?.assets ?? []);
  const options = assets.filter((a) => a.kind === 'texture' || a.kind === 'sprite').map((a) => ({ id: a.id, name: a.name }));
  return (
    <span className="pick-row">
      <Select value={value} options={options} onChange={onChange} testId={testId} none={none} />
      {!options.length && <span className="panel-note tiny">Import pictures in Files / Creation Studio first.</span>}
    </span>
  );
}

/** One of the project's own sounds; with `game`, the game's built-in sounds too ("game:<id>"). */
export function SoundPick({
  value,
  onChange,
  testId,
  game,
  none = 'None',
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  testId?: string;
  game?: boolean;
  none?: string | null;
}) {
  const assets = useEditor((s) => s.project?.assets ?? []);
  const own = assets.filter((a) => a.kind === 'sound' || a.kind === 'music').map((a) => ({ id: a.id, name: `${a.name} (yours)` }));
  const builtin = game ? GAME_SOUNDS.map((g) => ({ id: `game:${g.id}`, name: `${g.name} (game sound)` })) : [];
  return <Select value={value} options={[...own, ...builtin]} onChange={onChange} testId={testId} none={none} />;
}

export function SequencePick({
  value,
  onChange,
  testId,
  none = 'None',
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  testId?: string;
  none?: string;
}) {
  const seqs = useEditor((s) => s.project?.story.sequences ?? []);
  return <Select value={value} options={seqs} onChange={onChange} testId={testId} none={none} />;
}

export function DocumentPick({
  value,
  onChange,
  testId,
  none = 'None',
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  testId?: string;
  none?: string;
}) {
  const docs = useEditor((s) => s.project?.story.documents ?? []);
  // STY-58: listed by the title the player sees (its name when it has none, and beside a title two documents share).
  const titleOf = (d: (typeof docs)[number]) => d.title.trim() || d.name;
  const options = docs.map((d) => {
    const t = titleOf(d);
    const shared = t !== d.name && docs.some((o) => o !== d && titleOf(o) === t);
    return { id: d.id, name: shared ? `${t} (${d.name})` : t };
  });
  return <Select value={value} options={options} onChange={onChange} testId={testId} none={none} />;
}

/** One of the project's dialogues. */
export function DialoguePick({
  value,
  onChange,
  testId,
  none = 'None',
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  testId?: string;
  none?: string;
}) {
  const list = useEditor((s) => s.project?.story.dialogues);
  return <Select value={value} options={(list ?? []).map((d) => ({ id: d.id, name: d.name }))} onChange={onChange} testId={testId} none={none} />;
}

export function PlainSelect<T extends string>({
  value,
  options,
  onChange,
  testId,
}: {
  value: T;
  options: readonly { id: T; name: string }[];
  onChange: (v: T) => void;
  testId?: string;
}) {
  return (
    <select className="select" value={value} data-testid={testId} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

/** "Pick on the map": the window steps aside until the creator clicks. */
export function PickButton({
  kind,
  prompt,
  label,
  onPick,
  testId,
}: {
  kind: PickKind;
  prompt: string;
  label: string;
  onPick: (v: PickResult) => void;
  testId?: string;
}) {
  return (
    <button className="btn btn-small" data-testid={testId} onClick={() => store.startPick(kind, prompt, onPick)}>
      <MousePointerClick size={13} /> {label}
    </button>
  );
}

/** A sign as it will look in the game. */
export function SignPreview({ style, post, image, width = 160 }: { style: SignStyle; post: boolean; image: string | null; width?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const picture = image ? store.artImage(image) : null;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    let cancelled = false;
    const draw = () => {
      if (cancelled) return;
      const pic = drawSign(style, post, picture);
      c.width = pic.canvas.width;
      c.height = pic.canvas.height;
      const g = c.getContext('2d')!;
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(pic.canvas, 0, 0);
    };
    draw();
    // Fonts load lazily: draw again once they are in.
    void document.fonts?.ready.then(draw);
    return () => {
      cancelled = true;
    };
  }, [style, post, picture]);
  return <canvas ref={ref} className="sign-preview" style={{ width, height: post ? width : width / 2 }} data-testid="sign-preview" />;
}

/** Name of a placed object for lists ("Soldier at 12, 4"). */
export function thingLabel(name: string, x: number, y: number): string {
  return `${name} at ${Math.floor(x)}, ${Math.floor(y)}`;
}
