import type { DoorSwing } from '@my-home/shared';
import { LIVE_DOORS } from '@my-home/shared/live';
import { describe, expect, it } from 'vitest';
import { depthFrame, type Block, type DoorPoint, type Shot } from '../../../test/door-depth';
import { fitDoor } from './fit';
import { raysOf } from './rays';

const LEFT: DoorSwing = {
  openingId: 'left',
  levelId: 'level',
  pivot: [1, 2],
  closed: [1, 0],
  opened: [0, 1],
  width: 0.86,
  thickness: 0.12,
  bottom: 0,
  top: 2.01,
};
const RIGHT: DoorSwing = {
  ...LEFT,
  openingId: 'right',
  pivot: [4, -1],
  closed: [0, -1],
  opened: [-1, 0],
};
const FRONT: DoorPoint = { a: 1.4, b: 2.2, height: 1.5 };
const PUSH: DoorPoint[] = [FRONT, { a: -0.8, b: 2, height: 1.5 }, { a: 0.4, b: 3, height: 1.4 }];
const PULL: DoorPoint[] = [
  { a: 1.2, b: -2.4, height: 1.45 },
  { a: -0.6, b: -2, height: 1.5 },
  { a: 0.4, b: -3, height: 1.6 },
];
const PERSON: Block = {
  from: { a: 0.45, b: -0.25, height: 0 },
  to: { a: 0.85, b: 0.05, height: 1.75 },
};
const CHAIR: Block = {
  from: { a: 0.2, b: 0.9, height: 0 },
  to: { a: 0.7, b: 1.3, height: 0.95 },
};
const ANGLES = [0, 30, 60, 90];
const tolerance = (angle: number) => (angle === 0 ? 5 : 10);

function fit(swing: DoorSwing, angle: number, shot: Shot, blocks: readonly Block[] = []) {
  return fitDoor(swing, raysOf(depthFrame({ swing, angle, blocks }, shot)));
}

function confident(swing: DoorSwing, angle: number, eyes: DoorPoint[], blocks?: Block[]) {
  return eyes.flatMap((eye, seed) => {
    const found = fit(swing, angle, { eye, seed: seed + angle }, blocks);
    return found && found.confidence >= LIVE_DOORS.leastConfidence ? [found.angle] : [];
  });
}

describe('fitDoor on synthetic depth', () => {
  for (const swing of [LEFT, RIGHT])
    for (const [side, eyes] of [
      ['push', PUSH],
      ['pull', PULL],
    ] as const)
      for (const angle of ANGLES)
        it(`reads ${angle}° of a ${swing.openingId}-hinged door from its ${side} side`, () => {
          const angles = confident(swing, angle, eyes);
          expect(angles.length).toBeGreaterThan(0);
          for (const found of angles)
            expect(Math.abs(found - angle)).toBeLessThanOrEqual(tolerance(angle));
        });

  it('keeps the angle with the lower part of the leaf hidden', () => {
    for (const angle of [30, 60]) {
      const angles = confident(LEFT, angle, PUSH, [CHAIR]);
      expect(angles.length).toBeGreaterThan(0);
      for (const found of angles) expect(Math.abs(found - angle)).toBeLessThanOrEqual(10);
    }
  });

  it('does not move the angle for a person in the doorway', () => {
    for (const angle of ANGLES)
      for (const found of confident(LEFT, angle, [...PUSH, ...PULL], [PERSON]))
        expect(Math.abs(found - angle)).toBeLessThanOrEqual(tolerance(angle));
  });

  it('reads through a turned plan', () => {
    const plan = { yaw: 0.8, tx: -1.5, tz: 2.2, ty: 0 };
    const found = fit(LEFT, 30, { eye: FRONT, plan, seed: 9 });
    expect(Math.abs((found?.angle ?? Infinity) - 30)).toBeLessThanOrEqual(10);
  });

  it('says nothing about a door out of view or out of reach', () => {
    const away = { eye: { a: 0.4, b: 3.3, height: 1.5 }, look: { a: 0.4, b: 9, height: 1.5 } };
    expect(fit(LEFT, 30, away)).toBeNull();
    const frame = depthFrame({ swing: LEFT, angle: 30 }, { eye: FRONT });
    expect(fitDoor({ ...LEFT, pivot: [9, 9] }, raysOf(frame))).toBeNull();
  });
});
