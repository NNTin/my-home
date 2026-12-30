import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HomeModel } from './home-model';
import { pointInPolygon, type Vec2 } from './plan-maths';

const model = HomeModel.parse(
  JSON.parse(readFileSync(new URL('../../../../data/homes/home.json', import.meta.url), 'utf8')),
);

type Plan = readonly { x: { value: number }; z: { value: number } }[];
const plan = (points: Plan) => points.map((p): Vec2 => [p.x.value, p.z.value]);

function area(id: string) {
  const found = model.outdoorAreas.find((a) => a.id === id);
  if (!found) throw new Error(`no outdoor area "${id}"`);
  return found;
}

function outbuilding(id: string) {
  const found = model.outbuildings?.find((o) => o.id === id);
  if (!found) throw new Error(`no outbuilding "${id}"`);
  return found;
}

function fromSegment([px, pz]: Vec2, [ax, az]: Vec2, [bx, bz]: Vec2) {
  const along = ((px - ax) * (bx - ax) + (pz - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2);
  const t = Math.max(0, Math.min(1, along));
  return Math.hypot(px - (ax + t * (bx - ax)), pz - (az + t * (bz - az)));
}

const segments = (path: Vec2[]) =>
  path.slice(1).map((end, i): [Vec2, Vec2] => [path[i] ?? end, end]);

describe('the souterrain garden of the real home', () => {
  const garden = area('garden-souterrain');
  const drainage = plan(area('drainage-north-east').outline);
  const fences = (model.fences ?? []).flatMap((f) => segments(plan(f.path)));

  it('has the outbuildings of both gardens, the souterrain ones last', () => {
    expect(model.outbuildings?.map((b) => b.id)).toEqual([
      'garage',
      'entrance-passage',
      'shed-ground-floor-garden',
      'compost-ground-floor-garden',
      'compost-souterrain-garden',
      'shed-souterrain-garden',
    ]);
  });

  it.each([
    ['compost-souterrain-garden', 'compost'],
    ['shed-souterrain-garden', 'shed'],
  ] as const)(
    'has %s, a %s, on its ground, clear of the fences and the drainage strip',
    (id, kind) => {
      const b = outbuilding(id);
      expect(b.kind).toBe(kind);
      expect(b.floorElevation.value).toBe(garden.elevation.value);
      for (const corner of plan(b.footprint)) {
        expect(pointInPolygon(corner, plan(garden.outline))).toBe(true);
        expect(pointInPolygon(corner, drainage, 0.05)).toBe(false);
        for (const [from, to] of fences)
          expect(fromSegment(corner, from, to)).toBeGreaterThan(0.05);
      }
    },
  );
});
