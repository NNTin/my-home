import { catalog, effectiveParams, PARASOL_BASE } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { boundsOf, type Bounds } from '../../test/pieces/extent';
import { pieces } from '../registry';

const EPSILON = 1e-6;
const WIDTHS = [2.8, 3, 3.2, 3.5, 4, 4.5];
const DEPTHS = [2.2, 2.6, 3, 3.2, 3.5];

const type = catalog.get('garden.parasol');
const piece = pieces.get('garden.parasol');

const draw = (overrides: Record<string, unknown>) => {
  if (!type || !piece) throw new Error('garden.parasol is not in the catalogue');
  const { values } = effectiveParams(type, overrides);
  return piece.parts(values, { width: 1, height: 1, wallDepth: 1 });
};

const overlap = (a: Bounds, b: Bounds) =>
  a.every(([lo, hi], i) => {
    const [blo, bhi] = b[i] ?? [0, 0];
    return Math.min(hi, bhi) - Math.max(lo, blo) > EPSILON;
  });

const along = (b: Bounds, axis: 0 | 2) => b[axis][1] - b[axis][0];

describe('the cantilever parasol', () => {
  it('keeps every part clear of its mast, closed and open, over its whole width and depth', () => {
    for (const canopy of ['closed', 'open'])
      for (const width of WIDTHS)
        for (const depth of DEPTHS) {
          const parts = draw({ canopy, width, depth });
          const masts = parts.filter((p) => p.role === 'post');
          const [only] = masts;
          expect(masts).toHaveLength(1);
          if (!only) return;
          const mast = boundsOf(only);
          const through = parts
            .filter((p) => p.role !== 'post')
            .filter((p) => overlap(boundsOf(p), mast))
            .map((p) => `${p.shape} ${p.role}`);
          expect({ canopy, width, depth, through }).toEqual({ canopy, width, depth, through: [] });
        }
  });

  it('stands on a cross: one bar along x and one along z', () => {
    const bars = draw({})
      .filter((p) => p.role === 'frame')
      .map(boundsOf)
      .filter((b) => b[1][1] < 0.1);
    expect(bars.some((b) => along(b, 0) >= PARASOL_BASE - EPSILON && along(b, 2) < 0.2)).toBe(true);
    expect(bars.some((b) => along(b, 2) >= PARASOL_BASE - EPSILON && along(b, 0) < 0.2)).toBe(true);
  });
});
