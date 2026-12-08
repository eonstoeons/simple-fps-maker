import { expect, test } from 'vitest';
import { pickPad } from './gamepad';
import { nearest, padName } from './padNav';

function pad(index: number, id: string, mapping = 'standard') {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
  const p = { id, index, connected: true, mapping, timestamp: 0, axes: [0, 0, 0, 0], buttons } as unknown as Gamepad;
  const set = (i: number, on: boolean) => (buttons[i] = { pressed: on, touched: on, value: on ? 1 : 0 });
  return { p, set };
}

test('pickPad: the controller last pressed, not a silent device listed first; it stays picked once let go', () => {
  const ghost = pad(0, 'Virtual Device (Vendor: 0000 Product: 0000)', '');
  const real = pad(1, 'Xbox Controller (STANDARD GAMEPAD Vendor: 045e Product: 02ea)');
  const list = [ghost.p, real.p, null, null];
  // Nothing pressed yet: the one with the standard layout.
  expect(pickPad(list)?.index).toBe(1);
  real.set(0, true);
  expect(pickPad(list)?.index).toBe(1);
  real.set(0, false);
  expect(pickPad(list)?.index).toBe(1);
  // The other one pressed: that one now.
  ghost.set(2, true);
  expect(pickPad(list)?.index).toBe(0);
  ghost.set(2, false);
  expect(pickPad(list)?.index).toBe(0);
  // Unplugged: back to what is left.
  expect(pickPad([null, real.p])?.index).toBe(1);
  expect(pickPad([null, null])).toBeNull();
});

test('pickPad: one controller is simply that one (as before)', () => {
  const one = pad(0, 'Test pad');
  expect(pickPad([one.p])).toBe(one.p);
  expect(pickPad([null, one.p])).toBe(one.p);
});

test('a resting pedal or trigger axis on a non-standard device does not count as pressed', () => {
  const wheel = pad(0, 'Wheel', '');
  (wheel.p.axes as number[])[2] = -1;
  const real = pad(1, 'Pad');
  real.set(0, true);
  expect(pickPad([wheel.p, real.p])?.index).toBe(1);
});

test('nearest: the D-pad moves to the closest control that way, straight ahead before off to the side', () => {
  const el = (n: string) => ({ n }) as unknown as HTMLElement;
  const a = el('a');
  const b = el('b');
  const c = el('c');
  const d = el('d');
  const from = { x: 100, y: 100 };
  const opts = [
    { el: a, x: 100, y: 150 }, // straight below
    { el: b, x: 180, y: 130 }, // below, off to the side
    { el: c, x: 100, y: 40 }, // above
    { el: d, x: 200, y: 100 }, // right
  ];
  expect(nearest(from, 'down', opts)).toBe(a);
  expect(nearest(from, 'up', opts)).toBe(c);
  expect(nearest(from, 'right', opts)).toBe(d);
  expect(nearest(from, 'left', opts)).toBeNull();
});

test('padName drops the browser vendor numbers', () => {
  expect(padName('Xbox 360 Controller (XInput STANDARD GAMEPAD)')).toBe('Xbox 360 Controller');
  expect(padName('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)')).toBe('Wireless Controller');
  expect(padName('(weird)')).toBe('Controller');
});
