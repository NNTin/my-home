import { HomeModel, HomeSeed, planRoomAt } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import realSeedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import type { Vec2 } from '../geom/types';
import { createContext } from '../editor/operations';
import { furniture } from '../catalog/furniture';
import { mockHome, seedItem } from '../test/fixtures';
import { furnitureBlockers } from './useWalkWorld';
import {
  buildWalkWorld,
  FIGURE_RADIUS,
  placeAt,
  startPose,
  supportAt,
  walk,
  yawTowards,
  type Footing,
  type FurnitureBlocker,
} from './world';

const home = HomeModel.parse(structuredClone(realHomeJson));
const scene = buildHome(home);
const world = buildWalkWorld(home, scene);
const context = createContext(home, furniture);
const { plans } = context;
const furnished = buildWalkWorld(
  home,
  scene,
  furnitureBlockers(scene, context, HomeSeed.parse(realSeedJson).placements.map(seedItem)),
);
const SOUTERRAIN = -2.6;
const PATIO = -1.65;

const stand = (x: number, z: number, y = SOUTERRAIN): Footing => {
  const placed = placeAt(world, [x, z], y);
  if (!placed) throw new Error(`nothing to stand on at ${x}, ${z}`);
  return placed;
};
const go = (from: Footing, points: Vec2[], w = world): Footing => {
  let at = from;
  for (const [x, z] of points) {
    for (let i = 0; i < 400; i++) {
      const [dx, dz] = [x - at.x, z - at.z];
      const distance = Math.hypot(dx, dz);
      if (distance < 0.02) break;
      const stride = Math.min(0.05, distance);
      const next = walk(w, at, [(dx / distance) * stride, (dz / distance) * stride]);
      if (next === at) break;
      at = next;
    }
  }
  return at;
};
const roomOf = (at: Footing) =>
  at.levelId === undefined ? undefined : planRoomAt(plans.get(at.levelId)!, [at.x, at.z])?.id;

