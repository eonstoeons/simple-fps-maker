/** The player's options, shared by the pause menu and the title screen. */
import { Captions, Footprints, Gamepad2, Hand, Keyboard, Mic, Music, Volume2 } from 'lucide-react';
import { useState } from 'react';
import { savePadSettings, type Gamepads, type PadSettings } from './gamepad';
import { PRESETS } from '../runtime/renderer';
import { SCHEMES, setPrefs, usePrefs, type ControlScheme, type TextSize, type TextSpeed } from './prefs';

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
            onClick={() => setPrefs({ scheme: s.id as ControlScheme })}
          >
            {s.name}
          </button>
        ))}
      </div>
      <p className="play-option-note" data-testid="play-controls-note">
        {allowJump
          ? SCHEMES.find((s) => s.id === scheme)!.note
          : scheme === 'alternative'
            ? 'Space or left click to shoot. Jumping is off for this game.'
            : 'Left click to shoot. Jumping is off for this game.'}{' '}
        E opens doors, works switches and reads, R reloads, F turns the flashlight on and off (when there is one), the right mouse button aims (when the game
        has aiming), and 1–9, 0, T or the mouse wheel change weapons.
      </p>
    </div>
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
    <label className="play-option">
      <Footprints size={15} />
      <span>Head bob</span>
      <input type="checkbox" checked={p.bob} data-testid="play-bob" onChange={(e) => setPrefs({ bob: e.target.checked })} />
      <span className="play-switch" aria-hidden />
    </label>
  );
}

export function PresetOptions({ onPreset }: { onPreset?: (p: (typeof PRESETS)[number]['id']) => void }) {
  const p = usePrefs();
  return (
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
  );
}
