/**
 * Game settings → Aiming: aiming down the sights. On for new games (hold the
 * right mouse button or Q); "Hip-fire only" turns it off, the classic way. Every
 * weapon has its own aiming: whether it can aim, how it looks (sights or a
 * scope) and how close it brings things. Every ranged weapon aims as it comes.
 */
import { RotateCcw } from 'lucide-react';
import { AIM_LIMITS, AIM_STYLES, DEFAULT_AIM, defaultWeaponAim, type AimMode, type AimSettings, type AimStyle, type WeaponAim } from '../../project/aiming';
import { WEAPON_IDS } from '../../project/rules';
import { weaponThing } from '../../project/things';
import type { GameSettings, WeaponId } from '../../project/types';
import { store } from '../store';
import { Segmented, Toggle } from './controls';
import { NumBox } from './GameSettingsDialog';
import { SpriteThumb } from './SpriteThumb';
import { ControllerAssistSection } from './ControllerAssistSection';

const MODES: { value: AimMode; label: string }[] = [
  { value: 'off', label: 'Hip-fire only' },
  { value: 'hold', label: 'Hold to aim' },
  { value: 'toggle', label: 'Press to aim' },
];

export function AimingTab({ settings }: { settings: GameSettings }) {
  const aim = settings.aim;
  const update = (label: string, fn: (a: AimSettings) => AimSettings) => store.updateGameSettings(label, (s) => ({ ...s, aim: fn(s.aim) }));
  const setWeapon = (w: WeaponId, label: string, patch: Partial<WeaponAim>) =>
    store.updateGameSettings(label, (s) => ({
      ...s,
      weapons: { ...s.weapons, [w]: { ...s.weapons[w], aim: { ...(s.weapons[w].aim ?? defaultWeaponAim(w)), ...patch } } },
    }));
  const setAll = (on: boolean) =>
    store.updateGameSettings(on ? 'Every weapon can aim' : 'No weapon aims', (s) => {
      const weapons = { ...s.weapons };
      for (const w of WEAPON_IDS) {
        const d = defaultWeaponAim(w);
        // Melee weapons stay as they come: they have nothing to aim with.
        if (on && !d.on) continue;
        weapons[w] = { ...weapons[w], aim: { ...(weapons[w].aim ?? d), on } };
      }
      return { ...s, weapons };
    });
  const num = (label: string, key: keyof typeof AIM_LIMITS & keyof AimSettings, suffix: string, step: number, tip: string) => (
    <label className="gs-field" data-tip={tip}>
      <span>{label}</span>
      <NumBox
        value={aim[key] as number}
        min={AIM_LIMITS[key][0]}
        max={AIM_LIMITS[key][1]}
        step={step}
        suffix={suffix}
        testId={`gs-aim-${key}`}
        onChange={(v) => update(`Change aiming ${label.toLowerCase()}`, (a) => ({ ...a, [key]: v }))}
      />
    </label>
  );

  return (
    <div className="gs-body" data-testid="gs-aiming">
      <Segmented
        value={aim.mode}
        options={MODES}
        testId="gs-aim-mode"
        onChange={(v) => update(v === 'off' ? 'Hip-fire only' : 'Turn aiming on', (a) => ({ ...a, mode: v as AimMode }))}
      />
      <p className="muted">
        With aiming on, players hold the right mouse button or Q (the aim button on a phone, LT on a controller) to raise the weapon: the view zooms in, shots
        stray less and walking slows. Sniper rifles look through a scope. Hip-fire only is the classic way to play.
      </p>
      {aim.mode !== 'off' && (
        <>
          <h4 className="gs-sub">How aiming feels</h4>
          <div className="gs-grid">
            {num('Turning speed', 'sensitivity', '%', 5, '100%: turning feels the same as without zoom. Lower is finer.')}
            {num('Raise time', 'speed', 's', 0.01, 'Seconds to raise the weapon to aim.')}
            {num('Walking speed', 'slow', '%', 5, 'How fast the player walks while aiming.')}
            {num('Shots stray', 'spread', '%', 5, 'How far shots stray while aiming, compared with hip-fire. Lower is more accurate.')}
            {num('Scope sway', 'sway', '%', 5, 'How much a scope drifts. 0: perfectly steady.')}
            {num('Weapon to the middle', 'centre', '%', 5, 'For weapons without their own aiming picture: how far they move to the middle.')}
          </div>
          <Toggle
            checked={aim.breath}
            label="Hold Shift to steady a scope (for 3 seconds)"
            testId="gs-aim-breath"
            onChange={(v) => update(`Steady breath: ${v ? 'on' : 'off'}`, (a) => ({ ...a, breath: v }))}
          />
          <h4 className="gs-sub">Weapons</h4>
          <div className="gs-row-buttons">
            <button className="mini-btn" data-testid="gs-aim-all" onClick={() => setAll(true)}>
              Every weapon aims
            </button>
            <button className="mini-btn" data-testid="gs-aim-none" onClick={() => setAll(false)}>
              None
            </button>
          </div>
          <table className="gs-table" data-testid="gs-aim-weapons">
            <thead>
              <tr>
                <th />
                <th data-tip="This weapon can aim.">Aims</th>
                <th data-tip="How aiming looks.">Look</th>
                <th data-tip="How many times closer things look while aiming.">Zoom</th>
              </tr>
            </thead>
            <tbody>
              {WEAPON_IDS.map((w) => {
                const wa = settings.weapons[w].aim ?? defaultWeaponAim(w);
                const info = weaponThing(w);
                return (
                  <tr key={w} data-testid={`gs-aim-${w}`}>
                    <th>
                      <span className="gs-thing">
                        <SpriteThumb id={info.sprite} size={24} />
                        {info.name}
                      </span>
                    </th>
                    <td className="center">
                      <input
                        type="checkbox"
                        checked={wa.on}
                        data-testid={`gs-aim-${w}-on`}
                        onChange={(e) => setWeapon(w, `${info.name}: ${e.target.checked ? 'aims' : 'no aiming'}`, { on: e.target.checked })}
                      />
                    </td>
                    <td>
                      <select
                        value={wa.style}
                        disabled={!wa.on}
                        data-testid={`gs-aim-${w}-style`}
                        onChange={(e) => setWeapon(w, `${info.name} aiming look`, { style: e.target.value as AimStyle })}
                      >
                        {AIM_STYLES.map((s) => (
                          <option key={s.id} value={s.id} title={s.hint}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <NumBox
                        value={wa.zoom}
                        min={AIM_LIMITS.zoom[0]}
                        max={AIM_LIMITS.zoom[1]}
                        step={0.05}
                        suffix="×"
                        disabled={!wa.on}
                        testId={`gs-aim-${w}-zoom`}
                        onChange={(v) => setWeapon(w, `${info.name} zoom`, { zoom: v })}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
      <ControllerAssistSection settings={settings} />
      <button
        className="mini-btn"
        data-testid="gs-aim-reset"
        onClick={() =>
          store.updateGameSettings('Reset aiming', (s) => {
            const weapons = { ...s.weapons };
            for (const w of WEAPON_IDS) weapons[w] = { ...weapons[w], aim: defaultWeaponAim(w) };
            return { ...s, aim: { ...DEFAULT_AIM }, weapons };
          })
        }
      >
        <RotateCcw size={13} /> Reset aiming
      </button>
    </div>
  );
}
