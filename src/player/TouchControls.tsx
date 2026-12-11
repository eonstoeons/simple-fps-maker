/**
 * On-screen controls for playing on a phone or tablet: drag on the stick side
 * to move (the stick appears under your thumb), drag on the other side to
 * look, and buttons to shoot, jump, use, reload and change weapons. Where
 * everything sits, how big and how see-through it is, and how sensitive it
 * feels come from a TouchLayout (the creator's, or the player's own).
 *
 * TouchLayoutEditor lets the creator (Game settings) or the player (options)
 * move the controls by dragging them and change the other settings.
 */
import { ArrowUpFromLine, Crosshair, Flashlight, FlashlightOff, Focus, Hand, Map as MapIcon, Pause, RefreshCw, Repeat, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ALL_WEAPON_IDS } from '../project/rules';
import { DEFAULT_TOUCH_POSITIONS, defaultTouchLayout, stickInput, touchPosition, type TouchButton, type TouchLayout } from '../project/touch';
import type { WeaponId } from '../project/types';
import type { Game } from '../runtime/game';
import { usePrefs } from './prefs';
import { WEAPONS } from '../runtime/weapons';

/** The stick's reach in pixels at size 1. */
const REACH = 52;
const BASE: Record<TouchButton, number> = { stick: 120, fire: 98, jump: 66, use: 60, reload: 54, switch: 52, weapons: 40, pause: 44, light: 50, aim: 58 };

export function vibrate(layout: TouchLayout, ms: number): void {
  if (layout.haptics && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(ms);
    } catch {
      /* not allowed here */
    }
  }
}

function place(layout: TouchLayout, b: TouchButton): CSSProperties {
  const p = touchPosition(layout, b);
  const s = BASE[b] * layout.size;
  return { left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: s, height: s, marginLeft: -s / 2, marginTop: -s / 2 };
}

/** The map button: beside the pause button, on the side towards the middle of the screen. */
function besidePause(layout: TouchLayout): CSSProperties {
  const p = touchPosition(layout, 'pause');
  const s = BASE.pause * layout.size;
  const gap = (p.x > 0.5 ? -1 : 1) * s * 1.25;
  return { left: `calc(${p.x * 100}% + ${gap}px)`, top: `${p.y * 100}%`, width: s, height: s, marginLeft: -s / 2, marginTop: -s / 2 };
}

const ICON: Record<Exclude<TouchButton, 'stick' | 'weapons'>, (size: number) => ReactNode> = {
  fire: (s) => <Crosshair size={s * 0.36} />,
  jump: (s) => <ArrowUpFromLine size={s * 0.38} />,
  use: (s) => <Hand size={s * 0.38} />,
  reload: (s) => <RefreshCw size={s * 0.38} />,
  switch: (s) => <Repeat size={s * 0.4} />,
  pause: (s) => <Pause size={s * 0.42} />,
  light: (s) => <Flashlight size={s * 0.4} />,
  aim: (s) => <Focus size={s * 0.42} />,
};

