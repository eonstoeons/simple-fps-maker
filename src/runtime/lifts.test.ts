import { describe, expect, it } from 'vitest';
import { callLift, stepLifts, type LiftState } from './lifts';

function lift(patch: Partial<LiftState> = {}): LiftState {
  return {
    index: 0,
    floor: 0,
    cells: [{ x: 1, y: 1, column: 0, span: 0 }],
    rest: 0,
    to: 8,
    low: 0,
    high: 8,
    pos: 0,
    target: 0,
    wait: 0,
    waitTime: 1,
    speed: 16,
    touch: false,
    held: false,
    floorTexture: 'floor',
    wallTexture: 'wall',
    light: 1,
    ...patch,
  };
}

describe('lifts', () => {
  it('a lift a switch holds up, turned back by someone in the way, tries again after its wait', () => {
    const l = lift();
    const lifts = [l];
    l.held = true;
    callLift(l);
    stepLifts(lifts, 0.25, () => false);
    expect(l.pos).toBe(4);
    // Someone in the way: it goes back down.
    stepLifts(lifts, 0.1, () => true);
    expect(l.target).toBe(0);
    stepLifts(lifts, 0.5, () => false);
    expect(l.pos).toBe(0);
    // Still held: after its wait it goes up again, and stays there.
    stepLifts(lifts, 0.5, () => false);
    expect(l.target).toBe(0);
    stepLifts(lifts, 0.6, () => false);
    expect(l.target).toBe(8);
    stepLifts(lifts, 0.5, () => false);
    expect(l.pos).toBe(8);
    stepLifts(lifts, 5, () => false);
    expect(l.pos).toBe(8);
  });

  it('a held lift with no wait does not bob up and down while someone who does not fit is on it', () => {
    const l = lift({ waitTime: 0 });
    let someoneOn = true;
    // Someone on it fits up to 6, not higher (a low ceiling).
    const blocked = (_: LiftState, next: number) => someoneOn && next > 6;
    l.held = true;
    callLift(l);
    let turns = 0;
    let sounds = 0;
    let target = l.target;
    for (let t = 0; t < 10; t += 1 / 60) {
      sounds += stepLifts([l], 1 / 60, blocked).length;
      if (l.target !== target) turns++;
      target = l.target;
    }
    // Up, blocked once, back down: then it stays down, quietly.
    expect(turns).toBe(1);
    expect(sounds).toBeLessThanOrEqual(2);
    expect(l.pos).toBe(0);
    // They step off: it goes up within its pause, and stays.
    someoneOn = false;
    for (let t = 0; t < 2; t += 1 / 60) stepLifts([l], 1 / 60, blocked);
    expect(l.pos).toBe(8);
  });

  it('a lift that is not held stays down once it is back', () => {
    const l = lift();
    callLift(l);
    stepLifts([l], 0.25, () => false);
    stepLifts([l], 0.1, () => true);
    stepLifts([l], 0.5, () => false);
    expect(l.pos).toBe(0);
    stepLifts([l], 5, () => false);
    expect(l.pos).toBe(0);
    expect(l.target).toBe(0);
  });

  for (const waitTime of [0, 1]) {
    it(`a lift down from a ledge (wait ${waitTime}) that someone keeps from going back up sounds once, then stays quiet until it moves`, () => {
      const l = lift({ rest: 8, to: 0, pos: 8, target: 8, waitTime });
      let inTheWay = true;
      const blocked = (_: LiftState, next: number) => inTheWay && next > 0;
      // The game plays the start sound for each lift that changed and is now moving.
      const sounds = (dt: number) => stepLifts([l], dt, blocked).filter((q) => q.pos !== q.target).length;
      let played = callLift(l) ? 1 : 0;
      for (let t = 0; t < 10; t += 1 / 60) played += sounds(1 / 60);
      expect(l.pos).toBe(0);
      expect(played).toBe(1);
      // Out of the way: it goes back up, with one start sound.
      inTheWay = false;
      played = 0;
      for (let t = 0; t < 3; t += 1 / 60) played += sounds(1 / 60);
      expect(l.pos).toBe(8);
      expect(played).toBe(1);
    });
  }
});
