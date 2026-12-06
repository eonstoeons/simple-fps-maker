import { describe, expect, it } from 'vitest';
import { createLevel } from '../project/defaults';
import { editFloor } from '../project/maps';
import { createRoom } from '../project/ops';
import { buildSpace } from '../project/space';
import { JUMP_HEIGHT, Mover, type PlayerState } from './player';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

function setup(ceilingHeight: number) {
  const level = createLevel('t', 10, 10);
  const l = editFloor(level, level.floors[0].id, (f) => createRoom(f, { x: 0, y: 0, w: 8, h: 8 }, { ...tex, ceilingHeight }));
  const mover = new Mover(buildSpace(l), () => []);
  const p: PlayerState = { x: 4, y: 4, z: 0, vz: 0, yaw: 0, pitch: 0, onGround: true, eyeZ: 5 };
  return { mover, p };
}

/** Run 1/60 s steps, returning the highest the feet got. */
function run(mover: Mover, p: PlayerState, seconds: number): number {
  let top = p.z;
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    mover.move(p, 0, 0, 1 / 60);
    mover.settleEye(p, 1 / 60);
    top = Math.max(top, p.z);
  }
  return top;
}

describe('jumping', () => {
  it('lifts the feet about JUMP_HEIGHT steps under a ceiling 10 steps high, and lands', () => {
    const { mover, p } = setup(10);
    expect(mover.jump(p)).toBe(true);
    const top = run(mover, p, 1);
    expect(top).toBeGreaterThan(JUMP_HEIGHT - 0.3);
    expect(top).toBeLessThanOrEqual(JUMP_HEIGHT + 0.01);
    expect(p.z).toBe(0);
    expect(p.onGround).toBe(true);
  });

  it('bumps the ceiling in a room of normal height', () => {
    const { mover, p } = setup(8);
    expect(mover.jump(p)).toBe(true);
    expect(run(mover, p, 1)).toBeLessThanOrEqual(2 + 1e-9);
    expect(p.z).toBe(0);
  });

  it('cannot jump again in mid-air, and the view follows the jump at once', () => {
    const { mover, p } = setup(10);
    mover.jump(p);
    run(mover, p, 0.1);
    expect(mover.jump(p)).toBe(false);
    expect(p.eyeZ).toBeCloseTo(p.z + 5, 5);
  });
});
