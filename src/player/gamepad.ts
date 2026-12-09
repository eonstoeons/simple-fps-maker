/**
 * Game controllers (the browser's Gamepad API). Nothing to switch on: when a
 * controller is connected and a button is pressed, it works, alongside the
 * keyboard, mouse and touch controls. Unplugging it lets go of everything it
 * was holding.
 *
 * Standard layout (Xbox names; PlayStation in brackets):
 *   left stick move (click: run)       right stick look
 *   RT [R2] fire                        LT [L2] aim (when the game has aiming)
 *   A [Cross] jump                      X [Square] use
 *   B [Circle] reload                   Y [Triangle] / RB [R1] next weapon
 *   LB [L1] previous weapon             D-pad up flashlight, left/right weapons, down reload
 *   Start [Options] pause               Back/View [Share] map or scores
 *   In deep water: hold A to swim up, click the right stick (R3) and hold to swim down.
 *   On screens that wait for a key (story screens, documents, dialogues, cutscenes): A is Enter, B is Esc, the D-pad
 *   the arrow keys; after death and on the score screen, A is Enter (Session sends those keys).
 *
 * The player's settings (dead zone, look speed, invert, vibration) are kept on
 * this device, like the volume.
 */

export interface PadSettings {
  /** Stick movement ignored near the middle, in percent (stops drift). */
  deadZone: number;
  /** How fast the right stick turns, in percent. */
  look: number;
  /** Push up to look down. */
  invertY: boolean;
  /** Rumble when hurt (controllers that can). */
  vibrate: boolean;
}

export const DEFAULT_PAD: PadSettings = { deadZone: 15, look: 100, invertY: false, vibrate: true };
const KEY = 'sfm.gamepad';

export function loadPadSettings(): PadSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PadSettings>;
    return {
      deadZone: typeof raw.deadZone === 'number' ? Math.max(0, Math.min(50, raw.deadZone)) : DEFAULT_PAD.deadZone,
      look: typeof raw.look === 'number' ? Math.max(20, Math.min(300, raw.look)) : DEFAULT_PAD.look,
      invertY: typeof raw.invertY === 'boolean' ? raw.invertY : DEFAULT_PAD.invertY,
      vibrate: typeof raw.vibrate === 'boolean' ? raw.vibrate : DEFAULT_PAD.vibrate,
    };
  } catch {
    return { ...DEFAULT_PAD };
  }
}

export function savePadSettings(s: PadSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private browsing: settings last until the page closes.
  }
}

/** What the controller works in the game. */
export interface PadTarget {
  controls: { forward: number; strafe: number; run: boolean; fire: boolean; aim?: boolean; rise?: number };
  paused: boolean;
  addLook(dx: number, dy: number): void;
  jump(): void;
  use(): void;
  reload(): void;
  cycleWeapon(dir: 1 | -1): void;
  toggleFlashlight(): void;
  /** Aim down the sights from this input; the game keeps aiming while any input (keys, mouse, touch) still does. */
  setAim(source: string, on: boolean): void;
}

/** Buttons by their number in the standard layout. */
const B = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 } as const;
/** The standard layout's buttons by name (split-screen, the controller box and building with a controller read them too). */
export const PAD_BUTTONS = B;
/** How far a trigger goes before it counts as pressed. */
export const PAD_TRIGGER = 0.35;
/** Is button `i` of a controller down now (a trigger: pressed past PAD_TRIGGER)? */
export function padDown(p: Gamepad | null | undefined, i: number): boolean {
  const b = p?.buttons[i];
  return !!b && (b.pressed || b.value > PAD_TRIGGER);
}
/** Pixels of mouse movement a second at full right-stick tilt (the game turns 0.0026 radians a pixel: about 160° a second). */
const LOOK_SPEED = 1100;
const TRIGGER = 0.35;
/** The keys the controller stands in for on screens that wait for a key (story screens, documents, dialogues, cutscenes). */
const MENU_KEYS: readonly (readonly [number, string])[] = [
  [B.a, 'Enter'],
  [B.b, 'Escape'],
  [B.up, 'ArrowUp'],
  [B.down, 'ArrowDown'],
  [B.left, 'ArrowLeft'],
  [B.right, 'ArrowRight'],
];

