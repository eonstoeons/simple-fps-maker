/**
 * Building with a controller: the buttons and sticks read as jobs (padBuildControls.ts lists them in words), and the
 * sticks as camera moves. Pure, with no page and no editor in it, so it is tested on its own (padBuild.test.ts).
 *
 * The camera's units are the 3D view's (camera.ts): cells across, height steps up, radians for the way it looks.
 */
import { PAD_BUTTONS, stick } from '../../player/gamepad';
import { FAST, FLY_SPEED, PITCH_LIMIT, type ViewCamera } from '../view3d/camera';
import { UNIT } from '../../runtime/mesh';

const B = PAD_BUTTONS;

/** A job a button does. */
export type BuildAction =
  | 'use' // RT pressed: the tool at the crosshair (a drag tool starts drawing)
  | 'use-end' // RT let go: a drag finishes
  | 'erase'
  | 'grab' // pick up / put down
  | 'cancel'
  | 'copy'
  | 'turn'
  | 'tool-next'
  | 'tool-prev'
  | 'item-next'
  | 'item-prev'
  | 'undo'
  | 'redo'
  | 'build'
  | 'snap'
  | 'play'
  | 'menu';

/** What one controller held at the last read, and what its View button and fast flying are doing. */
export interface PadMemory {
  /** Buttons down at the last read (empty: not read yet; what it holds at the first read is not a press). */
  down: boolean[];
  /** View is held and another button was pressed with it (a combination): letting go of View is not Undo then. */
  viewUsed: boolean;
  /** Flying fast (L3), until the stick is let go. */
  fast: boolean;
}

export const freshMemory = (): PadMemory => ({ down: [], viewUsed: false, fast: false });

export interface PadRead {
  actions: BuildAction[];
  /** -1 … 1 each: forward (stick up), sideways (right), up (RB) or down (LB). */
  move: { forward: number; strafe: number; rise: number; fast: boolean };
  /** The right stick, dead zone taken off and curved (small tilts turn finely): -1 … 1 each. */
  look: { x: number; y: number };
  /** Anything pressed or pushed (the crosshair shows while the controller is the last thing used). */
  active: boolean;
  /** RT is held (a drag goes on). */
  using: boolean;
}

/** View + this button: its second job. */
const WITH_VIEW: Partial<Record<number, BuildAction>> = { [B.a]: 'redo', [B.y]: 'build', [B.x]: 'play' };
/** PADC: the tool and item steps, with View held, when the D-pad moves the cursor (building on your own). */
const DPAD_STEPS: Partial<Record<number, BuildAction>> = { [B.right]: 'tool-next', [B.left]: 'tool-prev', [B.up]: 'item-next', [B.down]: 'item-prev' };
const DPAD = new Set<number>([B.up, B.down, B.left, B.right]);
/** Each button's own job when pressed. */
const ON_PRESS: Partial<Record<number, BuildAction>> = {
  [B.rt]: 'use',
  [B.lt]: 'erase',
  [B.a]: 'grab',
  [B.b]: 'cancel',
  [B.x]: 'copy',
  [B.y]: 'turn',
  [B.right]: 'tool-next',
  [B.left]: 'tool-prev',
  [B.up]: 'item-next',
  [B.down]: 'item-prev',
  [B.r3]: 'snap',
  [B.start]: 'menu',
};

/** A stick's curve, as the game's look (gamepad.ts): small tilts turn finely, full tilt fast. */
const curve = (v: { x: number; y: number; m: number }) => {
  if (!v.m) return { x: 0, y: 0 };
  const k = Math.pow(v.m, 1.6) / v.m;
  return { x: v.x * k, y: v.y * k };
};

/**
 * Read a controller once (a frame): `buttons` down now (triggers past half way count), `axes` its sticks.
 * `deadZone` in percent (the player's controller settings). Updates `mem`.
 * `dpadCursor` (PADC, building on your own): the D-pad is the cursor's (PadCursor.tsx), so alone it does no job here;
 * with View held it steps the tool and the item. Without it (Build together) the D-pad steps them, as before.
 */
