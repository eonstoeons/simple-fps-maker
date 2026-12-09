/**
 * The "Controller detected" box (padPrompt.ts asks when one shows up). Each choice has a button on the controller
 * (A, X or Y; B is "Not now"), and can be clicked. The box reads the controller that showed up itself: the menus'
 * controller (padNav.ts) waits meanwhile.
 */
import { Gamepad2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PAD_BUTTONS } from './gamepad';
import type { PadControl } from './padControls';
import { closePadPrompt, setPadPromptOff, type DetectedPad } from './padPrompt';
import { PadPresses, samePad } from './padSeats';

export type PromptButton = 'A' | 'X' | 'Y';

export interface PromptChoice {
  id: string;
  label: string;
  /** A line under it. */
  note?: string;
  button: PromptButton;
  icon?: ReactNode;
  /** Why it can't be chosen now (shown instead of the note), or nothing. */
  blocked?: string | null;
}

const BUTTON_INDEX: Record<PromptButton, number> = { A: PAD_BUTTONS.a, X: PAD_BUTTONS.x, Y: PAD_BUTTONS.y };
const PS_NAME: Record<PromptButton | 'B', string> = { A: 'Cross', X: 'Square', Y: 'Triangle', B: 'Circle' };

export function ControllerPrompt({
  pad,
  title = 'Controller detected',
  question,
  note,
  choices,
  controls,
  onChoose,
}: {
  pad: DetectedPad;
  title?: string;
  question: string;
  /** A line under the question ("The game goes on: you are playing online."). */
  note?: string | null;
  choices: PromptChoice[];
  /** The controller's buttons, under "Controller buttons". */
  controls?: readonly PadControl[];
  /** A choice was made (the box closes first). 'later': Not now. */
  onChoose: (id: string) => void;
}) {
  const [never, setNever] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const neverRef = useRef(never);
  neverRef.current = never;
  const chooseRef = useRef<(id: string) => void>(() => {});
  chooseRef.current = (id: string) => {
    if (id !== 'later') {
      const c = choices.find((x) => x.id === id);
      if (!c || c.blocked) return;
    }
    if (neverRef.current) setPadPromptOff(true);
    closePadPrompt(id === 'later' ? null : pad);
    onChoose(id);
  };

  // The controller's own buttons: A, X, Y choose; B is Not now; View (Back) ticks "Don't ask again".
  // One reader for the box's whole life (PADB-1): a new one each render took a button pressed during a re-render
  // (the parent passes new choices every render) for one already held, and the press was lost.
  const pressesRef = useRef<PadPresses | null>(null);
  useEffect(() => {
    const presses = (pressesRef.current ??= new PadPresses());
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      for (const r of presses.read()) {
        if (!samePad(r.pad, pad) && !r.pressed.size) continue;
        for (const c of choices) if (r.pressed.has(BUTTON_INDEX[c.button])) return chooseRef.current(c.id);
        if (r.pressed.has(PAD_BUTTONS.b)) return chooseRef.current('later');
        if (r.pressed.has(PAD_BUTTONS.back)) setNever((n) => !n);
        if (r.pressed.has(PAD_BUTTONS.up) || r.pressed.has(PAD_BUTTONS.down)) setShowControls((s) => !s);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [pad, choices]);

  // Esc is Not now.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Escape' || e.repeat) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      chooseRef.current('later');
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  return (
    <div className="pad-prompt-wrap" data-testid="pad-prompt">
      <div className="pad-prompt" role="alertdialog" aria-modal="true" aria-labelledby="pad-prompt-title">
        <h2 id="pad-prompt-title">
          <Gamepad2 size={22} /> {title}
        </h2>
        <p className="pad-prompt-name" data-testid="pad-prompt-name">
          {pad.name}
        </p>
        <p className="pad-prompt-question">{question}</p>
        {note && (
          <p className="pad-prompt-note" data-testid="pad-prompt-note">
            {note}
          </p>
        )}
        <div className="pad-prompt-choices">
          {choices.map((c, i) => (
            <button
              key={c.id}
              className={`pad-prompt-choice${i === 0 ? ' main' : ''}`}
              data-testid={`pad-prompt-${c.id}`}
              disabled={!!c.blocked}
              autoFocus={i === 0}
              onClick={() => chooseRef.current(c.id)}
            >
              <span className={`pad-btn pad-btn-${c.button.toLowerCase()}`} aria-label={`${c.button} (${PS_NAME[c.button]})`}>
                {c.button}
              </span>
              <span className="pad-prompt-text">
                <strong>
                  {c.icon} {c.label}
                </strong>
                {(c.blocked || c.note) && <small>{c.blocked ?? c.note}</small>}
              </span>
            </button>
          ))}
          <button className="pad-prompt-choice later" data-testid="pad-prompt-later" onClick={() => chooseRef.current('later')}>
            <span className="pad-btn pad-btn-b" aria-label="B (Circle)">
              B
            </span>
            <span className="pad-prompt-text">
              <strong>Not now</strong>
              <small>The controller still works with the keyboard and mouse.</small>
            </span>
          </button>
        </div>
        <label className="pad-prompt-never">
          <input type="checkbox" checked={never} data-testid="pad-prompt-never" onChange={(e) => setNever(e.target.checked)} />
          Don&apos;t ask again on this computer <small>(View / Back button)</small>
        </label>
        {controls && (
          <div className="pad-prompt-controls">
            <button className="link-btn" data-testid="pad-prompt-controls" aria-expanded={showControls} onClick={() => setShowControls((s) => !s)}>
              {showControls ? 'Hide' : 'Show'} the controller buttons <small>(D-pad up or down)</small>
            </button>
            {showControls && <PadControlList controls={controls} />}
          </div>
        )}
      </div>
    </div>
  );
}

/** A list of the controller's buttons and what they do. */
export function PadControlList({ controls, testid }: { controls: readonly PadControl[]; testid?: string }) {
  return (
    <dl className="pad-controls" data-testid={testid ?? 'pad-controls'}>
      {controls.map((c) => (
        <div key={c.button}>
          <dt>{c.button}</dt>
          <dd>{c.does}</dd>
        </div>
      ))}
    </dl>
  );
}
