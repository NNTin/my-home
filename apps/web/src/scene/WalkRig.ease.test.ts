import { describe, expect, it } from 'vitest';
import { easedFeet } from './WalkRig';

describe("the walking camera's height", () => {
  it('eases to a new floor over frames, and a calm camera gets there in one', () => {
    const eased = easedFeet(0, 3, 1 / 60, false);
    expect(eased).toBeGreaterThan(0);
    expect(eased).toBeLessThan(3);
    expect(easedFeet(0, 3, 1 / 60, true)).toBe(3);
  });
});
