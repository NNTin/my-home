import { describe, expect, it } from 'vitest';
import type { Polygon } from '../model/home-model';
import {
  catalog,
  defaultParams,
  furnitureFitIssues,
  openingFitIssues,
  type CatalogType,
} from '../index';

const type = (id: string): CatalogType => {
  const t = catalog.get(id);
  if (!t) throw new Error(`no type ${id}`);
  return t;
};

const outline = (points: [number, number][]): Polygon =>
  points.map(([x, z]) => ({ x: { value: x, source: 'mock' }, z: { value: z, source: 'mock' } }));

describe('openingFitIssues', () => {
  const casement = type('window.casement');
  const fits = (sashes: number, width: number) =>
    openingFitIssues(casement, { ...defaultParams(casement), sashes }, { width, height: 1.2 });

  it.each([
    [0.6, [1, 2]],
    [1.0, [1, 2, 3, 4]],
    [2.3, [1, 2, 3, 4]],
  ])('fits the sashes that leave 25 cm each in a %s m hole', (width, ok) => {
    for (let sashes = 1; sashes <= 4; sashes++) {
      expect(fits(sashes, width).length === 0, `${sashes} sashes`).toBe(ok.includes(sashes));
    }
  });

  it('explains in centimetres', () => {
    expect(fits(3, 0.6)).toEqual(['3 sashes need at least 75.0 cm, the opening is 60.0 cm']);
    expect(fits(1, 0.2)).toEqual(['1 sash needs at least 25.0 cm, the opening is 20.0 cm']);
    const french = type('door.french');
    expect(openingFitIssues(french, { leaves: 3 }, { width: 1, height: 2.2 })).toEqual([
      '3 leaves need at least 120.0 cm, the opening is 100.0 cm',
    ]);
    expect(openingFitIssues(type('door.interior'), {}, { width: 0.1, height: 2 })).toEqual([]);
  });
});

describe('furnitureFitIssues', () => {
  const bed = type('furniture.bed');
  const values = defaultParams(bed);
  const square = {
    outline: outline([
      [0, 0],
      [3, 0],
      [3, 3],
      [0, 3],
    ]),
  };
  const ell = {
    outline: outline([
      [0, 0],
      [2, 0],
      [2, 2],
      [4, 2],
      [4, 4],
      [0, 4],
    ]),
  };

  it('fits a bed in a rectangular room, flush with the walls', () => {
    expect(furnitureFitIssues(bed, values, { x: 1.5, z: 1.5, rotationY: 0 }, square)).toEqual([]);
    expect(furnitureFitIssues(bed, values, { x: 0.8, z: 1, rotationY: 0 }, square)).toEqual([]);
    expect(furnitureFitIssues(bed, values, { x: 1, z: 1, rotationY: 0 })).toEqual([]);
  });

  it('checks the rotated footprint', () => {
    const turned = { rotationY: Math.PI / 2 };
    expect(furnitureFitIssues(bed, values, { x: 1.5, z: 1.5, ...turned }, square)).toEqual([]);
    expect(furnitureFitIssues(bed, values, { x: 0.5, z: 1.5, ...turned }, square)).toEqual([
      'The bed (160.0 cm × 200.0 cm) reaches outside the room',
    ]);
    expect(
      furnitureFitIssues(
        bed,
        { ...values, width: 2.2, length: 2.2 },
        { x: 1.5, z: 1.5, rotationY: Math.PI / 4 },
        square,
      ),
    ).toHaveLength(1);
  });

  it("catches a corner in an L-shaped room's missing quarter", () => {
    expect(furnitureFitIssues(bed, values, { x: 1, z: 2, rotationY: 0 }, ell)).toEqual([]);
    expect(furnitureFitIssues(bed, values, { x: 2.5, z: 2.9, rotationY: 0 }, ell)).toHaveLength(1);
    expect(
      furnitureFitIssues(bed, values, { x: 3, z: 2.5, rotationY: Math.PI / 2 }, ell),
    ).toHaveLength(1);
  });

  it('catches a corner of a concave room that pokes into the footprint', () => {
    const spiked = {
      outline: outline([
        [0, 0],
        [4, 0],
        [4, 4],
        [2.1, 4],
        [2, 2],
        [1.9, 4],
        [0, 4],
      ]),
    };
    expect(furnitureFitIssues(bed, values, { x: 2, z: 2.5, rotationY: 0 }, spiked)).toHaveLength(1);
    expect(furnitureFitIssues(bed, values, { x: 1, z: 1.2, rotationY: 0 }, spiked)).toEqual([]);
    expect(furnitureFitIssues(bed, values, { x: 2, z: 1, rotationY: 0 }, spiked)).toEqual([]);
  });

  it('samples a round table as an ellipse', () => {
    const table = type('furniture.table');
    const corner = {
      outline: outline([
        [0, 0],
        [1.2, 0],
        [0, 1.2],
      ]),
    };
    expect(
      furnitureFitIssues(table, defaultParams(table), { x: 0.6, z: 0.6, rotationY: 0 }, square),
    ).toEqual([]);
    expect(
      furnitureFitIssues(table, defaultParams(table), { x: 0.56, z: 0.56, rotationY: 0 }, corner),
    ).toHaveLength(1);
  });
});
