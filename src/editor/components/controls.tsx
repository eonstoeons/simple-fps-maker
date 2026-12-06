/** Small shared form controls. */
import { useEffect, useState, type ReactNode } from 'react';
import { Minus, Plus } from 'lucide-react';

export function Field({
  label,
  hint,
  stacked,
  plain,
  children,
}: {
  label: string;
  hint?: string;
  stacked?: boolean;
  /** Use a div instead of a label (for controls that are labels themselves, like Toggle). */
  plain?: boolean;
  children: ReactNode;
}) {
  const Tag = plain ? 'div' : 'label';
  return (
    <Tag className={stacked ? 'field stacked' : 'field'}>
      <span className="field-label" data-tip={hint}>
        {label}
      </span>
      <div className="field-control">{children}</div>
    </Tag>
  );
}

/** A number with − and + buttons. `value` null means the selection has mixed values. */
export function Stepper({
  value,
  min,
  max,
  step = 1,
  onChange,
  testId,
  suffix,
}: {
  value: number | null;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  testId?: string;
  suffix?: string;
}) {
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => setText(value === null ? '' : String(value)), [value]);
  const commit = (v: number) => {
    if (!Number.isFinite(v)) {
      setText(value === null ? '' : String(value));
      return;
    }
    const c = Math.max(min, Math.min(max, Math.round(v / step) * step));
    setText(String(c));
    if (c !== value) onChange(c);
  };
  return (
    <div className="stepper" data-testid={testId}>
      <button type="button" className="stepper-btn" aria-label="Less" onClick={() => commit((value ?? min) - step)}>
        <Minus size={13} />
      </button>
      <input
        inputMode="numeric"
        value={text}
        placeholder="mixed"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text !== '' && commit(Number(text))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            commit((value ?? min) + step);
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            commit((value ?? min) - step);
          }
        }}
      />
      {suffix && <span className="stepper-suffix">{suffix}</span>}
      <button type="button" className="stepper-btn" aria-label="More" onClick={() => commit((value ?? min) + step)}>
        <Plus size={13} />
      </button>
    </div>
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  testId,
}: {
  value: T | null;
  options: { value: T; label: ReactNode; tip?: string }[];
  onChange: (v: T) => void;
  testId?: string;
}) {
  return (
    <div className="seg" role="radiogroup" data-testid={testId}>
      {options.map((o) => (
        <button
          type="button"
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'on' : ''}
          data-tip={o.tip}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  testId,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  testId?: string;
}) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} data-testid={testId} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden />
      <span>{label}</span>
    </label>
  );
}

export function Slider({
  value,
  min,
  max,
  onChange,
  testId,
}: {
  value: number | null;
  min: number;
  max: number;
  onChange: (v: number) => void;
  testId?: string;
}) {
  const [local, setLocal] = useState(value ?? Math.round((min + max) / 2));
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (value !== null) setLocal(value);
    setTouched(false);
  }, [value]);
  const commit = () => {
    if (touched && local !== value) onChange(local);
  };
  return (
    <div className="slider">
      <input
        type="range"
        min={min}
        max={max}
        value={local}
        data-testid={testId}
        onChange={(e) => {
          setLocal(Number(e.target.value));
          setTouched(true);
        }}
        onPointerUp={commit}
        onKeyUp={commit}
      />
      <span className="slider-value">{value === null && !touched ? 'mixed' : `${local}%`}</span>
    </div>
  );
}
