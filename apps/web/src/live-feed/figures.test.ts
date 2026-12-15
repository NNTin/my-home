import { describe, expect, it } from 'vitest';
import {
  ARM_REACH,
  BODY_HEIGHT,
  DEFAULT_DEVICE,
  figureKind,
  FOOTPRINT,
  footprints,
  phoneTransforms,
  VIEW_LENGTH,
} from './figures';

describe('which figure a live entity gets', () => {
  it('tells the phone holder, the walker and another person apart by their source', () => {
    expect(figureKind({ category: 'person', source: 'android-tracking' })).toBe('phone-holder');
    expect(figureKind({ category: 'person', source: 'walk' })).toBe('walker');
    expect(figureKind({ category: 'person', source: 'synthetic' })).toBe('person');
  });

  it('draws anything that is not a person as a thing, whatever its source', () => {
    expect(figureKind({ category: 'pet', source: 'android-tracking' })).toBe('thing');
    expect(figureKind({ category: 'robot', source: 'walk' })).toBe('thing');
  });
});

describe('the phone and its holder from a published device pose', () => {
  it('holds the phone at the device height, turned by its pitch and roll', () => {
    const { phone } = phoneTransforms({ height: 1.1, pitch: 0.4, roll: -0.2 });
    expect(phone.position).toEqual([0, 1.1, 0]);
    expect(phone.rotation).toEqual([0.4, 0, -0.2]);
  });

  it('looks level ahead at pitch 0, up for a positive pitch and down for a negative one', () => {
    expect(phoneTransforms({ height: 1.2, pitch: 0, roll: 0 }).looksAt).toEqual([
      0,
      1.2,
      -VIEW_LENGTH,
    ]);
    const up = phoneTransforms({ height: 1.2, pitch: Math.PI / 2, roll: 0 }).looksAt;
    expect(up[1]).toBeCloseTo(1.2 + VIEW_LENGTH);
    expect(up[2]).toBeCloseTo(0);
    const down = phoneTransforms({ height: 1.2, pitch: -Math.PI / 6, roll: 1 }).looksAt;
    expect(down[1]).toBeCloseTo(1.2 - VIEW_LENGTH / 2);
    expect(down[2]).toBeLessThan(0);
  });

  it('stands the holder an arm behind the phone, crouching with a low phone and never taller than a person', () => {
    expect(phoneTransforms({ height: 1.2, pitch: 0, roll: 0 }).body).toEqual({
      position: [0, 0, ARM_REACH],
      height: 1.5,
    });
    expect(phoneTransforms({ height: 0.1, pitch: 0, roll: 0 }).body.height).toBe(0.9);
    expect(phoneTransforms({ height: 2.4, pitch: 0, roll: 0 }).body.height).toBe(BODY_HEIGHT);
  });

  it('holds the phone at chest height, level, when no device pose is published', () => {
    expect(phoneTransforms()).toEqual(phoneTransforms(DEFAULT_DEVICE));
    expect(phoneTransforms(undefined).phone.rotation).toEqual([0, 0, 0]);
  });
});

describe('the footprints of a walker', () => {
  it('sets a left and a right print a stride apart', () => {
    const [left, right] = footprints();
    expect(left?.x).toBe(-(right?.x ?? 0));
    expect((right?.z ?? 0) - (left?.z ?? 0)).toBeCloseTo(FOOTPRINT.stride);
  });
});
