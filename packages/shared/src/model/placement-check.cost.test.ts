import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeModel } from './home-model';
import { createGeometryCheck, type CheckedPiece } from './placement-check';

const calls = vi.hoisted(() => ({ count: 0 }));

vi.mock('./plan-maths', async (original) => {
  const maths = await original<typeof import('./plan-maths')>();
  const counted =
    <A extends unknown[], R>(run: (...args: A) => R) =>
    (...args: A): R => {
      calls.count += 1;
      return run(...args);
    };
  return {
    ...maths,
    pointInPolygon: counted(maths.pointInPolygon),
    convexOverlap: counted(maths.convexOverlap),
    distanceToSegment: counted(maths.distanceToSegment),
  };
});

const home = HomeModel.parse(
  JSON.parse(readFileSync(new URL('../../test-fixtures/mock-home.json', import.meta.url), 'utf8')),
);
const levelId = home.levels.map((level) => level.id).find(() => true) ?? '';

const chair = (id: string, x: number, z: number): CheckedPiece => ({
  id,
  typeId: 'furniture.chair',
  levelId,
  position: { x, z },
  rotationY: 0,
  params: {},
});

const others = (n: number) =>
  Array.from({ length: n }, (_, i) => chair(`other-${i}`, 50 + 3 * i, 0));

function costOfAMove(n: number, only: boolean) {
  const check = createGeometryCheck(home);
  const rest = others(n);
  const found = check.issues([...rest, chair('moved', -3, 2.5)]);
  calls.count = 0;
  const moved = chair('moved', -2.9, 2.4);
  const after = check.issues([...rest, moved], only ? { only: [moved.id] } : undefined);
  return { calls: calls.count, found: found.length, after: after.length };
}

beforeEach(() => {
  calls.count = 0;
});

describe('what the geometry check costs', () => {
  it('judges a piece that moved at a cost that does not grow with the pieces that stayed', () => {
    const few = costOfAMove(3, true);
    const many = costOfAMove(60, true);
    expect(few.calls).toBeGreaterThan(0);
    expect(many.calls).toBe(few.calls);
    expect(many.found).toBe(few.found + 57);
  });

  it('checks the whole layout again, after one piece moved, at the cost of that piece', () => {
    const few = costOfAMove(3, false);
    const many = costOfAMove(60, false);
    expect(many.calls).toBe(few.calls);
    expect(many.after).toBe(few.after + 57);
    expect(costOfAMove(60, true).calls).toBe(many.calls);
  });
});
