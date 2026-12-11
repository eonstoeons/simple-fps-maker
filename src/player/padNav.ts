/**
 * A game controller in the player's menus: the title screen, the episode and map choice, multiplayer's screens, the
 * pause menu and its options. When a controller shows up, a note says so ("Controller detected"), and from then on:
 *   D-pad or left stick  move between the buttons (on a slider: left and right change it)
 *   A [Cross]            press the button picked (Start too, on screens outside the game)
 *   B [Circle]           back (Esc)
 * Browsers only show a controller to a page once one of its buttons is pressed (or a stick moved) while the page is
 * open: plugging it in alone shows nothing until then.
 *
 * In play the game reads the controller itself (gamepad.ts, through Session); Session tells this module when the
 * menus are the controller's (setPadMenus): only while the pause menu is open, never over a story screen, a
 * conversation, the death or score screen (Session's own A, B and D-pad work those). Started by GameShell, so it
 * works wherever a game runs (the exported game, the editor's Play) and never in the editor's own screens.
 */
import { pickPad } from './gamepad';

/** Buttons by their number in the standard layout. */
const A = 0;
const B = 1;
const START = 9;
const UP = 12;
const DOWN = 13;
const LEFT = 14;
const RIGHT = 15;
/** How far a stick goes before it counts as a press of the D-pad. */
const STICK = 0.55;
/** A direction held: the first press moves at once, then again after this long, then every REPEAT ms. */
const FIRST_REPEAT = 380;
const REPEAT = 140;
const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [role="button"]:not([aria-disabled="true"]), [tabindex]:not([tabindex="-1"])';

type Dir = 'up' | 'down' | 'left' | 'right';

let users = 0;
let frame = 0;
/** Whether the menus have the controller: true outside a game, and in a game only while its pause menu is open. */
let menus = true;
/** A game is on screen (a Session is mounted): Start belongs to it (pause and resume), not to the menus. */
let games = 0;
let before: boolean[] = [];
/** The menus just got the controller: what it holds now is not a press there (read once, then acted on). */
let fresh = false;
let lastName: string | null = null;
let held: { dir: Dir | null; next: number; repeats?: number } = { dir: null, next: 0 };
let toastTimer = 0;

/** The name a controller gives, without the browser's vendor and product numbers. */
export function padName(id: string): string {
  return id.replace(/\s*\(.*\)\s*$/, '').trim() || 'Controller';
}

/** Screens that read the controllers themselves (the controller box, split-screen's setup): the menus leave them alone. */
let holds = 0;
/** The hold just ended: pick the screen's main button again. */
let refocus = false;

/** Hold the menus' controller while a screen reads the controllers itself. Returns what lets go (a useEffect's cleanup). */
export function holdPadNav(): () => void {
  holds++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    holds = Math.max(0, holds - 1);
    // What the controllers hold as they are handed back is not a press in the menus; the screen's main button is picked
    // again (the box that held them had the focus).
    if (!holds) {
      fresh = true;
      refocus = true;
    }
  };
}

/** Session: whether the menus have the controller now (its pause menu is open) or the game does. */
export function setPadMenus(on: boolean): void {
  if (on && !menus) {
    // The pause menu just opened: what the controller holds now (Start, say) is not a press here.
    fresh = true;
  }
  menus = on;
}

/** Session, while it is mounted: a game is on screen. Returns what ends that (a useEffect's cleanup). */
export function padGameOn(): () => void {
  games++;
  menus = false;
  return () => {
    games = Math.max(0, games - 1);
    if (!games) menus = true;
  };
}

/** Start reading the controller for the player's menus. Returns what stops it (a useEffect's cleanup). */
export function startPadNav(): () => void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || !navigator.getGamepads) return () => {};
  if (users++ === 0) {
    window.addEventListener('gamepadconnected', wake);
    window.addEventListener('mousemove', mouseBack);
    window.addEventListener('pointerdown', mouseBack);
    wake();
  }
  return () => {
    if (--users > 0) return;
    window.removeEventListener('gamepadconnected', wake);
    window.removeEventListener('mousemove', mouseBack);
    window.removeEventListener('pointerdown', mouseBack);
    cancelAnimationFrame(frame);
    frame = 0;
    lastName = null;
    document.documentElement.classList.remove('pad-nav');
  };
}

/** A controller showed up (or the menus started): read it every frame while one is connected. */
function wake(): void {
  if (!frame && users > 0) frame = requestAnimationFrame(tick);
}

