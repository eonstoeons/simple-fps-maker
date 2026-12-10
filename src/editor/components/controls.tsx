/** Small shared form controls. */
import { cloneElement, isValidElement, useEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Minus, Plus } from 'lucide-react';
import { store } from '../store';

/**
 * The text of a box that keeps what was typed when it is left. It follows `value`, except while the box
 * is being typed in (it has focus, or Ctrl+S is keeping its text: `data-typing`) and shows that same
 * value but for spaces round it: Ctrl+S kept "Castle " as "Castle", and the box goes on with exactly
 * what was typed ("Castle Gate"). Those spaces go when the box is left. Give the box `ref`.
 */
export function useBoxText(value: string): [string, (v: string) => void, RefObject<HTMLElement | null>] {
  const ref = useRef<HTMLElement>(null);
  const [text, setText] = useState(value);
  const kept = useRef(value);
  useEffect(() => {
    kept.current = value;
    const el = ref.current;
    const typing = !!el && (document.activeElement === el || el.hasAttribute('data-typing'));
    setText((t) => (typing && t.trim() === value.trim() ? t : value));
  }, [value]);
  useEffect(() => {
    const left = (e: FocusEvent) => {
      const el = ref.current;
      if (!el || e.target !== el || el.hasAttribute('data-typing')) return;
      setText((t) => (t !== kept.current && t.trim() === kept.current.trim() ? kept.current : t));
    };
    document.addEventListener('focusout', left, true);
    return () => document.removeEventListener('focusout', left, true);
  }, []);
  return [text, setText, ref];
}

/**
 * Esc in a box that keeps its text when you leave it: put the old text back (`reset`), then leave the box,
 * so what was typed by mistake is not kept. (In a window, Esc closes the window and keeps the typing.)
 */
export function escPutsBack(e: KeyboardEvent<HTMLElement>, reset: () => void): void {
  if (e.key !== 'Escape') return;
  // The box shows the old text before it loses focus, so leaving it keeps nothing.
  flushSync(reset);
  e.currentTarget.blur();
}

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
  // LEN-2: a <label> names its first button, so a field around a Segmented gave the first choice the whole label as
  // its name ("Length Short Medium Long Custom" for Short) and a click on the label pressed it. Such a field is a plain
  // group, and the choices' radiogroup is named by the label instead.
  const seg = isValidElement(children) && children.type === Segmented;
  const Tag = plain || seg ? 'div' : 'label';
  return (
    <Tag className={stacked ? 'field stacked' : 'field'}>
      <span className="field-label" data-tip={hint}>
        {label}
      </span>
      <div className="field-control">
        {seg ? cloneElement(children as ReactElement<{ ariaLabel?: string }>, { ariaLabel: (children.props as { ariaLabel?: string }).ariaLabel ?? label }) : children}
      </div>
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
  onStep,
  testId,
  suffix,
}: {
  value: number | null;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  /** Mixed values: − and + raise or lower each one by `step` (like PageUp). Without it they are off for mixed values. */
  onStep?: (delta: number) => void;
  testId?: string;
  suffix?: string;
}) {
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => setText(value === null ? '' : String(value)), [value]);
  // While the owner types a number, nothing may change what it is for (a script's selection waits).
  const typing = (on: boolean) => store.holdPointer(on, 'field');
  useEffect(() => () => typing(false), []);
  const commit = (v: number) => {
    if (!Number.isFinite(v)) {
      setText(value === null ? '' : String(value));
      return;
    }
    const c = Math.max(min, Math.min(max, Math.round(v / step) * step));
    setText(String(c));
    if (c !== value) onChange(c);
  };
  // − and + on mixed values never set them all to one number (that flattened a selection to the lowest height).
  const bump = (d: number) => (value === null ? onStep?.(d) : commit(value + d));
  const off = value === null && !onStep;
  return (
    <div className="stepper" data-testid={testId}>
      <button type="button" className="stepper-btn" aria-label="Less" disabled={off} onClick={() => bump(-step)}>
        <Minus size={13} />
      </button>
      <input
        inputMode="numeric"
        value={text}
        placeholder="mixed"
        onChange={(e) => {
          setText(e.target.value);
          typing(true);
        }}
        onBlur={() => {
          typing(false);
          if (text !== '') commit(Number(text));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          escPutsBack(e, () => {
            typing(false);
            setText(value === null ? '' : String(value));
          });
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            bump(step);
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            bump(-step);
          }
        }}
      />
      {suffix && <span className="stepper-suffix">{suffix}</span>}
      <button type="button" className="stepper-btn" aria-label="More" disabled={off} onClick={() => bump(step)}>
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
  ariaLabel,
}: {
  value: T | null;
  options: { value: T; label: ReactNode; tip?: string }[];
  onChange: (v: T) => void;
  testId?: string;
  /** The choices' name for screen readers (a Field gives its label). */
  ariaLabel?: string;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={ariaLabel} data-testid={testId}>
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

export function Toggle({ checked, onChange, label, testId }: { checked: boolean; onChange: (v: boolean) => void; label: string; testId?: string }) {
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
  // While the owner drags it, nothing may change what it is for (a script's selection waits): the hold
  // ends when the button is let go anywhere, or the window loses focus.
  const end = useRef<(() => void) | null>(null);
  const hold = () => {
    end.current?.();
    store.holdPointer(true, 'slider');
    // FXA: a release the browser never reported (the mouse comes back with no button held) ends it too, as on the map.
    const lost = (e: PointerEvent) => {
      if (e.buttons === 0) off();
    };
    const off = () => {
      store.holdPointer(false, 'slider');
      window.removeEventListener('pointerup', off, true);
      window.removeEventListener('pointercancel', off, true);
      window.removeEventListener('pointermove', lost, true);
      window.removeEventListener('blur', off);
      end.current = null;
    };
    window.addEventListener('pointerup', off, true);
    window.addEventListener('pointercancel', off, true);
    window.addEventListener('pointermove', lost, true);
    window.addEventListener('blur', off);
    end.current = off;
  };
  useEffect(() => () => end.current?.(), []);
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
        onPointerDown={hold}
        onPointerUp={commit}
        onKeyUp={commit}
      />
      <span className="slider-value">{value === null && !touched ? 'mixed' : `${local}%`}</span>
    </div>
  );
}
