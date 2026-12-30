import * as fc from 'fast-check';
import { pointInPolygon } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import { EPS } from '../geom/plan';
import type { Vec2 } from '../geom/types';
import { faceRegions, simplify, type WallCut } from './wallFaces';

const tenths = (min: number, max: number) =>
  fc.integer({ min: Math.round(min * 10), max: Math.round(max * 10) }).map((n) => n / 10);

const wallArb = fc
  .record({ from: tenths(0, 2), length: tenths(0.5, 6), height: tenths(1, 3) })
  .map(({ from, length, height }) => ({ from, to: Math.round((from + length) * 10) / 10, height }));

type Wall = { from: number; to: number; height: number };

const cutArb = (wall: Wall, n: number): fc.Arbitrary<WallCut> => {
  const span = fc.tuple(tenths(wall.from - 1, wall.to + 1), tenths(wall.from - 1, wall.to + 1));
  const rise = fc.tuple(tenths(-0.5, wall.height + 0.5), tenths(-0.5, wall.height + 0.5));
  const ordered = ([a, b]: [number, number]): [number, number] => (a <= b ? [a, b] : [b, a]);
  return fc
    .record({
      span: fc.oneof(
        span.map(ordered),
        fc.constant<[number, number]>([wall.from - 0.5, wall.to + 0.5]),
      ),
      rise: fc.oneof(rise.map(ordered), fc.constant<[number, number]>([0, wall.height])),
      sliver: fc.boolean(),
    })
    .map(({ span: [from, to], rise: [bottom, top], sliver }) => ({
      id: `cut-${n}`,
      from,
      to: sliver ? from + EPS / 2 : to,
      bottom,
      top,
    }));
};

const casesArb = wallArb.chain((wall) =>
  fc.integer({ min: 0, max: 5 }).chain((count) =>
    fc.tuple(...Array.from({ length: count }, (_, n) => cutArb(wall, n))).chain((cuts) =>
      fc.subarray(cuts, { maxLength: Math.min(2, cuts.length) }).map((again) => ({
        wall,
        cuts: [...cuts, ...again.map((c) => ({ ...c, id: `${c.id}-again` }))],
      })),
    ),
  ),
);

const clipped = (wall: Wall, cuts: readonly WallCut[]) =>
  cuts
    .map((c) => ({
      from: Math.max(c.from, wall.from),
      to: Math.min(c.to, wall.to),
      bottom: Math.max(c.bottom, 0),
      top: Math.min(c.top, wall.height),
    }))
    .filter((c) => c.to - c.from > EPS && c.top - c.bottom > EPS);

const cells = (wall: Wall, cuts: ReturnType<typeof clipped>) => {
  const xs = [...new Set([wall.from, wall.to, ...cuts.flatMap((c) => [c.from, c.to])])].sort(
    (a, b) => a - b,
  );
  const ys = [...new Set([0, wall.height, ...cuts.flatMap((c) => [c.bottom, c.top])])].sort(
    (a, b) => a - b,
  );
  return xs.slice(1).flatMap((x1, i) =>
    ys.slice(1).map((y1, j) => {
      const [x0, y0] = [xs[i] ?? x1, ys[j] ?? y1];
      const centre: Vec2 = [(x0 + x1) / 2, (y0 + y1) / 2];
      const solid = !cuts.some(
        (c) => centre[0] > c.from && centre[0] < c.to && centre[1] > c.bottom && centre[1] < c.top,
      );
      return { centre, solid, area: (x1 - x0) * (y1 - y0) };
    }),
  );
};

const signedArea = (p: readonly Vec2[]) =>
  p.reduce((sum, [x, y], i) => {
    const [nx, ny] = p[(i + 1) % p.length] ?? [x, y];
    return sum + x * ny - nx * y;
  }, 0) / 2;

const cross = (o: Vec2, a: Vec2, b: Vec2) =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const properlyCross = (a: Vec2, b: Vec2, c: Vec2, d: Vec2) =>
  cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;

function isSimple(loop: readonly Vec2[]) {
  const keys = new Set(loop.map(([x, y]) => `${x},${y}`));
  if (keys.size !== loop.length) return false;
  const edges = loop.map((p, i): [Vec2, Vec2] => [p, loop[(i + 1) % loop.length] ?? p]);
  return edges.every(([a, b], i) =>
    edges.every(
      ([c, d], j) =>
        Math.abs(i - j) <= 1 || (i === 0 && j === edges.length - 1) || !properlyCross(a, b, c, d),
    ),
  );
}

const inRegion = (p: Vec2, region: { outline: Vec2[]; holes: Vec2[][] }) =>
  pointInPolygon(p, region.outline) && !region.holes.some((h) => pointInPolygon(p, h));

type Case = { wall: Wall; cuts: WallCut[] };
const cut = (id: string, from: number, to: number, bottom: number, top: number): WallCut => ({
  id,
  from,
  to,
  bottom,
  top,
});

