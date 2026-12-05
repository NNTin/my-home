import { angleDiff, pointInPolygon, rotate, type Vec2 } from '@my-home/shared';
import { distanceAt, distanceField, type DistanceField } from './field';
import { applyCorrection, type Correction } from './frame';
import type { LocateMap, Segment } from './map';
import { centroidOf, credit, type Candidate, type PlanPoint } from './match';
import type { LocateParams } from './params';
import { fixSearch, judgeFix, type FixJudgement } from './pipeline';
import { farRays, type RayPoint } from './sweep';

const DEG = Math.PI / 180;
const GRID_M = 0.25;
const SEEDS_PER_ROOM = 12;
const MAX_WALL_CONFLICT = 0.15;
const MIN_RAYS = 28;
const POSITION_RADIUS_M = 1;
const FIT_WEIGHT = 0.4;
const SCORE_SCALE = 1 + FIT_WEIGHT;

export interface Recovery {
  walls: Segment[];
  field: DistanceField;
  rooms: { outline: Vec2[]; grid: PlanPoint[] }[];
}

function gridOf(outline: Vec2[]): PlanPoint[] {
  const xs = outline.map(([x]) => x);
  const zs = outline.map(([, z]) => z);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [back, front] = [Math.min(...zs), Math.max(...zs)];
  const step = Math.max(GRID_M, Math.sqrt(((right - left) * (front - back)) / 1500));
  const grid: PlanPoint[] = [];
  for (let x = left + step; x < right - step / 2; x += step)
    for (let z = back + step; z < front - step / 2; z += step)
      if (pointInPolygon([x, z], outline)) grid.push({ x, z });
  return grid;
}

export function recoveryFor(map: LocateMap): Recovery | undefined {
  const { recovery } = map;
  if (!recovery) return undefined;
  const walls = map.segments.filter((segment) => segment.levelId === recovery.levelId);
  const scored = map.scored.filter((segment) => segment.levelId === recovery.levelId);
  if (!scored.length) return undefined;
  return {
    walls,
    field: distanceField(scored),
    rooms: recovery.areas.map((outline) => ({ outline, grid: gridOf(outline) })),
  };
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));

function wallGap(start: PlanPoint, point: PlanPoint, walls: readonly Segment[]): number {
  const dx = point.x - start.x;
  const dz = point.z - start.z;
  let first = Infinity;
  for (const wall of walls) {
    const sx = wall.bx - wall.ax;
    const sz = wall.bz - wall.az;
    const det = dx * sz - dz * sx;
    if (Math.abs(det) < 1e-8) continue;
    const x = wall.ax - start.x;
    const z = wall.az - start.z;
    const alongRay = (x * sz - z * sx) / det;
    const alongWall = (x * dz - z * dx) / det;
    if (alongRay > 0.04 && alongWall >= 0 && alongWall <= 1) first = Math.min(first, alongRay);
  }
  return (first - 1) * Math.hypot(dx, dz);
}

function measure(
  recovery: Recovery,
  points: readonly RayPoint[],
  correction: Correction,
  params: LocateParams,
) {
  let hits = 0;
  let fits = 0;
  let through = 0;
  for (const ray of points) {
    const point = applyCorrection(correction, ray.x, ray.z);
    const origin = applyCorrection(correction, ray.origin.x, ray.origin.z);
    const gap = wallGap(origin, point, recovery.walls);
    hits += credit(params.scoring, distanceAt(recovery.field, point.x, point.z));
    fits += credit(params.scoring, Math.abs(gap));
    through += clamp((-gap - 0.2) / 0.4);
  }
  const obstruction = through / points.length;
  const agreement = hits / points.length;
  const share = (agreement + (FIT_WEIGHT * fits) / points.length - 2 * obstruction) / SCORE_SCALE;
  return { ...correction, share, agreement, obstruction };
}

export function noWallConflict(
  recovery: Recovery,
  points: readonly RayPoint[],
  correction: Correction,
  params: LocateParams,
): boolean {
  const rays = farRays(points);
  return (
    rays.length >= MIN_RAYS &&
    measure(recovery, rays, correction, params).obstruction <= MAX_WALL_CONFLICT
  );
}

const distinct = (a: Candidate, b: Candidate, metres: number, radians: number) =>
  Math.hypot(a.dx - b.dx, a.dz - b.dz) > metres || Math.abs(angleDiff(a.dyaw, b.dyaw)) > radians;

function topSeeds(candidates: Candidate[]): Candidate[] {
  const seeds: Candidate[] = [];
  for (const candidate of candidates.sort((a, b) => b.share - a.share)) {
    if (seeds.every((seed) => distinct(seed, candidate, 0.45, 12 * DEG))) seeds.push(candidate);
    if (seeds.length >= SEEDS_PER_ROOM) break;
  }
  return seeds;
}

