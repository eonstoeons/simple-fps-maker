/**
 * On-screen controls for people PLAYING a game on a phone or tablet (not the
 * editor's touch editing). The creator decides whether a game has them and
 * sets the starting layout; players can change it in the game's options when
 * the creator allows. Positions are fractions of the screen (0–1), measured
 * for right-handed play; left-handed mode mirrors them.
 */

export type TouchButton = 'fire' | 'jump' | 'use' | 'reload' | 'switch' | 'pause' | 'weapons' | 'stick' | 'light' | 'aim';

export const TOUCH_BUTTONS: readonly { id: TouchButton; name: string }[] = [
  { id: 'stick', name: 'Move stick' },
  { id: 'fire', name: 'Shoot' },
  { id: 'jump', name: 'Jump' },
  { id: 'use', name: 'Use (doors, switches, reading)' },
  { id: 'reload', name: 'Reload' },
  { id: 'switch', name: 'Next weapon' },
  { id: 'weapons', name: 'Weapon buttons' },
  { id: 'pause', name: 'Pause' },
  { id: 'light', name: 'Flashlight (when the game has one)' },
  { id: 'aim', name: 'Aim (when the game has aiming)' },
];

/** Where each control sits by default (its centre, as fractions of the screen width and height). */
export const DEFAULT_TOUCH_POSITIONS: Record<TouchButton, { x: number; y: number }> = {
  stick: { x: 0.16, y: 0.72 },
  fire: { x: 0.86, y: 0.7 },
  jump: { x: 0.92, y: 0.46 },
  use: { x: 0.73, y: 0.83 },
  reload: { x: 0.72, y: 0.6 },
  switch: { x: 0.8, y: 0.47 },
  weapons: { x: 0.5, y: 0.93 },
  pause: { x: 0.95, y: 0.08 },
  light: { x: 0.64, y: 0.72 },
  aim: { x: 0.93, y: 0.27 },
};

export interface TouchLayout {
  /** Button size, 0.6 to 1.6 (1 = normal). */
  size: number;
  /** How see-through the controls are, 0.2 (faint) to 1 (solid). */
  opacity: number;
  /** Mirror everything: stick on the right, buttons on the left. */
  leftHanded: boolean;
  /** Look speed when dragging, 0.3 to 3. */
  lookSpeed: number;
  /** How far the stick must move for full speed, 0.5 (short throw) to 2. */
  moveSpeed: number;
  /** How far the stick moves before the player does, 0 to 0.4 of its reach. */
  deadZone: number;
  /** Shoot automatically while an enemy is under the crosshair. */
  autoFire: boolean;
  /** Turn slightly towards enemies near the crosshair. */
  aimAssist: boolean;
  /** Short vibrations on shooting and being hit, where the phone supports it. */
  haptics: boolean;
  /** Moved controls (only the ones the player or creator moved). */
  positions: Partial<Record<TouchButton, { x: number; y: number }>>;
}

export interface TouchSettings {
  /** auto: on for touch screens only; on: always shown; off: the game has no on-screen controls. */
  mode: 'auto' | 'on' | 'off';
  /** Players may switch the controls on or off and change their layout. */
  playerCanChange: boolean;
  /** The layout games start with. */
  layout: TouchLayout;
}

export function defaultTouchLayout(): TouchLayout {
  return {
    size: 1,
    opacity: 0.75,
    leftHanded: false,
    lookSpeed: 1,
    moveSpeed: 1,
    deadZone: 0.12,
    autoFire: false,
    aimAssist: true,
    haptics: true,
    positions: {},
  };
}

export function defaultTouchSettings(): TouchSettings {
  return { mode: 'auto', playerCanChange: true, layout: defaultTouchLayout() };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);

export function normalizeTouchLayout(raw: unknown): TouchLayout {
  const d = defaultTouchLayout();
  if (!isObj(raw)) return d;
  const positions: TouchLayout['positions'] = {};
  if (isObj(raw.positions))
    for (const b of TOUCH_BUTTONS) {
      const p = raw.positions[b.id];
      if (isObj(p)) positions[b.id] = { x: num(p.x, 0.02, 0.98, DEFAULT_TOUCH_POSITIONS[b.id].x), y: num(p.y, 0.02, 0.98, DEFAULT_TOUCH_POSITIONS[b.id].y) };
    }
  return {
    size: num(raw.size, 0.6, 1.6, d.size),
    opacity: num(raw.opacity, 0.2, 1, d.opacity),
    leftHanded: raw.leftHanded === true,
    lookSpeed: num(raw.lookSpeed, 0.3, 3, d.lookSpeed),
    moveSpeed: num(raw.moveSpeed, 0.5, 2, d.moveSpeed),
    deadZone: num(raw.deadZone, 0, 0.4, d.deadZone),
    autoFire: raw.autoFire === true,
    aimAssist: raw.aimAssist !== false,
    haptics: raw.haptics !== false,
    positions,
  };
}

export function normalizeTouchSettings(raw: unknown): TouchSettings {
  const r = isObj(raw) ? raw : {};
  return {
    mode: r.mode === 'on' || r.mode === 'off' ? r.mode : 'auto',
    playerCanChange: r.playerCanChange !== false,
    layout: normalizeTouchLayout(r.layout),
  };
}

/** Where a control goes on screen (fractions), after moving and left-handed mirroring. */
export function touchPosition(layout: TouchLayout, b: TouchButton): { x: number; y: number } {
  const p = layout.positions[b] ?? DEFAULT_TOUCH_POSITIONS[b];
  return layout.leftHanded ? { x: 1 - p.x, y: p.y } : p;
}

/** Stick input after the dead zone and throw: `dx, dy` in pixels from where the thumb went down, `reach` the stick's radius. */
export function stickInput(dx: number, dy: number, reach: number, layout: Pick<TouchLayout, 'deadZone' | 'moveSpeed'>): { x: number; y: number; run: boolean } {
  const len = Math.hypot(dx, dy);
  const full = reach * layout.moveSpeed;
  if (len < 1e-6 || len <= full * layout.deadZone) return { x: 0, y: 0, run: false };
  // Past the dead zone the speed grows from 0 to 1 over the rest of the throw.
  const amount = Math.min(1, (len - full * layout.deadZone) / (full * (1 - layout.deadZone)));
  return { x: (dx / len) * amount, y: (dy / len) * amount, run: len >= full * 0.95 };
}
