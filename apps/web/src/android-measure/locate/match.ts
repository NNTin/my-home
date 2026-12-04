import { rotate } from '@my-home/shared';
import { cellAt, distanceAt, nearestAt, type DistanceField } from './field';
import { applyCorrection, type Correction } from './frame';
import type { Segment } from './map';

export const INLIER_M = 0.05;
export const REFINE_REACH_M = 0.2;
export const MOST_POINTS = 400;

const DEG = Math.PI / 180;

export interface SearchWindow {
  reach: number;
  step: number;
  turn: number;
  turnStep: number;
}

export const FIX_WINDOW: SearchWindow = { reach: 1, step: 0.05, turn: 20 * DEG, turnStep: DEG };
export const CHECK_WINDOW: SearchWindow = { reach: 0.3, step: 0.05, turn: 5 * DEG, turnStep: DEG };
export const DISTINCT_M = 0.3;
export const KEEP_SHARE = 0.15;
export const DISTINCT_RAD = 10 * DEG;

export interface PlanPoint {
  x: number;
  z: number;
}

export interface Candidate extends Correction {
  share: number;
}

export function sample<T>(points: readonly T[], most = MOST_POINTS): T[] {
  if (points.length <= most) return [...points];
  const step = points.length / most;
  return Array.from({ length: most }, (_, index) => points[Math.floor(index * step)]!);
}

export function centroidOf(points: readonly PlanPoint[]): PlanPoint {
  if (points.length === 0) return { x: 0, z: 0 };
  let x = 0;
  let z = 0;
  for (const p of points) {
    x += p.x;
    z += p.z;
  }
  return { x: x / points.length, z: z / points.length };
}

const weightAt = (field: DistanceField, segments: readonly Segment[], x: number, z: number) => {
  const index = nearestAt(field, x, z);
  return index < 0 ? 1 : segments[index]!.weight;
};

export function shareOf(
  field: DistanceField,
  segments: readonly Segment[],
  points: readonly PlanPoint[],
): number {
  let hit = 0;
  let total = 0;
  for (const p of points) {
    const weight = weightAt(field, segments, p.x, p.z);
    total += weight;
    if (distanceAt(field, p.x, p.z) < INLIER_M) hit += weight;
  }
  return total === 0 ? 0 : hit / total;
}

export const corrects = (c: Correction, points: readonly PlanPoint[]) =>
  points.map((p) => applyCorrection(c, p.x, p.z));

export function* search(
  field: DistanceField,
  segments: readonly Segment[],
  points: readonly PlanPoint[],
  window: SearchWindow,
): Generator<void, Candidate[]> {
  const pivot = centroidOf(points);
  const relative = points.map((p) => [p.x - pivot.x, p.z - pivot.z] as const);
  const steps = Math.round(window.reach / window.step);
  const turns = Math.round(window.turn / window.turnStep);
  const candidates: Candidate[] = [];
  for (let t = -turns; t <= turns; t++) {
    const dyaw = t * window.turnStep;
    const turned = relative.map(([x, z]) => rotate([x, z], dyaw));
    for (let i = -steps; i <= steps; i++) {
      for (let j = -steps; j <= steps; j++) {
        const dx = i * window.step;
        const dz = j * window.step;
        let hit = 0;
        let total = 0;
        for (const [x, z] of turned) {
          const at = cellAt(field, x + pivot.x + dx, z + pivot.z + dz);
          const index = at < 0 ? -1 : field.nearest[at]!;
          const weight = index < 0 ? 1 : segments[index]!.weight;
          total += weight;
          if (at >= 0 && field.distance[at]! < INLIER_M) hit += weight;
        }
        const share = total === 0 ? 0 : hit / total;
        if (share >= KEEP_SHARE)
          candidates.push({ dx, dz, dyaw, pivotX: pivot.x, pivotZ: pivot.z, share });
      }
      yield;
    }
  }
  return candidates.sort((a, b) => b.share - a.share);
}

export function runToEnd<T>(steps: Generator<void, T>): T {
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

export function margin(candidates: readonly Candidate[]): number {
  const best = candidates[0];
  if (!best) return 0;
  const other = candidates.find(
    (c) =>
      Math.hypot(c.dx - best.dx, c.dz - best.dz) > DISTINCT_M ||
      Math.abs(c.dyaw - best.dyaw) > DISTINCT_RAD,
  );
  return best.share - (other?.share ?? 0);
}

function solve3(a: number[][], b: number[]): number[] | null {
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let row = col + 1; row < 3; row++)
      if (Math.abs(m[row]![col]!) > Math.abs(m[pivot]![col]!)) pivot = row;
    if (Math.abs(m[pivot]![col]!) < 1e-9) return null;
    [m[col], m[pivot]] = [m[pivot]!, m[col]!];
    for (let row = 0; row < 3; row++) {
      if (row === col) continue;
      const f = m[row]![col]! / m[col]![col]!;
      for (let k = col; k < 4; k++) m[row]![k]! -= f * m[col]![k]!;
    }
  }
  return [0, 1, 2].map((i) => m[i]![3]! / m[i]![i]!);
}

export function refine(
  field: DistanceField,
  segments: readonly Segment[],
  points: readonly PlanPoint[],
  start: Correction,
  iterations = 8,
): Correction {
  let c = { ...start };
  for (let round = 0; round < iterations; round++) {
    const a = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    const b = [0, 0, 0];
    let used = 0;
    for (const p of points) {
      const [rx, rz] = rotate([p.x - c.pivotX, p.z - c.pivotZ], c.dyaw);
      const px = rx + c.pivotX + c.dx;
      const pz = rz + c.pivotZ + c.dz;
      const index = nearestAt(field, px, pz);
      if (index < 0) continue;
      const s = segments[index]!;
      const lx = s.bx - s.ax;
      const lz = s.bz - s.az;
      const length = Math.hypot(lx, lz);
      if (length === 0) continue;
      const nx = -lz / length;
      const nz = lx / length;
      const residual = nx * (px - s.ax) + nz * (pz - s.az);
      if (Math.abs(residual) > REFINE_REACH_M) continue;
      const jacobian = [nx, nz, nx * rz - nz * rx];
      for (let i = 0; i < 3; i++) {
        b[i]! -= s.weight * jacobian[i]! * residual;
        for (let k = 0; k < 3; k++) a[i]![k]! += s.weight * jacobian[i]! * jacobian[k]!;
      }
      used++;
    }
    if (used < 3) break;
    const step = solve3(a, b);
    if (!step) break;
    c = { ...c, dx: c.dx + step[0]!, dz: c.dz + step[1]!, dyaw: c.dyaw + step[2]! };
    if (Math.hypot(step[0]!, step[1]!) < 1e-4 && Math.abs(step[2]!) < 1e-5) break;
  }
  return c;
}

export type Stepped<T> = { done: true; value: T } | { done: false };

export function stepWithin<T>(
  steps: Generator<void, T>,
  budgetMs: number,
  clock: () => number = () => performance.now(),
): Stepped<T> {
  const from = clock();
  do {
    const next = steps.next();
    if (next.done) return { done: true, value: next.value };
  } while (clock() - from < budgetMs);
  return { done: false };
}