export function TouchControls({
  game,
  layout,
  allowJump,
  owned,
  weapon,
  onPause,
  onMap,
  torch,
  aim,
}: {
  game: React.RefObject<Game | null>;
  layout: TouchLayout;
  allowJump: boolean;
  owned: readonly WeaponId[];
  weapon: WeaponId;
  onPause: () => void;
  /** Open or close the automap: its button sits next to the pause button, wherever that is. */
  onMap?: () => void;
  /** The flashlight, when the game has one: its button shows whether it is on. */
  torch?: { on: boolean } | null;
  /** Aiming, when the weapon in hand can aim: hold the button (or tap it, when the game toggles aiming). */
  aim?: { can: boolean; on: boolean } | null;
}) {
  const [stick, setStick] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const [firing, setFiring] = useState(false);
  const pointers = useRef(new Map<number, { role: 'move' | 'look'; x: number; y: number; ox: number; oy: number }>());
  const prefs = usePrefs();
  /** The shoot and aim buttons are held down (so letting go can be done for them when the controls are hidden). */
  const fireHeld = useRef(false);
  const aimHeld = useRef(false);
  const reach = REACH * layout.size;

  // Hidden mid-press (a cutscene or story screen that ends by itself, the pause menu, Android's Back button): the finger
  // is lifted while nothing listens, so let go of what it held. Otherwise the player walks or shoots on alone.
  useEffect(() => {
    const held = pointers.current;
    return () => {
      const g = game.current;
      if (g && [...held.values()].some((p) => p.role === 'move')) {
        g.controls.forward = 0;
        g.controls.strafe = 0;
        g.controls.run = false;
      }
      if (g && fireHeld.current) g.controls.fire = false;
      if (aimHeld.current) g?.setAim('touch', false);
      held.clear();
      fireHeld.current = false;
      aimHeld.current = false;
    };
  }, [game]);

  useEffect(() => {
    const g = game.current;
    if (g) g.assist = { autoFire: layout.autoFire, aim: layout.aimAssist };
    return () => {
      if (g) g.assist = { autoFire: false, aim: false };
    };
  }, [game, layout.autoFire, layout.aimAssist]);

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const left = e.clientX < window.innerWidth / 2;
    const role = left !== layout.leftHanded ? 'move' : 'look';
    if (role === 'move' && [...pointers.current.values()].some((p) => p.role === 'move')) return;
    pointers.current.set(e.pointerId, { role, x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY });
    if (role === 'move') setStick({ x: e.clientX, y: e.clientY, dx: 0, dy: 0 });
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = pointers.current.get(e.pointerId);
    const g = game.current;
    if (!p || !g) return;
    if (p.role === 'look') {
      // LOOKS: the player's Look sensitivity on top of the layout's look speed.
      const k = 1.6 * layout.lookSpeed * (prefs.mouse / 100);
      g.addLook((e.clientX - p.x) * k, (e.clientY - p.y) * k);
      p.x = e.clientX;
      p.y = e.clientY;
      return;
    }
    let dx = e.clientX - p.ox;
    let dy = e.clientY - p.oy;
    const input = stickInput(dx, dy, reach, layout);
    g.controls.strafe = input.x;
    g.controls.forward = -input.y;
    g.controls.run = input.run;
    const len = Math.hypot(dx, dy);
    if (len > reach) {
      dx = (dx / len) * reach;
      dy = (dy / len) * reach;
    }
    setStick({ x: p.ox, y: p.oy, dx, dy });
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (p?.role === 'move') {
      setStick(null);
      const g = game.current;
      if (g) {
        g.controls.forward = 0;
        g.controls.strafe = 0;
        g.controls.run = false;
      }
    }
  };
  const setFire = (on: boolean) => {
    setFiring(on);
    fireHeld.current = on;
    if (on) vibrate(layout, 12);
    if (game.current) game.current.controls.fire = on;
  };
  /** A button that acts once when pressed (and does not start a look drag). */
  const tap = (fn: (g: Game) => void) => (e: React.PointerEvent) => {
    e.stopPropagation();
    vibrate(layout, 8);
    if (game.current) fn(game.current);
  };
  const btn = (b: Exclude<TouchButton, 'stick' | 'weapons'>, label: string, fn: (g: Game) => void, extra = '') => (
    <button className={`touch-btn ${b}${extra}`} style={place(layout, b)} aria-label={label} data-testid={`touch-${b}`} onPointerDown={tap(fn)}>
      {ICON[b](BASE[b] * layout.size)}
    </button>
  );
  const idle = place(layout, 'stick');

  return (
    <div
      className="touch-layer"
      data-testid="touch-controls"
      style={{ '--touch-opacity': layout.opacity } as CSSProperties}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      {stick ? (
        <div className="touch-stick" style={{ left: stick.x, top: stick.y, width: reach * 2.3, height: reach * 2.3, margin: -reach * 1.15 }}>
          <div className="touch-knob" style={{ transform: `translate(${stick.dx}px, ${stick.dy}px)` }} />
        </div>
      ) : (
        <div className="touch-stick idle" style={idle} aria-hidden>
          <div className="touch-knob" />
        </div>
      )}
      <span className={`touch-label ${layout.leftHanded ? 'right' : 'left'}`}>Drag to move</span>
      <span className={`touch-label ${layout.leftHanded ? 'left' : 'right'}`}>Drag to look</span>
      <button
        className={`touch-btn fire${firing ? ' held' : ''}`}
        style={place(layout, 'fire')}
        aria-label="Shoot"
        data-testid="touch-fire"
        onPointerDown={(e) => {
          e.stopPropagation();
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          setFire(true);
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          setFire(false);
        }}
        onPointerCancel={() => setFire(false)}
        onLostPointerCapture={() => setFire(false)}
      >
        {ICON.fire(BASE.fire * layout.size)}
      </button>
      {allowJump && btn('jump', 'Jump', (g) => g.jump())}
      {btn('use', 'Use: doors, switches and reading', (g) => g.use())}
      {btn('reload', 'Reload', (g) => g.reload())}
      {btn('switch', 'Next weapon', (g) => g.cycleWeapon(1))}
      {aim?.can && (
        <button
          className={`touch-btn aim${aim.on ? ' on' : ''}`}
          style={place(layout, 'aim')}
          aria-label="Aim"
          aria-pressed={aim.on}
          data-testid="touch-aim"
          onPointerDown={(e) => {
            e.stopPropagation();
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
            vibrate(layout, 8);
            aimHeld.current = true;
            game.current?.setAim('touch', true);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            aimHeld.current = false;
            game.current?.setAim('touch', false);
          }}
          onPointerCancel={() => {
            aimHeld.current = false;
            game.current?.setAim('touch', false);
          }}
          onLostPointerCapture={() => {
            aimHeld.current = false;
            game.current?.setAim('touch', false);
          }}
        >
          {ICON.aim(BASE.aim * layout.size)}
        </button>
      )}
      {torch && (
        <button
          className={`touch-btn light${torch.on ? ' on' : ''}`}
          style={place(layout, 'light')}
          aria-label={torch.on ? 'Flashlight: on (tap to turn off)' : 'Flashlight: off (tap to turn on)'}
          aria-pressed={torch.on}
          data-testid="touch-light"
          onPointerDown={tap((g) => g.toggleFlashlight())}
        >
          {torch.on ? <Flashlight size={BASE.light * layout.size * 0.4} /> : <FlashlightOff size={BASE.light * layout.size * 0.4} />}
        </button>
      )}
      <button
        className="touch-btn pause"
        style={place(layout, 'pause')}
        aria-label="Pause"
        data-testid="touch-pause"
        onPointerDown={(e) => {
          e.stopPropagation();
          onPause();
        }}
      >
        {ICON.pause(BASE.pause * layout.size)}
      </button>
      {onMap && (
        <button
          className="touch-btn pause"
          style={besidePause(layout)}
          aria-label="Map"
          data-testid="play-map-btn"
          onPointerDown={(e) => {
            e.stopPropagation();
            onMap();
          }}
        >
          <MapIcon size={BASE.pause * layout.size * 0.42} />
        </button>
      )}
      <WeaponRow layout={layout} owned={owned} weapon={weapon} onPick={(w) => game.current?.selectWeapon(w)} />
    </div>
  );
}