/** The controller in use (its slot and name), shared by the game and the menus (padNav.ts) so both read the same one. */
let inUse: { index: number; id: string } | null = null;

/** A button pressed, or (on the standard layout) a stick pushed well off the middle, on this controller now. */
export function padActive(p: Gamepad): boolean {
  if (p.buttons.some((b) => !!b && (b.pressed || b.value > TRIGGER))) return true;
  // Only the standard layout's sticks: other devices can rest an axis at -1 (a pedal, a trigger) and would always look used.
  return p.mapping === 'standard' && [0, 1, 2, 3].some((i) => Math.abs(p.axes[i] ?? 0) > 0.5);
}

/**
 * The controller in use among those connected. Windows can list more than one (a second controller, a wheel, a headset,
 * a virtual device that never sends anything), so not simply the first: the one last pressed, else the one in use
 * before, else one with the standard layout, else the first.
 */
export function pickPad(list: readonly (Gamepad | null)[]): Gamepad | null {
  const on = list.filter((p): p is Gamepad => !!p && p.connected);
  if (!on.length) {
    inUse = null;
    return null;
  }
  const before = inUse && on.find((p) => p.index === inUse!.index && p.id === inUse!.id);
  const pressed = before && padActive(before) ? before : on.find(padActive);
  const p = pressed ?? before ?? on.find((q) => q.mapping === 'standard') ?? on[0];
  inUse = { index: p.index, id: p.id };
  return p;
}

/** Remove the dead zone round the middle of a stick and rescale the rest to 0..1. */
export function stick(x: number, y: number, deadZone: number): { x: number; y: number; m: number } {
  const dz = deadZone / 100;
  const m = Math.hypot(x, y);
  if (m <= dz || m === 0) return { x: 0, y: 0, m: 0 };
  const k = Math.min(1, (m - dz) / (1 - dz)) / m;
  return { x: x * k, y: y * k, m: Math.min(1, (m - dz) / (1 - dz)) };
}

/**
 * The buttons down at the last read, kept from one map to the next (each map reads the controller anew): A still held
 * from the score screen that started this map is not a new press here, so it can't also skip the map's first story slide.
 */
let lastDown: boolean[] = [];
/** The same for each split-screen player's own controller (by the player's number). */
const lastDownOf = new Map<number, boolean[]>();

export class Gamepads {
  settings: PadSettings = loadPadSettings();
  /** The controller in use (its name), or null. */
  connected: string | null = null;
  private before: boolean[];
  /**
   * Split-screen: this player's controller not read yet in any game: what it holds at the first read is not a press (the
   * Start that started split-screen, or that joined the game, would pause everyone at once).
   */
  private firstRead: boolean;
  /** Which controls the controller is holding, so it lets go of them (and only them) when released. */
  private held = { move: false, fire: false, aim: false, run: false, rise: false };

  constructor(
    private source: () => readonly (Gamepad | null)[] = () => (typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []),
    /**
     * Split-screen: the number of the player whose own controller `source` gives (just it, or nothing). The one-player
     * game's pick (pickPad, shared with the menus) is left alone, and the buttons held are remembered for this player only.
     */
    private readonly own: number | null = null,
  ) {
    this.firstRead = own !== null && !lastDownOf.has(own);
    this.before = own === null ? lastDown : (lastDownOf.get(own) ?? []);
  }

  /** The controller in use (pickPad: the one last pressed when more than one is listed; split-screen: the player's own). */
  private pad(): Gamepad | null {
    if (this.own !== null) return this.source().find((p): p is Gamepad => !!p && p.connected) ?? null;
    return pickPad(this.source());
  }

  /** Remember the buttons down now, for the next read (and the next map's first read). */
  private keep(down: boolean[]): void {
    this.before = down;
    if (this.own === null) lastDown = down;
    else lastDownOf.set(this.own, down);
  }

