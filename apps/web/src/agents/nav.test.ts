import { HomeModel, HomeSeed } from '@my-home/shared';
import { activitySpots, spotPlace } from '@my-home/shared/activity-spots';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import realSeedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import { furniture } from '../catalog/furniture';
import { createContext } from '../editor/operations';
import { seedItem } from '../test/fixtures';
import { AGENT, buildAgentNav, pathBetween, reachableFrom, spotNode } from './nav';

const home = HomeModel.parse(structuredClone(realHomeJson));
const placements = HomeSeed.parse(realSeedJson).placements;
const items = placements.map(seedItem);
const agents = buildAgentNav(home, buildHome(home), createContext(home, furniture), items);
const spots = activitySpots(home, placements);
const reception = spots.find(
  (s) => s.roomId === 'ground-floor-reception' && s.activity === 'arrive',
);
const start = reception && spotNode(agents, reception);
const reached = start === undefined ? new Set<number>() : reachableFrom(agents, start);
const byId = (id: string) => {
  const spot = spots.find((s) => s.id === id);
  if (!spot) throw new Error(`no spot ${id}`);
  return spot;
};

describe('agent navigation across the ground floor and the attic', () => {
  it('is person sized, climbs a stair step and never jumps', () => {
    expect(AGENT).toMatchObject({ radius: 0.25, height: 1.8, jumpUp: 0, jumpDown: 0 });
    const stair = home.stairs?.find((s) => s.id === 'stair-ground-floor-reception-first-floor');
    expect(stair).toBeDefined();
    expect(agents.nav.nodes.some((n) => n.kind === 'stair')).toBe(true);
  });

  it('reaches every spot from the Reception, the attic ones through the stair', () => {
    expect(start).toBeDefined();
    expect(spots.length).toBeGreaterThan(50);
    const missed = spots.filter((spot) => {
      const node = spotNode(agents, spot);
      return node === undefined || !reached.has(node);
    });
    expect(missed.map((s) => s.id)).toEqual([]);
    expect(spots.filter((s) => s.levelId === 'first-floor').length).toBeGreaterThan(10);
  });

  it('finds a path from the Reception to the control room over both floors', () => {
    if (!reception) throw new Error('no reception spot');
    const control = spots.find((s) => s.roomId === 'first-floor-control-room');
    if (!control) throw new Error('no control room spot');
    const path = pathBetween(agents, reception, control);
    expect(path?.levels).toEqual(['ground-floor', 'first-floor']);
    expect(path?.length).toBeGreaterThan(10);
    const first = path?.points[0];
    const last = path?.points.at(-1);
    expect(first?.y).toBeCloseTo(0, 1);
    expect(last?.y).toBeCloseTo(2.75, 1);
  });

  it('keeps a path on one floor when both spots are on it', () => {
    const path = pathBetween(
      agents,
      byId('first-floor-stair-arrival'),
      byId('first-floor-hallway-wait'),
    );
    expect(path?.levels).toEqual(['first-floor']);
    expect(path?.points.length).toBeGreaterThanOrEqual(2);
  });

  it('finds no path to a point off the grid', () => {
    const away = { levelId: byId('first-floor-hallway-wait').levelId, at: { x: 50, z: 50 } };
    expect(pathBetween(agents, byId('first-floor-hallway-wait'), away)).toBeUndefined();
  });

  it('has a free place on the grid for every agent a spot has room for, each reached from the Reception', () => {
    const shared = spots.filter((spot) => spot.capacity > 1);
    expect(shared.map(({ id }) => id).sort()).toEqual([
      'first-floor-hallway-wait',
      'ground-floor-reception-wait',
    ]);
    const missed = shared.flatMap((spot) =>
      Array.from({ length: spot.capacity }, (_, index) => {
        const node = spotNode(agents, { levelId: spot.levelId, at: spotPlace(spot, index) });
        return node !== undefined && reached.has(node) ? [] : [`${spot.id} #${index}`];
      }).flat(),
    );
    expect(missed).toEqual([]);
  });
});
