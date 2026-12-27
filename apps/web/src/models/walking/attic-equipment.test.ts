import {
  catalog,
  furnitureSize,
  headroomAt,
  HomeModel,
  HomeSeed,
  isSeat,
  placementSpots,
  placementStatus,
  pointInPolygon,
  rotate,
} from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../../data/homes/home.json';
import realSeedJson from '../../../../../data/homes/home.seed.json';
import { buildHome } from '../../builder/buildHome';
import { furniture } from '../../catalog/furniture';
import { elevationOfItem, mountingOfItem } from '../../editor/item';
import { createContext, typeOf, worldFootprints } from '../../editor/operations';
import { seedItem } from '../../test/fixtures';
import { buildWalkWorld, FIGURE_HEIGHT, type FurnitureBlocker } from '../../walk/world';
import { buildNav, nearestNode, type NavOptions } from './nav';

const LEVEL = 'first-floor';
const AGENT: Partial<NavOptions> = {
  cell: 0.1,
  radius: 0.25,
  height: FIGURE_HEIGHT,
  step: 0.2,
  jumpUp: 0,
  jumpDown: 0,
  jumpReach: 0,
  minTopCells: Infinity,
};
const ARRIVAL: [number, number] = [0.9, -6.5];
const NEAR = 0.12;

const home = HomeModel.parse(structuredClone(realHomeJson));
const floor = home.levels.find((l) => l.id === LEVEL)?.elevation.value ?? 0;
const context = createContext(home, furniture);
const placements = HomeSeed.parse(realSeedJson).placements;
const attic = placements.filter((p) => p.levelId === LEVEL);
const blockers = placements.map(seedItem).flatMap((item): FurnitureBlocker[] => {
  const type = typeOf(context, item);
  const own = catalog.get(item.typeId);
  if (!type || type.outdoor || type.open || mountingOfItem(item) !== 'floor') return [];
  if (own && isSeat(own)) return [];
  return worldFootprints(context, item).map((polygon) => ({
    levelId: item.levelId,
    polygon,
    height: type.size.height,
    bottom: elevationOfItem(item),
  }));
});
const nav = buildNav(buildWalkWorld(home, buildHome(home), blockers), AGENT);
const onAttic = (index: number) => nav.nodes[index]?.levelId === LEVEL;
const from = nearestNode(nav, ARRIVAL, floor, 0.3, onAttic);
const reachable = new Set(from === undefined ? [] : [from]);
for (const node of reachable)
  for (const edge of nav.edgesOf(node)) if (!edge.jump) reachable.add(edge.to);
const rooms = home.rooms
  .filter((room) => room.levelId === LEVEL)
  .map((room) => ({
    id: room.id,
    outline: room.outline.map((p): [number, number] => [p.x.value, p.z.value]),
  }));
const roomOf = (x: number, z: number) =>
  rooms.find((room) => pointInPolygon([x, z], room.outline))?.id;
const spots = attic.flatMap(placementSpots);
const typesIn = (room: string) =>
  attic
    .filter((p) => roomOf(p.position.x, p.position.z) === `${LEVEL}-${room}`)
    .map((p) => p.typeId);
const counted = (room: string) =>
  Object.fromEntries(
    [...new Set(typesIn(room))].map((id) => [id, typesIn(room).filter((t) => t === id).length]),
  );

describe('the equipment of Services and Infrastructure', () => {
  it('equips every room as planned', () => {
    expect(counted('server-room')).toEqual({
      'furniture.server-rack': 4,
      'furniture.ups': 1,
      'furniture.cable-tray': 1,
    });
    expect(counted('network-room')).toEqual({
      'furniture.network-cabinet': 1,
      'furniture.router-shelf': 1,
      'furniture.cable-tray': 1,
    });
    expect(counted('operations-room')).toEqual({
      'furniture.screen-wall': 1,
      'furniture.desk': 2,
      'furniture.screen': 4,
      'furniture.chair': 2,
    });
    expect(counted('automation-room')).toEqual({
      'furniture.automation-board': 1,
      'furniture.desk': 1,
      'furniture.screen': 1,
      'furniture.chair': 1,
    });
    expect(counted('storage-room')).toEqual({
      'furniture.storage-array': 1,
      'furniture.backup-shelf': 1,
    });
    expect(counted('control-room')).toEqual({
      'furniture.screen-wall': 1,
      'furniture.desk': 1,
      'furniture.screen': 3,
      'furniture.chair': 1,
      'furniture.armchair': 2,
    });
  });

  it.each(attic.map((p) => [p.id, p] as const))('keeps %s under the roof', (_id, placement) => {
    const type = catalog.get(placement.typeId);
    if (!type) throw new Error(`no type ${placement.typeId}`);
    const { width, depth, height } = furnitureSize({
      ...Object.fromEntries(Object.entries(type.params).map(([k, s]) => [k, s.default])),
      ...placement.params,
    });
    const top = (placement.elevation ?? 0) + height;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const [dx, dz] = rotate([(sx * width) / 2, (sz * depth) / 2], placement.rotationY);
        const x = placement.position.x + dx;
        const z = placement.position.z + dz;
        expect(top, `${placement.id} at ${x.toFixed(2)}, ${z.toFixed(2)}`).toBeLessThanOrEqual(
          headroomAt(home, LEVEL, x, z) ?? 0,
        );
      }
  });

  it('names every status element once, as its placement id and element', () => {
    const ids = attic.flatMap(placementStatus).map((s) => s.id);
    expect(ids.length).toBeGreaterThan(80);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^first-floor-[a-z-]+-[0-9]+\/[a-z]+(?:-[0-9]+)*$/);
  });

  it('starts on the landing, where the stair arrives', () => {
    expect(from).toBeDefined();
  });

  it.each(spots.map((spot) => [spot.id, spot] as const))(
    'puts %s inside a room, free, reachable from the stair and under standing headroom',
    (_id, spot) => {
      expect(roomOf(spot.x, spot.z), 'inside a room').toBeDefined();
      const to = nearestNode(nav, [spot.x, spot.z], floor, NEAR, onAttic);
      expect(to, 'free: no wall or piece within an agent of it').toBeDefined();
      expect(to !== undefined && reachable.has(to), 'reachable from the stair').toBe(true);
      if (spot.posture === 'stand')
        expect(headroomAt(home, LEVEL, spot.x, spot.z)).toBeGreaterThanOrEqual(FIGURE_HEIGHT);
    },
  );
});