describe('walking through the souterrain apartment', () => {
  it('stands on the floor of the level it is put on', () => {
    expect(stand(11.15, -6.6)).toEqual({ x: 11.15, z: -6.6, y: SOUTERRAIN, levelId: 'souterrain' });
    expect(roomOf(stand(11.15, -6.6))).toBe('souterrain-corridor');
  });

  it('stops at the chimney breast in the corner of the Living room', () => {
    const start = stand(4.6, -5.55);
    const stopped = go(start, [[5.9, -5.55]]);
    expect(stopped.x).toBeGreaterThan(5.0);
    expect(stopped.x).toBeLessThanOrEqual(5.37 - FIGURE_RADIUS + 0.02);
    const beside = go(stand(4.6, -5.0), [[5.6, -5.0]]);
    expect(beside.x).toBeGreaterThan(5.5);
  });

  it('walks from the corridor through the door into the bed room', () => {
    const end = go(stand(10.635, -6.6), [[10.635, -3.5]]);
    expect(end.z).toBeCloseTo(-3.5, 1);
    expect(roomOf(end)).toBe('souterrain-bed-room');
  });

  it('is stopped by the wall beside the door', () => {
    const end = go(stand(9.5, -6.6), [[9.5, -3.5]]);
    expect(end.z).toBeCloseTo(-5.91 - 0.12 - FIGURE_RADIUS, 2);
    expect(roomOf(end)).toBe('souterrain-corridor');
  });

  it('slides along a wall instead of sticking to it', () => {
    const end = go(stand(9.5, -6.6), [[11.2, -4.5]]);
    expect(end.x).toBeGreaterThan(10.7);
    expect(roomOf(end)).toBe('souterrain-bed-room');
  });

  it('fits through every door of the corridor', () => {
    const through: [string, Vec2, Vec2][] = [
      ['souterrain-stair-hall', [4.5, -6.6], [2.2, -6.6]],
      ['souterrain-work-room', [4.225, -6.6], [4.225, -8.5]],
      ['souterrain-bath-room', [7.725, -6.6], [7.725, -8.5]],
      ['souterrain-living-room', [4.525, -6.6], [4.525, -4]],
      ['souterrain-boiler-room', [7.7, -6.6], [7.7, -4]],
      ['souterrain-bed-room', [10.635, -6.6], [10.635, -4]],
    ];
    for (const [room, from, to] of through) {
      expect(roomOf(go(stand(...from), [to])), room).toBe(room);
    }
  });

  it('keeps the work room, bathroom and living room routes open with seeded furniture', () => {
    const routes: [Vec2, Vec2[]][] = [
      [[4.225, -6.6], [[4.225, -8.7]]],
      [[7.725, -6.6], [[7.725, -8.55]]],
      [
        [4.525, -6.6],
        [
          [4.525, -3.6],
          [3.6, -3.35],
          [2.4, -2.62],
          [1.32, -2.32],
        ],
      ],
    ];
    for (const [from, route] of routes) {
      const end = go(stand(...from), route, furnished);
      expect(end.x).toBeCloseTo(route.at(-1)?.[0] ?? 0, 1);
      expect(end.z).toBeCloseTo(route.at(-1)?.[1] ?? 0, 1);
    }
  });

  it('walks from the Bath room door to the toilet and back, past the tub and the shower', () => {
    const door: Vec2 = [7.725, -7.6];
    const toilet: Vec2 = [8.5, -9.82];
    const there = go(stand(7.725, -6.6), [door, toilet], furnished);
    expect(there.x).toBeCloseTo(toilet[0], 1);
    expect(there.z).toBeCloseTo(toilet[1], 1);
    expect(roomOf(there)).toBe('souterrain-bath-room');
    const back = go(there, [door, [7.725, -6.6]], furnished);
    expect(roomOf(back)).toBe('souterrain-corridor');
  });

  it('stops at the tub’s round apron, not at the corner of its box', () => {
    const stopped = go(stand(8.4, -8.7), [[7, -10.1]], furnished);
    expect(Math.hypot(stopped.x - 6.79, stopped.z + 10.27)).toBeCloseTo(1.4 + FIGURE_RADIUS, 1);
  });

  it('is kept out of the shower by its glass, however low its step', () => {
    const stopped = go(stand(7.9, -8.1), [[8.9, -8.1]], furnished);
    expect(stopped.x).toBeCloseTo(8.34 - FIGURE_RADIUS, 2);
    expect(stopped.y).toBe(SOUTERRAIN);
  });

  it('crosses the open boundary between the kitchen and the corridor freely', () => {
    const kitchen = go(stand(11, -6.6), [[11, -8.5]]);
    expect(kitchen.z).toBeCloseTo(-8.5, 1);
    expect(roomOf(kitchen)).toBe('souterrain-kitchen');
    expect(roomOf(go(kitchen, [[10, -6.6]]))).toBe('souterrain-corridor');
  });

  it('cannot leave through an exterior wall or a window', () => {
    const north = go(stand(11, -8), [[11, -13]]);
    expect(north.z).toBeGreaterThan(-10.47);
    expect(north.levelId).toBe('souterrain');
  });

  it('is blocked by furniture on its level only', () => {
    const table: FurnitureBlocker = {
      levelId: 'souterrain',
      polygon: [
        [7.5, -7.2],
        [8.5, -7.2],
        [8.5, -6],
        [7.5, -6],
      ],
      height: 0.75,
    };
    const furnished = buildWalkWorld(home, scene, [table]);
    const blocked = go(stand(10, -6), [[5, -6]], furnished);
    expect(blocked.x).toBeCloseTo(8.5 + FIGURE_RADIUS, 2);
    expect(go(stand(10, -6), [[5, -6]]).x).toBeCloseTo(5, 1);

    const upstairs = buildWalkWorld(home, scene, [{ ...table, levelId: 'ground-floor' }]);
    expect(go(stand(10, -6), [[5, -6]], upstairs).x).toBeCloseTo(5, 1);
  });

  it('walks under something raised above its head, not through a raised piece at body height', () => {
    const shelf: FurnitureBlocker = {
      levelId: 'souterrain',
      polygon: [
        [7.5, -7.2],
        [8.5, -7.2],
        [8.5, -6],
        [7.5, -6],
      ],
      height: 0.3,
      bottom: 1.8,
    };
    expect(go(stand(10, -6), [[5, -6]], buildWalkWorld(home, scene, [shelf])).x).toBeCloseTo(5, 1);
    const chest = buildWalkWorld(home, scene, [{ ...shelf, bottom: 0.9 }]);
    expect(go(stand(10, -6), [[5, -6]], chest).x).toBeCloseTo(8.5 + FIGURE_RADIUS, 2);
  });
});

