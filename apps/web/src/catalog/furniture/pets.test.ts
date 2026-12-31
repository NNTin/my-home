import { catalog, effectiveParams, furnitureSize } from '@my-home/shared';
import { assert, describe, expect, it } from 'vitest';
import { pieces } from '../registry';
import type { Part } from '../types';

function draw(id: string, overrides: Record<string, unknown> = {}): Part[] {
  const type = catalog.get(id);
  const piece = pieces.get(id);
  assert(type && piece);
  const { values } = effectiveParams(type, overrides);
  const size = furnitureSize(values);
  return piece.parts(values, { width: size.width, height: size.height, wallDepth: size.depth });
}

const top = (part: Part) => part.center[1] + part.size[1] / 2;

describe('the cat tree', () => {
  it('hangs a cave beside the post, and leaves it out when switched off', () => {
    const withCave = draw('furniture.cat-tree');
    const without = draw('furniture.cat-tree', { cave: 'none' });
    expect(withCave.length - without.length).toBe(6);
    expect(Math.max(...without.map(top))).toBeCloseTo(0.82);
  });

  it('leaves the cave out where it does not fit beside the post', () => {
    const narrow = draw('furniture.cat-tree', { width: 0.5, depth: 0.5, bed: 0.45 });
    expect(narrow).toHaveLength(draw('furniture.cat-tree', { cave: 'none' }).length);
  });
});