function* coarseRoom(
  recovery: Recovery,
  grid: readonly PlanPoint[],
  rays: readonly RayPoint[],
  pivot: PlanPoint,
  params: LocateParams,
): Generator<void, Candidate[]> {
  const candidates: Candidate[] = [];
  for (let angle = -180; angle < 180; angle += 5) {
    const dyaw = angle * DEG;
    const turned = rays.map((ray) => rotate([ray.x - pivot.x, ray.z - pivot.z], dyaw));
    const best = [];
    for (const at of grid) {
      let sum = 0;
      for (const [x, z] of turned)
        sum += credit(params.scoring, distanceAt(recovery.field, at.x + x, at.z + z));
      best.push({
        dx: at.x - pivot.x,
        dz: at.z - pivot.z,
        dyaw,
        pivotX: pivot.x,
        pivotZ: pivot.z,
        share: sum / rays.length,
      });
    }
    candidates.push(...best.sort((a, b) => b.share - a.share).slice(0, 3));
    yield;
  }
  return topSeeds(candidates);
}

function refineRays(
  recovery: Recovery,
  rays: readonly RayPoint[],
  outline: Vec2[],
  seed: Candidate,
  size: number,
  turn: number,
  params: LocateParams,
) {
  let best = measure(recovery, rays, seed, params);
  for (const dx of [-size, 0, size])
    for (const dz of [-size, 0, size]) {
      if (!pointInPolygon([seed.pivotX + seed.dx + dx, seed.pivotZ + seed.dz + dz], outline))
        continue;
      for (const dyaw of [-turn, 0, turn]) {
        const found = measure(
          recovery,
          rays,
          {
            ...seed,
            dx: seed.dx + dx,
            dz: seed.dz + dz,
            dyaw: seed.dyaw + dyaw,
          },
          params,
        );
        if (found.share > best.share) best = found;
      }
    }
  return best;
}

export type FirstFix = FixJudgement & { candidates: Candidate[] };

function spansHalfTurn(rays: readonly RayPoint[]): boolean {
  const angles = rays
    .map(({ x, z, origin }) => Math.atan2(z - origin.z, x - origin.x))
    .sort((a, b) => a - b);
  const [first] = angles;
  const last = angles.at(-1);
  if (first === undefined || last === undefined || first + 2 * Math.PI - last > Math.PI)
    return false;
  return angles.every((angle, index) => angle - (angles[index - 1] ?? angle) <= Math.PI);
}

export function* firstFix(
  field: DistanceField,
  scored: readonly Segment[],
  points: readonly PlanPoint[],
  params: LocateParams,
  recovery: Recovery | undefined,
  rays: readonly RayPoint[],
): Generator<void, FirstFix> {
  const candidates = yield* fixSearch(field, scored, points, params);
  const local = { ...judgeFix(field, scored, points, candidates, params), candidates };
  if (!recovery) return local;
  if (
    local.outcome === 'accepted' &&
    local.refined &&
    noWallConflict(recovery, rays, local.refined, params)
  )
    return local;
  const global = yield* recoverFix(recovery, rays, params);
  return (
    global ?? { ...local, outcome: local.outcome === 'accepted' ? 'small margin' : local.outcome }
  );
}

export function* recoverFix(
  recovery: Recovery,
  points: readonly RayPoint[],
  params: LocateParams,
): Generator<void, FirstFix | null> {
  const rays = farRays(points);
  if (rays.length < MIN_RAYS || !spansHalfTurn(rays)) return null;
  const pivot = centroidOf(rays.map((ray) => ray.origin));
  const fits = [];
  for (const room of recovery.rooms) {
    const seeds = yield* coarseRoom(recovery, room.grid, rays, pivot, params);
    for (const seed of seeds) {
      const coarse = refineRays(recovery, rays, room.outline, seed, 0.16, 3 * DEG, params);
      yield;
      fits.push(refineRays(recovery, rays, room.outline, coarse, 0.07, 1.5 * DEG, params));
      yield;
    }
  }
  const candidates = fits
    .filter((fit) => fit.obstruction <= MAX_WALL_CONFLICT)
    .sort((a, b) => b.share - a.share);
  const [best] = candidates;
  if (!best) return null;
  const rival = candidates.find((candidate) =>
    distinct(best, candidate, params.distinctM, params.distinctRad),
  );
  const elsewhere = candidates.find(
    (candidate) => Math.hypot(candidate.dx - best.dx, candidate.dz - best.dz) > POSITION_RADIUS_M,
  );
  const margin = best.share - (rival?.share ?? 0);
  const positionMargin = best.share - (elsewhere?.share ?? 0);
  const needed = params.fixMargin / SCORE_SCALE;
  let outcome: FixJudgement['outcome'] = 'accepted';
  if (best.agreement < params.fixShare) outcome = 'low matching';
  else if (positionMargin < needed) outcome = 'small margin';
  else if (margin < needed) outcome = 'position only';
  return {
    refined: best,
    share: best.agreement,
    strict: null,
    margin,
    positionMargin,
    outcome,
    candidates,
  };
}
