import { describe, expect, it } from 'vitest';
import { formatCm, parseCm } from '../index';

describe('centimetres', () => {
  it('formats with one decimal', () => {
    expect(formatCm(0.925)).toBe('92.5 cm');
    expect(formatCm(2)).toBe('200.0 cm');
    expect(formatCm(0.0004)).toBe('0.0 cm');
  });

  it('parses a comma or a point, rounded to the millimetre', () => {
    expect(parseCm('92,5')).toBe(0.925);
    expect(parseCm('92.5')).toBe(0.925);
    expect(parseCm(' 160 cm ')).toBe(1.6);
    expect(parseCm('12.34')).toBe(0.123);
    for (const bad of ['', 'abc', '1,2,3', '9 m']) expect(parseCm(bad), bad).toBeUndefined();
  });

  it('round-trips', () => {
    for (const metres of [0.001, 0.06, 0.925, 1.6, 2.235]) {
      expect(parseCm(formatCm(metres))).toBe(metres);
    }
  });
});
