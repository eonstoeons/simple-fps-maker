import { expect, test } from 'vitest';
import { buttonsFor, DEFAULT_BUTTONS, DEFAULT_PAD, Gamepads, normalizePadSettings, swapButton, type PadTarget } from './gamepad';
import { PAD_GAME_CONTROLS, padGameControls } from './padControls';

/** A standard controller whose buttons the test presses. */
function testPad() {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
  const pad = { id: 'Test pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons } as unknown as Gamepad;
  const set = (i: number, on: boolean) => (buttons[i] = { pressed: on, touched: on, value: on ? 1 : 0 });
  return { source: () => [pad], set };
}

test('A still held from the last map (its score screen) is not a new press in the next map, until it is let go', () => {
  const { source, set } = testPad();
  const first = new Gamepads(source);
  expect(first.poll(null, 0.016).keys).toEqual([]);
  set(0, true);
  expect(first.poll(null, 0.016).keys).toEqual(['Enter']);
  // The next map reads the controller anew, A still down.
  const next = new Gamepads(source);
  expect(next.poll(null, 0.016).keys).toEqual([]);
  expect(next.poll(null, 0.016).keys).toEqual([]);
  set(0, false);
  expect(next.poll(null, 0.016).keys).toEqual([]);
  set(0, true);
  expect(next.poll(null, 0.016).keys).toEqual(['Enter']);
});

// Controller support spec (2026-12-10): settings, remapping and the look hand-off.

/** A game stand-in that records what the controller did. */
function testGame() {
  const did: string[] = [];
  const looks: { dx: number; dy: number; ads: number; active: boolean; assist: { on: boolean | null; strength: number | null } }[] = [];
  const g: PadTarget = {
    controls: { forward: 0, strafe: 0, run: false, fire: false },
    paused: false,
    addLook: (dx, dy) => did.push(`addLook ${dx.toFixed(2)} ${dy.toFixed(2)}`),
    jump: () => did.push('jump'),
    use: () => did.push('use'),
    reload: () => did.push('reload'),
    cycleWeapon: (d) => did.push(`cycle ${d}`),
    toggleFlashlight: () => did.push('light'),
    setAim: (_s, on) => did.push(`aim ${on}`),
    padLook: (dx, dy, _dt, o) => looks.push({ dx, dy, ...o }),
  };
  return { g, did, looks };
}
/** A standard controller whose sticks and buttons the test sets. */
function stickPad() {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
  const axes = [0, 0, 0, 0];
  const pad = { id: 'Stick pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes, buttons } as unknown as Gamepad;
  const set = (i: number, on: boolean) => (buttons[i] = { pressed: on, touched: on, value: on ? 1 : 0 });
  return { source: () => [pad], set, axes };
}

test('settings saved before carry over: one dead zone and one look speed become both sticks and both directions', () => {
  const s = normalizePadSettings({ deadZone: 22, look: 150, invertY: true, vibrate: false });
  expect(s).toMatchObject({ deadZone: 22, deadZoneLook: 22, look: 150, lookY: 150, invertY: true, invertX: false, vibrate: false, curve: 'standard' });
  expect(s.aimAssist).toBeNull();
  expect(s.buttons).toEqual(DEFAULT_BUTTONS);
  // Broken values are repaired; two actions on one button give the standard buttons back.
  expect(normalizePadSettings({ look: 9999, curve: 'zigzag', buttons: { fire: 0, jump: 0 } })).toMatchObject({ look: 300, curve: 'standard', buttons: DEFAULT_BUTTONS });
  expect(normalizePadSettings(null)).toEqual(DEFAULT_PAD);
});

test('remapping swaps buttons (never two actions on one) and the extras step aside', () => {
  const b = swapButton(DEFAULT_BUTTONS, 'jump', 1); // jump on B: reload takes A
  expect(b.jump).toBe(1);
  expect(b.reload).toBe(0);
  expect(new Set(Object.values(b)).size).toBe(Object.values(b).length);
  // D-pad down still reloads unless something else is set to it.
  expect(buttonsFor(b, 'reload')).toEqual([0, 13]);
  expect(buttonsFor(swapButton(DEFAULT_BUTTONS, 'light', 13), 'reload')).toEqual([1]);
  // The standard buttons list as before; changed ones by name.
  expect(padGameControls(DEFAULT_BUTTONS)).toBe(PAD_GAME_CONTROLS);
  const list = padGameControls(b);
  expect(list.find((c) => c.does.startsWith('Jump'))?.button).toBe('B [Circle]');
  expect(list.find((c) => c.does === 'Reload')?.button).toBe('A [Cross] or D-pad down');
});

test('the remapped buttons work in the game; look goes through the game with the ADS speed and aim assist choice', () => {
  const { source, set, axes } = stickPad();
  const pads = new Gamepads(source);
  pads.settings = { ...DEFAULT_PAD, buttons: swapButton(DEFAULT_BUTTONS, 'jump', 1), ads: 60, aimAssist: false, assistStrength: 30 };
  const { g, did, looks } = testGame();
  pads.poll(g, 1 / 60);
  set(1, true); // B: now jump
  pads.poll(g, 1 / 60);
  expect(did).toContain('jump');
  expect(did).not.toContain('reload');
  set(1, false);
  set(0, true); // A: now reload
  pads.poll(g, 1 / 60);
  expect(did).toContain('reload');
  set(0, false);
  // Right stick full right: the game gets it once a frame with the player's choices.
  axes[2] = 1;
  pads.poll(g, 1 / 60);
  const last = looks[looks.length - 1];
  expect(last.dx).toBeGreaterThan(0);
  expect(last).toMatchObject({ ads: 0.6, active: true, assist: { on: false, strength: 30 } });
  expect(did.some((d) => d.startsWith('addLook'))).toBe(false);
});

test('look: invert left and right, its own up-and-down speed, its own dead zone, and the curve', () => {
  const { source, axes } = stickPad();
  const pads = new Gamepads(source);
  const { g, looks } = testGame();
  const read = (x: number, y: number, patch: Partial<typeof DEFAULT_PAD>) => {
    pads.settings = { ...DEFAULT_PAD, ...patch };
    axes[2] = x;
    axes[3] = y;
    pads.poll(g, 1 / 60);
    return looks[looks.length - 1];
  };
  const base = read(0.8, 0.8, {});
  expect(read(0.8, 0.8, { invertX: true }).dx).toBeCloseTo(-base.dx, 6);
  expect(read(0.8, 0.8, { invertY: true }).dy).toBeCloseTo(-base.dy, 6);
  expect(read(0.8, 0.8, { lookY: 50 }).dy).toBeCloseTo(base.dy / 2, 6);
  expect(read(0.8, 0.8, { lookY: 50 }).dx).toBeCloseTo(base.dx, 6);
  // Drift inside the right stick's dead zone does nothing; the left stick's own dead zone does not change that.
  expect(read(0.1, 0, { deadZoneLook: 15, deadZone: 0 }).dx).toBe(0);
  expect(read(0.1, 0, { deadZoneLook: 0, deadZone: 30 }).dx).toBeGreaterThan(0);
  // A half tilt turns slower on the precise curve than on the even one.
  expect(read(0.5, 0, { curve: 'precise' }).dx).toBeLessThan(read(0.5, 0, { curve: 'linear' }).dx);
});

test('a game without padLook still gets the controller look through addLook, as before', () => {
  const { source, axes } = stickPad();
  const pads = new Gamepads(source);
  const { g, did } = testGame();
  delete (g as { padLook?: unknown }).padLook;
  axes[2] = 1;
  pads.poll(g, 1 / 60);
  expect(did.some((d) => d.startsWith('addLook'))).toBe(true);
});

// LOOKS (owner, 2026-12-11: "look sensitivity doesn't work ... the sensitivity doesn't do anything when adjusted"):
// the player's Look sensitivity turns the controller's view too, on top of the controller's own look speeds.
test("the player's Look sensitivity scales the stick's turning; 100% is exactly as before", () => {
  const { source, axes } = stickPad();
  const pads = new Gamepads(source);
  const { g, looks } = testGame();
  const read = (scale: number, patch: Partial<typeof DEFAULT_PAD> = {}) => {
    pads.settings = { ...DEFAULT_PAD, ...patch };
    pads.lookScale = scale;
    axes[2] = 0.8;
    axes[3] = 0.6;
    pads.poll(g, 1 / 60);
    return looks[looks.length - 1];
  };
  const base = read(1);
  expect(pads.lookScale).toBe(1);
  expect(base.dx).toBeGreaterThan(0);
  expect(read(2).dx).toBeCloseTo(base.dx * 2, 6);
  expect(read(2).dy).toBeCloseTo(base.dy * 2, 6);
  expect(read(0.25).dx).toBeCloseTo(base.dx / 4, 6);
  // The controller's own look speed still fine-tunes it.
  expect(read(2, { look: 50 }).dx).toBeCloseTo(base.dx, 6);
  // A new reader starts at 100% (the game sets the player's each frame).
  expect(new Gamepads(source).lookScale).toBe(1);
});