describe('the stair between the souterrain and the ground floor', () => {
  const path: Vec2[] = [
    [0.985, -7.645],
    [0.985, -9.965],
    [2.09, -9.965],
    [2.09, -8.425],
  ];
  const rise = scene.stairs[0]!.rise;
  const LANDING = SOUTERRAIN + 8 * rise;

  it('climbs to the ground floor clockwise and comes back down', () => {
    let at = stand(0.985, -7.2);
    const heights: number[] = [];
    const foot: Vec2 = [path[0]![0], path[0]![1] + 0.05];
    const top: Vec2 = [path[3]![0], path[3]![1] - 0.05];
    for (const corner of [foot, path[1]!, path[2]!, top]) {
      at = go(at, [corner]);
      heights.push(at.y);
    }
    expect(heights[0]).toBe(SOUTERRAIN);
    expect(heights[1]).toBeCloseTo(LANDING);
    expect(heights[2]).toBeCloseTo(LANDING);
    expect(heights[3]).toBeCloseTo(-rise);
    const up = go(at, [[2.09, -7.6]]);
    expect(up).toMatchObject({ y: 0, levelId: 'ground-floor' });
    expect(roomOf(up)).toBe('ground-floor-stairwell');

    const down = go(up, [...path].reverse().concat([[0.985, -7.2]]));
    expect(down).toMatchObject({ y: SOUTERRAIN, levelId: 'souterrain' });
    expect(roomOf(down)).toBe('souterrain-stair-hall');
  });

  it('switches level half-way up', () => {
    const low = go(stand(0.985, -7.2), [[0.985, -8.6]]);
    expect(low.y).toBeGreaterThan(SOUTERRAIN);
    expect(low.levelId).toBe('souterrain');
    const landing = go(low, [path[1]!]);
    expect(landing.levelId).toBe('ground-floor');
    const high = go(landing, [path[2]!, [2.09, -9]]);
    expect(high.y).toBeGreaterThan(LANDING);
    expect(high.y).toBeLessThan(0);
    expect(high.levelId).toBe('ground-floor');
  });

  it('is kept on a flight by the railing, and over the stairwell from above on the stair up', () => {
    const onFlight = go(stand(0.985, -7.2), [[0.985, -8.6]]);
    expect(onFlight.y).toBeGreaterThan(SOUTERRAIN + 0.5);
    const sideways = go(onFlight, [[2.2, -8.6]]);
    expect(sideways.x).toBeCloseTo(1.5375 - 0.02 - FIGURE_RADIUS, 2);
    expect(sideways.y).toBe(onFlight.y);
    const upper = go(stand(0.985, -7.2), [path[0]!, path[1]!, path[2]!, [2.09, -9]]);
    const back = go(upper, [[0.9, -9]]);
    expect(back.x).toBeCloseTo(1.5375 + 0.02 + FIGURE_RADIUS, 2);
    expect(back.y).toBe(upper.y);

    const upstairs = go(stand(5, -9.5, 0), [[1.5, -9.5]]);
    expect(upstairs.y).toBe(0);
    expect(upstairs.x).toBeGreaterThan(2.59);
    const over = go(stand(1, -6.5, 0), [[1, -9.5]]);
    expect(over.y).toBeCloseTo((7 * 2.75) / 15);
    expect(over.levelId).toBe('ground-floor');
  });

  it('steps off the first step past the post, and goes under the upper flight as far as it can stand', () => {
    const first = go(stand(0.985, -7.2), [[0.985, -7.85]]);
    expect(first.y).toBeCloseTo(SOUTERRAIN + rise);
    const off = go(first, [[2.09, -7.85]]);
    expect(off).toMatchObject({ y: SOUTERRAIN, levelId: 'souterrain' });
    expect(off.x).toBeCloseTo(2.09, 1);
    const under = go(off, [[2.09, -10.2]]);
    expect(under.y).toBe(SOUTERRAIN);
    expect(under.z).toBeLessThan(-8.5);
    expect(under.z).toBeGreaterThan(-9.465);
  });

  it('has nothing to stand on in the stairwell at ground-floor height', () => {
    expect(supportAt(world, [1.9, -9.5], 0)).toBeUndefined();
    expect(supportAt(world, [1, -9], 0)).toBeUndefined();
    expect(supportAt(world, [1, -7.5], 0)?.y).toBe(0);
    expect(supportAt(world, [5, -9.5], 0)?.y).toBe(0);
  });
});