describe('the cat tree as a tower', () => {
  const tower = { layout: 'tower', width: 0.82, depth: 0.5, height: 1.0, cave: 'cube' };
  const left = (p: Part) => p.center[0] - p.size[0] / 2;
  const right = (p: Part) => p.center[0] + p.size[0] / 2;
  const back = (p: Part) => p.center[2] - p.size[2] / 2;
  const front = (p: Part) => p.center[2] + p.size[2] / 2;

  it('has posts, a base and platforms, a cube cave, a basket and a bed, inside the footprint and up to the height', () => {
    const parts = draw('furniture.cat-tree', tower);
    expect(parts.filter((p) => p.role === 'post')).toHaveLength(4);
    expect(parts.filter((p) => p.role === 'board').length).toBeGreaterThanOrEqual(4);
    const lathes = parts.filter((p) => p.shape === 'lathe');
    expect(lathes.some((p) => Math.abs(p.size[0] - 0.38) < 1e-9)).toBe(true);
    const cube = parts.find((p) => p.role === 'body' && p.shape === 'roundedBox');
    assert(cube);
    expect(left(cube)).toBeCloseTo(-0.41);
    expect(cube.size[0]).toBeCloseTo(0.33);
    expect(parts.some((p) => p.shape === 'extrude')).toBe(true);
    expect(Math.max(...parts.map(top))).toBeCloseTo(1.0);
    expect(Math.min(...parts.map((p) => p.center[1] - p.size[1] / 2))).toBeCloseTo(0);
    expect(Math.min(...parts.map(left))).toBeGreaterThanOrEqual(-0.41 - 1e-9);
    expect(Math.max(...parts.map(right))).toBeLessThanOrEqual(0.41 + 1e-9);
    expect(Math.min(...parts.map(back))).toBeGreaterThanOrEqual(-0.25 - 1e-9);
    expect(Math.max(...parts.map(front))).toBeLessThanOrEqual(0.25 + 1e-9);
  });

  it('puts the lower platform under the cave, the cave under the basket rim, and the bed on top', () => {
    const parts = draw('furniture.cat-tree', tower);
    const boards = parts
      .filter((p) => p.role === 'board')
      .map(top)
      .sort((a, b) => a - b);
    expect(boards).toEqual([
      expect.closeTo(0.035),
      expect.closeTo(0.27),
      expect.closeTo(0.385),
      expect.closeTo(0.855),
    ]);
  });

  it('keeps the tall post clear of the cube, at the default size and at the seeded one', () => {
    for (const size of [{}, { width: 0.82, depth: 0.5, height: 1.0 }, { width: 0.5, depth: 0.4 }]) {
      const parts = draw('furniture.cat-tree', { layout: 'tower', cave: 'cube', ...size });
      const cube = parts.find((p) => p.role === 'body' && p.shape === 'roundedBox');
      assert(cube);
      const posts = parts.filter((p) => p.role === 'post' && p.shape === 'cylinder');
      const tall = posts.reduce((a, b) => (b.size[1] > a.size[1] ? b : a));
      expect(left(tall)).toBeGreaterThanOrEqual(right(cube) - 1e-9);
    }
  });

  const corners = [0.5, 1.2].flatMap((width) =>
    [0.4, 1.0].flatMap((depth) =>
      [0.5, 1.8].flatMap((height) =>
        ['right', 'none'].map((basket) => ({ width, depth, height, basket })),
      ),
    ),
  );
  const extent = (p: Part, axis: 0 | 1 | 2) => {
    if (!p.rotationX) return p.size[axis];
    const along = p.rotationY ? 0 : 2;
    return axis === along ? p.size[1] : p.size[0];
  };
  const span = (p: Part, axis: 0 | 1 | 2): [number, number] => [
    p.center[axis] - extent(p, axis) / 2,
    p.center[axis] + extent(p, axis) / 2,
  ];
  const inside = (p: Part, axis: 0 | 1 | 2, at: number) => {
    const [low, high] = span(p, axis);
    return low - 1e-9 <= at && at <= high + 1e-9;
  };

  it.each(corners)('keeps every part out of the cube, at %o', (size) => {
    const parts = draw('furniture.cat-tree', { ...tower, ...size });
    const cube = parts.find((p) => p.role === 'body' && p.shape === 'roundedBox');
    assert(cube);
    const into = parts.filter(
      (p) =>
        p !== cube &&
        ([0, 1, 2] as const).every((axis) => {
          const [a0, a1] = span(p, axis);
          const [b0, b1] = span(cube, axis);
          return Math.min(a1, b1) - Math.max(a0, b0) > 1e-6;
        }),
    );
    expect(into.map((p) => `${p.role} ${p.shape}`)).toEqual([]);
  });

  it.each(corners)('lays the bed over both posts that carry it, at %o', (size) => {
    const parts = draw('furniture.cat-tree', { ...tower, ...size });
    const bed = parts.filter((p) => p.role === 'board').reduce((a, b) => (top(b) > top(a) ? b : a));
    const carrying = parts.filter(
      (p) => p.role === 'post' && Math.abs(top(p) - (bed.center[1] - bed.size[1] / 2)) < 1e-9,
    );
    expect(carrying).toHaveLength(2);
    for (const post of carrying) {
      expect(inside(bed, 0, post.center[0]) && inside(bed, 2, post.center[2])).toBe(true);
    }
  });

  it('mirrors itself with the basket on the left, and leaves the basket out', () => {
    const rightSide = draw('furniture.cat-tree', tower);
    const leftSide = draw('furniture.cat-tree', { ...tower, basket: 'left' });
    expect(leftSide.map((p) => p.center)).toEqual(
      rightSide.map((p) => [-p.center[0], p.center[1], p.center[2]]),
    );
    const without = draw('furniture.cat-tree', { ...tower, basket: 'none' });
    expect(rightSide.length - without.length).toBe(3);
  });

  it('draws a round cave or none instead of the cube', () => {
    const round = draw('furniture.cat-tree', { ...tower, cave: 'round' });
    expect(round.filter((p) => p.role === 'body' && p.shape === 'lathe')).toHaveLength(2);
    const none = draw('furniture.cat-tree', { ...tower, cave: 'none' });
    expect(none.some((p) => p.shape === 'extrude')).toBe(false);
  });

  it('keeps the compact layout as it was, and gives it a square cave', () => {
    expect(draw('furniture.cat-tree', { layout: 'compact' })).toEqual(draw('furniture.cat-tree'));
    const square = draw('furniture.cat-tree', { cave: 'cube' });
    expect(square).toHaveLength(draw('furniture.cat-tree').length);
    expect(square.filter((p) => p.shape === 'lathe')).toHaveLength(1);
  });
});

