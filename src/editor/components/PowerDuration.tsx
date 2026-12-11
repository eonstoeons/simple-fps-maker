/**
 * PWR (owner spec, 2026-12-11): how long a power-up lasts, in one place for every window that sets it: the Power-ups
 * section of Game settings, a placed power-up's own properties, and the map and campaign generators' "Power-ups"
 * option (off by default; on, the same five durations, 30 seconds unless changed).
 */
import { DEFAULT_DURATION, DURATION_INFO, POWER_DURATIONS, type PowerDuration } from '../../project/powers';
import { Field, Segmented, Toggle } from './controls';

/**
 * The five durations as a drop-down. `value` null: another number of seconds (`custom`), shown as "Custom: N s" until
 * one of the five is picked. `inherit`: a first choice that means "as the game settings say" (a placed power-up).
 */
export function PowerDurationSelect({
  value,
  custom,
  inherit,
  onChange,
  testId,
}: {
  value: PowerDuration | null;
  custom?: number;
  inherit?: string;
  onChange: (d: PowerDuration | null) => void;
  testId: string;
}) {
  const shown = value ?? (inherit ? '' : 'custom');
  return (
    <select
      className="select"
      value={shown}
      data-testid={testId}
      onChange={(e) => {
        const v = e.target.value;
        if (v === '') onChange(null);
        else if (v !== 'custom') onChange(v as PowerDuration);
      }}
    >
      {inherit !== undefined && <option value="">{inherit}</option>}
      {POWER_DURATIONS.map((d) => (
        <option key={d} value={d} title={DURATION_INFO[d].hint}>
          {DURATION_INFO[d].name}
        </option>
      ))}
      {value === null && !inherit && <option value="custom">Custom: {custom ?? 0} s</option>}
    </select>
  );
}

/**
 * The generators' Power-ups option: off (the default: the map is made exactly as without it), or on with how long each
 * power-up placed lasts. `value` undefined: off.
 */
export function PowerGenField({
  value,
  onChange,
  testId,
}: {
  value: PowerDuration | undefined;
  onChange: (v: PowerDuration | undefined) => void;
  testId: string;
}) {
  return (
    <Field
      label="Power-ups"
      plain
      hint={
        value
          ? `Places a few power-ups where they help: before hard fights, in battles, off the main way for explorers. ${DURATION_INFO[value].hint}`
          : 'Off: no extra power-ups are placed.'
      }
    >
      <Toggle checked={!!value} label={value ? 'On' : 'Off'} testId={testId} onChange={(on) => onChange(on ? DEFAULT_DURATION : undefined)} />
      {value && (
        <div className="power-gen-lasts">
          <Segmented
            value={value}
            options={POWER_DURATIONS.map((d) => ({
              value: d,
              label: DURATION_INFO[d].name,
              tip: DURATION_INFO[d].hint,
            }))}
            onChange={(d) => onChange(d)}
            testId={`${testId}-lasts`}
            ariaLabel="How long each power-up lasts"
          />
        </div>
      )}
    </Field>
  );
}
