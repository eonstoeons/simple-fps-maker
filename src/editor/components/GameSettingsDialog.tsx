/**
 * Game settings: how each difficulty changes the game, every weapon's and
 * enemy's numbers, the player's starting ammunition, the creator's own sounds
 * and looks (GameMediaTabs.tsx). No code needed:
 * every number is a box with limits that keep the game playable.
 */
import { RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  AMMO_NAMES,
  AMMO_TYPES,
  DEFAULT_DIFFICULTY_LEVELS,
  DEFAULT_ENEMIES,
  DEFAULT_PLAYER,
  DEFAULT_WEAPONS,
  DIFFICULTIES,
  ENEMY_IDS,
  LIMITS,
  WEAPON_AMMO,
  WEAPON_IDS,
} from '../../project/rules';
import { enemyThing, weaponThing } from '../../project/things';
import type { Difficulty, DifficultyRules, EnemySettings, GameSettings, WeaponSettings } from '../../project/types';
import { store, useEditor } from '../store';
import { Modal } from './Dialogs';
import { Segmented, Toggle } from './controls';
import { SpriteThumb } from './SpriteThumb';
import { LooksTab, SoundsTab } from './GameMediaTabs';
import { TouchTab } from './TouchTab';
import { PowerupsTab } from './PowerupsTab';
import { MultiplayerTab } from './MultiplayerTab';
import { FlashlightTab } from './FlashlightTab';

type Tab = 'difficulty' | 'weapons' | 'enemies' | 'powerups' | 'player' | 'sounds' | 'looks' | 'touch' | 'multiplayer' | 'flashlight';

/** A number box that keeps its text while typing and saves on Enter or leaving it. */
export function NumBox({
  value,
  min,
  max,
  step = 1,
  onChange,
  testId,
  suffix,
  disabled,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  testId?: string;
  suffix?: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const v = Number(text);
    if (!Number.isFinite(v) || text.trim() === '') return setText(String(value));
    const c = Math.max(min, Math.min(max, Math.round(v / step) * step));
    const clean = Math.round(c * 1000) / 1000;
    setText(String(clean));
    if (clean !== value) onChange(clean);
  };
  return (
    <span className="numbox">
      <input
        inputMode="decimal"
        value={disabled ? '—' : text}
        disabled={disabled}
        data-testid={testId}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {suffix && <span className="numbox-suffix">{suffix}</span>}
    </span>
  );
}

const DIFF_ROWS: { key: keyof DifficultyRules; label: string; hint: string; suffix: string; lim: readonly [number, number] }[] = [
  { key: 'enemyHealth', label: 'Enemy health', hint: 'How much damage enemies take before they die.', suffix: '%', lim: LIMITS.percent },
  { key: 'enemyDamage', label: 'Enemy damage', hint: 'How hard enemies hit.', suffix: '%', lim: LIMITS.percent },
  { key: 'enemySpeed', label: 'Enemy speed', hint: 'How fast enemies move.', suffix: '%', lim: LIMITS.percent },
  { key: 'enemyAggression', label: 'Enemy aggression', hint: 'How quickly enemies react and how often they attack.', suffix: '%', lim: LIMITS.percent },
  { key: 'enemySight', label: 'Enemy sight', hint: 'How far enemies can see the player.', suffix: '%', lim: LIMITS.percent },
  {
    key: 'enemyCount',
    label: 'Enemies that appear',
    hint: 'Share of the enemies you placed that are in the game. Which ones are left out is always the same.',
    suffix: '%',
    lim: LIMITS.enemyCount,
  },
  {
    key: 'playerDamage',
    label: 'Damage the player takes',
    hint: "From everything: enemies, fireballs and the player's own rockets.",
    suffix: '%',
    lim: LIMITS.percent,
  },
  {
    key: 'startHealth',
    label: 'Starting health',
    hint: 'Health at the start of the game (health packs fill up to 100).',
    suffix: 'hp',
    lim: LIMITS.startHealth,
  },
  { key: 'startAmmo', label: 'Starting ammo', hint: 'Of the starting ammunition set on the Player tab.', suffix: '%', lim: LIMITS.percent },
  { key: 'healthPickups', label: 'Health pack strength', hint: 'How much each health pack heals (normally 25).', suffix: '%', lim: LIMITS.percent },
  { key: 'ammoPickups', label: 'Ammo pickup size', hint: 'How much ammunition each ammo pickup and weapon pickup gives.', suffix: '%', lim: LIMITS.percent },
  {
    key: 'pickupCount',
    label: 'Supplies that appear',
    hint: 'Share of the health packs, armor and ammo you placed that are in the game.',
    suffix: '%',
    lim: LIMITS.pickupCount,
  },
];

