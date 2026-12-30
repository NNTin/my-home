import * as fc from 'fast-check';
import {
  distanceToSegment,
  HomeModel,
  insideOutline,
  LevelId,
  pointInPolygon,
  type Polygon,
  roomAt,
  RoomId,
} from '@my-home/shared';
import { Vector2 } from 'three';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import mockHomeJson from '../../../../packages/shared/test-fixtures/mock-home.json';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import { insideFloorOutline } from '../builder/buildHome';
import { insideLampOutline } from '../lighting/lamps';
import { insideCutOutline } from '../render-mode/cut';
import type { Vec2 } from './types';

const measured = (value: number) => ({ value, source: 'measured' as const });
const toPolygon = (points: readonly Vec2[]): Polygon =>
  points.map(([x, z]) => ({ x: measured(x), z: measured(z) }));

const answers = (polygon: Vec2[], [x, z]: Vec2) => {
  const outline = toPolygon(polygon);
  const model = {
    levels: [{ id: LevelId.parse('l') }],
    rooms: [{ id: RoomId.parse('r'), name: 'Room', levelId: LevelId.parse('l'), outline }],
  };
  return {
    pointInPolygon: pointInPolygon([x, z], polygon),
    insideOutline: insideOutline(x, z, outline),
    roomAt: roomAt(model, 'l', { x, z }) !== null,
    lamps: insideLampOutline(polygon, x, z),
    cut: insideCutOutline(
      new Vector2(x, z),
      polygon.map(([px, pz]) => new Vector2(px, pz)),
    ),
    buildHome: insideFloorOutline([x, z], polygon),
  };
};

const awayFromEdges = (polygon: readonly Vec2[], p: Vec2) =>
  polygon.every((a, i) => distanceToSegment(p, a, polygon[(i + 1) % polygon.length] ?? a) > 1e-6);

const starArb: fc.Arbitrary<Vec2[]> = fc
  .tuple(
    fc.tuple(
      fc.double({ min: -20, max: 20, noNaN: true }),
      fc.double({ min: -20, max: 20, noNaN: true }),
    ),
    fc.uniqueArray(fc.double({ min: 0, max: 2 * Math.PI, noNaN: true, maxExcluded: true }), {
      minLength: 3,
      maxLength: 12,
    }),
    fc.array(fc.double({ min: 0.2, max: 8, noNaN: true }), { minLength: 12, maxLength: 12 }),
  )
  .map(([[cx, cz], angles, radii]) =>
    [...angles]
      .sort((a, b) => a - b)
      .map((angle, i): Vec2 => [
        cx + (radii[i] ?? 1) * Math.cos(angle),
        cz + (radii[i] ?? 1) * Math.sin(angle),
      ]),
  );

const homes = [
  HomeModel.parse(structuredClone(realHomeJson)),
  HomeModel.parse(structuredClone(mockHomeJson)),
];
const outlines: Vec2[][] = homes.flatMap((home) =>
  [...home.rooms, ...home.outdoorAreas].map((r) =>
    r.outline.map((p): Vec2 => [p.x.value, p.z.value]),
  ),
);

const agree = (polygon: Vec2[], point: Vec2) => {
  if (!awayFromEdges(polygon, point)) return;
  const all = answers(polygon, point);
  expect(new Set(Object.values(all)).size, JSON.stringify({ point, all })).toBe(1);
};

describe('every copy of point in polygon', () => {
  it('agrees on a star-shaped polygon, for any point away from its edges', async () => {
    await fc.assert(
      fc.property(
        starArb,
        fc.tuple(
          fc.double({ min: -30, max: 30, noNaN: true }),
          fc.double({ min: -30, max: 30, noNaN: true }),
        ),
        agree,
      ),
      propertyConfig('pure'),
    );
  });

  it('agrees on every room and outdoor area of both homes, for any point near it', async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom(...outlines),
        fc.double({ min: -0.2, max: 1.2, noNaN: true }),
        fc.double({ min: -0.2, max: 1.2, noNaN: true }),
        (outline, u, v) => {
          const xs = outline.map(([x]) => x);
          const zs = outline.map(([, z]) => z);
          const [x0, x1, z0, z1] = [
            Math.min(...xs),
            Math.max(...xs),
            Math.min(...zs),
            Math.max(...zs),
          ];
          agree(outline, [x0 + (x1 - x0) * u, z0 + (z1 - z0) * v]);
        },
      ),
      propertyConfig('pure'),
    );
  });
});
