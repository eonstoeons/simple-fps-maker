/**
 * A weapon's feel (src/project/feel.ts): how it kicks, what it throws out and how it moves in the hands. Shared by
 * Game settings → Weapons (each weapon's "Feel…") and the Weapon Studio's Feel tab. It shows the weapon's feel as it
 * comes (its category's) with the creator's changes; only the changes are kept. A trace draws the view's kick over a
 * few shots with the game's own feel code, so what it shows is what the game does.
 */
import { RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  ACTION_KINDS,
  ACTION_NAMES,
  CASING_KINDS,
  CASING_NAMES,
  DISCHARGES,
  DISCHARGE_NAMES,
  EJECT_NAMES,
  EJECT_WHEN,
  FEEL_KINDS,
  FEEL_KIND_IDS,
  FEEL_LIMITS,
  RELOAD_MOVES,
  RELOAD_NAMES,
  feelChanges,
  feelKickDegrees,
  feelShot,
  feelStep,
  kindFeel,
  newFeelState,
  resolveFeel,
  type FeelGroup,
  type FeelKind,
  type FeelOverrides,
  type WeaponFeel,
} from '../../project/feel';
import { Stepper, Toggle } from './controls';

interface NumField {
  g: FeelGroup;
  key: string;
  label: string;
  tip: string;
  step: number;
  suffix?: string;
  /** Shown only under "More settings". */
  more?: boolean;
  /** Shown only for weapons that fire while fire is held (the climb). */
  auto?: boolean;
}

