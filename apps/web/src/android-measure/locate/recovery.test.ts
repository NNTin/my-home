import { pointInPolygon, rotate, type Vec2 } from '@my-home/shared';
import { Matrix4 } from 'three';
import { describe, expect, it } from 'vitest';
import { applyCorrection, IDENTITY } from './frame';
import type { LocateMap, Segment } from './map';
import { runToEnd } from './match';
import { DEFAULT_PARAMS } from './params';
import { recoverFix, recoveryFor } from './recovery';
import { addSweep, sweepPoints, type RayPoint, type Sweep } from './sweep';

const LEVEL = 'test-floor';
const HALL: Vec2[] = [
  [0, 0],
  [5, 0],
  [5, 2.8],
  [3.7, 2.8],
  [3.7, 4.7],
  [0, 4.7],
];
const SMALL: Vec2[] = [
  [7, 0],
  [9.5, 0],
  [9.5, 2.7],
  [7, 2.7],
];
const SQUARE: Vec2[] = [
  [0, 0],
  [5, 0],
  [5, 5],
  [0, 5],
];
const PRIOR = { x: 8.3, z: 1.4 };

function walls(outline: readonly Vec2[]): Segment[] {
  const [first, ...rest] = outline;
  if (!first) return [];
  return [...rest, first].map(([bx, bz], index) => {
    const [ax, az] = outline[index] ?? first;
    return { ax, az, bx, bz, weight: 1, levelId: LEVEL };
  });
}

function rayLength([cx, cz]: Vec2, [dx, dz]: Vec2, outline: Vec2[]): number {
  const ranges = walls(outline).flatMap(({ ax, az, bx, bz }) => {
    const sx = bx - ax;
    const sz = bz - az;
    const determinant = dx * sz - dz * sx;
    if (Math.abs(determinant) < 1e-8) return [];
    const range = ((ax - cx) * sz - (az - cz) * sx) / determinant;
    const hit = ((ax - cx) * dz - (az - cz) * dx) / determinant;
    return range > 0 && hit >= 0 && hit <= 1 ? [range] : [];
  });
  return Math.min(...ranges);
}

function observations(outline: Vec2[], at: Vec2): RayPoint[] {
  return Array.from({ length: 240 }, (_, index) => {
    const bearing = (2 * Math.PI * index) / 240;
    const vector: Vec2 = [Math.cos(bearing), Math.sin(bearing)];
    const distance = rayLength(at, vector, outline) * (index % 7 === 0 ? 0.62 : 1);
    const [dx, dz] = rotate([vector[0] * distance, vector[1] * distance], 0.7);
    return { x: PRIOR.x + dx, z: PRIOR.z + dz, origin: PRIOR };
  });
}

function locate(areas: Vec2[][], points: RayPoint[]) {
  const segments = areas.flatMap(walls);
  const map: LocateMap = {
    segments,
    scored: segments,
    known: [],
    recovery: { levelId: LEVEL, areas },
  };
  const recovery = recoveryFor(map);
  if (!recovery) throw new Error('test floor has recovery geometry');
  return runToEnd(recoverFix(recovery, points, DEFAULT_PARAMS));
}

describe('floor-wide first-fix recovery', () => {
  it('recovers the position across rooms despite a wrong start and closer foreground returns', () => {
    const expected: Vec2 = [2.4, 1.8];
    const result = locate([HALL, SMALL], observations(HALL, expected));
    if (!result?.refined) throw new Error('the scan should identify a position');
    expect(['accepted', 'position only']).toContain(result.outcome);
    const actual = applyCorrection(result.refined, PRIOR.x, PRIOR.z);
    expect(pointInPolygon([actual.x, actual.z], HALL)).toBe(true);
    expect(Math.hypot(actual.x - expected[0], actual.z - expected[1])).toBeLessThan(0.35);
  });

  it('preserves a position when distinct headings fit the same spot', () => {
    const result = locate([SQUARE, SMALL], observations(SQUARE, [2.5, 2.5]));
    expect(result?.outcome).toBe('position only');
  });

  it('keeps indistinguishable room positions ambiguous', () => {
    const copied = SQUARE.map(([x, z]): Vec2 => [x + 8, z]);
    const result = locate([SQUARE, copied], observations(SQUARE, [2.5, 2.5]));
    expect(result?.outcome).toBe('small margin');
  });

  it('keeps a one-sided scan from producing a floor-wide fix', () => {
    const points = observations(HALL, [2.4, 1.8]).slice(0, 100);
    expect(locate([HALL, SMALL], points)).toBeNull();
  });

  it('reserves observations for later camera headings after the first sector fills', () => {
    const sweep: Sweep = new Map();
    const points = Array.from({ length: 40 }, (_, index) => ({ x: index * 0.1, z: 1 }));
    const params = { ...DEFAULT_PARAMS, bufferMost: 120 };
    addSweep(sweep, points, new Matrix4().elements, IDENTITY, params);
    addSweep(
      sweep,
      points,
      new Matrix4().makeRotationY(Math.PI).setPosition(1, 0, 0).elements,
      IDENTITY,
      params,
    );
    const sample = sweepPoints(sweep, 400);
    expect(sample).toHaveLength(20);
    expect(new Set(sample.map(({ origin }) => origin.x))).toEqual(new Set([0, 1]));
  });
});