export function readBuildPad(buttons: readonly boolean[], axes: readonly number[], mem: PadMemory, deadZone: number, opts: { dpadCursor?: boolean } = {}): PadRead {
  const first = mem.down.length === 0;
  const was = (i: number) => (first ? !!buttons[i] : !!mem.down[i]);
  const down = (i: number) => !!buttons[i];
  const pressed = (i: number) => down(i) && !was(i);
  const actions: BuildAction[] = [];

  // View: with A, X or Y its second jobs; pressed and let go alone, Undo.
  if (pressed(B.back)) mem.viewUsed = false;
  const viewHeld = down(B.back);
  for (let i = 0; i < Math.max(buttons.length, 17); i++) {
    if (!pressed(i) || i === B.back) continue;
    const combo = viewHeld ? (WITH_VIEW[i] ?? (opts.dpadCursor ? DPAD_STEPS[i] : undefined)) : undefined;
    if (combo) {
      actions.push(combo);
      mem.viewUsed = true;
      continue;
    }
    if (viewHeld) mem.viewUsed = true;
    if (opts.dpadCursor && DPAD.has(i)) continue;
    const job = ON_PRESS[i];
    if (job) actions.push(job);
  }
  if (!first && was(B.back) && !viewHeld) {
    if (!mem.viewUsed) actions.push('undo');
    mem.viewUsed = false;
  }
  if (!first && was(B.rt) && !down(B.rt)) actions.push('use-end');

  const m = stick(axes[0] ?? 0, axes[1] ?? 0, deadZone);
  const rise = (down(B.rb) ? 1 : 0) - (down(B.lb) ? 1 : 0);
  if (pressed(B.l3)) mem.fast = !mem.fast;
  // Fast lasts until the stick is let go (and nothing else flies).
  if (!m.m && !rise && !down(B.l3)) mem.fast = false;
  const look = curve(stick(axes[2] ?? 0, axes[3] ?? 0, deadZone));
  mem.down = buttons.map((b) => !!b);
  const active = buttons.some((b) => !!b) || m.m > 0 || look.x !== 0 || look.y !== 0;
  return { actions, move: { forward: -m.y, strafe: m.x, rise, fast: mem.fast }, look, active, using: down(B.rt) };
}

/** Radians a second the view turns at full tilt of the right stick (about 150°), at the player's look speed 100%. */
export const PAD_TURN = 2.6;

/**
 * Move the camera for `dt` seconds of the sticks and the fly up / down buttons: forward and back the way it looks,
 * sideways level, up and down straight; the right stick turns it. As flyStep (camera.ts) does for the keys.
 * `look`: the player's look speed in percent; `invertY`: push up to look down.
 */
export function padCamera(c: ViewCamera, r: Pick<PadRead, 'move' | 'look'>, dt: number, opts: { look: number; invertY: boolean }): ViewCamera {
  const turn = PAD_TURN * (opts.look / 100) * dt;
  let yaw = c.yaw + r.look.x * turn;
  yaw = ((yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, c.pitch - r.look.y * turn * (opts.invertY ? -1 : 1)));
  const speed = FLY_SPEED * (r.move.fast ? FAST : 1) * dt;
  const f = r.move.forward;
  const s = r.move.strafe;
  const cp = Math.cos(pitch);
  return {
    x: c.x + (Math.cos(yaw) * cp * f - Math.sin(yaw) * s) * speed,
    y: c.y + (Math.sin(yaw) * cp * f + Math.cos(yaw) * s) * speed,
    z: c.z + ((Math.sin(pitch) * f + r.move.rise) * speed) / UNIT,
    yaw,
    pitch,
  };
}

/** The camera moves this frame (a stick pushed or fly up / down held). */
export const padMoves = (r: Pick<PadRead, 'move' | 'look'>): boolean => !!(r.move.forward || r.move.strafe || r.move.rise || r.look.x || r.look.y);

// ---------------------------------------------------------------- menus

export type MenuMove = 'up' | 'down' | 'press' | 'close';

/**
 * A controller in a menu (the controller menu, Build together's setup): the D-pad (or the left stick, pushed and let
 * back) moves, A presses, B or Start closes. `stickWas`: the stick's direction at the last read (updated).
 */
export function readMenuPad(pressed: ReadonlySet<number>, stickDir: 'up' | 'down' | 'left' | 'right' | null, mem: { stick: string | null }): MenuMove | null {
  const fresh = stickDir !== mem.stick ? stickDir : null;
  mem.stick = stickDir;
  if (pressed.has(B.a)) return 'press';
  if (pressed.has(B.b) || pressed.has(B.start)) return 'close';
  if (pressed.has(B.up) || fresh === 'up') return 'up';
  if (pressed.has(B.down) || fresh === 'down') return 'down';
  return null;
}

/** The next index in a list of `n`, round and round (`dir` 1 or -1). */
export const step = (i: number, n: number, dir: number): number => (n ? (((i + dir) % n) + n) % n : 0);
