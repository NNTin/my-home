import { catalog, HomeModel, isOutdoorKind } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import mockHomeJson from '../../../../packages/shared/test-fixtures/mock-home.json';
import { buildHome } from '../builder/buildHome';
import { drawList, partItems, type DrawItem } from '../builder/drawList';
import { goldenJson } from '../test/drawRecords';
import { furniture, unknownParts } from './furniture';

function typeItems(types = furniture.categories.flatMap((c) => c.types)): DrawItem[] {
  const size = { width: 0.6, depth: 0.6, height: 0.6 };
  return [
    ...types.flatMap((type) =>
      partItems(furniture.resolve(type.id)!.parts, type.id, { kind: 'placement', id: type.id }),
    ),
    ...partItems(unknownParts(size, '#8a8a8a'), 'unknown', { kind: 'placement', id: 'unknown' }),
  ];
}

describe('golden draw lists', () => {
  it.each([
    ['home', realHomeJson],
    ['mock-home', mockHomeJson],
  ])('draws %s as recorded', async (name, json) => {
    const items = drawList(buildHome(HomeModel.parse(structuredClone(json))));
    expect(items.length).toBeGreaterThan(100);
    await expect(goldenJson(items)).toMatchFileSnapshot(`./__golden__/${name}.json`);
  });

  it('draws the souterrain as recorded, whatever the floors above it hold', async () => {
    const items = drawList(buildHome(HomeModel.parse(structuredClone(realHomeJson)))).filter(
      (item) => 'levelId' in item.group && item.group.levelId === 'souterrain',
    );
    expect(items.length).toBeGreaterThan(400);
    await expect(goldenJson(items)).toMatchFileSnapshot('./__golden__/souterrain.json');
  });

  it('draws every furniture type as recorded', async () => {
    await expect(goldenJson(typeItems())).toMatchFileSnapshot('./__golden__/furniture.json');
  });

  it('draws every outdoor type as recorded', async () => {
    const outdoor = catalog.types.filter(isOutdoorKind).map((t) => furniture.get(t.id)!);
    expect(outdoor).toHaveLength(18);
    await expect(goldenJson(typeItems(outdoor))).toMatchFileSnapshot('./__golden__/outdoor.json');
  });
});
