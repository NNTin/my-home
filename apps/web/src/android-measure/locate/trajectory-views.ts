import { angleDiff } from '@my-home/shared';
import { headingOf } from './frame';
import type { PlanPoint } from './match';
import { wallPoints, type DepthSampler } from './points';

const YAW_STEP = Math.PI / 9;
const MAX_VIEWS = 72;
const MAX_PATH = 160;
const COLUMNS = 9;

export interface WalkingPose extends PlanPoint {
  yaw: number;
  t: number;
  y?: number;
}

export interface WalkingView {
  pose: WalkingPose;
  points: PlanPoint[];
}

export function walkingPose(matrix: ArrayLike<number>, t: number): WalkingPose | null {
  const { 8: backX, 10: backZ, 12: x, 13: y, 14: z } = matrix;
  if (backX === undefined || backZ === undefined || x === undefined || z === undefined) return null;
  if (![x, z, backX, backZ].every(Number.isFinite)) return null;
  const pose = { x, z, yaw: headingOf(-backX, -backZ), t };
  return y !== undefined && Number.isFinite(y) ? { ...pose, y } : pose;
}

export const separation = (a: PlanPoint, b: PlanPoint) => Math.hypot(a.x - b.x, a.z - b.z);

const JUMP_M = 0.12;
const JUMP_M_PER_MS = 0.004;

export function trackingBreak(previous: WalkingPose, pose: WalkingPose) {
  const gap = pose.t - previous.t;
  if (gap > 2_500) return true;
  if (gap <= 0 || gap > 250) return false;
  const moved = Math.hypot(separation(previous, pose), (pose.y ?? 0) - (previous.y ?? 0));
  return moved > 1.3 || (moved > JUMP_M && moved / gap > JUMP_M_PER_MS);
}

export const freshView = (previous: WalkingPose | undefined, pose: WalkingPose) =>
  !previous ||
  (pose.t - previous.t >= 450 &&
    (separation(previous, pose) >= 0.65 ||
      Math.abs(angleDiff(previous.yaw, pose.yaw)) >= YAW_STEP ||
      pose.t - previous.t >= 2_400));

export function observeDepth(
  pose: WalkingPose,
  sampler: DepthSampler,
  projection: ArrayLike<number>,
  transform: ArrayLike<number>,
  floorY: number,
): WalkingView | null {
  const groups = new Map<number, { point: PlanPoint; distance: number }[]>();
  const limits = { bandLowM: 0.35, bandHighM: 2.1, rangeNearM: 0.5, rangeFarM: 5 };
  wallPoints(sampler, projection, transform, floorY, 4, limits, (point, u) => {
    const distance = separation(pose, point);
    if (distance < limits.rangeNearM || distance > limits.rangeFarM) return;
    const column = Math.floor(u * COLUMNS);
    const entries = groups.get(column) ?? [];
    entries.push({ point: { x: point.x, z: point.z }, distance });
    groups.set(column, entries);
  });
  const points = [...groups.values()].flatMap((column) => {
    if (column.length < 5) return [];
    column.sort((a, b) => a.distance - b.distance);
    const indices = new Set([0.78, 0.93].map((q) => Math.floor(q * column.length)));
    return [...indices].flatMap((index) => column[index]?.point ?? []);
  });
  return points.length >= 10 ? { pose, points } : null;
}

export class WalkingViews {
  readonly path: WalkingPose[] = [];
  readonly views: WalkingView[] = [];

  clear() {
    this.path.length = 0;
    this.views.length = 0;
  }

  step(pose: WalkingPose) {
    const prior = this.path.at(-1);
    if (prior && separation(prior, pose) < 0.3 && pose.t - prior.t < 600) return;
    this.path.push(pose);
    if (this.path.length > MAX_PATH) this.path.shift();
  }

  observe(view: WalkingView) {
    this.views.push(view);
    if (this.views.length > MAX_VIEWS) this.views.shift();
  }

  dropAfter(t: number) {
    const kept = this.views.filter(({ pose }) => pose.t <= t);
    this.views.length = 0;
    this.views.push(...kept);
  }

  wantsDepth(pose: WalkingPose): boolean {
    return freshView(this.views.at(-1)?.pose, pose);
  }
}
