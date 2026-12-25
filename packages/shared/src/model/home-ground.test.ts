import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HomeModel } from './home-model';
import { pointInPolygon, type Vec2 } from './plan-maths';

type Outlined = { id: string; outline: { x: { value: number }; z: { value: number } }[] };

const STEP = 0.07;
const home = () =>
  HomeModel.parse(
    JSON.parse(readFileSync(new URL('../../../../data/homes/home.json', import.meta.url), 'utf8')),
  );
const plan = (o: Outlined): Vec2[] => o.outline.map((p) => [p.x.value, p.z.value]);
const samples = (polygon: Vec2[]): Vec2[] => {
  const [xs, zs] = [polygon.map((p) => p[0]), polygon.map((p) => p[1])];
  const points: Vec2[] = [];
  for (let x = Math.min(...xs) + STEP / 2; x < Math.max(...xs); x += STEP)
    for (let z = Math.min(...zs) + STEP / 2; z < Math.max(...zs); z += STEP)
      if (pointInPolygon([x, z], polygon)) points.push([x, z]);
  return points;
};
const overlaps = (patches: { id: string; polygon: Vec2[] }[]) =>
  patches.flatMap((a, i) => {
    const inside = samples(a.polygon);
    return patches
      .slice(i + 1)
      .filter((b) => inside.some((point) => pointInPolygon(point, b.polygon)))
      .map((b) => `${a.id} and ${b.id}`);
  });
const afloat = (areas: Outlined[], patches: { polygon: Vec2[] }[]) =>
  areas
    .filter((area) =>
      samples(plan(area)).some(
        (point) => !patches.some((patch) => pointInPolygon(point, patch.polygon)),
      ),
    )
    .map((area) => area.id);
const patchesOf = (model: HomeModel) =>
  model.terrain.patches.map((p) => ({ id: p.id, polygon: plan(p) }));

describe("the real home's ground", () => {
  it('has no two terrain patches on one spot: a light well lies in a notch of the ground around it', () => {
    expect(overlaps(patchesOf(home()))).toEqual([]);
  });

  it('has ground under every outdoor area', () => {
    const model = home();
    expect(afloat(model.outdoorAreas, patchesOf(model))).toEqual([]);
  });

  it('names a light well moved without its notch, and an area whose ground is gone', () => {
    const model = home();
    const well = model.terrain.patches.find((p) => p.id === 'terrain-light-well');
    if (!well) throw new Error('the real home has a light well');
    for (const point of well.outline) point.x.value += 0.34;
    expect(overlaps(patchesOf(model))).toEqual(['terrain-south and terrain-light-well']);
    const withoutSouth = patchesOf(home()).filter((p) => p.id !== 'terrain-south');
    expect(afloat(home().outdoorAreas, withoutSouth)).toContain('drainage-south');
  });
});
