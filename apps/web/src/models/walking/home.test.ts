import { HomeModel, HomeSeed } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../../data/homes/home.json';
import realSeedJson from '../../../../../data/homes/home.seed.json';
import { actorOf } from '../../actors/actor';
import { buildHome } from '../../builder/buildHome';
import { furniture } from '../../catalog/furniture';
import { elevationOfItem, mountingOfItem } from '../../editor/item';
import { createContext, typeOf, worldFootprints } from '../../editor/operations';
import { seedItem } from '../../test/fixtures';
import { buildWalkWorld, type FurnitureBlocker } from '../../walk/world';
import { modelRow } from '../assets';
import { buildNav, CAT, nearestNode } from './nav';
import { findPath } from './path';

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
const nav = buildNav(buildWalkWorld(home, scene, blockers));
const SOUTERRAIN = -2.6;
const [chili] = (home.actors ?? []).map(actorOf);
const from = chili && nearestNode(nav, [chili.rest.x, chili.rest.z], SOUTERRAIN, 0.3);
const reach = (x: number, z: number, y = SOUTERRAIN) => {
  const to = nearestNode(nav, [x, z], y, 0.5);
  return from === undefined || to === undefined ? undefined : findPath(nav, from, to);
};

describe('the real home, for a cat', () => {
  it('starts both cats on walkable floor with a supported resting state', () => {
    expect((home.actors ?? []).map(({ id, model }) => [id, model])).toEqual([
      ['chili', 'cat.chili'],
      ['pepper', 'cat.pepper'],
    ]);
    for (const { model, rest } of (home.actors ?? []).map(actorOf)) {
      const node = nearestNode(nav, [rest.x, rest.z], SOUTERRAIN, 0.3);
      expect(nav.nodes[node ?? -1]).toMatchObject({ kind: 'floor', levelId: 'souterrain' });
      expect(modelRow(model)?.states[rest.state]).toBeDefined();
    }
  });

  it('is built in a size a page can afford', () => {
    expect(nav.nodes.length).toBeGreaterThan(3000);
    expect(nav.nodes.length).toBeLessThan(60_000);
  });

  it.each([
    ['the corridor', 7, -6.6],
    ['the work room', 4.575, -8.7],
    ['the bath room', 7.725, -8.55],
    ['the kitchen', 11, -8.8],
    ['the bed room', 10.635, -3.5],
    ['the boiler room', 7.7, -4],
    ['the stair hall', 1.6, -8],
  ])('lets Chili walk from the living room to %s without a jump', (_, x, z) => {
    const hops = reach(x, z);
    expect(hops?.length).toBeGreaterThan(10);
    expect(hops?.some((hop) => hop.jump)).toBe(false);
  });

  it('has furniture Chili can jump onto, and a way to each such top', () => {
    const tops = nav.nodes.flatMap((node, index) =>
      node.kind === 'top' && node.levelId === 'souterrain' ? [index] : [],
    );
    expect(tops.length).toBeGreaterThan(50);
    const heights = new Set(tops.map((index) => (nav.nodes[index]?.y ?? 0) - SOUTERRAIN));
    for (const height of heights) {
      expect(height).toBeGreaterThan(CAT.step);
      expect(height).toBeLessThanOrEqual(CAT.jumpUp + 1e-6);
    }
    const some = tops.filter((_, i) => i % 25 === 0);
    const reached = some.filter((index) => from !== undefined && findPath(nav, from, index));
    expect(reached.length / some.length).toBeGreaterThan(0.9);
    expect(
      reached.every((index) => findPath(nav, from ?? -1, index)?.some((hop) => hop.jump)),
    ).toBe(true);
  });

  it('takes Chili up the stairs to the ground floor', () => {
    const upstairs = nav.nodes.findIndex(
      ({ levelId, kind }) => levelId === 'ground-floor' && kind === 'floor',
    );
    expect(upstairs).toBeGreaterThanOrEqual(0);
    const hops = from === undefined ? undefined : findPath(nav, from, upstairs);
    expect(hops?.some((hop) => nav.nodes[hop.node]?.kind === 'stair')).toBe(true);
  });

  it('keeps Chili inside: there is no node outdoors', () => {
    expect(nav.nodes.every(({ levelId }) => levelId !== undefined)).toBe(true);
  });
});
