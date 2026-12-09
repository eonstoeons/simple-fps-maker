/** The player's options, shared by the pause menu and the title screen. */
import {
  ArrowUpDown,
  Captions,
  Contrast,
  Crosshair,
  Footprints,
  Gamepad2,
  Hand,
  Keyboard,
  Mic,
  Mouse,
  Music,
  RotateCw,
  ScanEye,
  Sun,
  Volume2,
  Waves,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { CROSSHAIRS } from '../project/hud';
import { savePadSettings, type Gamepads, type PadSettings } from './gamepad';
import { PRESETS } from '../runtime/renderer';
import {
  GAME_ACTIONS,
  HUD_COLORS,
  HUD_SIZES,
  SCHEMES,
  bindingsOf,
  keyName,
  reservedKey,
  setPrefs,
  usePrefs,
  type ControlScheme,
  type GameAction,
  type KeyBindings,
  type TextSize,
  type TextSpeed,
} from './prefs';

function Volume({
  icon,
  label,
  value,
  onChange,
  testId,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  onChange: (v: number) => void;
  testId: string;
}) {
  return (
    <label className="play-option volume">
      {icon}
      <span>{label}</span>
      <input type="range" min={0} max={1} step={0.05} value={value} data-testid={testId} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="play-volume-value">{Math.round(value * 100)}%</span>
    </label>
  );
}

/** Volumes and narration. */
export function SoundOptions({ hasMusic }: { hasMusic: boolean }) {
  const p = usePrefs();
  return (
    <>
      {hasMusic && (
        <label className="play-option">
          <Music size={15} />
          <span>Music</span>
          <input type="checkbox" checked={p.music} data-testid="play-music" onChange={(e) => setPrefs({ music: e.target.checked })} />
          <span className="play-switch" aria-hidden />
        </label>
      )}
      <Volume icon={<Music size={15} />} label="Music volume" value={p.volMusic} testId="play-vol-music" onChange={(v) => setPrefs({ volMusic: v })} />
      <Volume icon={<Volume2 size={15} />} label="Sound effects" value={p.volSfx} testId="play-vol-sfx" onChange={(v) => setPrefs({ volSfx: v })} />
      <Volume icon={<Mic size={15} />} label="Voice volume" value={p.volVoice} testId="play-vol-voice" onChange={(v) => setPrefs({ volVoice: v })} />
      <label className="play-option">
        <Mic size={15} />
        <span>Voices and narration</span>
        <input type="checkbox" checked={p.narration} data-testid="play-narration" onChange={(e) => setPrefs({ narration: e.target.checked })} />
        <span className="play-switch" aria-hidden />
      </label>
    </>
  );
}

/** On-screen controls: on or off, and changing their layout. */
export function TouchOptions({
  touch,
  onTouch,
  canChange,
  onLayout,
}: {
  touch: boolean;
  onTouch: (on: boolean) => void;
  canChange: boolean;
  onLayout: (() => void) | null;
}) {
  if (!canChange) return null;
  return (
    <>
      <label className="play-option">
        <Hand size={15} />
        <span>Touch controls</span>
        <input type="checkbox" checked={touch} data-testid="play-touch" onChange={(e) => onTouch(e.target.checked)} />
        <span className="play-switch" aria-hidden />
      </label>
      {touch && onLayout && (
        <button className="btn btn-small play-layout-btn" data-testid="play-touch-layout" onClick={onLayout}>
          Move and size the on-screen controls…
        </button>
      )}
    </>
  );
}

export function KeyboardOptions({ allowJump }: { allowJump: boolean }) {
  const p = usePrefs();
  const scheme = p.scheme;
  return (
    <div className="play-option column">
      <span className="play-option-title">
        <Keyboard size={15} /> Keyboard controls
      </span>
      <div className="play-presets">
        {SCHEMES.map((s) => (
          <button
            key={s.id}
            className={`play-preset${scheme === s.id ? ' on' : ''}`}
            aria-pressed={scheme === s.id}
            data-testid={`play-controls-${s.id}`}
            onClick={() => setPrefs({ scheme: s.id as ControlScheme, keys: null })}
          >
            {s.name}
          </button>
        ))}
      </div>
      <p className="play-option-note" data-testid="play-controls-note">
        {allowJump
          ? SCHEMES.find((s) => s.id === scheme)!.note
          : scheme === 'alternative'
            ? 'Space or left click to shoot, arrow keys to look up, down, left and right. Jumping is off for this game.'
            : 'Left click to shoot. Jumping is off for this game.'}{' '}
        E opens doors, works switches and reads, R reloads, F turns the flashlight on and off (when there is one), the right mouse button or Q aims down the
        sights (when the game has aiming), and 1–9, 0, T or the mouse wheel change weapons.
        {p.keys && ' You changed some keys (see the list).'}
      </p>
      <KeyList />
      <LookOptions />
    </div>
  );
}

/** Every game action and its keys; click one, then press the new key. */
function KeyList() {
  const p = usePrefs();
  const [open, setOpen] = useState(false);
  const [wait, setWait] = useState<GameAction | null>(null);
  const [note, setNote] = useState('');
  const b = bindingsOf(p);
  useEffect(() => {
    if (!wait) return;
    const key = (e: KeyboardEvent) => {
      // Taken here first, so the game does not see it (Esc would pause or resume).
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === 'Escape') {
        setWait(null);
        setNote('');
        return;
      }
      const why = reservedKey(e.code);
      if (why) {
        setNote(why);
        return;
      }
      const next = { ...bindingsOf(p) } as KeyBindings;
      const from = GAME_ACTIONS.filter((a) => a.id !== wait && next[a.id].includes(e.code));
      for (const a of GAME_ACTIONS) next[a.id] = next[a.id].filter((c) => c !== e.code);
      next[wait] = [e.code];
      setPrefs({ keys: next });
      const name = GAME_ACTIONS.find((a) => a.id === wait)!.name;
      setNote(
        `${keyName(e.code)}: ${name}.` + from.map((a) => ` It was ${a.name.toLowerCase()}${next[a.id].length ? '' : ', which has no key now'}.`).join(''),
      );
      setWait(null);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [wait, p]);
  return (
    <>
      <button className="btn btn-small play-layout-btn" data-testid="play-keys-open" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide the keys' : 'Change keys…'}
      </button>
      {open && (
        <div className="play-keys-list" data-testid="play-keys-list">
          {GAME_ACTIONS.map((a) => (
            <div key={a.id} className={`play-key-row${wait === a.id ? ' waiting' : ''}${b[a.id].length || BY_MOUSE[a.id] ? '' : ' unbound'}`}>
              <span>{a.name}</span>
              <button className="play-key-btn" data-testid={`play-key-${a.id}`} onClick={() => setWait(wait === a.id ? null : a.id)}>
                {wait === a.id ? 'Press a key…' : b[a.id].length ? b[a.id].map(keyName).join(' · ') : (BY_MOUSE[a.id] ?? '—')}
              </button>
            </div>
          ))}
          <p className="play-option-note" data-testid="play-keys-note" aria-live="polite">
            {note ||
              (wait
                ? 'Press the new key (Esc to keep the old one).'
                : 'Click an action, then press its new key. Ctrl is never a game key (Ctrl+W would close the tab).')}
          </p>
          {p.keys && (
            <button className="btn btn-small" data-testid="play-keys-reset" onClick={() => setPrefs({ keys: null })}>
              Use the layout's keys again
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** A slider with its value. */
/** Actions the mouse does when they have no key. */
const BY_MOUSE: Partial<Record<GameAction, string>> = { lookUp: 'Mouse', lookDown: 'Mouse', fire: 'Left click', aim: 'Right click' };

function Range({
  icon,
  label,
  value,
  min,
  max,
  step,
  unit = '%',
  testId,
  onChange,
}: {
  icon?: React.ReactNode;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  testId: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="play-option volume">
      {icon}
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} data-testid={testId} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="play-volume-value">
        {value}
        {unit}
      </span>
    </label>
  );
}

function Switch({
  icon,
  label,
  checked,
  testId,
  onChange,
}: {
  icon?: React.ReactNode;
  label: string;
  checked: boolean;
  testId: string;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="play-option">
      {icon}
      <span>{label}</span>
      <input type="checkbox" checked={checked} data-testid={testId} onChange={(e) => onChange(e.target.checked)} />
      <span className="play-switch" aria-hidden />
    </label>
  );
}

/**
 * LOOK (owner, 2026-12-09: "an option in the pause menu and in the exported game to adjust look sensitivity with a
 * slider bar"): how fast the mouse turns the view, first in the pause menu and the title screen's Options (an exported
 * game has both). It was "Mouse speed" at the foot of the keyboard section; the same setting, so a choice made before
 * is kept. (A controller's look speed is in its own section below; the touch controls' in their layout.)
 */
export function LookSensitivity() {
  const p = usePrefs();
  return (
    <Range
      icon={<Mouse size={15} />}
      label="Look sensitivity"
      value={p.mouse}
      min={10}
      max={400}
      step={5}
      unit="%"
      testId="play-mouse"
      onChange={(v) => setPrefs({ mouse: v })}
    />
  );
}

/** Invert up and down, turning with keys, press-to-aim and press-to-run (look sensitivity: LookSensitivity, above). */
export function LookOptions() {
  const p = usePrefs();
  return (
    <>
      <Switch
        icon={<ArrowUpDown size={15} />}
        label="Invert mouse up and down"
        checked={p.invertY}
        testId="play-invert"
        onChange={(v) => setPrefs({ invertY: v })}
      />
      <Range
        icon={<RotateCw size={15} />}
        label="Turning with keys"
        value={p.turnSpeed}
        min={25}
        max={300}
        step={5}
        testId="play-turn-speed"
        onChange={(v) => setPrefs({ turnSpeed: v })}
      />
      <Switch
        icon={<Crosshair size={15} />}
        label="Press to aim (instead of holding)"
        checked={p.toggleAim}
        testId="play-toggle-aim"
        onChange={(v) => setPrefs({ toggleAim: v })}
      />
      <Switch
        icon={<Footprints size={15} />}
        label="Press to run (instead of holding)"
        checked={p.toggleRun}
        testId="play-toggle-run"
        onChange={(v) => setPrefs({ toggleRun: v })}
      />
    </>
  );
}

/** A connected controller's settings (kept on this device). Shown only while a controller is connected. */
export function PadOptions({ pads, name }: { pads: Gamepads; name: string }) {
  const [s, setS] = useState<PadSettings>(pads.settings);
  const set = (patch: Partial<PadSettings>) => {
    const next = { ...s, ...patch };
    pads.settings = next;
    savePadSettings(next);
    setS(next);
  };
  return (
    <div className="play-option column" data-testid="play-pad">
      <span>
        <Gamepad2 size={15} /> Controller: {name.replace(/\s*\(.*\)\s*$/, '') || 'connected'}
      </span>
      <label className="play-option volume">
        <span>Look speed</span>
        <input type="range" min={20} max={300} step={10} value={s.look} data-testid="play-pad-look" onChange={(e) => set({ look: Number(e.target.value) })} />
        <span className="play-volume-value">{s.look}%</span>
      </label>
      <label className="play-option volume">
        <span>Dead zone</span>
        <input
          type="range"
          min={0}
          max={50}
          step={1}
          value={s.deadZone}
          data-testid="play-pad-dead"
          onChange={(e) => set({ deadZone: Number(e.target.value) })}
        />
        <span className="play-volume-value">{s.deadZone}%</span>
      </label>
      <label className="play-option">
        <span>Invert look up and down</span>
        <input type="checkbox" checked={s.invertY} data-testid="play-pad-invert" onChange={(e) => set({ invertY: e.target.checked })} />
        <span className="play-switch" aria-hidden />
      </label>
      <label className="play-option">
        <span>Rumble when hurt</span>
        <input type="checkbox" checked={s.vibrate} data-testid="play-pad-rumble" onChange={(e) => set({ vibrate: e.target.checked })} />
        <span className="play-switch" aria-hidden />
      </label>
      <p className="play-option-note">
        Left stick move (click to run) · right stick look · RT fire · LT aim · A jump · X use · B reload · Y, RB or D-pad right next weapon · LB or D-pad left
        previous · D-pad up flashlight · Start pause · Back map.
      </p>
    </div>
  );
}

/** The view bobbing while walking (some players feel sick with it). */
/** Subtitles, and the size and speed of dialogue text. */
export function TextOptions() {
  const p = usePrefs();
  const sizes: { id: TextSize; name: string }[] = [
    { id: 'small', name: 'Small' },
    { id: 'medium', name: 'Medium' },
    { id: 'large', name: 'Large' },
  ];
  const speeds: { id: TextSpeed; name: string }[] = [
    { id: 'slow', name: 'Slow' },
    { id: 'normal', name: 'Normal' },
    { id: 'fast', name: 'Fast' },
    { id: 'instant', name: 'At once' },
  ];
  return (
    <>
      <label className="play-option">
        <Captions size={15} />
        <span>Subtitles</span>
        <input type="checkbox" checked={p.subtitles} data-testid="play-subtitles" onChange={(e) => setPrefs({ subtitles: e.target.checked })} />
        <span className="play-switch" aria-hidden />
      </label>
      <div className="play-option column">
        <span>Text size</span>
        <div className="play-presets">
          {sizes.map((x) => (
            <button
              key={x.id}
              className={`play-preset${p.textSize === x.id ? ' on' : ''}`}
              aria-pressed={p.textSize === x.id}
              data-testid={`play-text-size-${x.id}`}
              onClick={() => setPrefs({ textSize: x.id })}
            >
              {x.name}
            </button>
          ))}
        </div>
      </div>
      <div className="play-option column">
        <span>Text speed</span>
        <div className="play-presets">
          {speeds.map((x) => (
            <button
              key={x.id}
              className={`play-preset${p.textSpeed === x.id ? ' on' : ''}`}
              aria-pressed={p.textSpeed === x.id}
              data-testid={`play-text-speed-${x.id}`}
              onClick={() => setPrefs({ textSpeed: x.id })}
            >
              {x.name}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

export function BobOption() {
  const p = usePrefs();
  return (
    <>
      <label className="play-option">
        <Footprints size={15} />
        <span>Head bob</span>
        <input type="checkbox" checked={p.bob} data-testid="play-bob" onChange={(e) => setPrefs({ bob: e.target.checked })} />
        <span className="play-switch" aria-hidden />
      </label>
      <Switch
        icon={<Waves size={15} />}
        label="Calm screen (no shaking, softer flashes)"
        checked={p.calm}
        testId="play-calm"
        onChange={(v) => setPrefs({ calm: v })}
      />
    </>
  );
}

/** Crosshair colours the player can pick (null: the game's own). */
const CROSSHAIR_COLORS: { id: string; color: string | null; name: string }[] = [
  { id: 'game', color: null, name: 'The game’s colour' },
  { id: 'white', color: '#ffffff', name: 'White' },
  { id: 'yellow', color: '#ffe14d', name: 'Yellow' },
  { id: 'green', color: '#5cff7a', name: 'Green' },
  { id: 'cyan', color: '#4df0ff', name: 'Cyan' },
  { id: 'magenta', color: '#ff5cf0', name: 'Magenta' },
  { id: 'red', color: '#ff4040', name: 'Red' },
];

/** Brightness, HUD size, colours for colour blindness, high contrast and the crosshair. */
export function ScreenOptions() {
  const p = usePrefs();
  const presets = <T extends string>(title: React.ReactNode, list: readonly { id: T; name: string }[], value: T, testId: string, set: (v: T) => void) => (
    <div className="play-option column" data-group={testId}>
      <span>{title}</span>
      <div className="play-presets">
        {list.map((x) => (
          <button
            key={x.id}
            className={`play-preset${value === x.id ? ' on' : ''}`}
            aria-pressed={value === x.id}
            data-testid={`${testId}-${x.id}`}
            onClick={() => set(x.id)}
          >
            {x.name}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <>
      <Range
        icon={<Sun size={15} />}
        label="Brightness"
        value={p.brightness}
        min={50}
        max={200}
        step={5}
        testId="play-brightness"
        onChange={(v) => setPrefs({ brightness: v })}
      />
      <div data-testid="play-hud-size">
        {presets(
          <>
            <ScanEye size={15} /> HUD size
          </>,
          HUD_SIZES,
          p.hudSize,
          'play-hud-size',
          (v) => setPrefs({ hudSize: v }),
        )}
      </div>
      <div data-testid="play-hud-colors">
        {presets('HUD colours (for colour blindness)', HUD_COLORS, p.hudColors, 'play-hud-colors', (v) => setPrefs({ hudColors: v }))}
      </div>
      <Switch icon={<Contrast size={15} />} label="High-contrast HUD" checked={p.contrast} testId="play-contrast" onChange={(v) => setPrefs({ contrast: v })} />
      {presets(
        <>
          <Crosshair size={15} /> Crosshair
        </>,
        [{ id: 'game' as const, name: 'Game’s' }, ...CROSSHAIRS],
        p.crosshair,
        'play-crosshair',
        (v) => setPrefs({ crosshair: v }),
      )}
      <div className="play-option column">
        <span>Crosshair colour</span>
        <div className="play-swatches">
          {CROSSHAIR_COLORS.map((c) => (
            <button
              key={c.id}
              className={`play-swatch${p.crosshairColor === c.color ? ' on' : ''}${c.color ? '' : ' game'}`}
              aria-pressed={p.crosshairColor === c.color}
              aria-label={c.name}
              title={c.name}
              data-testid={`play-crosshair-color-${c.id}`}
              style={c.color ? { background: c.color } : undefined}
              onClick={() => setPrefs({ crosshairColor: c.color })}
            />
          ))}
        </div>
      </div>
    </>
  );
}

export function PresetOptions({ onPreset }: { onPreset?: (p: (typeof PRESETS)[number]['id']) => void }) {
  const p = usePrefs();
  return (
    <>
      <div className="play-option column">
        <span>Visual style</span>
        <div className="play-presets">
          {PRESETS.map((x) => (
            <button
              key={x.id}
              className={`play-preset${p.preset === x.id ? ' on' : ''}`}
              aria-pressed={p.preset === x.id}
              data-testid={`play-preset-${x.id}`}
              onClick={() => {
                setPrefs({ preset: x.id });
                onPreset?.(x.id);
              }}
            >
              {x.name}
            </button>
          ))}
        </div>
      </div>
      <ScreenOptions />
    </>
  );
}
