import { Box3 } from 'three';
import { describe, expect, it } from 'vitest';
import { boundsOf } from '../piece-page/Inspector';
import { handle } from './cabinet';
import { partBatches } from '../scene/PartsMesh';
import {
  arc,
  backOf,
  behind,
  bottomOf,
  box,
  endUnder,
  frontOf,
  inFrontOf,
  leaningBack,
  onTopOf,
  plank,
  rod,
  roundedRect,
  slab,
  strip,
  tilted,
  topOf,
  under,
  veneerTint,
} from './parts';
import type { Part } from './types';

function drawn(part: Part) {
  const [mesh] = partBatches([part]);
  const box = new Box3().setFromBufferAttribute(mesh!.geometry.getAttribute('position') as never);
  const round = (v: { toArray(): number[] }) => v.toArray().map((n) => +n.toFixed(5));
  return { min: round(box.min), max: round(box.max) };
}

describe('outlines', () => {
  it('an arc runs from its first angle to its last on its circle', () => {
    const points = arc([1, 2], 0.5, 0, Math.PI / 2, 4);
    expect(points).toHaveLength(5);
    expect(points[0]).toEqual([1.5, 2]);
    expect(points[4]![0]).toBeCloseTo(1);
    expect(points[4]![1]).toBeCloseTo(2.5);
    for (const [x, y] of points) expect(Math.hypot(x - 1, y - 2)).toBeCloseTo(0.5);
  });

  it('a rounded rectangle fills its box and stays inside it', () => {
    const outline = roundedRect(0.8, 0.5, 0.05);
    const xs = outline.map((p) => p[0]);
    const ys = outline.map((p) => p[1]);
    expect([Math.min(...xs), Math.max(...xs)].map((n) => +n.toFixed(9))).toEqual([-0.4, 0.4]);
    expect([Math.min(...ys), Math.max(...ys)].map((n) => +n.toFixed(9))).toEqual([-0.25, 0.25]);
    expect(outline.some(([x, y]) => Math.abs(x) > 0.39 && Math.abs(y) > 0.24)).toBe(false);
  });

  it('a strip is as thick as its gauge along a straight run and at a mitred corner', () => {
    const outline = strip(
      [
        [0, 0],
        [0, 1],
        [2, 1],
      ],
      0.1,
    );
    expect(outline).toHaveLength(6);
    const rounded = outline.map((p) => p.map((n) => +n.toFixed(9)));
    expect(rounded).toEqual([
      [-0.05, 0],
      [-0.05, 1.05],
      [2, 1.05],
      [2, 0.95],
      [0.05, 0.95],
      [0.05, 0],
    ]);
  });
});

describe('joins', () => {
  const base = box([1, 0.4, 0.2], [2, 0.8, 0.6], '#000000', 'body');
  const lid = box([0.3, 9, 0.1], [1, 0.04, 0.5], '#000000', 'board');

  it('place a part on, under, before and behind another, keeping its other two coordinates', () => {
    [bottomOf(base), topOf(base), backOf(base), frontOf(base)].forEach((face, i) =>
      expect(face).toBeCloseTo([0, 0.8, -0.1, 0.5][i]!, 12),
    );
    const placed = onTopOf(base, lid);
    expect([placed.center[0], placed.center[2]]).toEqual([0.3, 0.1]);
    expect(placed.center[1]).toBeCloseTo(0.82, 12);
    expect(bottomOf(onTopOf(base, lid))).toBe(topOf(base));
    expect(topOf(under(base, lid))).toBe(bottomOf(base));
    expect(backOf(inFrontOf(base, lid))).toBe(frontOf(base));
    expect(frontOf(behind(base, lid))).toBe(backOf(base));
    expect(onTopOf(base, lid).size).toEqual(lid.size);
  });

  it('take a height or a depth in place of a part', () => {
    expect(topOf(under(0.86, lid))).toBe(0.86);
    expect(bottomOf(onTopOf(0.9, lid))).toBeCloseTo(0.9, 12);
    expect(backOf(inFrontOf(0.25, lid))).toBe(0.25);
  });

  it('refuse a part that is turned or tilted, whose size is not its box', () => {
    expect(() => onTopOf(base, tilted(lid, 0.2))).toThrow(/neither turned nor tilted/);
    expect(() => topOf(plank([0, 0, 0], [1, 0.02, 0.2], '#000000', 'board'))).toThrow(
      /neither turned nor tilted/,
    );
  });
});

describe('a board that leans back', () => {
  it.each([0.2, 0.6, 1.1])('ends at the height and at the back asked for: lean %f', (lean) => {
    const stay = leaningBack(
      box([0.4, 0, 0], [0.04, 0.5, 0.03], '#000000', 'frame'),
      lean,
      0.9,
      -0.3,
    );
    const { min, max } = boundsOf([stay]);
    expect(max[1]).toBeCloseTo(0.9, 9);
    expect(min[2]).toBeCloseTo(-0.3, 9);
    expect(stay.center[0]).toBe(0.4);
  });
});

