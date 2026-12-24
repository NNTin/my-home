import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { catalog, createCatalog } from '../catalog/catalog';
import { effectiveParams } from '../catalog/effective';
import { angle } from '../catalog/definitions/specs';
import { defineType } from '../catalog/types';
import { footprintOf, footprintsOf } from './fit';
import { HomeModel } from './home-model';
import { createGeometryCheck, type CheckedPiece } from './placement-check';
import { convexHull, convexOverlap, pointInPolygon } from './plan-maths';

const mock = HomeModel.parse(
  JSON.parse(readFileSync(new URL('../../test-fixtures/mock-home.json', import.meta.url), 'utf8')),
);
const check = createGeometryCheck(mock);
const pair = catalog.get('furniture.coffee-table-pair')!;
const sofa = catalog.get('furniture.corner-sofa')!;
const values = (type: typeof pair, params: Record<string, string | number> = {}) =>
  effectiveParams(type, params).values;

let n = 0;
const piece = (
  typeId: string,
  x: number,
  z: number,
  params: CheckedPiece['params'] = {},
): CheckedPiece => ({
  id: `piece-${++n}`,
  typeId,
  levelId: 'souterrain',
  position: { x, z },
  rotationY: 0,
  params,
});
const overlapsOf = (pieces: CheckedPiece[]) =>
  check
    .issues(pieces)
    .filter((i) => i.rule === 'overlap')
    .map((i) => i.pieceId);

describe('a type whose footprint is several pieces', () => {
  it('keeps the two coffee tables apart at the defaults', () => {
    const [long, square] = footprintsOf(pair, values(pair));
    expect(convexOverlap(long!, square!)).toBe(false);
  });

  it('moves and turns only the second table with its offset and turn', () => {
    const [long, square] = footprintsOf(
      pair,
      values(pair, { sideX: 0.3, sideZ: 0.6, sideTurn: 90, sideWidth: 0.6, sideDepth: 0.4 }),
    );
    expect(long).toEqual(footprintsOf(pair, values(pair))[0]);
    const xs = square!.map((p) => p[0]);
    const zs = square!.map((p) => p[1]);
    expect(Math.min(...xs)).toBeCloseTo(0.1);
    expect(Math.max(...xs)).toBeCloseTo(0.5);
    expect(Math.min(...zs)).toBeCloseTo(0.3);
    expect(Math.max(...zs)).toBeCloseTo(0.9);
  });

  it('gives the hull of its pieces as the one outline', () => {
    const parts = footprintsOf(sofa, values(sofa, { pullOut: 1 }));
    const hull = footprintOf(sofa, values(sofa, { pullOut: 1 }));
    expect(hull).toEqual(convexHull(parts.flat()));
    for (const p of parts.flat()) expect(pointInPolygon(p, hull, 1e-9)).toBe(true);
  });

  it('draws the pulled-out bed in front of the seat, never past the chaise', () => {
    const closed = footprintsOf(sofa, values(sofa));
    const open = footprintsOf(sofa, values(sofa, { pullOut: 1, depth: 1.5 }));
    expect(closed).toHaveLength(2);
    expect(open).toHaveLength(3);
    expect(Math.max(...open[2]!.map((p) => p[1]))).toBeCloseTo(0.75);
  });

  it('puts the chaise on the side its parameter names', () => {
    const chaiseX = (side: string) => {
      const chaise = footprintsOf(sofa, values(sofa, { chaise: side }))[1]!;
      return chaise.reduce((sum, p) => sum + p[0], 0) / chaise.length;
    };
    expect(chaiseX('left')).toBeLessThan(0);
    expect(chaiseX('right')).toBeCloseTo(-chaiseX('left'));
  });
});

describe('the geometry check with several pieces', () => {
  it('lets a chair stand between the two tables, not on one of them', () => {
    const tables = piece('furniture.coffee-table-pair', -2.75, -1.5, { sideX: -1.3 });
    expect(overlapsOf([tables, piece('furniture.chair', -3.5, -1.5)])).toEqual([]);
    const onTable = piece('furniture.chair', -4.05, -1.5);
    expect(overlapsOf([tables, onTable]).sort()).toEqual([tables.id, onTable.id].sort());
  });

  it('lets a chair stand in the inner corner of the sofa until the bed is pulled out', () => {
    const chair = piece('furniture.chair', -2.8, -2.3);
    expect(overlapsOf([piece('furniture.corner-sofa', -3.3, -2.8), chair])).toEqual([]);
    const open = piece('furniture.corner-sofa', -3.3, -2.8, { pullOut: 1 });
    expect(overlapsOf([open, chair]).sort()).toEqual([open.id, chair.id].sort());
  });
});

describe('an angle parameter', () => {
  it('takes whole degrees within its range and ignores the rest', () => {
    expect(values(pair, { sideTurn: 45 }).sideTurn).toBe(45);
    expect(effectiveParams(pair, { sideTurn: 200 }).ignored).toEqual(['sideTurn']);
  });

  it('needs a default inside its range', () => {
    const turned = (value: number) =>
      defineType({
        ...pair,
        id: 'furniture.turned',
        params: { turn: angle('Turn', value, -90, 90) },
      });
    expect(() => createCatalog([turned(0)])).not.toThrow();
    expect(() => createCatalog([turned(120)])).toThrow(/outside -90 to 90/);
  });
});

describe('a corner footprint', () => {
  it('leaves the corner of the box in front of the round apron free', () => {
    const tub = catalog.get('bath.corner-tub');
    if (!tub) throw new Error('no corner tub');
    for (const [corner, side] of [
      ['left', -1],
      ['right', 1],
    ] as const) {
      const footprint = footprintOf(tub, values(tub, { corner }));
      expect(pointInPolygon([side * 0.69, -0.69], footprint)).toBe(true);
      expect(pointInPolygon([side * -0.5, 0.5], footprint)).toBe(false);
    }
  });

  it('is refused on a type without a left or right corner', () => {
    const tub = catalog.get('bath.corner-tub');
    if (!tub) throw new Error('no corner tub');
    const { width, depth, height } = tub.params;
    if (!width || !depth || !height) throw new Error('no size');
    expect(() => createCatalog([{ ...tub, params: { width, depth, height } }])).toThrow(
      /corner footprint needs/,
    );
  });
});

describe('a chamfer footprint', () => {
  const panel = catalog.get('bath.corner-panel');
  if (!panel) throw new Error('no corner panel');

  it('is the triangle between the corner and the panel, not its box', () => {
    for (const [corner, side] of [
      ['left', -1],
      ['right', 1],
    ] as const) {
      const footprint = footprintOf(panel, values(panel, { corner, width: 0.4, depth: 0.3 }));
      expect(footprint).toHaveLength(3);
      expect(pointInPolygon([side * 0.19, -0.14], footprint)).toBe(true);
      expect(pointInPolygon([side * -0.05, 0.05], footprint)).toBe(false);
    }
  });

  it('is refused on a type without a left or right corner', () => {
    const { width, depth, height } = panel.params;
    if (!width || !depth || !height) throw new Error('no size');
    expect(() => createCatalog([{ ...panel, params: { width, depth, height } }])).toThrow(
      /chamfer footprint needs/,
    );
  });
});