// prettier-ignore
const NUMBERS: NumField[] = [
  { g: 'recoil', key: 'up', label: 'Muzzle rise', tip: 'Degrees the muzzle rises each shot. The view follows part of it (View follows).', step: 0.1, suffix: '°' },
  { g: 'recoil', key: 'side', label: 'Sideways kick', tip: 'Degrees it kicks to the side each shot, leaning by Lean, varying by Variation.', step: 0.05, suffix: '°' },
  { g: 'recoil', key: 'recover', label: 'Settles in', tip: 'Seconds to settle back after a shot.', step: 0.01, suffix: 's' },
  { g: 'recoil', key: 'camera', label: 'View follows', tip: 'How much of the muzzle rise moves the view (and so the aim). 0: the view never kicks.', step: 1, suffix: '%' },
  { g: 'recoil', key: 'ads', label: 'Kick while aiming', tip: 'The kick while aiming down the sights, in percent of hip fire.', step: 5, suffix: '%' },
  { g: 'recoil', key: 'climb', label: 'Climb', tip: 'Held fire: degrees the aim climbs with each further shot of a string.', step: 0.01, suffix: '°', auto: true },
  { g: 'recoil', key: 'maxClimb', label: 'Climbs at most', tip: 'Held fire: the most the aim climbs.', step: 0.1, suffix: '°', auto: true },
  { g: 'recoil', key: 'kick', label: 'Weapon jumps', tip: 'How far the weapon picture jumps up each shot, in pixels of a 640 × 400 screen.', step: 0.5, suffix: 'px' },
  { g: 'recoil', key: 'back', label: 'Pushes back', tip: 'How far the weapon comes back towards the player each shot, in pixels.', step: 0.5, suffix: 'px' },
  { g: 'recoil', key: 'roll', label: 'Tilts', tip: 'Degrees the weapon picture tilts each shot.', step: 0.5, suffix: '°', more: true },
  { g: 'recoil', key: 'shake', label: 'Vibration', tip: 'How much the weapon picture shakes while firing (a minigun more as it spins).', step: 0.5, suffix: 'px', more: true },
  { g: 'recoil', key: 'bias', label: 'Lean', tip: '−100: the sideways kicks and the climb lean left; 100: right; 0: either way.', step: 5, more: true },
  { g: 'recoil', key: 'random', label: 'Variation', tip: 'How much each shot differs from the last (0: all the same). The same shots always give the same kicks.', step: 5, suffix: '%', more: true },
  { g: 'recoil', key: 'smooth', label: 'Kick takes', tip: 'Seconds the kick takes to reach its peak (0: at once).', step: 0.01, suffix: 's', more: true },
  { g: 'recoil', key: 'damping', label: 'Damping', tip: 'How quickly the weapon stops bouncing as it comes back (low: it wobbles; high: it eases back).', step: 5, suffix: '%', more: true },
  { g: 'recoil', key: 'intensity', label: 'Overall', tip: 'All of the kick, in percent.', step: 5, suffix: '%', more: true },
  { g: 'recoil', key: 'hip', label: 'From the hip', tip: 'The kick when not aiming, in percent.', step: 5, suffix: '%', more: true },
  { g: 'recoil', key: 'scope', label: 'Through a scope', tip: 'The kick through a scope, in percent of aiming.', step: 5, suffix: '%', more: true },
  { g: 'recoil', key: 'adsRecover', label: 'Settles faster aiming', tip: 'While aiming it settles this much faster, in percent.', step: 5, suffix: '%', more: true },
  { g: 'recoil', key: 'move', label: 'Strays moving', tip: 'Shots stray this much more while moving, in percent of its spread (0: no change).', step: 5, suffix: '%', more: true },
  { g: 'recoil', key: 'air', label: 'Strays in the air', tip: 'Shots stray this much more while in the air, in percent of its spread (0: no change).', step: 5, suffix: '%', more: true },
  { g: 'casing', key: 'delay', label: 'Comes out after', tip: 'Seconds after the shot (worked action) or into the reload.', step: 0.01, suffix: 's' },
  { g: 'casing', key: 'speed', label: 'Thrown out', tip: 'How fast it flies out sideways, cells a second.', step: 0.05, more: true },
  { g: 'casing', key: 'lift', label: 'Thrown up', tip: 'How fast it flies up, cells a second.', step: 0.05, more: true },
  { g: 'casing', key: 'dir', label: 'Direction', tip: 'Degrees: 0 straight out to the side, more back past the shoulder, less forward.', step: 5, suffix: '°', more: true },
  { g: 'casing', key: 'x', label: 'Port right', tip: 'Where the ejection port is: right of the eye, in cells.', step: 0.01, more: true },
  { g: 'casing', key: 'y', label: 'Port down', tip: 'Below the eye, in cells.', step: 0.01, more: true },
  { g: 'casing', key: 'z', label: 'Port forward', tip: 'In front of the eye, in cells.', step: 0.01, more: true },
  { g: 'casing', key: 'spin', label: 'Tumble', tip: 'How fast it tumbles, in percent.', step: 10, suffix: '%', more: true },
  { g: 'casing', key: 'gravity', label: 'Gravity', tip: 'Percent of normal gravity.', step: 10, suffix: '%', more: true },
  { g: 'casing', key: 'bounce', label: 'Bounce', tip: 'How much speed a bounce keeps, in percent.', step: 5, suffix: '%', more: true },
  { g: 'casing', key: 'life', label: 'Lies for', tip: 'Seconds it lies on the floor before it goes.', step: 0.5, suffix: 's', more: true },
  { g: 'casing', key: 'max', label: 'At most', tip: 'The most of its cases about at once (the oldest goes).', step: 1, more: true },
  { g: 'handling', key: 'weight', label: 'Weight', tip: 'Heavier weapons swing further and lag more (100: a rifle).', step: 5, suffix: '%' },
  { g: 'handling', key: 'walk', label: 'Walking sway', tip: 'In percent of the usual weapon bob.', step: 5, suffix: '%', more: true },
  { g: 'handling', key: 'run', label: 'Running', tip: 'How far it is carried low and aside while running, in percent.', step: 5, suffix: '%', more: true },
  { g: 'handling', key: 'idle', label: 'Breathing', tip: 'Its movement standing still, in percent.', step: 5, suffix: '%', more: true },
  { g: 'handling', key: 'jump', label: 'Jumping', tip: 'Its movement in the air, in percent.', step: 5, suffix: '%', more: true },
  { g: 'handling', key: 'land', label: 'Landing', tip: 'How far it dips on a hard landing, in percent.', step: 5, suffix: '%', more: true },
  { g: 'handling', key: 'turn', label: 'Lags on turns', tip: 'How far it lags behind when the player turns, in percent.', step: 5, suffix: '%', more: true },
  { g: 'handling', key: 'ads', label: 'Sway aiming', tip: 'Movement left while aiming down the sights, in percent.', step: 5, suffix: '%', more: true },
  { g: 'action', key: 'cycle', label: 'Action takes', tip: 'Seconds the pump, bolt or lever movement takes after a shot (0: none).', step: 0.05, suffix: 's', more: true },
  { g: 'bow', key: 'pull', label: 'Comes back drawn', tip: 'Pixels the bow comes back towards the player as it is drawn.', step: 1, suffix: 'px' },
  { g: 'bow', key: 'tension', label: 'Tremble drawn', tip: 'How much a full draw trembles, in percent.', step: 5, suffix: '%' },
  { g: 'bow', key: 'hold', label: 'Steady for', tip: 'Seconds a full draw stays steady before it shakes more (0: it never does).', step: 0.5, suffix: 's' },
  { g: 'bow', key: 'snap', label: 'Release snap', tip: 'Pixels the weapon is thrown forward as the string snaps back.', step: 1, suffix: 'px' },
  { g: 'bow', key: 'recover', label: 'Settles after', tip: 'Seconds to settle after the release.', step: 0.05, suffix: 's', more: true },
];

