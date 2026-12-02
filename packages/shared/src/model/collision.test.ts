import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { findCollisions } from './collision';
import { floorPlan } from './floor-plan';
import { HomeModel } from './home-model';
import { rectangle, transform } from './plan-maths';

const mockHome = HomeModel.parse(
  JSON.parse(readFileSync(new URL('../../test-fixtures/mock-home.json', import.meta.url), 'utf8')),
);
const plan = floorPlan(mockHome, 'souterrain')!;
const box = (id: string, at: [number, number], w = 1, d = 1, r = 0) => ({
  id,
  polygon: transform(rectangle(w, d), at, r),
});

describe('findCollisions', () => {
  it('flags overlapping items, both ways', () => {
    const result = findCollisions(
      [box('a', [-3, 2.5]), box('b', [-2.5, 2.5]), box('c', [-1.5, 3.4])],
      [],
    );
    expect(result.get('a')).toEqual({ itemIds: ['b'], wallIds: [] });
    expect(result.get('b')?.itemIds).toEqual(['a']);
    expect(result.has('c')).toBe(false);
  });

  it('ignores items that only touch', () => {
    expect(findCollisions([box('a', [-3, 2.5]), box('b', [-2, 2.5])], []).size).toBe(0);
  });

  it('flags items overlapping a wall, but not flush against it', () => {
    expect(findCollisions([box('a', [-3, 1.2])], plan.walls).get('a')?.wallIds).toEqual([
      'souterrain-wall-living-bedroom',
    ]);
    expect(findCollisions([box('a', [-3, 1.56])], plan.walls).size).toBe(0);
  });

  it('lets items stand in a doorway but not in a window parapet', () => {
    expect(findCollisions([box('a', [-0.5, 2.45], 0.3, 0.5)], plan.walls).size).toBe(0);
    expect(findCollisions([box('a', [-0.5, 3.4], 0.3, 0.5)], plan.walls).size).toBe(1);
    expect(findCollisions([box('a', [-3.3, 3.9], 0.5, 0.5)], plan.walls).size).toBe(1);
  });
});
