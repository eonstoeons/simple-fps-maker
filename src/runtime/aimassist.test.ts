import { describe, expect, it } from 'vitest';
import { assistFor, DEFAULT_CONTROLLER, normalizeController } from '../project/controller';
import { assistFollow, assistScale, pickAssistTarget, type AssistOptions, type AssistTarget, type AssistView } from './aimassist';

const view = (over: Partial<AssistView> = {}): AssistView => ({ x: 0, y: 0, z: 1.6, yaw: 0, pitch: 0, vx: 0, vy: 0, ...over });
const enemy = (x: number, y: number, over: Partial<AssistTarget> = {}): AssistTarget => ({ x, y, z: 0, h: 1.8, r: 0.35, vx: 0, vy: 0, ...over });
const full: AssistOptions = { strength: 1, slowdown: true, friction: true, rotation: true };

describe('controller aim assist', () => {
  it('helps only near an enemy in front, within range', () => {
    // 10 cells ahead, a little up (its chest): on it.
    expect(pickAssistTarget(view(), [enemy(10, 0)])?.q).toBeLessThan(0.4);
    // Well to the side, behind, or out of range: nothing.
    expect(pickAssistTarget(view(), [enemy(10, 4)])).toBeNull();
    expect(pickAssistTarget(view(), [enemy(-10, 0)])).toBeNull();
    expect(pickAssistTarget(view(), [enemy(30, 0)])).toBeNull();
    // Looking at the floor in front of it: not on it.
    expect(pickAssistTarget(view({ pitch: -0.6 }), [enemy(10, 0)])).toBeNull();
    // Of two, the one nearer the crosshair.
    expect(pickAssistTarget(view(), [enemy(10, 0.4), enemy(12, 0.05)])?.index).toBe(1);
  });

  it('slows turning near an enemy, more on it and with strength, never below a third, never speeds it up', () => {
    const on = pickAssistTarget(view(), [enemy(10, 0)]);
    const near = pickAssistTarget(view(), [enemy(10, 0.6)]);
    expect(near).not.toBeNull();
    expect(assistScale(null, full)).toBe(1);
    expect(assistScale(on, full)).toBeLessThan(assistScale(near, full));
    expect(assistScale(on, { ...full, strength: 0.5 })).toBeGreaterThan(assistScale(on, full));
    expect(assistScale(on, { ...full, strength: 0 })).toBe(1);
    expect(assistScale(on, full)).toBeGreaterThanOrEqual(0.35);
    expect(assistScale(on, { ...full, slowdown: false, friction: false })).toBe(1);
  });

  it('follows part of a moving enemy only while the player moves or turns, gently', () => {
    const t = enemy(10, 0, { vx: 0, vy: 3 }); // crossing left to right at 3 cells a second
    const pick = pickAssistTarget(view(), [t]);
    const turn = assistFollow(view(), t, pick, full, true, 1 / 60);
    expect(turn).toBeGreaterThan(0);
    // The enemy's own bearing turns 0.3 rad/s; the view follows less than that.
    expect(turn * 60).toBeLessThan(0.3);
    expect(assistFollow(view(), t, pick, full, false, 1 / 60)).toBe(0);
    expect(assistFollow(view(), t, pick, { ...full, rotation: false }, true, 1 / 60)).toBe(0);
    // Standing still: nothing to follow.
    expect(assistFollow(view(), enemy(10, 0), pick, full, true, 1 / 60)).toBe(0);
    // Never faster than 1 rad/s, however fast it crosses.
    const fast = enemy(1.5, 0, { vy: 40 });
    expect(Math.abs(assistFollow(view(), fast, pickAssistTarget(view(), [fast]), full, true, 1))).toBeLessThanOrEqual(1);
  });
});

describe("the creator's controller choices", () => {
  it('absent stays absent; repaired when broken', () => {
    expect(normalizeController(undefined)).toBeUndefined();
    expect(normalizeController({ aimAssist: 'weird', strength: 400, rotation: 'yes' })).toEqual({ ...DEFAULT_CONTROLLER, strength: 100 });
  });

  it("None wins; otherwise the player's choice, else the creator's start", () => {
    expect(assistFor({ ...DEFAULT_CONTROLLER, aimAssist: 'off' }, { on: true, strength: 100 })).toEqual({ on: false, strength: 0 });
    expect(assistFor(DEFAULT_CONTROLLER, { on: null, strength: null })).toEqual({ on: true, strength: 0.5 });
    expect(assistFor({ ...DEFAULT_CONTROLLER, aimAssist: 'optional' }, { on: null, strength: null }).on).toBe(false);
    expect(assistFor({ ...DEFAULT_CONTROLLER, aimAssist: 'optional' }, { on: true, strength: 80 })).toEqual({ on: true, strength: 0.8 });
    expect(assistFor(DEFAULT_CONTROLLER, { on: false, strength: null }).on).toBe(false);
  });
});