describe('the litter box', () => {
  it('has a rim lower at the front, or a hood with a round entrance', () => {
    const open = draw('furniture.litter-box');
    const walls = open.filter((p) => p.role === 'panel').map(top);
    expect(Math.min(...walls)).toBeLessThan(Math.max(...walls));
    const covered = draw('furniture.litter-box', { style: 'covered' });
    expect(covered.filter((p) => p.role === 'panel')).toHaveLength(1);
    expect(covered.some((p) => p.shape === 'cylinder' && p.role === 'detail')).toBe(true);
  });
});

describe('the food bowls', () => {
  it('stand side by side across the width, one bowl in the middle', () => {
    const two = draw('furniture.cat-bowls').filter((p) => p.shape === 'lathe');
    expect(two.map((p) => p.center[0])).toEqual([expect.closeTo(-0.08), expect.closeTo(0.08)]);
    const one = draw('furniture.cat-bowls', { bowls: 1 }).filter((p) => p.shape === 'lathe');
    expect(one.map((p) => p.center[0])).toEqual([0]);
  });
});

describe('the radiator bed', () => {
  it('hangs its cradle at the front and reaches back to the wall with its hooks', () => {
    const parts = draw('furniture.radiator-bed');
    const back = Math.min(...parts.map((p) => p.center[2] - p.size[2] / 2));
    const front = Math.max(...parts.map((p) => p.center[2] + p.size[2] / 2));
    expect([back, front]).toEqual([expect.closeTo(-0.22), expect.closeTo(0.22)]);
    const cradle = parts.filter((p) => p.role === 'board');
    expect(Math.min(...cradle.map((p) => p.center[2] - p.size[2] / 2))).toBeCloseTo(-0.08);
  });

  it('as a tube, has two dark ends, slats around all but the top third, and hooks over the radiator', () => {
    const tube = { style: 'tube', width: 0.57, depth: 0.49, height: 0.39 };
    const parts = draw('furniture.radiator-bed', tube);
    const ends = parts.filter((p) => p.shape === 'cylinder');
    expect(ends.map((p) => p.color)).toEqual(['#3a2e2a', '#3a2e2a']);
    expect(ends.map((p) => p.center[0])).toEqual([expect.closeTo(-0.2775), expect.closeTo(0.2775)]);
    for (const end of ends) {
      expect(end.size[0]).toBeCloseTo(0.31);
      expect(end.center[1]).toBeCloseTo(0.155);
      expect(end.center[2] + 0.155).toBeCloseTo(0.245);
    }
    const slats = parts.filter((p) => p.shape === 'box' && p.role === 'board');
    expect(slats.length).toBeGreaterThanOrEqual(10);
    const angles = slats.map((p) => -(p.rotationX ?? 0));
    expect(Math.max(...angles.map(Math.abs))).toBeLessThanOrEqual((2 * Math.PI) / 3);
    expect(Math.min(...slats.map((p) => p.center[1]))).toBeCloseTo(0.006);
    expect(Math.max(...slats.map((p) => p.center[1]))).toBeLessThan(
      0.155 + 0.155 * Math.cos(Math.PI / 3),
    );
    const hooks = parts.filter((p) => p.role === 'post');
    expect(hooks).toHaveLength(6);
    expect(Math.max(...hooks.map(top))).toBeCloseTo(0.39);
    expect(Math.min(...hooks.map((p) => p.center[2] - p.size[2] / 2))).toBeCloseTo(-0.245);
  });

  it('keeps the cradle as the default style', () => {
    expect(draw('furniture.radiator-bed', { style: 'cradle' })).toEqual(
      draw('furniture.radiator-bed'),
    );
  });
});
