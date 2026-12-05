import { headingOf, toHome, type PlanTransform } from './frame';
import { sample, type PlanPoint } from './match';
import type { LocateParams } from './params';
import { addPoints } from './pipeline';

const SECTORS = 12;
const RAY_BINS = 36;
const TURN = 2 * Math.PI;

export interface RayPoint extends PlanPoint {
  origin: PlanPoint;
}

export type Sweep = Map<number, Map<string, RayPoint>>;

const sector = (angle: number, count: number) =>
  Math.floor(((((angle % TURN) + TURN) % TURN) * count) / TURN);

export function addSweep(
  sweep: Sweep,
  points: readonly PlanPoint[],
  view: ArrayLike<number>,
  plan: PlanTransform,
  params: LocateParams,
) {
  const { 8: backX, 10: backZ, 12: x, 13: y, 14: z } = view;
  if (
    backX === undefined ||
    backZ === undefined ||
    x === undefined ||
    y === undefined ||
    z === undefined
  )
    return;
  const id = sector(headingOf(-backX, -backZ) + plan.yaw, SECTORS);
  const bucket = sweep.get(id) ?? new Map<string, RayPoint>();
  const bufferMost = Math.floor(params.bufferMost / SECTORS);
  if (bucket.size >= bufferMost) return;
  const origin = toHome(plan, x, y, z);
  addPoints(
    bucket,
    points.map((point) => ({ ...point, origin })),
    {
      bufferMost,
      thinCellM: params.thinCellM,
    },
  );
  sweep.set(id, bucket);
}

export function sweepSize(sweep: Sweep): number {
  return [...sweep.values()].reduce((total, bucket) => total + bucket.size, 0);
}

export function sweepPoints(sweep: Sweep, most: number): RayPoint[] {
  const perSector = Math.floor(most / Math.max(1, sweep.size));
  return [...sweep.values()].flatMap((bucket) => sample([...bucket.values()], perSector));
}

export function farRays(points: readonly RayPoint[]): RayPoint[] {
  const groups = new Map<number, { point: RayPoint; range: number }[]>();
  for (const point of points) {
    const dx = point.x - point.origin.x;
    const dz = point.z - point.origin.z;
    const id = sector(Math.atan2(dz, dx), RAY_BINS);
    const rays = groups.get(id) ?? [];
    rays.push({ point, range: Math.hypot(dx, dz) });
    groups.set(id, rays);
  }
  return [...groups.values()].flatMap((rays) => {
    const sorted = rays.sort((a, b) => a.range - b.range);
    const indices = new Set(
      [0.78, 0.9].map((p) => Math.min(rays.length - 1, Math.floor(p * rays.length))),
    );
    return [...indices].flatMap((i) => sorted[i]?.point ?? []);
  });
}
