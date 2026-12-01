import { describe, expect, it } from 'vitest';
import { outlineArea, outlineBounds, outlinePerimeter } from './geometry';
import type { Polygon } from './home-model';

const outline = (points: [number, number][]): Polygon =>
  points.map(([x, z]) => ({
    x: { value: x, source: 'mock' as const },
    z: { value: z, source: 'mock' as const },
  }));

const rectangle = outline([
  [1, -2],
  [5, -2],
  [5, 1],
  [1, 1],
]);
const ell = outline([
  [0, 0],
  [4, 0],
  [4, 2],
  [2, 2],
  [2, 5],
  [0, 5],
]);

describe('the geometry of an outline', () => {
  it('has the area of its polygon, whichever way it is wound', () => {
    expect(outlineArea(rectangle)).toBeCloseTo(12);
    expect(outlineArea([...rectangle].reverse())).toBeCloseTo(12);
    expect(outlineArea(ell)).toBeCloseTo(14);
  });

  it('has the length of its edges as its perimeter', () => {
    expect(outlinePerimeter(rectangle)).toBeCloseTo(14);
    expect(outlinePerimeter(ell)).toBeCloseTo(18);
  });

  it('has bounds along x (width) and z (depth)', () => {
    expect(outlineBounds(rectangle)).toEqual({
      minX: 1,
      maxX: 5,
      minZ: -2,
      maxZ: 1,
      width: 4,
      depth: 3,
    });
    expect(outlineBounds(ell)).toMatchObject({ width: 4, depth: 5 });
  });
});