const nightly1241333394SolidPartsMeetAtACorner: Case = {
  wall: { from: 0.7, to: 2.3, height: 1.4 },
  cuts: [
    cut('cut-0', 0, 0, 0, 1.4),
    cut('cut-1', 0.19999999999999996, 2.8, 0, 0),
    cut('cut-2', 0.19999999999999996, 2.8, 1.4, 1.4),
    cut('cut-3', 2.1, 2.2, 0, 1.3),
    cut('cut-4', 0, 2.1, 1.3, 1.4),
  ],
};
const holeMeetsANotchOfTheOutlineAtACorner: Case = {
  wall: { from: 0, to: 3, height: 3 },
  cuts: [cut('a', 1, 2, 1, 2), cut('b', 2, 3.5, 2, 3.5)],
};
const twoHolesMeetAtACorner: Case = {
  wall: { from: 0, to: 4, height: 4 },
  cuts: [cut('a', 1, 2, 1, 2), cut('b', 2, 3, 2, 3)],
};
const cornerCases: [Case][] = [
  [nightly1241333394SolidPartsMeetAtACorner],
  [holeMeetsANotchOfTheOutlineAtACorner],
  [twoHolesMeetAtACorner],
];

describe('the faces of a wall with cuts', () => {
  it('draw exactly the wall without its clipped cuts, each spot once, as the grid sweep finds it', async () => {
    await fc.assert(
      fc.property(casesArb, ({ wall, cuts }) => {
        const regions = faceRegions(wall.from, wall.to, wall.height, cuts);
        const grid = cells(wall, clipped(wall, cuts));
        for (const cell of grid) {
          const drawn = regions.filter((r) => inRegion(cell.centre, r)).length;
          expect(drawn, `at ${cell.centre.join(', ')}`).toBe(cell.solid ? 1 : 0);
        }
        const expected = grid.filter((c) => c.solid).reduce((sum, c) => sum + c.area, 0);
        const drawnArea = regions.reduce(
          (sum, r) => sum + signedArea(r.outline) + r.holes.reduce((s, h) => s + signedArea(h), 0),
          0,
        );
        expect(drawnArea).toBeCloseTo(expected, 9);
      }),
      { ...propertyConfig('pure'), examples: cornerCases },
    );
  });

  it('have simple outlines and holes, each hole strictly inside its outline', async () => {
    await fc.assert(
      fc.property(casesArb, ({ wall, cuts }) => {
        for (const region of faceRegions(wall.from, wall.to, wall.height, cuts)) {
          expect(signedArea(region.outline)).toBeGreaterThan(0);
          expect(isSimple(region.outline)).toBe(true);
          for (const hole of region.holes) {
            expect(signedArea(hole)).toBeLessThan(0);
            expect(isSimple(hole)).toBe(true);
            for (const [x, y] of hole) {
              expect(x).toBeGreaterThan(wall.from);
              expect(x).toBeLessThan(wall.to);
              expect(y).toBeGreaterThan(0);
              expect(y).toBeLessThan(wall.height);
              expect(pointInPolygon([x, y], region.outline)).toBe(true);
            }
          }
        }
      }),
      { ...propertyConfig('pure'), examples: cornerCases },
    );
  });
});

describe('two solid parts of a wall that meet only at a corner', () => {
  it('are two faces, each with the corner once', () => {
    const { wall, cuts } = nightly1241333394SolidPartsMeetAtACorner;
    const regions = faceRegions(wall.from, wall.to, wall.height, cuts);
    expect(regions).toHaveLength(2);
    for (const region of regions) {
      expect(region.holes).toEqual([]);
      expect(region.outline.filter(([x, y]) => x === 2.1 && y === 1.3)).toHaveLength(1);
    }
    expect(regions.map((r) => r.outline.length).sort()).toEqual([4, 6]);
  });
});

describe('a wall split in two by a door to the top', () => {
  it('gives a window hole to the part it lies in', () => {
    const door: WallCut = { id: 'door', from: 1.5, to: 2, bottom: 0, top: 2.5 };
    const window: WallCut = { id: 'window', from: 2.5, to: 3.5, bottom: 1, top: 2 };
    const regions = faceRegions(0, 4, 2.5, [door, window]);
    const right = regions.find((r) => r.outline.some(([x]) => x === 4));
    const left = regions.find((r) => r.outline.some(([x]) => x === 0));
    expect(regions).toHaveLength(2);
    expect(left?.holes).toEqual([]);
    expect(right?.holes).toHaveLength(1);
    expect(new Set(right?.holes[0]?.map(([x, y]) => `${x},${y}`))).toEqual(
      new Set(['2.5,1', '3.5,1', '3.5,2', '2.5,2']),
    );
  });
});

describe('simplifying a loop', () => {
  const loopArb = fc
    .array(fc.tuple(tenths(-3, 3), tenths(-3, 3)), { minLength: 3, maxLength: 7 })
    .chain((points) =>
      fc
        .array(fc.tuple(fc.nat({ max: points.length - 1 }), fc.integer({ min: 1, max: 9 })), {
          maxLength: 4,
        })
        .map((extras) => {
          const loop: Vec2[] = points.map(([x, y]): Vec2 => [x, y]);
          for (const [at, tenth] of extras) {
            const a = loop[at % loop.length];
            const b = loop[(at + 1) % loop.length];
            if (!a || !b) continue;
            const t = tenth / 10;
            loop.splice((at % loop.length) + 1, 0, [
              a[0] + (b[0] - a[0]) * t,
              a[1] + (b[1] - a[1]) * t,
            ]);
          }
          return loop;
        }),
    );

  it('is idempotent and keeps the area', async () => {
    await fc.assert(
      fc.property(loopArb, (loop) => {
        const once = simplify(loop);
        expect(simplify(once)).toEqual(once);
        expect(signedArea(once)).toBeCloseTo(signedArea(loop), 9);
      }),
      propertyConfig('pure'),
    );
  });
});
