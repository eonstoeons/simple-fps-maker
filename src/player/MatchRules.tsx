/**
 * NET builder (the owner's request): a game's match rules for deathmatch, team deathmatch and horde, in plain words:
 * "Play to score: 20 or No limit", "Time limit", "Waves: 10 or Endless", and a few extras. The same fields are in
 * Game settings → Multiplayer (the game's defaults) and on the match setup screen (the host's choice for one match).
 */
import { useState } from 'react';
import {
  GOAL_HINTS,
  GOAL_NAMES,
  MP_LIMITS,
  TEAM_GOALS,
  type DeathmatchSettings,
  type HordeSettings,
  type MatchMode,
  type MatchRules,
  type MultiplayerSettings,
  type TeamSettings,
} from '../project/multiplayer';

export const matchRulesOf = (mp: MultiplayerSettings): MatchRules => structuredClone({ deathmatch: mp.deathmatch, team: mp.team, horde: mp.horde });

/** MPH: the team goals offered (a mode not yet finished can be left out here; a project already set to it keeps it). */
const GOALS_SHOWN: readonly string[] = ['kills', 'hill', 'points', 'flag'];

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.round(Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : lo)));

/**
 * QPL-1: a number box that keeps what is being typed. Emptied with Backspace it stays empty (it used to jump to the
 * lowest number, so typing 5 then gave 15); each number typed counts at once, kept within its limits; leaving the box
 * shows the number in use.
 */
function NumberBox({
  value,
  lim,
  testId,
  disabled,
  onChange,
}: {
  value: number;
  lim: readonly [number, number];
  testId: string;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      type="number"
      min={lim[0]}
      max={lim[1]}
      value={text ?? value}
      disabled={disabled}
      data-testid={testId}
      onChange={(e) => {
        const t = e.target.value;
        setText(t);
        if (t.trim() !== '' && Number.isFinite(Number(t))) onChange(clamp(Number(t), lim));
      }}
      onBlur={() => setText(null)}
      onKeyDown={(e) => e.stopPropagation()}
    />
  );
}

/** A number, or "No limit" (stored as 0). */
function Limit({
  label,
  value,
  lim,
  none,
  unit,
  testId,
  disabled,
  fallback,
  onChange,
}: {
  label: string;
  value: number;
  lim: readonly [number, number];
  none: string;
  unit?: string;
  testId: string;
  disabled?: boolean;
  /** The number to use when "No limit" is unticked. */
  fallback: number;
  onChange: (v: number) => void;
}) {
  const off = value === 0;
  return (
    <div className="mpx-rule">
      <span className="mpx-rule-label">{label}</span>
      {!off && <NumberBox value={value} lim={[Math.max(1, lim[0]), lim[1]]} testId={testId} disabled={disabled} onChange={onChange} />}
      {!off && unit && <span className="mpx-rule-unit">{unit}</span>}
      <label className="mpx-rule-none">
        <input type="checkbox" checked={off} disabled={disabled} data-testid={`${testId}-none`} onChange={(e) => onChange(e.target.checked ? 0 : fallback)} />
        {none}
      </label>
    </div>
  );
}

function Num({
  label,
  value,
  lim,
  unit,
  testId,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  lim: readonly [number, number];
  unit?: string;
  testId: string;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <label className="mpx-rule">
      <span className="mpx-rule-label">{label}</span>
      <NumberBox value={value} lim={lim} testId={testId} disabled={disabled} onChange={onChange} />
      {unit && <span className="mpx-rule-unit">{unit}</span>}
    </label>
  );
}