/** The mouse moved: the controller's outline on the picked button goes (the keyboard's own focus ring stays). */
function mouseBack(): void {
  document.documentElement.classList.remove('pad-nav');
}

function tick(now: number): void {
  frame = 0;
  if (users <= 0) return;
  const p = pickPad(navigator.getGamepads ? navigator.getGamepads() : []);
  const name = p ? padName(p.id) : null;
  if (name !== lastName) {
    // Outside a game only: in play the game says so itself ("Controller connected.").
    if (menus && !games) toast(name ? `Controller detected: ${name}. D-pad or left stick to choose, A to select, B to go back.` : 'Controller disconnected.');
    else if (menus && name) toast(`Controller detected: ${name}.`);
    if (name && menus) pickDefault();
    lastName = name;
  }
  if (!p) {
    // None left: stop until the browser says one is back (gamepadconnected).
    before = [];
    held = { dir: null, next: 0 };
    return;
  }
  const down = p.buttons.map((b) => !!b && (b.pressed || b.value > 0.35));
  if (holds > 0) {
    // A screen reads the controllers itself: nothing here, and what is held then is not a press once it lets go.
    held = { dir: heldDir(p, down), next: now + FIRST_REPEAT };
  } else if (menus && fresh) {
    if (refocus) {
      refocus = false;
      requestAnimationFrame(() => pickDefault());
    }
    fresh = false;
    held = { dir: heldDir(p, down), next: now + FIRST_REPEAT };
  } else if (menus) act(p, down, now);
  before = down;
  frame = requestAnimationFrame(tick);
}

function act(p: Gamepad, down: boolean[], now: number): void {
  const pressed = (i: number) => !!down[i] && !before[i];
  const dir = heldDir(p, down);
  if (dir !== held.dir) {
    held = { dir, next: now + FIRST_REPEAT };
    if (dir) move(dir);
  } else if (dir && now >= held.next) {
    held.next = now + REPEAT;
    held.repeats = (held.repeats ?? 0) + 1;
    move(dir, held.repeats);
  }
  if (pressed(A) || (pressed(START) && !games)) press();
  if (pressed(B)) back();
}

/** The direction the D-pad or left stick is held in, if any. */
function heldDir(p: Gamepad, down: boolean[]): Dir | null {
  const x = p.axes[0] ?? 0;
  const y = p.axes[1] ?? 0;
  return down[UP] || y < -STICK ? 'up' : down[DOWN] || y > STICK ? 'down' : down[LEFT] || x < -STICK ? 'left' : down[RIGHT] || x > STICK ? 'right' : null;
}

/** The player's screens: what the controller may pick from. */
function scope(): Element[] {
  return Array.from(document.querySelectorAll('.play-view'));
}

/** Where a control is on screen: a switch's hidden box is placed by its label. */
function box(el: HTMLElement): HTMLElement {
  if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) return el.closest('label') ?? el;
  return el;
}

/** Can be seen and reached: not hidden, not under something drawn over it (a menu over the title screen, say). */
function usable(el: HTMLElement): boolean {
  if (el.closest('[aria-hidden="true"], [inert]')) return false;
  const b = box(el);
  const r = b.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  const cs = getComputedStyle(b);
  if (cs.visibility === 'hidden' || cs.display === 'none') return false;
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  // On screen: something else drawn over its middle hides it. Off screen (a long list): counted, and scrolled to.
  if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) return true;
  const hit = document.elementFromPoint(cx, cy);
  return !!hit && (b.contains(hit) || hit.contains(b));
}

/** The controls the controller can pick from now: in the dialog on top if one is open, else on the player's screens. */
export function padTargets(): HTMLElement[] {
  const all: HTMLElement[] = [];
  for (const root of scope()) all.push(...Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)));
  const shown = all.filter(usable);
  // A dialog (the pause menu, a confirmation) over the rest: only its own buttons.
  const dialogs = shown.map((el) => el.closest('[role="dialog"], [role="alertdialog"]')).filter((d): d is Element => !!d);
  const top = dialogs[dialogs.length - 1];
  return top ? shown.filter((el) => top.contains(el)) : shown;
}

function current(targets: HTMLElement[]): HTMLElement | null {
  const a = document.activeElement;
  return a instanceof HTMLElement && targets.includes(a) ? a : null;
}

