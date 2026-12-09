import { rotate } from '@my-home/shared';
import type { PinchChange, PinchTracker } from '../hands/pinch';
import type { ImagePoint } from '../hands/stats';
import { CUBE_SIZE } from '../hands/room';
import { toHome, type PlanTransform } from './frame';
import type { PlanPoint } from './match';
import { freeSpot, moveCube, type Blockers } from './cube-motion';
import type { SolidKind } from './home-scene';

export const GRAB_HALF_M = 0.22;
const GRAB_ABOVE_M = 0.07;
const REACH_M = 4;
const CARRY_EVERY_MS = 100;

export interface XrRay {
  origin: { x: number; y: number; z: number };
  direction: { x: number; y: number; z: number };
}

export interface CubeStats {
  grabs: number;
  misses: number;
  releases: number;
  carriedM: number;
  stopsWall: number;
  stopsItem: number;
}

export type CubeEvent = 'grab' | 'carry' | 'release' | 'reset';

export interface CubeLine {
  kind: 'cube';
  event: CubeEvent;
  x: number;
  z: number;
  toX?: number;
  toZ?: number;
}

interface HomeRay {
  origin: { x: number; y: number; z: number };
  direction: { x: number; y: number; z: number };
}

function inHome(ray: XrRay, plan: PlanTransform, floorY: number): HomeRay {
  const origin = toHome({ ...plan, ty: 0 }, ray.origin.x, ray.origin.y - floorY, ray.origin.z);
  const [x, z] = rotate([ray.direction.x, ray.direction.z], plan.yaw);
  return { origin, direction: { x, y: ray.direction.y, z } };
}

export function floorPoint({ origin, direction }: HomeRay): PlanPoint | null {
  if (direction.y >= -1e-6) return null;
  const t = -origin.y / direction.y;
  const reach = Math.hypot(direction.x, direction.z) * t;
  const share = reach > REACH_M ? REACH_M / reach : 1;
  return { x: origin.x + direction.x * t * share, z: origin.z + direction.z * t * share };
}

export function hitsCube({ origin, direction }: HomeRay, cube: PlanPoint): boolean {
  const low = [cube.x - GRAB_HALF_M, 0, cube.z - GRAB_HALF_M];
  const high = [cube.x + GRAB_HALF_M, CUBE_SIZE + GRAB_ABOVE_M, cube.z + GRAB_HALF_M];
  const from = [origin.x, origin.y, origin.z];
  const along = [direction.x, direction.y, direction.z];
  let near = 0;
  let far = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    const d = along[axis] ?? 0;
    const o = from[axis] ?? 0;
    if (Math.abs(d) < 1e-9) {
      if (o < (low[axis] ?? 0) || o > (high[axis] ?? 0)) return false;
      continue;
    }
    const a = ((low[axis] ?? 0) - o) / d;
    const b = ((high[axis] ?? 0) - o) / d;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far;
}

export class CubeCarry {
  readonly stats: CubeStats = {
    grabs: 0,
    misses: 0,
    releases: 0,
    carriedM: 0,
    stopsWall: 0,
    stopsItem: 0,
  };
  private at: PlanPoint;
  private readonly home: PlanPoint;
  private offset: PlanPoint | null = null;
  private touching: SolidKind | null = null;
  private lastLine = -Infinity;

  constructor(
    private readonly blockers: Blockers,
    start: PlanPoint,
    private readonly record: (line: CubeLine) => void = () => {},
  ) {
    this.home = freeSpot(blockers, start);
    this.at = this.home;
  }

  get cube(): PlanPoint {
    return this.at;
  }

  get held(): boolean {
    return this.offset !== null;
  }

  private line(event: CubeEvent, to?: PlanPoint) {
    const round = (value: number) => Math.round(value * 1000) / 1000;
    this.record({
      kind: 'cube',
      event,
      x: round(this.at.x),
      z: round(this.at.z),
      ...(to && { toX: round(to.x), toZ: round(to.z) }),
    });
  }

  reset() {
    this.offset = null;
    this.touching = null;
    this.at = this.home;
    this.line('reset');
  }

  release() {
    if (!this.held) return;
    this.offset = null;
    this.touching = null;
    this.stats.releases++;
    this.line('release');
  }

  pinch(change: PinchChange, ray: XrRay | null, plan: PlanTransform | null, floorY: number) {
    if (change === 'opened') this.release();
    if (change !== 'closed' || !ray || !plan || this.held) return;
    const seen = inHome(ray, plan, floorY);
    if (!hitsCube(seen, this.at)) {
      this.stats.misses++;
      return;
    }
    const floor = floorPoint(seen) ?? this.at;
    this.offset = { x: this.at.x - floor.x, z: this.at.z - floor.z };
    this.stats.grabs++;
    this.line('grab');
  }

  carryTo(wanted: PlanPoint, now: number) {
    if (!this.held) return;
    const moved = moveCube(this.blockers, this.at, wanted);
    this.stats.carriedM += Math.hypot(moved.x - this.at.x, moved.z - this.at.z);
    if (moved.blocked && moved.blocked !== this.touching)
      this.stats[moved.blocked === 'wall' ? 'stopsWall' : 'stopsItem']++;
    this.touching = moved.blocked;
    this.at = { x: moved.x, z: moved.z };
    if (now - this.lastLine < CARRY_EVERY_MS) return;
    this.lastLine = now;
    this.line('carry', wanted);
  }

  follow(ray: XrRay | null, plan: PlanTransform | null, floorY: number, now: number) {
    if (!this.offset || !ray || !plan) return;
    const floor = floorPoint(inHome(ray, plan, floorY));
    if (floor) this.carryTo({ x: floor.x + this.offset.x, z: floor.z + this.offset.z }, now);
  }
}

export type Look = 'seen' | 'skipped' | 'blind';

export function carryFrame(
  carry: CubeCarry,
  tracker: PinchTracker,
  look: Look,
  hand: { pixels: readonly ImagePoint[] | null; ray: XrRay | null },
  at: { plan: PlanTransform | null; floorY: number; now: number },
) {
  if (look !== 'skipped') {
    const change = tracker.update(look === 'seen' ? hand.pixels : null, at.now);
    carry.pinch(change, hand.ray, at.plan, at.floorY);
  }
  if (tracker.closed) carry.follow(hand.ray, at.plan, at.floorY, at.now);
}
