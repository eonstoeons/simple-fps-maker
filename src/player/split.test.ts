/**
 * Split-screen's parts that need no browser: the players joined inside the page (splitLobby.ts), each player's own
 * controller (Gamepads with `own`, padSeats.ts), and where each part of the screen goes (SplitScreen.tsx splitRects).
 */
import { expect, test } from 'vitest';
import type { StartInfo } from '../net/lobby';
import { Gamepads } from './gamepad';
import { PadPresses, connectedPads, padSourceFor, usablePad, type Seat } from './padSeats';
import { SplitLobby } from './splitLobby';
import { splitRects } from './SplitScreen';

const seat = (player: number, color: number, pad: { index: number; id: string } | null = null): Seat => ({
  player,
  name: `Player ${player + 1}`,
  color,
  keyboard: player === 0,
  pad,
});

const later = () => new Promise((r) => setTimeout(r, 20));

test('split-screen players join player 1 inside the page and every one starts the same map, with their own colours', async () => {
  const lobby = new SplitLobby([seat(0, 3), seat(1, 5, { index: 0, id: 'Pad A' }), seat(2, 6, { index: 1, id: 'Pad B' })]);
  const starts = new Map<number, StartInfo>();
  lobby.onStart = (player, info) => starts.set(player, info);
  expect(await lobby.whenReady()).toBe(true);
  expect(lobby.slotOf(1)).toBeGreaterThan(0);
  expect(lobby.slotOf(2)).toBeGreaterThan(0);
  expect(lobby.slotOf(1)).not.toBe(lobby.slotOf(2));
  const host = lobby.start({ mode: 'coop', levelId: 'map1', difficulty: 'medium', campaign: true });
  await later();
  expect(host.slot).toBe(0);
  expect(host.roster.map((r) => r.bot)).toEqual([false, false, false]);
  // Each player's own colour, as chosen on the setup screen.
  expect(host.roster.map((r) => r.color)).toEqual([3, 5, 6]);
  expect(starts.get(1)?.slot).toBe(lobby.slotOf(1));
  expect(starts.get(2)?.slot).toBe(lobby.slotOf(2));
  for (const s of starts.values()) {
    expect(s.levelId).toBe('map1');
    expect(s.seed).toBe(host.seed);
    expect(s.round).toBe(host.round);
  }
  // Again: a new round for everyone.
  const again = lobby.start({ mode: 'coop', levelId: 'map2', difficulty: 'medium', campaign: true });
  await later();
  expect(again.round).toBe(host.round + 1);
  expect(starts.get(1)?.levelId).toBe('map2');
  expect(starts.get(2)?.round).toBe(again.round);
  lobby.close();
});

test('bots fill split-screen versus games, and the mode cap keeps them in check', async () => {
  const lobby = new SplitLobby([seat(0, 0), seat(1, 1, { index: 0, id: 'Pad A' })]);
  expect(await lobby.whenReady()).toBe(true);
  lobby.setBots(3, 'easy');
  const host = lobby.start({ mode: 'deathmatch', levelId: 'arena', difficulty: 'medium', campaign: false });
  expect(host.roster.filter((r) => r.bot)).toHaveLength(3);
  expect(host.roster.filter((r) => !r.bot)).toHaveLength(2);
  // Co-op takes 4 at most: bots make room for the people.
  lobby.setBots(5, 'easy');
  const coop = lobby.start({ mode: 'coop', levelId: 'map1', difficulty: 'medium', campaign: false });
  expect(coop.roster.length).toBeLessThanOrEqual(4);
  expect(coop.roster.filter((r) => !r.bot)).toHaveLength(2);
  lobby.close();
});

test('a player who leaves split-screen goes out of the game', async () => {
  const lobby = new SplitLobby([seat(0, 0), seat(1, 1, { index: 0, id: 'Pad A' }), seat(2, 2, { index: 1, id: 'Pad B' })]);
  expect(await lobby.whenReady()).toBe(true);
  expect(lobby.host.roster).toHaveLength(3);
  lobby.leave(2);
  await new Promise((r) => setTimeout(r, 400));
  expect(lobby.host.roster).toHaveLength(2);
  expect(lobby.seats.map((s) => s.player)).toEqual([0, 1]);
  lobby.close();
});