function focus(el: HTMLElement): void {
  document.documentElement.classList.add('pad-nav');
  el.focus({ preventScroll: true });
  box(el).scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

/** Pick the screen's main button: the one marked autofocus, else the first. */
function pickDefault(): HTMLElement | null {
  const targets = padTargets();
  if (current(targets)) return current(targets);
  const el = targets.find((t) => t.hasAttribute('autofocus') || t.dataset.padDefault !== undefined) ?? targets[0] ?? null;
  if (el) focus(el);
  return el;
}

function centre(el: HTMLElement): { x: number; y: number } {
  const r = box(el).getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** The nearest control in a direction from another (straight ahead counts more than off to the side). */
export function nearest(from: { x: number; y: number }, dir: Dir, options: { el: HTMLElement; x: number; y: number }[]): HTMLElement | null {
  let best: HTMLElement | null = null;
  let score = Infinity;
  for (const o of options) {
    const dx = o.x - from.x;
    const dy = o.y - from.y;
    const ahead = dir === 'up' ? -dy : dir === 'down' ? dy : dir === 'left' ? -dx : dx;
    const side = dir === 'up' || dir === 'down' ? Math.abs(dx) : Math.abs(dy);
    if (ahead <= 2) continue;
    const s = ahead + side * 2;
    if (s < score) {
      score = s;
      best = o.el;
    }
  }
  return best;
}

/**
 * LOOKS (owner, 2026-12-11): how far a slider moves for a held direction: one step at first, then a step more every
 * three repeats, up to a tenth of its range, so a long one (Look sensitivity, 10 to 400) does not take ten seconds.
 */
export function sliderStep(step: number, min: number, max: number, repeats: number): number {
  const most = Math.max(step, Math.round((max - min) / 10 / step) * step);
  return Math.min(most, step * (1 + Math.floor(repeats / 3)));
}

function move(dir: Dir, repeats = 0): void {
  const targets = padTargets();
  const at = current(targets);
  if (!at) {
    pickDefault();
    return;
  }
  // A slider: left and right change it. A list box: left and right choose in it.
  if ((dir === 'left' || dir === 'right') && at instanceof HTMLInputElement && at.type === 'range') {
    const step = Number(at.step) || 1;
    const min = at.min === '' ? 0 : Number(at.min);
    const max = at.max === '' ? 100 : Number(at.max);
    const fast = sliderStep(step, min, max, repeats);
    const v = Math.max(min, Math.min(max, Number(at.value) + (dir === 'right' ? fast : -fast)));
    setValue(at, String(v));
    return;
  }
  if ((dir === 'left' || dir === 'right') && at instanceof HTMLSelectElement) {
    const i = Math.max(0, Math.min(at.options.length - 1, at.selectedIndex + (dir === 'right' ? 1 : -1)));
    if (i !== at.selectedIndex) {
      at.selectedIndex = i;
      at.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return;
  }
  const from = centre(at);
  const next = nearest(
    from,
    dir,
    targets.filter((t) => t !== at).map((el) => ({ el, ...centre(el) })),
  );
  if (next) focus(next);
}

/** Set a slider the way a hand would, so the page (React) sees the change. */
function setValue(el: HTMLInputElement, v: string): void {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (set) set.call(el, v);
  else el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function press(): void {
  const targets = padTargets();
  const at = current(targets);
  // Nothing picked yet: the first press picks the screen's main button, so the player sees where they are.
  if (!at) {
    pickDefault();
    return;
  }
  if (at instanceof HTMLInputElement && (at.type === 'range' || at.type === 'text' || at.type === 'number')) return;
  at.click();
  // The screen changed under the button (a new menu): pick the new screen's main button.
  requestAnimationFrame(() => {
    if (!current(padTargets())) pickDefault();
  });
}

/** B: what Esc does on the screen (close a menu, resume, go back). */
function back(): void {
  const t = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
  for (const type of ['keydown', 'keyup'] as const) t.dispatchEvent(new KeyboardEvent(type, { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }));
  requestAnimationFrame(() => {
    if (menus && !current(padTargets())) pickDefault();
  });
}

/** A short note at the bottom of the screen. */
function toast(text: string): void {
  let el = document.getElementById('pad-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'pad-toast';
    el.className = 'pad-toast';
    el.setAttribute('role', 'status');
    el.setAttribute('data-testid', 'pad-toast');
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add('shown');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el?.classList.remove('shown'), 4500);
}
