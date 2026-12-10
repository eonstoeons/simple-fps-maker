import { describe, expect, it } from 'vitest';
import { bindPose, parseGLB, poseAt, posedVertices } from './index';
import { stripGLB } from './test-helpers';

const close = (a: ArrayLike<number>, b: number[], digits = 4) => b.forEach((v, i) => expect(a[i]).toBeCloseTo(v, digits));

describe('poseAt', () => {
  const m = parseGLB(stripGLB());
  const tipVertex = 9; // x = 0.1, y = 2: follows the Tip bone

  it('at rest, joint matrices are identity (the strip is bound as it stands)', () => {
    const pose = bindPose(m);
    expect(pose.world.length).toBe(16 * 3);
    expect(pose.joints).toHaveLength(1);
    close(pose.joints[0].subarray(16, 32), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    close(posedVertices(m, pose, m.meshes[0]).positions.subarray(tipVertex * 3, tipVertex * 3 + 3), [0.1, 2, 0]);
  });

  it('LINEAR rotation: the Tip bone is turned 90° about Z at t = 1, 45° at t = 0.5 (slerp)', () => {
    const p1 = poseAt(m, 0, 1);
    // Tip's world matrix: x axis → +y, y axis → -x, at (0, 1, 0).
    close(p1.world.subarray(32, 48), [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 1]);
    // Its joint matrix (world × inverse bind) takes the strip's top (0, 2, 0) to (-1, 1, 0).
    const J = p1.joints[0].subarray(16, 32);
    close([J[4] * 2 + J[12], J[5] * 2 + J[13]], [-1, 1]);
    const posed = posedVertices(m, p1, m.meshes[0]);
    close(posed.positions.subarray(tipVertex * 3, tipVertex * 3 + 3), [-1, 1.1, 0]);
    // Vertices bound to Root stay where they are.
    close(posed.positions.subarray(0, 3), [-0.1, 0, 0]);
    // Normals turn with the skin but stay unit length (this one faced +Z and still does).
    close(posed.normals!.subarray(tipVertex * 3, tipVertex * 3 + 3), [0, 0, 1]);
    const half = poseAt(m, 0, 0.5).world.subarray(32, 48);
    close(half, [Math.SQRT1_2, Math.SQRT1_2, 0, 0, -Math.SQRT1_2, Math.SQRT1_2, 0, 0, 0, 0, 1, 0, 0, 1, 0, 1]);
  });

  it('holds time at the ends unless asked to loop', () => {
    close(poseAt(m, 0, 5).world.subarray(32, 34), [0, 1]); // held at 90°
    close(poseAt(m, 0, -1).world.subarray(32, 34), [1, 0]); // held at 0°
    close(poseAt(m, 0, 1.5, { loop: true }).world.subarray(32, 34), [Math.SQRT1_2, Math.SQRT1_2]); // 1.5 wraps to 0.5
  });

  it('STEP holds each key until the next', () => {
    const rootX = (t: number) => poseAt(m, 1, t).world[16 + 12];
    expect(rootX(0)).toBe(0);
    expect(rootX(0.49)).toBe(0);
    expect(rootX(0.5)).toBe(1);
    expect(rootX(0.99)).toBe(1);
    expect(rootX(1)).toBe(2);
    // A child follows its parent: Tip is at Root + (0, 1, 0).
    expect(poseAt(m, 1, 0.75).world[32 + 12]).toBe(1);
  });

  it('CUBICSPLINE follows the Hermite curve with the key tangents', () => {
    // Keys: 0 at t = 0 (out-tangent 2), 1 at t = 1 (in-tangent -1).
    const hermite = (u: number) => (u ** 3 - 2 * u ** 2 + u) * 2 + (-2 * u ** 3 + 3 * u ** 2) * 1 + (u ** 3 - u ** 2) * -1;
    for (const t of [0.1, 0.25, 0.5, 0.8]) expect(poseAt(m, 2, t).world[16 + 12]).toBeCloseTo(hermite(t), 5);
    // Not a straight line: the start tangent overshoots it.
    expect(poseAt(m, 2, 0.25).world[16 + 12]).toBeGreaterThan(0.25 + 0.1);
  });
});
