import {
  catalog,
  HomeModel,
  HomeSeed,
  isSeat,
  placementSpots,
  pointInPolygon,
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

const LEVEL = 'ground-floor';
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
const ENTRANCE: [number, number] = [0.8, -6.5];
const NEAR = 0.1;

const home = HomeModel.parse(structuredClone(realHomeJson));
const context = createContext(home, furniture);
const placements = HomeSeed.parse(realSeedJson).placements;
const items = placements.map(seedItem);
const blockers = items.flatMap((item): FurnitureBlocker[] => {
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
const floorOf = (index: number) => nav.nodes[index]?.levelId === LEVEL;
const from = nearestNode(nav, ENTRANCE, 0, 0.3, floorOf);
const reachable = new Set(from === undefined ? [] : [from]);
for (const node of reachable)
  for (const edge of nav.edgesOf(node)) if (!edge.jump) reachable.add(edge.to);
const rooms = home.rooms
  .filter((room) => room.levelId === LEVEL)
  .map((room) => ({
    id: room.id,
    outline: room.outline.map((p): [number, number] => [p.x.value, p.z.value]),
  }));
const spots = placements.filter((p) => p.levelId === LEVEL).flatMap(placementSpots);
const roomOf = (x: number, z: number) =>
  rooms.find((room) => pointInPolygon([x, z], room.outline))?.id;

describe('the agent spots of the Agent Headquarters', () => {
  it('starts at the west entrance, on the floor', () => {
    expect(from).toBeDefined();
  });

  it('gives every room spots for what is done there', () => {
    const activities = (room: string) =>
      new Set(spots.filter((s) => roomOf(s.x, s.z) === `${LEVEL}-${room}`).map((s) => s.activity));
    expect([...activities('office')]).toEqual(expect.arrayContaining(['code']));
    expect([...activities('kitchen')]).toEqual(expect.arrayContaining(['cook', 'eat']));
    expect([...activities('meeting-room')]).toEqual(['meet']);
    expect([...activities('library')]).toEqual(expect.arrayContaining(['browse', 'read']));
    expect([...activities('workshop')]).toEqual(expect.arrayContaining(['build', 'operate']));
    expect([...activities('lounge')]).toEqual(expect.arrayContaining(['idle', 'read']));
    expect([...activities('reception')]).toEqual(expect.arrayContaining(['arrive', 'operate']));
  });

  it.each(spots.map((spot) => [spot.id, spot] as const))(
    'puts %s inside a room, free for an agent and reachable from the entrance',
    (_id, spot) => {
      expect(roomOf(spot.x, spot.z), 'inside a room').toBeDefined();
      const to = nearestNode(nav, [spot.x, spot.z], 0, NEAR, floorOf);
      expect(to, 'free: no wall or piece within an agent of it').toBeDefined();
      expect(to !== undefined && reachable.has(to), 'reachable from the entrance').toBe(true);
    },
  );
});
