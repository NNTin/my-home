import { angleDiff, rotate } from '@my-home/shared';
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
export const WIDE_WINDOW: SearchWindow = { reach: 2, step: 0.1, turn: 30 * DEG, turnStep: 2 * DEG };
export const FINE_WINDOW: SearchWindow = { reach: 0.15, step: 0.05, turn: 2 * DEG, turnStep: DEG };
export const FINE_AROUND = 5;

export interface Scoring {
  full: number;
  zero: number;
}

export const STRICT: Scoring = { full: INLIER_M, zero: INLIER_M };
export const TOLERANT: Scoring = { full: 0.15, zero: 0.3 };
export const TOLERANT_DISTINCT_M = 2 * TOLERANT.zero;
export const TOLERANT_DISTINCT_RAD = 15 * DEG;

export function credit(scoring: Scoring, distance: number): number {
  if (distance < scoring.full) return 1;
  if (distance >= scoring.zero) return 0;
  return (scoring.zero - distance) / (scoring.zero - scoring.full);
}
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
  scoring: Scoring = STRICT,
): number {
  let hit = 0;
  let total = 0;
  for (const p of points) {
    const weight = weightAt(field, segments, p.x, p.z);
    total += weight;
    hit += weight * credit(scoring, distanceAt(field, p.x, p.z));
  }
  return total === 0 ? 0 : hit / total;
}

export const corrects = (c: Correction, points: readonly PlanPoint[]) =>
  points.map((p) => applyCorrection(c, p.x, p.z));

export interface Around {
  dx: number;
  dz: number;
  dyaw: number;
}

const ZERO: Around = { dx: 0, dz: 0, dyaw: 0 };

export function* search(
  field: DistanceField,
  segments: readonly Segment[],
  points: readonly PlanPoint[],
  window: SearchWindow,
  scoring: Scoring = STRICT,
  around: Around = ZERO,
): Generator<void, Candidate[]> {
  const pivot = centroidOf(points);
  const relative = points.map((p) => [p.x - pivot.x, p.z - pivot.z] as const);
  const steps = Math.round(window.reach / window.step);
  const turns = Math.round(window.turn / window.turnStep);
  const candidates: Candidate[] = [];
  for (let t = -turns; t <= turns; t++) {
    const dyaw = around.dyaw + t * window.turnStep;
    const turned = relative.map(([x, z]) => rotate([x, z], dyaw));
    for (let i = -steps; i <= steps; i++) {
      for (let j = -steps; j <= steps; j++) {
        const dx = around.dx + i * window.step;
        const dz = around.dz + j * window.step;
        let hit = 0;
        let total = 0;
        for (const [x, z] of turned) {
          const at = cellAt(field, x + pivot.x + dx, z + pivot.z + dz);
          const index = at < 0 ? -1 : field.nearest[at]!;
          const weight = index < 0 ? 1 : segments[index]!.weight;
          total += weight;
          if (at >= 0) hit += weight * credit(scoring, field.distance[at]!);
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

export function distinctBest(candidates: readonly Candidate[], most: number): Candidate[] {
  const kept: Candidate[] = [];
  for (const c of candidates) {
    if (
      kept.every(
        (k) =>
          Math.hypot(c.dx - k.dx, c.dz - k.dz) > DISTINCT_M ||
          Math.abs(c.dyaw - k.dyaw) > DISTINCT_RAD,
      )
    )
      kept.push(c);
    if (kept.length === most) break;
  }
  return kept;
}

export function* coarseToFine(
  field: DistanceField,
  segments: readonly Segment[],
  points: readonly PlanPoint[],
  coarse: SearchWindow,
  scoring: Scoring,
  fineWindow: SearchWindow = FINE_WINDOW,
  around = FINE_AROUND,
): Generator<void, Candidate[]> {
  const rough = yield* search(field, segments, points, coarse, scoring);
  const fine: Candidate[] = [];
  for (const start of distinctBest(rough, around))
    fine.push(...(yield* search(field, segments, points, fineWindow, scoring, start)));
  return [...fine, ...rough].sort((a, b) => b.share - a.share);
}

export function runToEnd<T>(steps: Generator<void, T>): T {
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

export function distinctRival(
  candidates: readonly Candidate[],
  distinctM = DISTINCT_M,
  distinctRad = DISTINCT_RAD,
): Candidate | undefined {
  const best = candidates[0];
  if (!best) return undefined;
  return candidates.find(
    (c) =>
      Math.hypot(c.dx - best.dx, c.dz - best.dz) > distinctM ||
      Math.abs(angleDiff(c.dyaw, best.dyaw)) > distinctRad,
  );
}

export const margin = (
  candidates: readonly Candidate[],
  distinctM = DISTINCT_M,
  distinctRad = DISTINCT_RAD,
) => (candidates[0]?.share ?? 0) - (distinctRival(candidates, distinctM, distinctRad)?.share ?? 0);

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
  reach = REFINE_REACH_M,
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
      if (Math.abs(residual) > reach) continue;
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
