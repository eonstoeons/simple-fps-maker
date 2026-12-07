import { expect, test } from 'vitest';
import { Gamepads } from './gamepad';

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
