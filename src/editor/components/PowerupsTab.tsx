/**
 * Game settings, Power-ups: what each power-up does and for how long, how
 * much the floors that hurt take each second, and how exploding barrels
 * behave. Every number has limits that keep the game playable.
 */
import { RotateCcw } from 'lucide-react';
import { BARREL_LIMITS, DEFAULT_BARRELS, DEFAULT_HAZARDS, DEFAULT_POWERS, DURATION_INFO, HAZARDS, HAZARD_LIMIT, POWERS } from '../../project/powers';
import { durationOf, withDuration } from '../../project/powers';
import type { BarrelSettings, GameSettings, PowerSettings } from '../../project/types';
import { getTexture } from '../../assets/builtin';
import { store } from '../store';
import { NumBox } from './GameSettingsDialog';
import { Toggle } from './controls';
import { SpriteThumb } from './SpriteThumb';
import { PowerDurationSelect } from './PowerDuration';

export function PowerupsTab({ settings }: { settings: GameSettings }) {
  const update = (label: string, fn: (s: GameSettings) => GameSettings) => store.updateGameSettings(label, fn);
  return (
    <div className="gs-body" data-testid="gs-powerups">
      <p className="muted">Place power-ups from the Power-ups tab of the library. These numbers apply to every one in the game.</p>
      <div className="gs-powers">
        {POWERS.map((p) => {
          const cur = settings.powerups[p.id];
          const set = (patch: Partial<PowerSettings>, what: string) =>
            update(`Change ${p.name.toLowerCase()} ${what}`, (s) => ({ ...s, powerups: { ...s.powerups, [p.id]: { ...s.powerups[p.id], ...patch } } }));
          return (
            <div key={p.id} className="gs-power" data-testid={`gs-power-${p.id}`}>
              <span className="gs-power-pic">
                <SpriteThumb id={p.sprite} size={40} />
              </span>
              <div className="gs-power-text">
                <b>{p.name}</b>
                <span>{p.hint}</span>
              </div>
              <div className="gs-power-fields">
                {p.fields.length === 0 && <span className="muted">Nothing to set.</span>}
                {p.fields.map((f) =>
                  // PWR: how long a timed one lasts: one of the five durations (a saved project's other number of
                  // seconds shows as Custom, with its seconds to change).
                  f.key === 'seconds' ? (
                    <div key={f.key} className="gs-power-lasts">
                      <label
                        className="gs-field"
                        data-tip={`How long it lasts. ${durationOf(cur) ? DURATION_INFO[durationOf(cur)!].hint : 'A custom number of seconds.'}`}
                      >
                        <span>{f.label}</span>
                        <PowerDurationSelect
                          value={durationOf(cur)}
                          custom={cur.seconds}
                          testId={`gs-power-${p.id}-lasts`}
                          onChange={(d) =>
                            d &&
                            update(`Change ${p.name.toLowerCase()} duration`, (s) => ({
                              ...s,
                              powerups: { ...s.powerups, [p.id]: withDuration(s.powerups[p.id], d) },
                            }))
                          }
                        />
                      </label>
                      {durationOf(cur) === null && (
                        <label className="gs-field" data-tip={f.hint}>
                          <span>Seconds</span>
                          <NumBox
                            value={cur.seconds}
                            min={1}
                            max={f.max}
                            step={f.step}
                            suffix="s"
                            testId={`gs-power-${p.id}-seconds`}
                            onChange={(v) => set({ seconds: v }, 'duration')}
                          />
                        </label>
                      )}
                    </div>
                  ) : (
                    <label key={f.key} className="gs-field" data-tip={f.hint}>
                      <span>{f.label}</span>
                      <NumBox
                        value={cur[f.key]}
                        min={f.min}
                        max={f.max}
                        step={f.step}
                        suffix={f.unit}
                        testId={`gs-power-${p.id}-${f.key}`}
                        onChange={(v) => set({ [f.key]: v }, f.label.toLowerCase())}
                      />
                    </label>
                  ),
                )}
              </div>
            </div>
          );
        })}
      </div>
      <button
        className="mini-btn"
        data-testid="gs-powers-reset"
        onClick={() => update('Reset power-ups', (s) => ({ ...s, powerups: structuredClone(DEFAULT_POWERS) }))}
      >
        <RotateCcw size={13} /> Reset every power-up
      </button>

      <h3 className="gs-sub">Floors that hurt</h3>
      <p className="muted">
        Damage each second to whoever stands on them (before armor). Lava, acid and slime floor textures hurt by themselves; any other floor can be made to hurt
        in its cell settings (Special, Floor hurts), and a lava floor can be made harmless there.
      </p>
      <div className="gs-grid">
        {HAZARDS.map((h) => (
          <label key={h.id} className="gs-field" data-tip={h.hint}>
            <span className="gs-thing">
              <img className="sprite-thumb" src={getTexture(h.texture)?.url ?? ''} width={24} height={24} alt="" draggable={false} />
              {h.name}
            </span>
            <NumBox
              value={settings.hazards[h.id]}
              min={HAZARD_LIMIT[0]}
              max={HAZARD_LIMIT[1]}
              suffix="/s"
              testId={`gs-hazard-${h.id}`}
              onChange={(v) => update(`Change ${h.name.toLowerCase()} damage`, (s) => ({ ...s, hazards: { ...s.hazards, [h.id]: v } }))}
            />
          </label>
        ))}
      </div>
      <div className="gs-toggles">
        <Toggle
          checked={settings.hazardEnemies}
          label="Enemies get hurt too"
          testId="gs-hazard-enemies"
          onChange={(v) => update(`Enemies hurt by floors: ${v ? 'on' : 'off'}`, (s) => ({ ...s, hazardEnemies: v }))}
        />
      </div>
      <button className="mini-btn" onClick={() => update('Reset floors that hurt', (s) => ({ ...s, hazards: { ...DEFAULT_HAZARDS } }))}>
        <RotateCcw size={13} /> Reset
      </button>

      <h3 className="gs-sub">Exploding barrels</h3>
      <p className="muted">
        A barrel goes off when shot enough, or when another explosion reaches it. It hurts the player and enemies near it, and sets off other barrels.
      </p>
      <div className="gs-grid">
        {(
          [
            ['health', 'Health', 'How much damage it takes before it goes off.', 1, ''],
            ['damage', 'Blast damage', 'Damage right next to it; less further out.', 1, ''],
            ['radius', 'Blast size', 'How far the blast reaches, in map cells.', 0.5, 'cells'],
          ] as [keyof BarrelSettings, string, string, number, string][]
        ).map(([key, label, hint, step, suffix]) => (
          <label key={key} className="gs-field" data-tip={hint}>
            <span>{label}</span>
            <NumBox
              value={settings.barrels[key]}
              min={BARREL_LIMITS[key][0]}
              max={BARREL_LIMITS[key][1]}
              step={step}
              suffix={suffix || undefined}
              testId={`gs-barrel-${key}`}
              onChange={(v) => update(`Change barrel ${label.toLowerCase()}`, (s) => ({ ...s, barrels: { ...s.barrels, [key]: v } }))}
            />
          </label>
        ))}
      </div>
      <button className="mini-btn" onClick={() => update('Reset barrels', (s) => ({ ...s, barrels: { ...DEFAULT_BARRELS } }))}>
        <RotateCcw size={13} /> Reset
      </button>
    </div>
  );
}
