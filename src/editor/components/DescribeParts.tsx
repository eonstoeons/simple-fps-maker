/**
 * DESC: "Describe exactly what you want", shared by Generate campaign and Generate game pack. A box to write in, a
 * Read it button, and "What I understood": every requirement with a tick to keep or drop it, the choices it changes,
 * the choices of yours it kept, clashes, and what cannot be done. The reader is offline and rule-based (interpret.ts).
 */
import { BookOpenCheck, Eraser } from 'lucide-react';
import type { Applied } from '../../project/request/apply';
import { campaignsLine } from '../../project/request/apply';
import type { CheckLine } from '../../project/request/check';
import type { Interpretation } from '../../project/request/types';
import { Field } from './controls';

const STRENGTH: Record<string, string> = { required: 'asked for', preferred: 'preferred', avoid: 'left out', optional: 'optional' };

export const DESCRIBE_HINT =
  'Optional. Write as much or as little as you like: what happens, who is in it, how many maps and boss fights, what to leave out, how it should feel. ' +
  'It is read on your computer by a rule-based reader (no internet, no AI service), so plain sentences work best. The choices below still work as before; one you change yourself wins over the description.';

export function DescribeBox({
  text,
  setText,
  onRead,
  stale,
  testPrefix,
  placeholder,
}: {
  text: string;
  setText: (t: string) => void;
  onRead: () => void;
  /** The text changed since it was read. */
  stale: boolean;
  testPrefix: string;
  placeholder: string;
}) {
  return (
    <Field label="Describe exactly what you want" hint={DESCRIBE_HINT}>
      <textarea
        className="input"
        rows={5}
        value={text}
        maxLength={8000}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        style={{ width: '100%', resize: 'vertical', fontFamily: 'inherit', minHeight: 90 }}
        aria-label="Describe exactly what you want"
        data-testid={`${testPrefix}-describe`}
      />
      <div className="btn-row" style={{ marginTop: 6 }}>
        <button className="btn btn-small" onClick={onRead} disabled={!text.trim()} data-testid={`${testPrefix}-describe-read`}>
          <BookOpenCheck size={14} /> {stale ? 'Read it' : 'Read it again'}
        </button>
        {text && (
          <button className="btn btn-small" onClick={() => setText('')} data-testid={`${testPrefix}-describe-clear`} title="Clear the description">
            <Eraser size={14} /> Clear
          </button>
        )}
        {stale && text.trim() && <span className="panel-note">Read when you press Plan, or now to see what was understood.</span>}
      </div>
    </Field>
  );
}

export function Understood({
  it,
  applied,
  dropped,
  toggle,
  testPrefix,
}: {
  it: Interpretation;
  applied: Applied | null;
  dropped: ReadonlySet<string>;
  toggle: (id: string) => void;
  testPrefix: string;
}) {
  const box = { border: '1px solid var(--border, #444)', borderRadius: 6, padding: '8px 10px', margin: '6px 0 10px' } as const;
  return (
    <div style={box} data-testid={`${testPrefix}-understood`}>
      <b>What I understood</b>
      {it.campaigns.length > 1 && <p className="panel-note">{`I will make ${campaignsLine(it.campaigns)}.`}</p>}
      {it.requirements.length ? (
        <ul style={{ listStyle: 'none', paddingLeft: 0, margin: '6px 0' }}>
          {it.requirements.map((r) => (
            <li key={r.id}>
              <label style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
                <input type="checkbox" checked={!dropped.has(r.id)} onChange={() => toggle(r.id)} data-testid={`${testPrefix}-req-${r.id}`} />
                <span style={{ textDecoration: dropped.has(r.id) ? 'line-through' : undefined }}>{r.label}</span>
                <span className="panel-note">({STRENGTH[r.strength] ?? r.strength})</span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="panel-note">Nothing the generator can follow was found yet.</p>
      )}
      <p className="panel-note">Untick anything I got wrong; it is left out. You can also change the choices below.</p>
      {applied && applied.changed.length > 0 && (
        <details open>
          <summary>Choices changed by the description ({applied.changed.length})</summary>
          <ul data-testid={`${testPrefix}-changed`}>
            {applied.changed.map((c, k) => (
              <li key={k}>{c}</li>
            ))}
          </ul>
        </details>
      )}
      {applied && applied.kept.length > 0 && (
        <List title="Your own choices kept" items={applied.kept} testId={`${testPrefix}-kept`} />
      )}
      {it.conflicts.length > 0 && <List title="Clashes (how each was settled)" items={it.conflicts} testId={`${testPrefix}-conflicts`} />}
      {it.unsupported.length > 0 && <List title="What cannot be done (or only partly)" items={it.unsupported} testId={`${testPrefix}-unsupported`} />}
      {it.notes.length > 0 && <List title="Notes" items={it.notes} testId={`${testPrefix}-notes`} />}
    </div>
  );
}

function List({ title, items, testId }: { title: string; items: string[]; testId: string }) {
  return (
    <details open>
      <summary>{title}</summary>
      <ul data-testid={testId}>
        {items.map((c, k) => (
          <li key={k}>{c}</li>
        ))}
      </ul>
    </details>
  );
}

const MARK: Record<string, string> = { done: '✔', partly: '◐', not: '✘', unchecked: '…' };
const WORD: Record<string, string> = { done: 'Done', partly: 'Partly', not: 'Not done', unchecked: 'Checked later' };

/** The plan (or the build) checked against the description. */
export function RequestReport({ lines, testId }: { lines: CheckLine[]; testId: string }) {
  if (!lines.length) return <p className="panel-note">The description asked for nothing that can be checked.</p>;
  const done = lines.filter((l) => l.status === 'done').length;
  return (
    <div data-testid={testId}>
      <p>
        {done} of {lines.length} done{lines.some((l) => l.status === 'unchecked') ? ' (some are checked once the maps are built)' : ''}.
      </p>
      <ul style={{ listStyle: 'none', paddingLeft: 0 }}>
        {lines.map((l) => (
          <li key={l.id} data-status={l.status}>
            <span aria-label={WORD[l.status]} title={WORD[l.status]}>
              {MARK[l.status]}
            </span>{' '}
            <b>{l.label}</b> <span className="panel-note">{l.how}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