const GROUP_NAMES: Record<FeelGroup, string> = {
  recoil: 'Recoil',
  casing: 'Cases and what it gives off',
  handling: 'In the hands',
  action: 'Action and reload',
  bow: 'Drawing and release',
};

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export interface FeelEditorProps {
  /** The weapon's feel as it comes (its category's, its own numbers). */
  base: WeaponFeel;
  /** The creator's changes (absent: none). */
  over?: FeelOverrides;
  /** The category its feel comes from (named in the presets). */
  kind: FeelKind;
  onChange: (next: FeelOverrides | undefined, what: string) => void;
  testId: string;
  /** Seconds between shots (the trace). */
  rate: number;
  /** It fires while fire is held (the climb is offered). */
  auto: boolean;
  /** A bow or crossbow (drawing and release are offered). */
  archery: boolean;
  /** Fields the caller shows elsewhere (the Weapon Studio's Numbers tab), as "group.key". */
  hide?: readonly string[];
}

/** The view's kick over a few shots, worked out by the game's own feel code: degrees up, every 1/60 s. */
export function feelTrace(feel: WeaponFeel, rate: number, auto: boolean): number[] {
  const st = newFeelState();
  st.seed = 7;
  const shots = auto ? Math.max(3, Math.min(30, Math.round(1.2 / Math.max(0.02, rate)))) : 3;
  const gap = auto ? rate : Math.max(rate, 0.35);
  const out: number[] = [];
  let next = 0;
  let fired = 0;
  // Long enough for every shot and the settling after the last (at most 4 s).
  const end = Math.min(4, gap * (shots - 1) + Math.max(0.6, feel.recoil.recover * 3));
  for (let t = 0; t < end; t += 1 / 60) {
    if (fired < shots && t >= next - 1e-9) {
      feelShot(st, feel, { aim: 0, scoped: false, camera: 1, motion: 1 });
      fired++;
      next += gap;
    }
    feelStep(st, feel, 1 / 60);
    out.push(feelKickDegrees(st).up);
  }
  return out;
}

