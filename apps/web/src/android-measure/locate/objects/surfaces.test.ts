import { describe, expect, it } from 'vitest';
import { SNAP_M, standingHeight, type Surface } from './surfaces';

const seat: Surface = {
  polygon: [
    [1, 1],
    [1.45, 1],
    [1.45, 1.5],
    [1, 1.5],
  ],
  top: 0.46,
};
const table: Surface = {
  polygon: [
    [0.5, 0.5],
    [2, 0.5],
    [2, 2],
    [0.5, 2],
  ],
  top: 0.75,
};

describe('the top an animal is seen on', () => {
  it('is the seat under it when the measured height is close to it', () => {
    expect(standingHeight([seat], 1.2, 1.2, 0.53)).toBe(0.46);
    expect(standingHeight([seat], 1.55, 1.2, 0.4)).toBe(0.46);
  });

  it('is the closest top when pieces overlap, as a chair pushed under a table', () => {
    expect(standingHeight([table, seat], 1.2, 1.2, 0.5)).toBe(0.46);
    expect(standingHeight([table, seat], 1.2, 1.2, 0.8)).toBe(0.75);
  });

  it('stays the measured height away from a piece or too far above its top', () => {
    expect(standingHeight([seat], 2.5, 1.2, 0.5)).toBe(0.5);
    expect(standingHeight([seat], 1.2, 1.2, 0.75)).toBe(0.75);
    expect(0.75 - seat.top).toBeGreaterThan(SNAP_M);
    expect(standingHeight([], 1.2, 1.2, 0.5)).toBe(0.5);
  });
});