describe('a leaning bar', () => {
  it.each([
    [0.9, 0.46, 0.045, 0.036],
    [1.2, 0.46, 0.045, 0.036],
    [0.7, 0.46, -0.3, 0.05],
    [2, 0, 1.5, 0.1],
  ])(
    'ends so that its highest point is the height asked for: %f from %f',
    (top, from, rake, gauge) => {
      const outline = strip(
        [
          [0, from],
          [-rake, endUnder(top, from, rake, gauge)],
        ],
        gauge,
      );
      const highest = Math.max(...outline.map((point) => point[1]));
      expect(highest).toBeCloseTo(top, 9);
      expect(highest).toBeLessThanOrEqual(top);
    },
  );
});

describe('parts that lie down', () => {
  it('a rod lies along x or along z about its middle', () => {
    expect(drawn(rod([1, 2, 3], 0.1, 0.8, '#112233', 'detail'))).toEqual({
      min: [0.6, 1.95, 2.95],
      max: [1.4, 2.05, 3.05],
    });
    expect(drawn(rod([1, 2, 3], 0.1, 0.8, '#112233', 'detail', 'z'))).toEqual({
      min: [0.95, 1.95, 2.6],
      max: [1.05, 2.05, 3.4],
    });
  });

  it('a slab lies flat: its thickness is up', () => {
    const part = slab([0, 1, 0.5], [0.8, 0.02, 0.5], 0.05, '#112233', 'detail');
    expect(part.shape).toBe('extrude');
    expect(drawn(part)).toEqual({ min: [-0.4, 0.99, 0.25], max: [0.4, 1.01, 0.75] });
  });

  it('a plank is the box it names, turned a quarter so that the grain runs along it', () => {
    const part = plank([0, 1, 0], [3, 0.04, 0.6], '#112233', 'board');
    expect(part.shape).toBe('box');
    expect(part.rotationY).toBe(Math.PI / 2);
    expect(part.size).toEqual([0.6, 0.04, 3]);
    expect(drawn(part)).toEqual({ min: [-1.5, 0.98, -0.3], max: [1.5, 1.02, 0.3] });
  });

  it('a handle stands off its front by the same reach lying and upright', () => {
    const lying = drawn(handle(0.2, 0.5, 0.3, 0.32, '#333333'));
    const upright = drawn(handle(0.2, 0.5, 0.3, 0.32, '#333333', true));
    expect([lying.min[0], lying.max[0]]).toEqual([0.04, 0.36]);
    expect([upright.min[1], upright.max[1]]).toEqual([0.34, 0.66]);
    for (const h of [lying, upright]) expect([h.min[2], h.max[2]]).toEqual([0.3, 0.33]);
    expect(lying.max[1]! - lying.min[1]!).toBeCloseTo(0.011);
    expect(upright.max[0]! - upright.min[0]!).toBeCloseTo(0.011);
    expect(handle(0, 0, 0, 0.3, '#333333').material).toEqual({ finish: 'metal.brushed' });
  });

  it('the piece page frames a tilted or turned part by the box it is drawn in', () => {
    for (const part of [
      rod([1, 2, 3], 0.1, 0.8, '#112233', 'detail'),
      rod([1, 2, 3], 0.1, 0.8, '#112233', 'detail', 'z'),
      slab([0, 1, 0.5], [0.8, 0.02, 0.5], 0.05, '#112233', 'detail'),
      plank([0, 1, 0], [3, 0.04, 0.6], '#112233', 'board'),
      handle(0.2, 0.5, 0.3, 0.32, '#333333'),
      handle(0.2, 0.5, 0.3, 0.32, '#333333', true),
    ]) {
      const { min, max } = boundsOf([part]);
      expect({
        min: min.map((n) => +n.toFixed(5)),
        max: max.map((n) => +n.toFixed(5)),
      }).toEqual(drawn(part));
    }
  });
});

describe('the stain of oak veneer', () => {
  it('divides the colour by the oak: the oak itself is white, a dark brown a mid grey', () => {
    expect(veneerTint('#a17e57')).toBe('#ffffff');
    expect(veneerTint('#4b3a2d')).toBe('#777584');
    expect(veneerTint('#000000')).toBe('#000000');
  });

  it('has no stain for a colour lighter than oak in any channel', () => {
    expect(veneerTint('#ffffff')).toBeUndefined();
    expect(veneerTint('#a17e58')).toBeUndefined();
    expect(veneerTint('#c4c1ba')).toBeUndefined();
  });
});