function Pick<T extends string>({
  label,
  value,
  options,
  testId,
  disabled,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  testId: string;
  disabled?: boolean;
  onChange: (v: T) => void;
}) {
  return (
    <label className="mpx-rule">
      <span className="mpx-rule-label">{label}</span>
      <select value={value} disabled={disabled} data-testid={testId} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

function Check({
  label,
  value,
  testId,
  disabled,
  onChange,
}: {
  label: string;
  value: boolean;
  testId: string;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="mpx-rule mpx-rule-check">
      <input type="checkbox" checked={value} disabled={disabled} data-testid={testId} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

/** Deathmatch or team: play to score, time limit, back after dying, spawn protection, start with, power-ups, a tie, balance. */
export function VersusRules<S extends DeathmatchSettings | TeamSettings>({
  value,
  team,
  prefix,
  disabled,
  onChange,
}: {
  value: S;
  team: boolean;
  prefix: string;
  disabled?: boolean;
  onChange: (v: S) => void;
}) {
  const set = (patch: Partial<TeamSettings>) => onChange({ ...value, ...patch });
  // MPH: team games: what the teams play for; the score to win is the goal's own (kills, points or captures).
  const tv = value as TeamSettings;
  const goal = team ? (tv.goal ?? 'kills') : 'kills';
  const field = goal === 'hill' ? 'hillScore' : goal === 'points' ? 'pointScore' : goal === 'flag' ? 'flagScore' : 'fragLimit';
  const limit = field === 'fragLimit' ? value.fragLimit : tv[field];
  return (
    <div className="mpx-rules" data-testid={`${prefix}-rules`}>
      {team && (
        <>
          <Pick
            label="Play for"
            value={goal}
            options={TEAM_GOALS.filter((g) => GOALS_SHOWN.includes(g) || g === goal).map((g) => [g, GOAL_NAMES[g]])}
            testId={`${prefix}-goal`}
            disabled={disabled}
            onChange={(g) => set({ goal: g })}
          />
          <p className="play-option-note" data-testid={`${prefix}-goal-note`}>
            {GOAL_HINTS[goal]}
          </p>
        </>
      )}
      <Limit
        label="Play to score"
        value={limit}
        lim={MP_LIMITS[field]}
        none="No limit"
        unit={goal === 'flag' ? 'captures' : goal === 'kills' ? 'kills' : 'points'}
        fallback={goal === 'hill' ? 100 : goal === 'points' ? 200 : goal === 'flag' ? 3 : team ? 30 : 20}
        testId={`${prefix}-score`}
        disabled={disabled}
        onChange={(n) => set({ [field]: n })}
      />
      <Limit
        label="Time limit"
        value={value.timeLimit}
        lim={MP_LIMITS.timeLimit}
        none="No limit"
        unit="minutes"
        fallback={10}
        testId={`${prefix}-time`}
        disabled={disabled}
        onChange={(timeLimit) => set({ timeLimit })}
      />
      {limit === 0 && value.timeLimit === 0 && (
        <p className="play-option-note" data-testid={`${prefix}-endless-note`}>
          The match goes on until the host ends it from the pause menu (Esc → End the match).
        </p>
      )}
      {value.timeLimit > 0 && (
        <Pick
          label="Tied when the time runs out"
          value={value.tie}
          options={[
            ['sudden', `Sudden death: the next ${goal === 'flag' ? 'capture' : goal === 'kills' ? 'kill' : 'point'} wins`],
            ['draw', 'A draw'],
          ]}
          testId={`${prefix}-tie`}
          disabled={disabled}
          onChange={(tie) => set({ tie })}
        />
      )}
      <Num
        label="Back after dying"
        value={value.respawnTime}
        lim={MP_LIMITS.respawnTime}
        unit="s"
        testId={`${prefix}-respawn`}
        disabled={disabled}
        onChange={(respawnTime) => set({ respawnTime })}
      />
      <Num
        label="Spawn protection (ends when you fire)"
        value={value.spawnProtection}
        lim={MP_LIMITS.spawnProtection}
        unit="s"
        testId={`${prefix}-protect`}
        disabled={disabled}
        onChange={(spawnProtection) => set({ spawnProtection })}
      />
      <Pick
        label="Start with"
        value={value.startWith}
        options={[
          ['start', 'The starting weapons'],
          ['pistol', 'A pistol only'],
          ['all', 'Every weapon (full ammo)'],
        ]}
        testId={`${prefix}-start-with`}
        disabled={disabled}
        onChange={(startWith) => set({ startWith })}
      />
      <Check label="Power-ups" value={value.powerups} testId={`${prefix}-powerups`} disabled={disabled} onChange={(powerups) => set({ powerups })} />
      {team && (
        <Check
          label="Auto-balance teams"
          value={(value as TeamSettings).autoBalance}
          testId={`${prefix}-balance`}
          disabled={disabled}
          onChange={(autoBalance) => set({ autoBalance })}
        />
      )}
    </div>
  );
}

/** Horde: waves or endless, refill between waves, tougher each wave, team lives. */
export function HordeRules({
  value,
  prefix,
  disabled,
  onChange,
}: {
  value: HordeSettings;
  prefix: string;
  disabled?: boolean;
  onChange: (v: HordeSettings) => void;
}) {
  const set = (patch: Partial<HordeSettings>) => onChange({ ...value, ...patch });
  return (
    <div className="mpx-rules" data-testid={`${prefix}-rules`}>
      <Limit
        label="Waves"
        value={value.waves}
        lim={MP_LIMITS.waves}
        none="Endless"
        unit="waves"
        fallback={10}
        testId={`${prefix}-waves`}
        disabled={disabled}
        onChange={(waves) => set({ waves })}
      />
      <Pick
        label="Refill between waves"
        value={value.refill}
        options={[
          ['none', 'Nothing'],
          ['ammo', 'Ammo'],
          ['all', 'Ammo and health'],
        ]}
        testId={`${prefix}-refill`}
        disabled={disabled}
        onChange={(refill) => set({ refill })}
      />
      <Num
        label="Enemies tougher each wave"
        value={value.toughen}
        lim={MP_LIMITS.toughen}
        unit="% health"
        testId={`${prefix}-toughen`}
        disabled={disabled}
        onChange={(toughen) => set({ toughen })}
      />
      <Limit
        label="Team lives (shared)"
        value={value.lives}
        lim={MP_LIMITS.lives}
        none="Unlimited"
        fallback={5}
        testId={`${prefix}-lives`}
        disabled={disabled}
        onChange={(lives) => set({ lives })}
      />
    </div>
  );
}

/** The rules for this mode (nothing for co-op). */
export function ModeRules({
  mode,
  value,
  prefix,
  disabled,
  onChange,
}: {
  mode: MatchMode;
  value: MatchRules;
  prefix: string;
  disabled?: boolean;
  onChange: (v: MatchRules) => void;
}) {
  if (mode === 'deathmatch')
    return (
      <VersusRules value={value.deathmatch} team={false} prefix={prefix} disabled={disabled} onChange={(deathmatch) => onChange({ ...value, deathmatch })} />
    );
  if (mode === 'team') return <VersusRules value={value.team} team prefix={prefix} disabled={disabled} onChange={(team) => onChange({ ...value, team })} />;
  if (mode === 'horde') return <HordeRules value={value.horde} prefix={prefix} disabled={disabled} onChange={(horde) => onChange({ ...value, horde })} />;
  return null;
}
