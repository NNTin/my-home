import { describe, expect, it } from 'vitest';
import { placed, xrToHome } from './ar-camera';
import { toHome } from './frame';
import { handJoints, wristDepth, type Point3 } from './hand-joints';

const F = 1.4;
const PROJECTION = [F, 0, 0, 0, 0, F * 2, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0];
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

const METRIC: Point3[] = [
  { x: 0, y: 0, z: 0 },
  { x: 0.03, y: -0.02, z: -0.01 },
  { x: 0, y: -0.09, z: 0.01 },
  { x: -0.04, y: -0.08, z: 0.02 },
];

function seenAt(depth: number, shift = { x: 0.05, y: 0.02 }) {
  return METRIC.map(({ x, y, z }) => {
    const away = depth + z;
    const ndcX = (F * (x + shift.x)) / away;
    const ndcY = (F * 2 * (-y + shift.y)) / away;
    return { x: (ndcX + 1) / 2, y: (1 - ndcY) / 2 };
  });
}

describe('the hand in three dimensions', () => {
  it('finds how far the wrist is from the size of the hand in the picture', () => {
    expect(wristDepth(seenAt(0.4), METRIC, PROJECTION)).toBeCloseTo(0.4, 1);
    expect(wristDepth(seenAt(0.7), METRIC, PROJECTION)).toBeCloseTo(0.7, 1);
    expect(wristDepth(seenAt(5), METRIC, PROJECTION)).toBe(1.2);
    expect(wristDepth([], METRIC, PROJECTION)).toBe(0.45);
  });

  it('puts each joint on its ray through the picture, at the hand’s own depth', () => {
    const joints = handJoints(seenAt(0.5), METRIC, PROJECTION, IDENTITY);
    expect(joints).toHaveLength(METRIC.length);
    const [wrist, , tip] = joints;
    expect(wrist?.x).toBeCloseTo(0.05, 2);
    expect(wrist?.y).toBeCloseTo(0.02, 2);
    expect(wrist?.z).toBeCloseTo(-0.5, 1);
    expect((tip?.y ?? 0) - (wrist?.y ?? 0)).toBeCloseTo(0.09, 2);
    expect((tip?.z ?? 0) - (wrist?.z ?? 0)).toBeCloseTo(-0.01, 2);
  });

  it('moves with the camera, and still stands without the metric hand', () => {
    const moved = [...IDENTITY];
    moved[12] = 2;
    moved[13] = 1.3;
    moved[14] = -4;
    const [wrist] = handJoints(seenAt(0.5), METRIC, PROJECTION, moved);
    expect(wrist?.x).toBeCloseTo(2.05, 2);
    expect(wrist?.y).toBeCloseTo(1.32, 2);
    expect(wrist?.z).toBeCloseTo(-4.5, 1);
    const [flat] = handJoints(seenAt(0.5), null, PROJECTION, IDENTITY);
    expect(flat?.z).toBeCloseTo(-0.45, 6);
  });

  it('carries a point of the phone’s frame into the home as the plan transform does', () => {
    const plan = { yaw: 0.7, tx: 3.2, tz: -1.4, ty: 0 };
    const matrix = xrToHome(plan, 0.15, -2.6);
    for (const [x, y, z] of [
      [0, 0, 0],
      [1.5, 1.3, -2],
      [-4, 0.15, 6],
    ] as const) {
      const expected = toHome(plan, x, y, z);
      const at = placed(matrix, x, y, z);
      expect(at.x).toBeCloseTo(expected.x, 6);
      expect(at.y).toBeCloseTo(y - 0.15 - 2.6, 6);
      expect(at.z).toBeCloseTo(expected.z, 6);
    }
  });
});
