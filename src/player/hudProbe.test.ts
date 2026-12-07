/** The HUD's view of the game (objectives, markers, damage direction) and the player's key bindings. */
import { describe, expect, it } from 'vitest';
import { newObjective } from '../project/story';
import type { GameState } from '../runtime/game';
import { goalMet, hurtFrom, project, type GoalWorld, type ThingSpot } from './hudProbe';
import { actionOfKey, bindingsOf, keyName, reservedKey, schemeKeys } from './prefs';

const thing = (id: string, type: string, x: number, y: number) => ({ id, type, x, y, angle: 0, props: {} }) as ThingSpot['thing'];
const spots = new Map<string, ThingSpot>([
  ['key', { thing: thing('key', 'key_red', 5.5, 5.5), floor: 0, z: 0 }],
  ['idol', { thing: thing('idol', 'artifact', 8.5, 2.5), floor: 0, z: 0 }],
  ['door', { thing: thing('door', 'exit', 20.5, 9.5), floor: 0, z: 0 }],
]);
const world = (patch: Partial<GoalWorld> = {}): GoalWorld => ({
  x: 2,
  y: 2,
  floor: 0,
  finished: false,
  enemies: [],
  pickups: [{ type: 'key_red', x: 5.5, y: 5.5, z: 0, taken: false }] as GoalWorld['pickups'],
  secrets: { found: 0, total: 2 } as GoalWorld['secrets'],
  read: new Set(),
  collected: new Set(),
  flags: new Set(),
  fired: new Set(),
  ...patch,
});

describe('objective goals', () => {
  it('take: a pickup taken, or an artifact collected', () => {
    const o = newObjective('Find the red key', 'take', { thing: 'key' });
    expect(goalMet(o, world(), spots, [])).toBe(false);
    expect(goalMet(o, world({ pickups: [{ type: 'key_red', x: 5.5, y: 5.5, z: 0, taken: true }] as GoalWorld['pickups'] }), spots, [])).toBe(true);
    const idol = newObjective('Take the idol', 'take', { thing: 'idol' });
    expect(goalMet(idol, world({ collected: new Set(['idol']) }), spots, [])).toBe(true);
  });

  it('reach: within two cells on the same floor', () => {
    const o = newObjective('Get to the exit', 'reach', { thing: 'door' });
    expect(goalMet(o, world({ x: 15, y: 9 }), spots, [])).toBe(false);
    expect(goalMet(o, world({ x: 19, y: 9 }), spots, [])).toBe(true);
    expect(goalMet(o, world({ x: 19, y: 9, floor: 1 }), spots, [])).toBe(false);
  });

  it('kill, flags, events, secrets, collectibles and the exit', () => {
    const enemies = [{ id: 'boss', health: 0, mode: 'dead' }] as GameState['enemies'];
    expect(goalMet(newObjective('Defeat it', 'kill', { thing: 'boss' }), world({ enemies }), spots, [])).toBe(true);
    expect(goalMet(newObjective('All', 'kill_all'), world({ enemies }), spots, [])).toBe(true);
    expect(goalMet(newObjective('Talk', 'flag', { flag: 'met' }), world({ flags: new Set(['met']) }), spots, [])).toBe(true);
    expect(goalMet(newObjective('Vault', 'event', { event: 'e1' }), world({ fired: new Set(['e1']) }), spots, [])).toBe(true);
    expect(goalMet(newObjective('Secrets', 'secrets'), world(), spots, [])).toBe(false);
    expect(goalMet(newObjective('All', 'collect_all'), world({ collected: new Set(['idol']) }), spots, ['idol'])).toBe(true);
    expect(goalMet(newObjective('Out', 'exit'), world({ finished: true }), spots, [])).toBe(true);
  });
});

describe('markers on screen', () => {
  const eye = { x: 0, y: 0, yaw: 0, pitch: 0, eyeZ: 4, aim: null } as unknown as GameState;
  it('puts a point straight ahead in the middle, one to the right on the right, one behind nowhere', () => {
    expect(project(eye, { x: 10, y: 0, z: 0 }, 16 / 9).sx).toBeCloseTo(0.5);
    const right = project(eye, { x: 10, y: 3, z: 0 }, 16 / 9);
    expect(right.sx!).toBeGreaterThan(0.5);
    expect(right.rel).toBeGreaterThan(0);
    expect(project(eye, { x: -10, y: 0, z: 0 }, 16 / 9).sx).toBeNull();
  });
});

describe('damage direction', () => {
  it('points at the nearest awake enemy; none for a floor that hurts', () => {
    const base = { x: 5, y: 5, yaw: 0, hazard: null, water: { under: false }, shotsFlying: [] } as unknown as GameState;
    const s = { ...base, enemies: [{ id: 'a', x: 5, y: 9, health: 10, mode: 'chase', awake: true, sees: true }] } as unknown as GameState;
    expect(hurtFrom(s)).toBeCloseTo(90);
    expect(hurtFrom({ ...s, hazard: 'lava' } as unknown as GameState)).toBeNull();
  });
});

describe('key bindings', () => {
  it('keeps both layouts: standard (Space jumps) and alternative (Space shoots, V jumps, arrows look, Q aims)', () => {
    const std = schemeKeys('standard');
    expect(actionOfKey(std, 'Space')).toBe('jump');
    expect(actionOfKey(std, 'KeyQ')).toBe('aim');
    const alt = schemeKeys('alternative');
    expect(actionOfKey(alt, 'Space')).toBe('fire');
    expect(actionOfKey(alt, 'KeyV')).toBe('jump');
    expect(actionOfKey(alt, 'ArrowUp')).toBe('lookUp');
    expect(actionOfKey(alt, 'KeyQ')).toBe('aim');
  });

  it("uses the player's own keys over the layout's", () => {
    const b = bindingsOf({ scheme: 'standard', keys: { jump: ['KeyK'], forward: ['KeyI'] } });
    expect(actionOfKey(b, 'KeyK')).toBe('jump');
    expect(actionOfKey(b, 'Space')).toBeNull();
    expect(actionOfKey(b, 'KeyS')).toBe('back');
  });

  it('never lets Ctrl (Ctrl+W closes the tab) or other browser keys be game keys', () => {
    expect(reservedKey('ControlLeft')).toMatch(/Ctrl/);
    expect(reservedKey('ControlRight')).toMatch(/Ctrl/);
    expect(reservedKey('MetaLeft')).not.toBeNull();
    expect(reservedKey('AltLeft')).not.toBeNull();
    expect(reservedKey('Escape')).not.toBeNull();
    expect(reservedKey('KeyK')).toBeNull();
    expect(keyName('KeyK')).toBe('K');
    expect(keyName('Space')).toBe('Space');
  });
});