describe('walking outside', () => {
  it('leaves by the patio door, across the landing and up the steps onto the patio', () => {
    const steps = [stand(12.5, -7.4)];
    for (const x of [14, 16.2, 16.95, 18.5]) steps.push(go(steps.at(-1)!, [[x, -7.4]]));
    expect(steps.map((s) => s.y)).toEqual([SOUTERRAIN, SOUTERRAIN, -2.464, -2.057, PATIO]);
    expect(steps.map((s) => s.levelId)).toEqual([
      'souterrain',
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(steps.at(-1)!.x).toBeCloseTo(18.5, 1);
    expect(go(steps.at(-1)!, [[12.5, -7.4]])).toMatchObject({
      y: SOUTERRAIN,
      levelId: 'souterrain',
    });
  });

  it('cannot climb out of the sunken entry at its sides', () => {
    const pit = go(stand(12.5, -7.4), [[14, -7.4]]);
    for (const [z, side] of [
      [-9.5, -8.1],
      [-5.5, -6.7],
    ] as const) {
      const stopped = go(pit, [[14, z]]);
      expect(stopped.y).toBe(SOUTERRAIN);
      expect(Math.abs(stopped.z - -7.4)).toBeLessThanOrEqual(Math.abs(side - -7.4) + 1e-9);
    }
  });

  it('passes the gate to the lane and is stopped by the fence beside it', () => {
    const gate = go(stand(18.5, -6.65, PATIO), [[20.3, -6.65]]);
    expect(gate.x).toBeCloseTo(20.3, 1);
    expect(gate.y).toBeGreaterThan(PATIO);
    const fence = go(stand(18.5, -4, PATIO), [[20.3, -4]]);
    expect(fence.x).toBeLessThan(19.3 - FIGURE_RADIUS + 0.01);
  });

  it('does not cross the steep bank between the patio and the upper garden', () => {
    const below = go(stand(16, -1.5, PATIO), [[16, 2]]);
    expect(below.z).toBeLessThan(-0.5);
    expect(below.y).toBe(PATIO);
    const above = go(stand(16, 2, 0), [[16, -2]]);
    expect(above.z).toBeGreaterThan(0.5);
  });

  it('walks down the gently sloping lane', () => {
    const top = stand(21, 0, 0);
    const bottom = go(top, [[21, -12]]);
    expect(bottom.z).toBeCloseTo(-12, 1);
    expect(bottom.y).toBeLessThan(top.y - 0.5);
  });
});

describe('start pose', () => {
  it('starts just inside the patio door of the real home, facing into the corridor', () => {
    const start = startPose(home, world)!;
    expect(start).toMatchObject({ y: SOUTERRAIN, levelId: 'souterrain' });
    expect(start.z).toBeCloseTo(-7.08, 1);
    expect(start.x).toBeGreaterThan(12);
    expect(start.x).toBeLessThan(13);
    expect(roomOf(start)).toBe('souterrain-corridor');
    expect(start.yaw).toBeCloseTo(Math.PI / 2);
  });

  it('starts at the foot of the entrance stair when no entrance is a door', () => {
    const stairsOnly = structuredClone(home);
    for (const apartment of stairsOnly.apartments) {
      apartment.entrances = apartment.entrances?.filter((e) => e.viaId.startsWith('stair-'));
    }
    const start = startPose(stairsOnly, world)!;
    expect(roomOf(start)).toBe('souterrain-stair-hall');
    expect(start.x).toBeCloseTo(0.985);
    expect(start.z).toBeCloseTo(-7.145);
    expect(start.yaw).toBeCloseTo(0);
  });

  it('starts in a room of the lowest level in a home without entrances', () => {
    const mockScene = buildHome(mockHome);
    const mockWorld = buildWalkWorld(mockHome, mockScene);
    const start = startPose({ ...mockHome, apartments: [] }, mockWorld)!;
    expect(start.levelId).toBe('souterrain');
    expect(walk(mockWorld, start, [0.3, 0])).not.toBe(start);
  });

  it('turns a plan direction into a yaw', () => {
    expect(yawTowards([0, -1])).toBeCloseTo(0);
    expect(yawTowards([-1, 0])).toBeCloseTo(Math.PI / 2);
    expect(yawTowards([1, 0])).toBeCloseTo(-Math.PI / 2);
    expect(Math.abs(yawTowards([0, 1]))).toBeCloseTo(Math.PI);
  });
});
