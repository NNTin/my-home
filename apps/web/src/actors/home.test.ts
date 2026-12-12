import { HomeModel, HomeSeed } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import realSeedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import { furniture } from '../catalog/furniture';
import { elevationOfItem, mountingOfItem } from '../editor/item';
import { createContext, typeOf, worldFootprints } from '../editor/operations';
import { seedItem } from '../test/fixtures';
import { buildWalkWorld, placeAt, walk, type Footing, type FurnitureBlocker } from '../walk/world';
import { modelRow } from '../models/assets';
import { actorOf } from './stroll';

const home = HomeModel.parse(structuredClone(realHomeJson));
const scene = buildHome(home);
const context = createContext(home, furniture);
const blockers = HomeSeed.parse(realSeedJson)
  .placements.map(seedItem)
  .flatMap((item): FurnitureBlocker[] => {
    const type = typeOf(context, item);
    if (!type || type.outdoor || type.open || mountingOfItem(item) !== 'floor') return [];
    return worldFootprints(context, item).map((polygon) => ({
      levelId: item.levelId,
      polygon,
      height: type.size.height,
      bottom: elevationOfItem(item),
    }));
  });
const world = buildWalkWorld(home, scene, blockers);
const actors = (home.actors ?? []).map(actorOf);

function strideTo(from: Footing, x: number, z: number) {
  const [lineX, lineZ] = [x - from.x, z - from.z];
  const length = Math.hypot(lineX, lineZ);
  let at = from;
  let drift = 0;
  for (let i = 0; i < 2000; i++) {
    const [dx, dz] = [x - at.x, z - at.z];
    const distance = Math.hypot(dx, dz);
    if (distance < 0.02) break;
    const stride = Math.min(0.05, distance);
    const next = walk(world, at, [(dx / distance) * stride, (dz / distance) * stride]);
    if (next === at) break;
    at = next;
    drift = Math.max(drift, Math.abs((at.x - from.x) * lineZ - (at.z - from.z) * lineX) / length);
  }
  return { at, drift };
}

describe("the home's actors", () => {
  it('has Chili', () => {
    expect(actors.map(({ id, model }) => [id, model])).toEqual([['chili', 'cat.chili']]);
  });

  it.each(actors)('$name rests on the floor of its level, with a model that is there', (actor) => {
    const level = scene.levels.find(({ id }) => id === actor.rest.levelId);
    if (!level) throw new Error(`no level ${actor.rest.levelId}`);
    expect(placeAt(world, [actor.rest.x, actor.rest.z], level.elevation)).toMatchObject({
      levelId: actor.rest.levelId,
      y: level.elevation,
    });
    expect(modelRow(actor.model)?.states[actor.rest.state]).toBeDefined();
  });

  it.each(actors.filter(({ stretch }) => stretch))(
    '$name walks its stretch in a straight line past the furniture, and back',
    (actor) => {
      const level = scene.levels.find(({ id }) => id === actor.rest.levelId);
      const { rest, stretch } = actor;
      if (!level || !stretch) throw new Error('no level or stretch');
      const start = placeAt(world, [rest.x, rest.z], level.elevation);
      if (!start) throw new Error('nothing to stand on');
      const there = strideTo(start, stretch.x, stretch.z);
      expect(there.at.x).toBeCloseTo(stretch.x, 1);
      expect(there.at.z).toBeCloseTo(stretch.z, 1);
      expect(there.drift).toBeLessThan(0.02);
      const back = strideTo(there.at, rest.x, rest.z);
      expect(back.at.x).toBeCloseTo(rest.x, 1);
      expect(back.at.z).toBeCloseTo(rest.z, 1);
      expect(back.drift).toBeLessThan(0.02);
    },
  );
});
