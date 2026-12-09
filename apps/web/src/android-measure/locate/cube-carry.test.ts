import { describe, expect, it } from 'vitest';
import { mockHome } from '../../test/fixtures';
import { pinchTracker } from '../hands/pinch';
import {
  carryFrame,
  CubeCarry,
  floorPoint,
  hitsCube,
  type CubeLine,
  type XrRay,
} from './cube-carry';
import { blockersOf, CUBE_RADIUS } from './cube-motion';
import { toXr, type PlanTransform } from './frame';
import { homeSolids } from './home-scene';
import { WalkAlignment } from './walk-alignment';

const FLOOR_Y = 0.2;
const PLAN: PlanTransform = { yaw: 0.6, tx: 4, tz: -2.5, ty: 0 };
const blockers = blockersOf(homeSolids(mockHome, [], 'souterrain'));

function rayAt(plan: PlanTransform, eye: { x: number; z: number }, on: { x: number; z: number }) {
  const from = toXr(plan, eye.x, 1.3, eye.z);
  const to = toXr(plan, on.x, 0, on.z);
  const direction = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  const length = Math.hypot(direction.x, direction.y, direction.z);
  return {
    origin: { x: from.x, y: from.y + FLOOR_Y, z: from.z },
    direction: { x: direction.x / length, y: direction.y / length, z: direction.z / length },
  } satisfies XrRay;
}