export function GameSettingsDialog({ tab: first }: { tab?: Tab }) {
  const settings = useEditor((s) => s.project?.settings);
  const [tab, setTab] = useState<Tab>(first ?? 'difficulty');
  const [diff, setDiff] = useState<Difficulty>(settings?.difficulty.default ?? 'medium');
  if (!settings) return null;
  const close = () => store.closeDialog();
  const update = (label: string, fn: (s: GameSettings) => GameSettings) => store.updateGameSettings(label, fn);
  const setLevel = (d: Difficulty, patch: Partial<DifficultyRules>, label: string) =>
    update(label, (s) => ({
      ...s,
      difficulty: { ...s.difficulty, levels: { ...s.difficulty.levels, [d]: { ...s.difficulty.levels[d], ...patch } } },
    }));
  const lv = settings.difficulty.levels[diff];

  return (
    <Modal
      title="Game settings"
      onClose={close}
      wide
      testId="game-settings"
      footer={
        <button className="btn btn-primary" data-testid="game-settings-done" onClick={close}>
          Done
        </button>
      }
    >
      <Segmented
        value={tab}
        testId="game-settings-tabs"
        options={[
          { value: 'difficulty', label: 'Difficulty' },
          { value: 'weapons', label: 'Weapons' },
          { value: 'enemies', label: 'Enemies' },
          { value: 'powerups', label: 'Power-ups' },
          { value: 'player', label: 'Player' },
          { value: 'flashlight', label: 'Flashlight' },
          { value: 'sounds', label: 'Sounds' },
          { value: 'looks', label: 'Looks' },
          { value: 'touch', label: 'Phone controls' },
          { value: 'multiplayer', label: 'Multiplayer' },
        ]}
        onChange={setTab}
      />

      {tab === 'difficulty' && (
        <div className="gs-body" data-testid="gs-difficulty">
          <div className="gs-row">
            <span className="gs-label">The game starts on</span>
            <Segmented
              value={settings.difficulty.default}
              testId="gs-default-difficulty"
              options={DIFFICULTIES.map((d) => ({ value: d, label: settings.difficulty.levels[d].name }))}
              onChange={(d) => update('Change starting difficulty', (s) => ({ ...s, difficulty: { ...s.difficulty, default: d } }))}
            />
          </div>
          <div className="gs-row">
            <Toggle
              checked={settings.difficulty.playerChooses}
              onChange={(on) =>
                update(on ? 'Let players choose difficulty' : 'Fix the difficulty', (s) => ({ ...s, difficulty: { ...s.difficulty, playerChooses: on } }))
              }
              label="Players choose the difficulty when they start"
              testId="gs-player-chooses"
            />
          </div>
          <p className="muted">
            {settings.difficulty.playerChooses
              ? 'Players pick one of the four at the start of your game.'
              : `Everyone plays on ${settings.difficulty.levels[settings.difficulty.default].name}. You can still test every difficulty from the pause menu.`}
          </p>
          <hr className="gs-rule" />
          <div className="gs-row">
            <span className="gs-label">Edit</span>
            <Segmented
              value={diff}
              testId="gs-edit-difficulty"
              options={DIFFICULTIES.map((d) => ({ value: d, label: settings.difficulty.levels[d].name }))}
              onChange={setDiff}
            />
          </div>
          <div className="gs-grid">
            <label className="gs-field wide">
              <span>Name</span>
              <input
                className="text-input"
                defaultValue={lv.name}
                key={`${diff}-name-${lv.name}`}
                maxLength={40}
                data-testid="gs-diff-name"
                onBlur={(e) =>
                  e.target.value.trim() && e.target.value.trim() !== lv.name && setLevel(diff, { name: e.target.value.trim() }, 'Rename difficulty')
                }
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
            </label>
            <label className="gs-field wide">
              <span>Description (shown to players)</span>
              <textarea
                className="text-input"
                rows={2}
                maxLength={300}
                defaultValue={lv.description}
                key={`${diff}-desc-${lv.description}`}
                data-testid="gs-diff-description"
                onBlur={(e) => e.target.value !== lv.description && setLevel(diff, { description: e.target.value }, 'Change difficulty description')}
              />
            </label>
            {DIFF_ROWS.map((r) => (
              <label key={r.key} className="gs-field" data-tip={r.hint}>
                <span>{r.label}</span>
                <NumBox
                  value={lv[r.key] as number}
                  min={r.lim[0]}
                  max={r.lim[1]}
                  suffix={r.suffix}
                  testId={`gs-diff-${r.key}`}
                  onChange={(v) => setLevel(diff, { [r.key]: v } as Partial<DifficultyRules>, `Change ${r.label.toLowerCase()} on ${lv.name}`)}
                />
              </label>
            ))}
          </div>
          <button className="mini-btn" data-testid="gs-diff-reset" onClick={() => setLevel(diff, { ...DEFAULT_DIFFICULTY_LEVELS[diff] }, `Reset ${lv.name}`)}>
            <RotateCcw size={13} /> Reset {lv.name} to the usual numbers
          </button>
        </div>
      )}

      {tab === 'weapons' && (
        <div className="gs-body" data-testid="gs-weapons">
          <table className="gs-table">
            <thead>
              <tr>
                <th />
                <th data-tip="Damage per bullet, shotgun pellet (7 per shot) or rocket.">Damage</th>
                <th data-tip="How many times a second it fires while the trigger is held.">Shots / s</th>
                <th data-tip="Rounds before it needs a reload.">Magazine</th>
                <th data-tip="Seconds a reload takes.">Reload</th>
                <th data-tip="How far a shot reaches, in map cells.">Range</th>
                <th data-tip="The player has it from the start of the game.">Start with</th>
              </tr>
            </thead>
            <tbody>
              {WEAPON_IDS.map((w) => {
                const ws = settings.weapons[w];
                const info = weaponThing(w);
                const set = (patch: Partial<WeaponSettings>, what: string) =>
                  update(`Change ${info.name.toLowerCase()} ${what}`, (s) => ({ ...s, weapons: { ...s.weapons, [w]: { ...s.weapons[w], ...patch } } }));
                const knife = w === 'knife';
                return (
                  <tr key={w} data-testid={`gs-weapon-${w}`}>
                    <th>
                      <span className="gs-thing">
                        <SpriteThumb id={info.sprite} size={28} />
                        {info.name}
                      </span>
                      <small>{WEAPON_AMMO[w] ? `uses ${AMMO_NAMES[WEAPON_AMMO[w]!].toLowerCase()}` : 'no ammo'}</small>
                    </th>
                    <td>
                      <NumBox
                        value={ws.damage}
                        min={LIMITS.weapon.damage[0]}
                        max={LIMITS.weapon.damage[1]}
                        testId={`gs-weapon-${w}-damage`}
                        onChange={(v) => set({ damage: v }, 'damage')}
                      />
                    </td>
                    <td>
                      <NumBox
                        value={ws.shotsPerSecond}
                        min={LIMITS.weapon.shotsPerSecond[0]}
                        max={LIMITS.weapon.shotsPerSecond[1]}
                        step={0.05}
                        testId={`gs-weapon-${w}-rate`}
                        onChange={(v) => set({ shotsPerSecond: v }, 'fire rate')}
                      />
                    </td>
                    <td>
                      <NumBox
                        value={ws.magazine}
                        min={LIMITS.weapon.magazine[0]}
                        max={LIMITS.weapon.magazine[1]}
                        disabled={knife}
                        testId={`gs-weapon-${w}-magazine`}
                        onChange={(v) => set({ magazine: v }, 'magazine')}
                      />
                    </td>
                    <td>
                      <NumBox
                        value={ws.reload}
                        min={LIMITS.weapon.reload[0]}
                        max={LIMITS.weapon.reload[1]}
                        step={0.05}
                        suffix="s"
                        disabled={knife}
                        testId={`gs-weapon-${w}-reload`}
                        onChange={(v) => set({ reload: v }, 'reload time')}
                      />
                    </td>
                    <td>
                      <NumBox
                        value={ws.range}
                        min={LIMITS.weapon.range[0]}
                        max={LIMITS.weapon.range[1]}
                        step={0.05}
                        testId={`gs-weapon-${w}-range`}
                        onChange={(v) => set({ range: v }, 'range')}
                      />
                    </td>
                    <td className="center">
                      <input
                        type="checkbox"
                        checked={ws.start}
                        data-testid={`gs-weapon-${w}-start`}
                        onChange={(e) => set({ start: e.target.checked }, e.target.checked ? 'at the start' : 'not at the start')}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="muted">If no weapon is ticked under "Start with", the player starts with the knife.</p>
          <button
            className="mini-btn"
            data-testid="gs-weapons-reset"
            onClick={() => update('Reset weapons', (s) => ({ ...s, weapons: structuredClone(DEFAULT_WEAPONS) }))}
          >
            <RotateCcw size={13} /> Reset every weapon
          </button>
        </div>
      )}

      {tab === 'enemies' && (
        <div className="gs-body" data-testid="gs-enemies">
          <table className="gs-table">
            <thead>
              <tr>
                <th />
                <th data-tip="How much damage it takes to kill.">Health</th>
                <th data-tip="Damage per hit (per bullet for the soldier, per fireball for the demon).">Damage</th>
                <th data-tip="Map cells per second. The player walks at 3.4 and runs at 5.6.">Speed</th>
                <th data-tip="0 to 100: how quickly it reacts and how often it attacks.">Aggression</th>
                <th data-tip="How far it can see the player, in map cells.">Sight</th>
              </tr>
            </thead>
            <tbody>
              {ENEMY_IDS.map((e) => {
                const es = settings.enemies[e];
                const info = enemyThing(e);
                const set = (patch: Partial<EnemySettings>, what: string) =>
                  update(`Change ${info.name.toLowerCase()} ${what}`, (s) => ({ ...s, enemies: { ...s.enemies, [e]: { ...s.enemies[e], ...patch } } }));
                return (
                  <tr key={e} data-testid={`gs-enemy-${e}`}>
                    <th>
                      <span className="gs-thing">
                        <SpriteThumb id={info.sprite} size={28} />
                        {info.name}
                      </span>
                    </th>
                    <td>
                      <NumBox
                        value={es.health}
                        min={LIMITS.enemy.health[0]}
                        max={LIMITS.enemy.health[1]}
                        testId={`gs-enemy-${e}-health`}
                        onChange={(v) => set({ health: v }, 'health')}
                      />
                    </td>
                    <td>
                      <NumBox
                        value={es.damage}
                        min={LIMITS.enemy.damage[0]}
                        max={LIMITS.enemy.damage[1]}
                        testId={`gs-enemy-${e}-damage`}
                        onChange={(v) => set({ damage: v }, 'damage')}
                      />
                    </td>
                    <td>
                      <NumBox
                        value={es.speed}
                        min={LIMITS.enemy.speed[0]}
                        max={LIMITS.enemy.speed[1]}
                        step={0.1}
                        testId={`gs-enemy-${e}-speed`}
                        onChange={(v) => set({ speed: v }, 'speed')}
                      />
                    </td>
                    <td>
                      <NumBox
                        value={es.aggression}
                        min={LIMITS.enemy.aggression[0]}
                        max={LIMITS.enemy.aggression[1]}
                        testId={`gs-enemy-${e}-aggression`}
                        onChange={(v) => set({ aggression: v }, 'aggression')}
                      />
                    </td>
                    <td>
                      <NumBox
                        value={es.sight}
                        min={LIMITS.enemy.sight[0]}
                        max={LIMITS.enemy.sight[1]}
                        testId={`gs-enemy-${e}-sight`}
                        onChange={(v) => set({ sight: v }, 'sight')}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="muted">
            These are the numbers on Medium; the Difficulty tab makes them stronger or weaker. A placed enemy can have its own numbers too (select it on the
            map).
          </p>
          <button
            className="mini-btn"
            data-testid="gs-enemies-reset"
            onClick={() => update('Reset enemies', (s) => ({ ...s, enemies: structuredClone(DEFAULT_ENEMIES) }))}
          >
            <RotateCcw size={13} /> Reset every enemy
          </button>
        </div>
      )}

      {tab === 'player' && (
        <div className="gs-body" data-testid="gs-player">
          <p className="muted">
            Spare ammunition the player starts the game with (on Medium; the Difficulty tab scales it). Magazines of starting weapons start full.
          </p>
          <div className="gs-grid">
            {AMMO_TYPES.map((a) => (
              <label key={a} className="gs-field">
                <span>{AMMO_NAMES[a]}</span>
                <NumBox
                  value={settings.player.startAmmo[a]}
                  min={LIMITS.startAmmo[0]}
                  max={LIMITS.startAmmo[1]}
                  testId={`gs-player-${a}`}
                  onChange={(v) =>
                    update(`Change starting ${AMMO_NAMES[a].toLowerCase()}`, (s) => ({
                      ...s,
                      player: { ...s.player, startAmmo: { ...s.player.startAmmo, [a]: v } },
                    }))
                  }
                />
              </label>
            ))}
          </div>
          <p className="muted">Starting health is set per difficulty. Health, weapons and ammo carry over from one map to the next; keys do not.</p>
          <h4 className="gs-sub">Moving</h4>
          <div className="gs-grid">
            <label className="gs-field">
              <span>Walking speed</span>
              <NumBox
                value={settings.player.walkSpeed}
                min={LIMITS.speed[0]}
                max={LIMITS.speed[1]}
                step={0.2}
                suffix=" cells/s"
                testId="gs-player-walk"
                onChange={(v) => update('Change walking speed', (s) => ({ ...s, player: { ...s.player, walkSpeed: v } }))}
              />
            </label>
            <label className="gs-field">
              <span>Running speed (Shift)</span>
              <NumBox
                value={settings.player.runSpeed}
                min={LIMITS.speed[0]}
                max={LIMITS.speed[1]}
                step={0.2}
                suffix=" cells/s"
                testId="gs-player-run"
                onChange={(v) => update('Change running speed', (s) => ({ ...s, player: { ...s.player, runSpeed: v } }))}
              />
            </label>
            <label className="gs-field">
              <span>Head bob</span>
              <NumBox
                value={settings.player.viewBob}
                min={LIMITS.viewBob[0]}
                max={LIMITS.viewBob[1]}
                suffix="%"
                testId="gs-player-bob"
                onChange={(v) => update('Change head bob', (s) => ({ ...s, player: { ...s.player, viewBob: v } }))}
              />
            </label>
          </div>
          <p className="muted">
            Speeds are in map cells per second (default {DEFAULT_PLAYER.walkSpeed} walking, {DEFAULT_PLAYER.runSpeed} running). Head bob is how much the view
            rises and falls with each step (0 turns it off); players can also switch it off in their options.
          </p>
          <button className="mini-btn" onClick={() => update('Reset player settings', (s) => ({ ...s, player: structuredClone(DEFAULT_PLAYER) }))}>
            <RotateCcw size={13} /> Reset
          </button>
        </div>
      )}
      {tab === 'powerups' && <PowerupsTab settings={settings} />}
      {tab === 'sounds' && <SoundsTab settings={settings} />}
      {tab === 'looks' && <LooksTab settings={settings} />}
      {tab === 'touch' && <TouchTab settings={settings} />}
      {tab === 'multiplayer' && <MultiplayerTab settings={settings} />}
      {tab === 'flashlight' && <FlashlightTab settings={settings} />}
    </Modal>
  );
}