/** Standard controllers whose buttons a test presses. */
function pads(n: number) {
  const list = Array.from({ length: n }, (_, index) => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
    return { id: `Pad ${index}`, index, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons } as unknown as Gamepad;
  });
  const set = (p: number, i: number, on: boolean) => ((list[p].buttons as unknown as object[])[i] = { pressed: on, touched: on, value: on ? 1 : 0 });
  return { list, set };
}

test("each split-screen player's game reads only their own controller", () => {
  const { list, set } = pads(2);
  const nav = navigator as unknown as { getGamepads?: () => (Gamepad | null)[] };
  const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { ...nav, getGamepads: () => list } });
  try {
    const p2 = new Gamepads(padSourceFor({ index: 0, id: 'Pad 0' }), 1);
    const p3 = new Gamepads(padSourceFor({ index: 1, id: 'Pad 1' }), 2);
    const target = () => {
      const t = {
        controls: { forward: 0, strafe: 0, run: false, fire: false },
        paused: false,
        jumps: 0,
        addLook() {},
        jump() {
          t.jumps++;
        },
        use() {},
        reload() {},
        cycleWeapon() {},
        toggleFlashlight() {},
        setAim() {},
      };
      return t;
    };
    const g2 = target();
    const g3 = target();
    p2.poll(g2, 0.016);
    p3.poll(g3, 0.016);
    // Player 3 presses A (jump) and fires: only player 3's game sees it.
    set(1, 0, true);
    set(1, 7, true);
    p2.poll(g2, 0.016);
    p3.poll(g3, 0.016);
    expect(g3.jumps).toBe(1);
    expect(g3.controls.fire).toBe(true);
    expect(g2.jumps).toBe(0);
    expect(g2.controls.fire).toBe(false);
    // Unplugged: player 3's game lets go of what it held; player 2's carries on.
    (list[1] as unknown as { connected: boolean }).connected = false;
    expect(p3.poll(g3, 0.016).connected).toBeNull();
    expect(g3.controls.fire).toBe(false);
    expect(p2.poll(g2, 0.016).connected).toBe('Pad 0');
  } finally {
    if (had) Object.defineProperty(globalThis, 'navigator', had);
  }
});

test("Start held as a split-screen player's game first reads the controller is not a pause (it started or joined the game)", () => {
  const { list, set } = pads(1);
  // Player 4: no game has read their controller yet.
  const g4 = new Gamepads(() => list, 3);
  set(0, 9, true);
  expect(g4.poll(null, 0.016).pause).toBe(false);
  expect(g4.poll(null, 0.016).pause).toBe(false);
  set(0, 9, false);
  g4.poll(null, 0.016);
  set(0, 9, true);
  expect(g4.poll(null, 0.016).pause).toBe(true);
  // The next map's game for the same player: Start still held from the last one is not a new press either.
  const next = new Gamepads(() => list, 3);
  expect(next.poll(null, 0.016).pause).toBe(false);
});

test('controller presses: the first read is not a press, and devices that are not controllers are left out', () => {
  const { list, set } = pads(1);
  const ghost = { id: 'Virtual Device', index: 1, connected: true, mapping: '', axes: [0, 0, -1], buttons: Array.from({ length: 8 }, () => ({ pressed: false, value: 0 })) } as unknown as Gamepad;
  expect(usablePad(ghost)).toBe(false);
  expect(connectedPads([list[0], ghost, null])).toEqual([list[0]]);
  const presses = new PadPresses();
  set(0, 0, true);
  // Held already at the first read (the press that showed it to the page): not a press.
  expect(presses.read([list[0]])[0].pressed.size).toBe(0);
  set(0, 0, false);
  presses.read([list[0]]);
  set(0, 0, true);
  expect([...presses.read([list[0]])[0].pressed]).toEqual([0]);
  expect(presses.read([list[0]])[0].pressed.size).toBe(0);
});

test('the parts of a split screen cover it once each', () => {
  for (const n of [1, 2, 3, 4])
    for (const layout of ['columns', 'rows'] as const) {
      const rects = splitRects(n, layout);
      expect(rects).toHaveLength(n);
      const area = rects.reduce((a, r) => a + r.width * r.height, 0);
      expect(area).toBe(100 * 100);
      for (const r of rects) {
        expect(r.left + r.width).toBeLessThanOrEqual(100);
        expect(r.top + r.height).toBeLessThanOrEqual(100);
      }
    }
});
