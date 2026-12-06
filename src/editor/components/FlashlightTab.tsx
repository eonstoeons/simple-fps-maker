/**
 * Game settings → Flashlight: whether players have one, a preset for its look,
 * every number on its own (brightness, reach, beam width and softness, colour,
 * flicker), and the optional battery.
 */
import { RotateCcw } from 'lucide-react';
import {
  DEFAULT_FLASHLIGHT,
  FLASHLIGHT_LIMITS,
  FLASHLIGHT_PRESETS,
  FLASHLIGHT_PRESET_IDS,
  applyFlashlightPreset,
  flashlightPreset,
  type FlashlightPreset,
  type FlashlightSettings,
} from '../../project/flashlight';
import type { GameSettings } from '../../project/types';
import { store } from '../store';
import { Toggle } from './controls';
import { NumBox } from './GameSettingsDialog';

export function FlashlightTab({ settings }: { settings: GameSettings }) {
  const fl = settings.flashlight;
  const update = (label: string, fn: (f: FlashlightSettings) => FlashlightSettings) =>
    store.updateGameSettings(label, (s) => ({ ...s, flashlight: fn(s.flashlight) }));
  const preset = flashlightPreset(fl);
  const num = (label: string, key: keyof typeof FLASHLIGHT_LIMITS, suffix: string, step = 1) => (
    <label className="gs-field">
      <span>{label}</span>
      <NumBox
        value={fl[key]}
        min={FLASHLIGHT_LIMITS[key][0]}
        max={FLASHLIGHT_LIMITS[key][1]}
        step={step}
        suffix={suffix}
        testId={`gs-fl-${key}`}
        onChange={(v) => update(`Change flashlight ${label.toLowerCase()}`, (f) => ({ ...f, [key]: v }))}
      />
    </label>
  );
  const toggle = (label: string, key: 'startOn' | 'sound' | 'inCutscenes' | 'onDeath' | 'battery') => (
    <Toggle checked={fl[key]} label={label} testId={`gs-fl-${key}`} onChange={(v) => update(`${label}: ${v ? 'on' : 'off'}`, (f) => ({ ...f, [key]: v }))} />
  );

  return (
    <div className="gs-body" data-testid="gs-flashlight">
      <Toggle
        checked={fl.enabled}
        label="Players have a flashlight"
        testId="gs-fl-enabled"
        onChange={(v) => update(v ? 'Give players a flashlight' : 'Take the flashlight away', (f) => ({ ...f, enabled: v }))}
      />
      <p className="muted">
        Players turn it on and off with <kbd>F</kbd>, the flashlight button on a phone, or a controller button. It lights what the player looks at, enemies
        included, so dark maps (low light, a night sky, darkness in Atmosphere) become places to search with it.
      </p>
      {fl.enabled && (
        <>
          <h4 className="gs-sub">Kind of flashlight</h4>
          <div className="gs-presets" data-testid="gs-fl-presets">
            {FLASHLIGHT_PRESET_IDS.map((id: FlashlightPreset) => (
              <button
                key={id}
                className={`gs-preset${preset === id ? ' on' : ''}`}
                data-testid={`gs-fl-preset-${id}`}
                title={FLASHLIGHT_PRESETS[id].hint}
                onClick={() => update(`Flashlight: ${FLASHLIGHT_PRESETS[id].name}`, (f) => applyFlashlightPreset(f, id))}
              >
                <span className="gs-preset-swatch" style={{ background: FLASHLIGHT_PRESETS[id].look.color }} />
                {FLASHLIGHT_PRESETS[id].name}
              </button>
            ))}
          </div>
          <p className="muted" data-testid="gs-fl-preset-note">
            {preset ? FLASHLIGHT_PRESETS[preset].hint : 'Custom: your own numbers below.'}
          </p>
          <h4 className="gs-sub">The light</h4>
          <div className="gs-grid">
            {num('Brightness', 'brightness', '%')}
            {num('Reach', 'range', ' cells', 0.5)}
            {num('Beam width', 'width', '°')}
            {num('Soft edge', 'softness', '%')}
            {num('Flicker', 'flicker', '%')}
            <label className="gs-field">
              <span>Colour</span>
              <input
                type="color"
                value={fl.color}
                data-testid="gs-fl-color"
                onChange={(e) => update('Change flashlight colour', (f) => ({ ...f, color: e.target.value.toLowerCase() }))}
              />
            </label>
          </div>
          <div className="gs-toggles">
            {toggle('On when a map starts', 'startOn')}
            {toggle('Click sound when turned on or off', 'sound')}
            {toggle('Stays on during cutscenes', 'inCutscenes')}
            {toggle('Stays on when the player dies', 'onDeath')}
          </div>
          <h4 className="gs-sub">Battery</h4>
          {toggle('The battery runs down', 'battery')}
          {fl.battery ? (
            <>
              <div className="gs-grid">
                {num('A full battery lasts', 'capacity', ' s')}
                {num('A battery pickup gives', 'pickup', '%')}
                {num('A recharge station fills', 'recharge', '% a second')}
              </div>
              <p className="muted">
                Put <b>Batteries</b> and <b>Recharge stations</b> (Objects tab) where players can find them. Players stand at a recharge station and press{' '}
                <kbd>E</kbd>. The battery shows next to health; the light flickers when it is nearly flat.
              </p>
            </>
          ) : (
            <p className="muted">Off: the flashlight never runs out (the usual choice).</p>
          )}
          <button className="mini-btn" onClick={() => update('Reset flashlight settings', () => structuredClone(DEFAULT_FLASHLIGHT))}>
            <RotateCcw size={13} /> Reset
          </button>
        </>
      )}
    </div>
  );
}