  /**
   * Read the controller once a frame. Returns the menu buttons pressed this frame, and the keys they stand for on
   * screens that wait for a key: A is Enter, B is Esc, the D-pad the arrow keys.
   */
  poll(g: PadTarget | null, dt: number): { pause: boolean; map: boolean; connected: string | null; keys: string[] } {
    const p = this.pad();
    const out = { pause: false, map: false, connected: p ? p.id : null, keys: [] as string[] };
    if (!p) {
      if (this.connected) this.release(g);
      this.connected = null;
      this.keep([]);
      return out;
    }
    this.connected = p.id;
    const down = (i: number) => {
      const b = p.buttons[i];
      return !!b && (b.pressed || b.value > TRIGGER);
    };
    if (this.firstRead) {
      this.firstRead = false;
      this.before = p.buttons.map((_, i) => down(i));
    }
    const pressed = (i: number) => down(i) && !this.before[i];
    const s = this.settings;
    out.pause = pressed(B.start);
    out.map = pressed(B.back);
    for (const [i, key] of MENU_KEYS) if (pressed(i)) out.keys.push(key);
    if (g && !g.paused) {
      const c = g.controls;
      const move = stick(p.axes[0] ?? 0, p.axes[1] ?? 0, s.deadZone);
      if (move.m > 0 || this.held.move) {
        c.forward = -move.y;
        c.strafe = move.x;
        this.held.move = move.m > 0;
      }
      const run = down(B.l3) || move.m > 0.97;
      if (run || this.held.run) {
        c.run = run;
        this.held.run = run;
      }
      const fire = down(B.rt);
      if (fire || this.held.fire) {
        c.fire = fire;
        this.held.fire = fire;
      }
      const aim = down(B.lt);
      if (aim || this.held.aim) {
        g.setAim('pad', aim); // Q or the right mouse button held at the same time keeps aiming
        this.held.aim = aim;
      }
      // Deep water: A swims up, R3 swims down.
      const rise = (down(B.a) ? 1 : 0) - (down(B.r3) ? 1 : 0);
      if (rise || this.held.rise) {
        c.rise = rise;
        this.held.rise = rise !== 0;
      }
      const look = stick(p.axes[2] ?? 0, p.axes[3] ?? 0, s.deadZone);
      if (look.m > 0) {
        // A curve: small tilts turn finely, full tilt turns fast.
        const k = (LOOK_SPEED * (s.look / 100) * dt * Math.pow(look.m, 1.6)) / look.m;
        g.addLook(look.x * k, look.y * k * (s.invertY ? -1 : 1));
      }
      if (pressed(B.a)) g.jump();
      if (pressed(B.x)) g.use();
      if (pressed(B.b) || pressed(B.down)) g.reload();
      if (pressed(B.y) || pressed(B.rb) || pressed(B.right)) g.cycleWeapon(1);
      if (pressed(B.lb) || pressed(B.left)) g.cycleWeapon(-1);
      if (pressed(B.up)) g.toggleFlashlight();
    } else if (g) this.release(g);
    this.keep(p.buttons.map((_, i) => down(i)));
    return out;
  }

  /** Let go of everything the controller was holding (unplugged, or the game paused). */
  private release(g: PadTarget | null): void {
    if (g) {
      const c = g.controls;
      if (this.held.move) {
        c.forward = 0;
        c.strafe = 0;
      }
      if (this.held.fire) c.fire = false;
      if (this.held.aim) g.setAim('pad', false);
      if (this.held.run) c.run = false;
      if (this.held.rise) c.rise = 0;
    }
    this.held = { move: false, fire: false, aim: false, run: false, rise: false };
  }

  /** A short rumble (when hurt), on controllers that can. */
  rumble(strength: number): void {
    const p = this.pad();
    if (!p || !this.settings.vibrate) return;
    const act = (p as Gamepad & { vibrationActuator?: { playEffect?: (t: string, o: object) => Promise<unknown> } }).vibrationActuator;
    void act
      ?.playEffect?.('dual-rumble', { duration: 160, strongMagnitude: Math.min(1, strength), weakMagnitude: Math.min(1, strength * 0.6) })
      .catch(() => {});
  }
}
