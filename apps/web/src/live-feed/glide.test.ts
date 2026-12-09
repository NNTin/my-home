import { describe, expect, it } from 'vitest';
import { colourOf, GLIDE_MS, gliding, retarget, sample, turnBetween, type Shown } from './glide';

const at = (x: number, yaw: number | null = 0): Shown => ({
  x,
  y: 0,
  z: 0,
  yaw: yaw ?? undefined,
  levelId: 'ground',
});

describe('gliding a remote marker', () => {
  it('slides to the new pose within the glide and then rests there', () => {
    const first = retarget(undefined, at(0), 1000);
    expect(sample(first, 1000)).toEqual(at(0));
    const next = retarget(first, at(1), 2000);
    expect(sample(next, 2000).x).toBe(0);
    expect(sample(next, 2000 + GLIDE_MS / 2).x).toBeCloseTo(0.5);
    expect(gliding(next, 2000 + GLIDE_MS - 1)).toBe(true);
    expect(sample(next, 2000 + GLIDE_MS)).toEqual(at(1));
    expect(gliding(next, 2000 + GLIDE_MS)).toBe(false);
  });

  it('starts a new glide from where the marker is drawn, not from where it was heading', () => {
    const one = retarget(retarget(undefined, at(0), 0), at(1), 0);
    const two = retarget(one, at(1.2), GLIDE_MS / 2);
    expect(two.from.x).toBeCloseTo(0.5);
    expect(sample(two, GLIDE_MS / 2 + GLIDE_MS).x).toBeCloseTo(1.2);
  });

  it('turns the short way round, across ±π', () => {
    expect(turnBetween(3, -3)).toBeCloseTo(2 * Math.PI - 6);
    expect(turnBetween(-3, 3)).toBeCloseTo(6 - 2 * Math.PI);
    expect(turnBetween(0, Math.PI / 2)).toBeCloseTo(Math.PI / 2);
    const turning = retarget(retarget(undefined, at(0, 3), 0), at(0, -3), 0);
    const half = sample(turning, GLIDE_MS / 2).yaw ?? Number.NaN;
    expect(half).toBeCloseTo(3 + (2 * Math.PI - 6) / 2);
    expect(Math.abs(half)).toBeGreaterThan(3);
  });

  it('snaps on a jump instead of sliding across the house', () => {
    const resting = retarget(undefined, at(0), 0);
    const moved = retarget(resting, at(8), 500);
    expect(sample(moved, 500)).toEqual(at(8));
    expect(gliding(moved, 500)).toBe(true);
  });

  it('keeps a pose without yaw without a heading, and takes yaw as it comes', () => {
    const blind = retarget(retarget(undefined, at(0, null), 0), at(1, null), 0);
    expect(sample(blind, GLIDE_MS / 2).yaw).toBeUndefined();
    const found = retarget(blind, at(1, 1), GLIDE_MS);
    expect(sample(found, GLIDE_MS).yaw).toBe(1);
  });

  it('gives each entity its own steady colour', () => {
    expect(colourOf('entity-one')).toBe(colourOf('entity-one'));
    expect(colourOf('entity-one')).not.toBe(colourOf('entity-two'));
    expect(colourOf('entity-one')).toMatch(/^hsl\(\d+, 70%, 50%\)$/);
  });
});
