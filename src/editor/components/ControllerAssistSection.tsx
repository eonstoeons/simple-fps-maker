/**
 * Game settings → Aiming → Controller aim assist (Controller support spec, 2026-12-10): whether the game has aim assist
 * for controllers, how it starts and what it does. Players can turn it off (or on, when it starts off) and change its
 * strength in the game's options; "None in this game" takes it away. The mouse gets it only when ticked here.
 */
import { RotateCcw } from 'lucide-react';
import { ASSIST_MODES, controllerOf, DEFAULT_CONTROLLER, type AssistMode, type ControllerSettings } from '../../project/controller';
import type { GameSettings } from '../../project/types';
import { store } from '../store';
import { Segmented, Toggle } from './controls';
import { NumBox } from './GameSettingsDialog';

export function ControllerAssistSection({ settings }: { settings: GameSettings }) {
  const c = controllerOf(settings);
  const update = (label: string, patch: Partial<ControllerSettings>) =>
    store.updateGameSettings(label, (s) => ({ ...s, controller: { ...controllerOf(s), ...patch } }));
  return (
    <section className="gs-group" data-testid="gs-controller">
      <h4 className="gs-sub">Controller aim assist</h4>
      <p className="muted">
        Helps players on a controller: turning slows a little as the crosshair comes near an enemy in sight. It never snaps or fights the player. Only enemies
        count: not friends, animals, pickups or scenery.
      </p>
      <Segmented
        value={c.aimAssist}
        options={ASSIST_MODES.map((m) => ({ value: m.value, label: m.label }))}
        testId="gs-controller-assist"
        onChange={(v) => update(v === 'off' ? 'No aim assist' : 'Change aim assist', { aimAssist: v as AssistMode })}
      />
      {c.aimAssist !== 'off' && (
        <>
          <label className="gs-field" data-tip="How strong it starts: players can change it in the game's options.">
            <span>Strength</span>
            <NumBox
              value={c.strength}
              min={0}
              max={100}
              step={5}
              suffix="%"
              testId="gs-controller-strength"
              onChange={(v) => update('Change aim assist strength', { strength: v })}
            />
          </label>
          <Toggle
            label="Slow down near an enemy"
            checked={c.slowdown}
            testId="gs-controller-slowdown"
            onChange={(v) => update(v ? 'Aim assist slows near enemies' : 'Aim assist does not slow near enemies', { slowdown: v })}
          />
          <Toggle
            label="Gentle friction while on an enemy"
            checked={c.friction}
            testId="gs-controller-friction"
            onChange={(v) => update(v ? 'Aim assist friction on' : 'Aim assist friction off', { friction: v })}
          />
          <Toggle
            label="Follow moving enemies a little (while the player moves or turns)"
            checked={c.rotation}
            testId="gs-controller-rotation"
            onChange={(v) => update(v ? 'Aim assist follows moving enemies' : 'Aim assist does not follow', { rotation: v })}
          />
          <Toggle
            label="Give mouse aiming the slowdown and friction too"
            checked={c.mouse}
            testId="gs-controller-mouse"
            onChange={(v) => update(v ? 'Aim assist for the mouse' : 'No aim assist for the mouse', { mouse: v })}
          />
        </>
      )}
      <button
        className="mini-btn"
        data-testid="gs-controller-reset"
        onClick={() => store.updateGameSettings('Reset controller aim assist', (s) => ({ ...s, controller: { ...DEFAULT_CONTROLLER } }))}
      >
        <RotateCcw size={13} /> Reset aim assist
      </button>
    </section>
  );
}
