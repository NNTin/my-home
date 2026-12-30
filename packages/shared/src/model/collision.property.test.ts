import * as fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../test-fixtures/property';
import {
  findCollisions,
  footprintsOverlap,
  overlapInHeight,
  type PlacedFootprint,
} from './collision';
import { floorPlan } from './floor-plan';
import { HomeModel } from './home-model';
import { rectangle, rotate, transform, type Vec2 } from './plan-maths';

const mockHome = HomeModel.parse(
  JSON.parse(readFileSync(new URL('../../test-fixtures/mock-home.json', import.meta.url), 'utf8')),
);
const souterrain = floorPlan(mockHome, 'souterrain');
if (!souterrain) throw new Error('The mock home has no souterrain plan');
const walls = souterrain.walls;

const tenths = (min: number, max: number) =>
  fc.integer({ min: min * 10, max: max * 10 }).map((n) => n / 10);

interface Box {
  id: string;
  at: Vec2;
  width: number;
  depth: number;
  turns: number;
  bottom: number;
  height: number;
}

const boxArb = (id: string): fc.Arbitrary<Box> =>
  fc.record({
    id: fc.constant(id),
    at: fc.tuple(tenths(-4.5, 4.5), tenths(-3.5, 3.5)),
    width: tenths(0.2, 2),
    depth: tenths(0.2, 2),
    turns: fc.integer({ min: 0, max: 3 }),
    bottom: fc.oneof(fc.constant(0), tenths(0, 2)),
    height: tenths(0.1, 2),
  });

const boxesArb = fc
  .integer({ min: 2, max: 7 })
  .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => boxArb(`p${i}`))));

const placed = (box: Box): PlacedFootprint => ({
  id: box.id,
  polygon: transform(rectangle(box.width, box.depth), box.at, (box.turns * Math.PI) / 2),
  bottom: box.bottom,
  top: box.bottom + box.height,
});

const hits = (result: ReturnType<typeof findCollisions>, id: string) => ({
  items: [...(result.get(id)?.itemIds ?? [])].sort(),
  walls: [...(result.get(id)?.wallIds ?? [])].sort(),
});

describe('collisions between pieces', () => {
  it('asked for some pieces only, are those of the whole check for these pieces', async () => {
    await fc.assert(
      fc.property(
        boxesArb.chain((boxes) =>
          fc.tuple(
            fc.constant(boxes),
            fc.subarray(
              boxes.map((box) => box.id),
              { minLength: 1 },
            ),
          ),
        ),
        ([boxes, ids]) => {
          const pieces = boxes.map(placed);
          const whole = findCollisions(pieces, []);
          const some = findCollisions(pieces, [], undefined, new Set(ids));
          for (const id of ids) expect(some.get(id)).toEqual(whole.get(id));
        },
      ),
      propertyConfig('pure'),
    );
  });

  it('are symmetric, in plan, in height and in the collision map', async () => {
    await fc.assert(
      fc.property(boxesArb, (boxes) => {
        const pieces = boxes.map(placed);
        const result = findCollisions(pieces, []);
        for (const a of pieces)
          for (const b of pieces) {
            if (a.id === b.id) continue;
            expect(footprintsOverlap(a, b)).toBe(footprintsOverlap(b, a));
            expect(overlapInHeight(a, b)).toBe(overlapInHeight(b, a));
            expect(hits(result, a.id).items.includes(b.id)).toBe(
              hits(result, b.id).items.includes(a.id),
            );
          }
      }),
      propertyConfig('pure'),
    );
  });

  it('of pieces alone do not change when the whole set is turned by quarter turns and moved', async () => {
    await fc.assert(
      fc.property(
        boxesArb,
        fc.integer({ min: 1, max: 3 }),
        fc.tuple(
          fc.double({ min: -50, max: 50, noNaN: true }),
          fc.double({ min: -50, max: 50, noNaN: true }),
        ),
        (boxes, turns, [dx, dz]) => {
          const angle = (turns * Math.PI) / 2;
          const moved = boxes.map((box): Box => {
            const [x, z] = rotate(box.at, angle);
            return { ...box, at: [x + dx, z + dz], turns: box.turns + turns };
          });
          const before = findCollisions(boxes.map(placed), []);
          const after = findCollisions(moved.map(placed), []);
          for (const box of boxes) expect(hits(after, box.id)).toEqual(hits(before, box.id));
        },
      ),
      propertyConfig('pure'),
    );
  });

  it('never grow for a piece that shrinks, against pieces and walls', async () => {
    await fc.assert(
      fc.property(
        boxesArb,
        fc.nat(),
        fc.integer({ min: 1, max: 9 }),
        fc.integer({ min: 1, max: 9 }),
        (boxes, pick, widthTenths, depthTenths) => {
          const index = pick % boxes.length;
          const box = boxes[index];
          if (!box) return;
          const smaller: Box = {
            ...box,
            width: Math.max(0.1, Math.floor(box.width * widthTenths) / 10),
            depth: Math.max(0.1, Math.floor(box.depth * depthTenths) / 10),
          };
          const shrunk = boxes.map((b, i) => (i === index ? smaller : b));
          const before = hits(findCollisions(boxes.map(placed), walls), box.id);
          const after = hits(findCollisions(shrunk.map(placed), walls), box.id);
          for (const id of after.items) expect(before.items).toContain(id);
          for (const id of after.walls) expect(before.walls).toContain(id);
        },
      ),
      propertyConfig('pure'),
    );
  });
});