function WeaponRow({ layout, owned, weapon, onPick }: { layout: TouchLayout; owned: readonly WeaponId[]; weapon: WeaponId; onPick: (w: WeaponId) => void }) {
  const p = touchPosition(layout, 'weapons');
  const s = BASE.weapons * layout.size;
  const list = ALL_WEAPON_IDS.filter((w) => owned.includes(w));
  return (
    <div className="touch-weapons" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }} data-testid="touch-weapons">
      {list.map((w) => (
        <button
          key={w}
          className={`touch-weapon${w === weapon ? ' on' : ''}`}
          style={{ width: s * 1.6, height: s }}
          aria-label={WEAPONS[w].name}
          data-testid={`touch-weapon-${w}`}
          onPointerDown={(e) => {
            e.stopPropagation();
            onPick(w);
          }}
        >
          {WEAPONS[w].slot % 10}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- layout editor

const EDITABLE: { id: TouchButton; name: string }[] = [
  { id: 'stick', name: 'Move' },
  { id: 'fire', name: 'Shoot' },
  { id: 'jump', name: 'Jump' },
  { id: 'use', name: 'Use' },
  { id: 'reload', name: 'Reload' },
  { id: 'switch', name: 'Weapon' },
  { id: 'weapons', name: 'Weapons' },
  { id: 'pause', name: 'Pause' },
  { id: 'light', name: 'Light' },
  { id: 'aim', name: 'Aim' },
];

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  show,
  testId,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  show: (v: number) => string;
  testId: string;
}) {
  return (
    <label className="tle-slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} data-testid={testId} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="tle-value">{show(value)}</span>
    </label>
  );
}

function Toggle({ label, value, onChange, testId }: { label: string; value: boolean; onChange: (v: boolean) => void; testId: string }) {
  return (
    <label className="tle-toggle">
      <input type="checkbox" checked={value} data-testid={testId} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

/**
 * Full-screen: the controls drawn where they will be, to drag into place,
 * with the other settings in a panel. Changes apply straight away.
 */
export function TouchLayoutEditor({
  layout,
  onChange,
  onClose,
  title = 'On-screen controls',
}: {
  layout: TouchLayout;
  onChange: (l: TouchLayout) => void;
  onClose: () => void;
  title?: string;
}) {
  const areaRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: TouchButton; pointer: number } | null>(null);
  const [panel, setPanel] = useState(true);
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const set = (patch: Partial<TouchLayout>) => onChange({ ...layout, ...patch });

  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    const area = areaRef.current;
    if (!d || d.pointer !== e.pointerId || !area) return;
    const r = area.getBoundingClientRect();
    let x = Math.max(0.03, Math.min(0.97, (e.clientX - r.left) / r.width));
    const y = Math.max(0.04, Math.min(0.96, (e.clientY - r.top) / r.height));
    // Positions are stored right-handed; mirror back when editing left-handed.
    if (layout.leftHanded) x = 1 - x;
    set({ positions: { ...layout.positions, [d.id]: { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 } } });
  };

  return (
    <div className="tle" data-testid="touch-layout-editor" role="dialog" aria-label={title}>
      <div className="tle-area" ref={areaRef} onPointerMove={move} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}>
        <p className="tle-help">Drag the controls to where your thumbs rest.</p>
        {EDITABLE.map((b) => {
          const st = place(layout, b.id);
          return (
            <div
              key={b.id}
              className={`tle-item ${b.id}`}
              style={{ ...st, opacity: Math.max(0.35, layout.opacity) }}
              data-testid={`tle-${b.id}`}
              onPointerDown={(e) => {
                e.preventDefault();
                (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                drag.current = { id: b.id, pointer: e.pointerId };
              }}
            >
              <span>{b.name}</span>
            </div>
          );
        })}
      </div>
      <div className={`tle-panel${panel ? '' : ' folded'}`}>
        <div className="tle-head">
          <h3>{title}</h3>
          <button className="btn btn-small" onClick={() => setPanel(!panel)}>
            {panel ? 'Hide settings' : 'Settings'}
          </button>
        </div>
        {panel && (
          <div className="tle-body">
            <Slider label="Size" value={layout.size} min={0.6} max={1.6} step={0.05} show={pct} testId="tle-size" onChange={(v) => set({ size: v })} />
            <Slider
              label="See-through"
              value={layout.opacity}
              min={0.2}
              max={1}
              step={0.05}
              show={pct}
              testId="tle-opacity"
              onChange={(v) => set({ opacity: v })}
            />
            <Slider
              label="Look speed"
              value={layout.lookSpeed}
              min={0.3}
              max={3}
              step={0.05}
              show={(v) => `${v.toFixed(2)}×`}
              testId="tle-look"
              onChange={(v) => set({ lookSpeed: v })}
            />
            <Slider
              label="Stick throw"
              value={layout.moveSpeed}
              min={0.5}
              max={2}
              step={0.05}
              show={(v) => `${v.toFixed(2)}×`}
              testId="tle-move"
              onChange={(v) => set({ moveSpeed: v })}
            />
            <Slider
              label="Dead zone"
              value={layout.deadZone}
              min={0}
              max={0.4}
              step={0.01}
              show={pct}
              testId="tle-dead"
              onChange={(v) => set({ deadZone: v })}
            />
            <Toggle label="Left-handed (stick on the right)" value={layout.leftHanded} testId="tle-left" onChange={(v) => set({ leftHanded: v })} />
            <Toggle
              label="Shoot automatically at enemies under the crosshair"
              value={layout.autoFire}
              testId="tle-autofire"
              onChange={(v) => set({ autoFire: v })}
            />
            <Toggle label="Aim help (turn a little towards enemies)" value={layout.aimAssist} testId="tle-aim" onChange={(v) => set({ aimAssist: v })} />
            <Toggle label="Vibrate (phones that can)" value={layout.haptics} testId="tle-haptics" onChange={(v) => set({ haptics: v })} />
          </div>
        )}
        <div className="btn-row">
          <button className="btn" data-testid="tle-reset" onClick={() => onChange(defaultTouchLayout())}>
            <RotateCcw size={14} /> Reset
          </button>
          <button className="btn btn-primary" data-testid="tle-done" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

export { DEFAULT_TOUCH_POSITIONS };