export function FeelEditor({ base, over, kind, onChange, testId, rate, auto, archery, hide = [] }: FeelEditorProps) {
  const [more, setMore] = useState(false);
  const full = useMemo(() => resolveFeel(base, over), [base, over]);
  const trace = useMemo(() => feelTrace(full, rate, auto), [full, rate, auto]);
  const peak = Math.max(0.01, ...trace);
  const set = (g: FeelGroup, key: string, v: unknown, what: string) => {
    const next = structuredClone(full) as unknown as Record<string, Record<string, unknown>>;
    next[g][key] = typeof v === 'number' ? r3(v) : v;
    onChange(feelChanges(base, next as unknown as WeaponFeel), what);
  };
  const groups: FeelGroup[] = archery ? ['recoil', 'handling', 'action', 'bow'] : ['recoil', 'casing', 'handling', 'action'];
  const shown = (f: NumField) =>
    (more || !f.more) && (auto || !f.auto) && !hide.includes(`${f.g}.${f.key}`) && !(f.g === 'casing' && full.casing.kind === 'none');
  const num = (f: NumField) => {
    const lim = (FEEL_LIMITS[f.g] as Record<string, readonly [number, number]>)[f.key];
    const v = (full[f.g] as unknown as Record<string, number>)[f.key];
    const changed = v !== (base[f.g] as unknown as Record<string, number>)[f.key];
    return (
      <label key={`${f.g}.${f.key}`} data-tip={f.tip} className={changed ? 'feel-changed' : undefined}>
        <span>{f.label}</span>
        <Stepper
          value={v}
          min={lim[0]}
          max={lim[1]}
          step={f.step}
          suffix={f.suffix}
          testId={`${testId}-${f.g}-${f.key}`}
          onChange={(x) => set(f.g, f.key, x, f.label.toLowerCase())}
        />
      </label>
    );
  };
  const pick = <T extends string>(g: FeelGroup, key: string, label: string, tip: string, values: readonly T[], names: Record<T, string>) => (
    <label key={`${g}.${key}`} data-tip={tip}>
      <span>{label}</span>
      <select
        className="select"
        value={(full[g] as unknown as Record<string, string>)[key]}
        onChange={(e) => set(g, key, e.target.value, label.toLowerCase())}
        data-testid={`${testId}-${g}-${key}`}
      >
        {values.map((v) => (
          <option key={v} value={v}>
            {names[v]}
          </option>
        ))}
      </select>
    </label>
  );
  const W = 240;
  const H = 54;
  const path = trace.map((v, i) => `${i ? 'L' : 'M'}${((i / (trace.length - 1)) * W).toFixed(1)},${(H - 4 - (v / peak) * (H - 10)).toFixed(1)}`).join(' ');
  return (
    <div className="feel-editor" data-testid={testId}>
      <div className="feel-head">
        <label data-tip="Start from another kind of weapon's feel (your changes are replaced).">
          <span className="muted">Feels like</span>{' '}
          <select
            className="select"
            value=""
            onChange={(e) => {
              const k = e.target.value as FeelKind | '';
              if (k) onChange(feelChanges(base, kindFeel(k)), `feel (${FEEL_KINDS[k].name.toLowerCase()})`);
            }}
            data-testid={`${testId}-preset`}
          >
            <option value="">{over ? `${FEEL_KINDS[kind].name}, changed` : `${FEEL_KINDS[kind].name} (as it comes)`}</option>
            {FEEL_KIND_IDS.filter((k) => k !== 'melee' && k !== 'thrown').map((k) => (
              <option key={k} value={k}>
                {FEEL_KINDS[k].name}
              </option>
            ))}
          </select>
        </label>
        <Toggle checked={more} onChange={setMore} label="More settings" testId={`${testId}-more`} />
        {over && (
          <button className="mini-btn" onClick={() => onChange(undefined, 'feel back as it comes')} data-testid={`${testId}-reset`}>
            <RotateCcw size={13} /> As it comes
          </button>
        )}
      </div>
      <figure className="feel-trace" data-testid={`${testId}-trace`} data-peak={Math.round(peak * 100) / 100}>
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`The view's kick over ${auto ? 'held fire' : 'three shots'}: at most ${peak.toFixed(2)} degrees`}
        >
          <line x1={0} y1={H - 4} x2={W} y2={H - 4} className="feel-trace-axis" />
          <path d={path} className="feel-trace-line" />
        </svg>
        <figcaption className="muted">
          The view's kick, {auto ? 'fire held' : 'three shots'}: at most {peak.toFixed(2)}° (as the game plays it, before aiming, the game's view-kick switch
          and the player's calm-screen choice).
        </figcaption>
      </figure>
      {groups.map((g) => {
        const fields = NUMBERS.filter((f) => f.g === g && shown(f));
        const picks =
          g === 'casing'
            ? [
                pick('casing', 'kind', 'Throws out', 'What comes out of the weapon.', CASING_KINDS, CASING_NAMES),
                ...(full.casing.kind === 'none'
                  ? []
                  : [pick('casing', 'when', 'When', 'On each shot, when the action is worked, or at the reload.', EJECT_WHEN, EJECT_NAMES)]),
                pick(
                  'casing',
                  'discharge',
                  'Each shot gives off',
                  'Besides a case: sparks, embers, steam from a vent, magic sparkles, powder smoke.',
                  DISCHARGES,
                  DISCHARGE_NAMES,
                ),
              ]
            : g === 'action'
              ? [
                  pick('action', 'action', 'Action', 'The movement after a shot when its pictures do not show it.', ACTION_KINDS, ACTION_NAMES),
                  pick('action', 'reload', 'Reload', 'How a reload moves the weapon.', RELOAD_MOVES, RELOAD_NAMES),
                ]
              : [];
        const toggles =
          g === 'casing' && more && full.casing.kind !== 'none'
            ? [
                <label key="sound" data-tip="A metallic clink as it lands.">
                  <span>Clinks</span>
                  <input
                    type="checkbox"
                    checked={full.casing.sound}
                    onChange={(e) => set('casing', 'sound', e.target.checked, 'case sound')}
                    data-testid={`${testId}-casing-sound`}
                  />
                </label>,
              ]
            : [];
        if (!fields.length && !picks.length) return null;
        return (
          <fieldset key={g} className="feel-group" data-testid={`${testId}-${g}`}>
            <legend>{GROUP_NAMES[g]}</legend>
            <div className="gs-archery-grid">
              {picks}
              {fields.map(num)}
              {toggles}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
