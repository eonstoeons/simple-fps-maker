/** The player's options, shared by the pause menu and the title screen. */
import { Footprints, Hand, Keyboard, Mic, Music, Volume2 } from 'lucide-react';
import { PRESETS } from '../runtime/renderer';
import { SCHEMES, setPrefs, usePrefs, type ControlScheme } from './prefs';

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
      <Volume icon={<Mic size={15} />} label="Narration volume" value={p.volVoice} testId="play-vol-voice" onChange={(v) => setPrefs({ volVoice: v })} />
      <label className="play-option">
        <Mic size={15} />
        <span>Narration</span>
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
        E opens doors, works switches and reads, R reloads, 1–6 or T or the mouse wheel change weapons.
      </p>
    </div>
  );
}

/** The view bobbing while walking (some players feel sick with it). */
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