describe('carrying the cube by hand', () => {
  it('finds the floor under a ray and the cube it points at, in home coordinates', () => {
    const down = { origin: { x: 1, y: 1.3, z: 2 }, direction: { x: 0.6, y: -0.8, z: 0 } };
    const floor = floorPoint(down);
    expect(floor?.x).toBeCloseTo(1.975, 3);
    expect(floor?.z).toBeCloseTo(2, 3);
    expect(floorPoint({ ...down, direction: { x: 1, y: 0, z: 0 } })).toBeNull();
    const far = floorPoint({ ...down, direction: { x: 0.999, y: -0.04, z: 0 } });
    expect(far?.x).toBeCloseTo(5, 3);
    expect(hitsCube(down, { x: 1.9, z: 2 })).toBe(true);
    expect(hitsCube(down, { x: 1.9, z: 2.6 })).toBe(false);
  });

  it('starts at the start, is grabbed by a pinch on it and follows the hand on the floor', () => {
    const lines: CubeLine[] = [];
    const carry = new CubeCarry(blockers, { x: 0.5, z: 0 }, (line) => lines.push(line));
    expect(carry.cube).toEqual({ x: 0.5, z: 0 });
    const eye = { x: 0.5, z: 1.5 };
    carry.pinch('closed', rayAt(PLAN, eye, { x: 1.2, z: 3 }), PLAN, FLOOR_Y);
    expect(carry.held).toBe(false);
    expect(carry.stats.misses).toBe(1);
    carry.pinch('closed', rayAt(PLAN, eye, { x: 0.5, z: 0.05 }), PLAN, FLOOR_Y);
    expect(carry.held).toBe(true);
    carry.follow(rayAt(PLAN, eye, { x: 0.9, z: 0.55 }), PLAN, FLOOR_Y, 1_000);
    expect(carry.cube.x).toBeCloseTo(0.9, 2);
    expect(carry.cube.z).toBeCloseTo(0.5, 2);
    carry.pinch('opened', null, PLAN, FLOOR_Y);
    expect(carry.held).toBe(false);
    carry.follow(rayAt(PLAN, eye, { x: 0, z: 0 }), PLAN, FLOOR_Y, 2_000);
    expect(carry.cube.x).toBeCloseTo(0.9, 2);
    expect(carry.stats).toMatchObject({ grabs: 1, releases: 1, stopsWall: 0, stopsItem: 0 });
    expect(carry.stats.carriedM).toBeCloseTo(Math.hypot(0.4, 0.5), 1);
    expect(lines.map(({ event }) => event)).toEqual(['grab', 'carry', 'release']);
    expect(lines[1]).toMatchObject({ kind: 'cube', toX: 0.9, toZ: 0.5 });
  });

  it('counts a stop once per contact, through a wall the hand points past', () => {
    const carry = new CubeCarry(blockers, { x: 0.5, z: 0 });
    carry.pinch('closed', rayAt(PLAN, { x: 0.5, z: 1.5 }, { x: 0.5, z: 0 }), PLAN, FLOOR_Y);
    for (const [step, x] of [-0.6, -1.2, -1.8].entries())
      carry.carryTo({ x, z: 0 }, 1_000 + step * 200);
    expect(carry.cube.x).toBeCloseTo(-0.5 + 0.06 + CUBE_RADIUS, 2);
    expect(carry.stats.stopsWall).toBe(1);
    carry.carryTo({ x: 0.6, z: 0 }, 2_000);
    carry.carryTo({ x: -1, z: 0 }, 2_200);
    expect(carry.stats.stopsWall).toBe(2);
  });

  it('keeps its place in the home when the alignment changes, and goes back on reset', () => {
    const carry = new CubeCarry(blockers, { x: 0.5, z: 0 });
    carry.pinch('closed', rayAt(PLAN, { x: 0.5, z: 1.5 }, { x: 0.5, z: 0 }), PLAN, FLOOR_Y);
    carry.carryTo({ x: 0.8, z: -1 }, 1_000);
    carry.release();
    const moved = { ...PLAN, yaw: PLAN.yaw + 0.05, tx: PLAN.tx + 0.3 };
    carry.follow(rayAt(moved, { x: 0.5, z: 1.5 }, { x: 0, z: 3 }), moved, FLOOR_Y, 2_000);
    expect(carry.cube).toEqual({ x: 0.8, z: -1 });
    carry.reset();
    expect(carry.cube).toEqual({ x: 0.5, z: 0 });
  });

  it('lets go of the cube when the hands stop, but not between two analysed frames', () => {
    const closed = [
      { x: 0, y: 0 },
      ...Array.from({ length: 3 }, () => ({ x: 50, y: 50 })),
      { x: 60, y: 60 },
      ...Array.from({ length: 3 }, () => ({ x: 50, y: 50 })),
      { x: 61, y: 61 },
      { x: 100, y: 100 },
    ];
    const ray = rayAt(PLAN, { x: 0.5, z: 1.5 }, { x: 0.5, z: 0 });
    const hand = { pixels: closed, ray };
    const frame = (now: number) => ({ plan: PLAN, floorY: FLOOR_Y, now });
    const carry = new CubeCarry(blockers, { x: 0.5, z: 0 });
    const tracker = pinchTracker();
    carryFrame(carry, tracker, 'seen', hand, frame(0));
    expect(carry.held).toBe(true);
    for (let now = 33; now < 2_000; now += 66) {
      carryFrame(carry, tracker, 'skipped', hand, frame(now));
      carryFrame(carry, tracker, 'seen', hand, frame(now + 33));
    }
    expect(carry.held).toBe(true);
    const gone = { pixels: null, ray: null };
    carryFrame(carry, tracker, 'blind', gone, frame(2_000));
    carryFrame(carry, tracker, 'blind', gone, frame(2_100));
    expect(carry.held).toBe(true);
    carryFrame(carry, tracker, 'blind', gone, frame(2_300));
    expect(carry.held).toBe(false);
    expect(tracker.closed).toBe(false);
    expect(carry.stats).toMatchObject({ grabs: 1, releases: 1 });
  });

  it('applies no correction while the cube is held, and blends the last one in after', () => {
    const alignment = new WalkAlignment();
    const pivot = { x: 0, z: 0 };
    alignment.accept({ yaw: 0, tx: 1, tz: 1, ty: 0 }, pivot, 0, 'first fix');
    alignment.hold(true, 100);
    alignment.accept({ yaw: 0, tx: 1.2, tz: 1, ty: 0 }, pivot, 200, 'tracking');
    alignment.accept({ yaw: 0, tx: 1.4, tz: 1, ty: 0 }, pivot, 300, 'tracking');
    expect(alignment.at(5_000)).toMatchObject({ tx: 1, tz: 1 });
    expect(alignment.pending).toBe(true);
    alignment.hold(false, 6_000);
    expect(alignment.pending).toBe(false);
    expect(alignment.at(6_000)?.tx).toBeCloseTo(1, 6);
    expect(alignment.at(6_100)?.tx).toBeGreaterThan(1);
    expect(alignment.at(6_100)?.tx).toBeLessThan(1.4);
    expect(alignment.at(8_000)?.tx).toBeCloseTo(1.4, 6);
  });
});
