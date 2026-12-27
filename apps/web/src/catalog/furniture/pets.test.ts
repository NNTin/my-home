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
});
