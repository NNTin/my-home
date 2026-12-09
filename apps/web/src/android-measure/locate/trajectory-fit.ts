import { angleDiff, normalizeAngle, rotate, type Vec2 } from '@my-home/shared';
import { distanceAt } from './field';
import { type PlanTransform } from './frame';
import { sample, type PlanPoint } from './match';
import { firstIntersection, type TrajectoryMap } from './trajectory-map';
import { separation, type WalkingView } from './trajectory-views';

const DEG = Math.PI / 180;
const MAX_SEEDS = 32;
const COARSE_RAYS = 144;
const COARSE_PATH = 52;
const SCREEN_RAYS = 28;
const SCREEN_PATH = 12;
const SCREEN_KEPT = 60;
const MAX_DEPTH_GAP_M = 0.5;
const REFINE_RAYS = 160;
const REFINE_PATH = 60;
const FULL_SCORED = 8;
const HINT_SCORED = 3;
const HINT_REACH_M = 1.6;
const HINT_STEP_M = 0.2;
const HINT_TURN_DEG = 50;
const HINT_TURN_STEP_DEG = 5;
const SETTLE_ROUNDS = 6;
const TWINS_SCORED = 4;
const TWIN_SIZE_M = 0.8;

interface Seed extends PlanPoint {
  yaw: number;
  score: number;
}

export interface TrajectoryFit {
  plan: PlanTransform;
  score: number;
  depth: number;
  outside: number;
  conflicts: number;
  crossings: number;
}

interface Travel {
  pivot: PlanPoint;
  rays: { origin: PlanPoint; point: PlanPoint; length: number }[];
  path: PlanPoint[];
}

export interface TrajectoryInput {
  views: readonly WalkingView[];
  path: readonly PlanPoint[];
  prior: readonly PlanTransform[];
  global: boolean;
  hint?: PlanTransform;
}

const subtract = (a: PlanPoint, b: PlanPoint) => ({ x: a.x - b.x, z: a.z - b.z });
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const credit = (gap: number) => clamp((MAX_DEPTH_GAP_M - gap) / 0.37);
const outsideCost = (gap: number) => clamp((gap - 0.15) / 0.6);
const mean = (sum: number, count: number) => sum / Math.max(1, count);
const relative = (point: PlanPoint, yaw: number) => rotate([point.x, point.z], yaw);

function prepare(
  pivot: PlanPoint,
  views: readonly WalkingView[],
  path: readonly PlanPoint[],
): Travel {
  return {
    pivot,
    rays: views.flatMap(({ pose, points }) =>
      points.map((point) => ({
        origin: subtract(pose, pivot),
        point: subtract(point, pivot),
        length: separation(point, pose),
      })),
    ),
    path: path.map((position) => subtract(position, pivot)),
  };
}

function planOf(seed: Seed, pivot: PlanPoint): PlanTransform {
  const [x, z] = relative(pivot, seed.yaw);
  return { yaw: normalizeAngle(seed.yaw), tx: seed.x - x, tz: seed.z - z, ty: 0 };
}

function coarseScore(map: TrajectoryMap, at: PlanPoint, hits: Vec2[], path: Vec2[]) {
  let score = 0;
  let outside = 0;
  for (const [x, z] of hits) score += credit(distanceAt(map.ranges, at.x + x, at.z + z));
  for (const [x, z] of path) outside += outsideCost(distanceAt(map.floor, at.x + x, at.z + z));
  return mean(score, hits.length) - 1.6 * mean(outside, path.length);
}

const distinct = (a: Seed, b: Seed) =>
  separation(a, b) >= 0.45 || Math.abs(angleDiff(a.yaw, b.yaw)) >= 12 * DEG;

function separated(sorted: Seed[], limit: number): Seed[] {
  const kept: Seed[] = [];
  for (const seed of sorted.sort((a, b) => b.score - a.score)) {
    if (kept.every((other) => distinct(seed, other))) kept.push(seed);
    if (kept.length >= limit) break;
  }
  return kept;
}

function globalSeeds(map: TrajectoryMap, travel: Travel): Seed[] {
  const points = sample(travel.rays, COARSE_RAYS);
  const path = sample(travel.path, COARSE_PATH);
  const kept: Seed[] = [];
  for (let angle = -180; angle < 180; angle += 4) {
    const yaw = angle * DEG;
    const turned = points.map(({ point }) => relative(point, yaw));
    const walked = path.map((point) => relative(point, yaw));
    const glance = sample(turned, SCREEN_RAYS);
    const glanced = sample(walked, SCREEN_PATH);
    const candidates = map.grid
      .map((at) => ({ ...at, yaw, score: coarseScore(map, at, glance, glanced) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, SCREEN_KEPT)
      .map((at) => ({ ...at, score: coarseScore(map, at, turned, walked) }));
    kept.push(...separated(candidates, 7));
  }
  return separated(kept, MAX_SEEDS);
}

function hintSeeds(map: TrajectoryMap, travel: Travel, hint: PlanTransform): Seed[] {
  const points = sample(travel.rays, COARSE_RAYS);
  const path = sample(travel.path, COARSE_PATH);
  const [px, pz] = relative(travel.pivot, hint.yaw);
  const centre = { x: px + hint.tx, z: pz + hint.tz };
  const steps = Math.round(HINT_REACH_M / HINT_STEP_M);
  const kept: Seed[] = [];
  for (let turn = -HINT_TURN_DEG; turn <= HINT_TURN_DEG; turn += HINT_TURN_STEP_DEG) {
    const yaw = hint.yaw + turn * DEG;
    const turned = points.map(({ point }) => relative(point, yaw));
    const walked = path.map((point) => relative(point, yaw));
    const candidates: Seed[] = [];
    for (let i = -steps; i <= steps; i++)
      for (let j = -steps; j <= steps; j++) {
        if (Math.hypot(i, j) * HINT_STEP_M > HINT_REACH_M) continue;
        const at = { x: centre.x + i * HINT_STEP_M, z: centre.z + j * HINT_STEP_M };
        candidates.push({ ...at, yaw, score: coarseScore(map, at, turned, walked) });
      }
    kept.push(...separated(candidates, 2));
  }
  return separated(kept, 6);
}

function countCrossings(map: TrajectoryMap, positions: readonly PlanPoint[]) {
  let crossings = 0;
  let from: PlanPoint | undefined;
  for (const to of positions) {
    if (from && firstIntersection(from, to, map.crossings, 1) <= 1) crossings++;
    from = to;
  }
  return crossings;
}

function scoreSeed(map: TrajectoryMap, travel: Travel, seed: Seed): TrajectoryFit {
  const c = Math.cos(seed.yaw);
  const s = Math.sin(seed.yaw);
  const project = ({ x, z }: PlanPoint) => ({
    x: x * c + z * s + seed.x,
    z: -x * s + z * c + seed.z,
  });
  let depth = 0;
  let direct = 0;
  let conflicts = 0;
  let objects = 0;
  for (const ray of travel.rays) {
    const from = project(ray.origin);
    const to = project(ray.point);
    const gap =
      (firstIntersection(from, to, map.walls, 1 + MAX_DEPTH_GAP_M / ray.length) - 1) * ray.length;
    const wall = credit(distanceAt(map.ranges, to.x, to.z));
    depth += wall;
    direct += credit(Math.abs(gap));
    conflicts += clamp((-gap - 0.35) / 0.8);
    if (map.objects && gap >= -0.15)
      objects += (1 - wall) * clamp(1 - distanceAt(map.objects, to.x, to.z) / 0.36);
  }
  const positions = travel.path.map(project);
  const outside = mean(
    positions.reduce((sum, { x, z }) => sum + outsideCost(distanceAt(map.floor, x, z)), 0),
    positions.length,
  );
  const crossings = countCrossings(map, positions);
  const count = travel.rays.length;
  const fit = mean(depth, count);
  const obstruction = mean(conflicts, count);
  const score =
    fit +
    0.4 * mean(direct, count) +
    0.12 * mean(objects, count) -
    1.6 * outside -
    1.7 * obstruction -
    0.12 * Math.min(crossings, 5);
  return {
    plan: planOf(seed, travel.pivot),
    score,
    depth: fit,
    outside,
    conflicts: obstruction,
    crossings,
  };
}

export function checkTrajectory(
  map: TrajectoryMap,
  plan: PlanTransform,
  views: readonly WalkingView[],
  path: readonly PlanPoint[],
): TrajectoryFit | undefined {
  const pivot = views[0]?.pose;
  if (!pivot) return undefined;
  const [x, z] = relative(pivot, plan.yaw);
  return scoreSeed(map, prepare(pivot, views, path), {
    x: x + plan.tx,
    z: z + plan.tz,
    yaw: plan.yaw,
    score: 0,
  });
}

function seedsAround(plan: PlanTransform, pivot: PlanPoint): Seed[] {
  const [x, z] = relative(pivot, plan.yaw);
  const origin = { x: x + plan.tx, z: z + plan.tz };
  return [-0.3, 0, 0.3].flatMap((dx) =>
    [-0.3, 0, 0.3].flatMap((dz) =>
      [-4, 0, 4].map((turn) => ({
        x: origin.x + dx,
        z: origin.z + dz,
        yaw: plan.yaw + turn * DEG,
        score: 0,
      })),
    ),
  );
}

const centre = (area: readonly Vec2[]): PlanPoint => ({
  x: area.reduce((sum, [x]) => sum + x, 0) / area.length,
  z: area.reduce((sum, [, z]) => sum + z, 0) / area.length,
});

function extent(area: readonly Vec2[]): Vec2 {
  const xs = area.map(([x]) => x);
  const zs = area.map(([, z]) => z);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
}

function alike(a: readonly Vec2[], b: readonly Vec2[]) {
  const [aw, ad] = extent(a);
  const [bw, bd] = extent(b);
  return Math.abs(aw - bw) <= TWIN_SIZE_M && Math.abs(ad - bd) <= TWIN_SIZE_M;
}

function roomTwins(map: TrajectoryMap, best: Seed): Seed[] {
  return map.areas.flatMap((from) =>
    map.areas.flatMap((to) => {
      if (to === from || !alike(from, to)) return [];
      const a = centre(from);
      const b = centre(to);
      return [0, Math.PI].map((turn) => {
        const [x, z] = rotate([best.x - a.x, best.z - a.z], turn);
        return { x: b.x + x, z: b.z + z, yaw: best.yaw + turn, score: 0 };
      });
    }),
  );
}

function settle(map: TrajectoryMap, travel: Travel, seed: Seed): TrajectoryFit {
  let best = refine(map, travel, seed);
  for (let round = 0; round < SETTLE_ROUNDS; round++) {
    const next = refine(map, travel, seedOf(best, travel.pivot));
    if (next.score <= best.score) break;
    best = next;
  }
  return best;
}

function refine(map: TrajectoryMap, travel: Travel, seed: Seed): TrajectoryFit {
  let best = scoreSeed(map, travel, seed);
  for (const dx of [-0.15, 0, 0.15])
    for (const dz of [-0.15, 0, 0.15]) {
      for (const turn of [-2, 0, 2]) {
        if (dx === 0 && dz === 0 && turn === 0) continue;
        const fit = scoreSeed(map, travel, {
          ...seed,
          x: seed.x + dx,
          z: seed.z + dz,
          yaw: seed.yaw + turn * DEG,
        });
        if (fit.score > best.score) best = fit;
      }
    }
  return best;
}

function seedOf(fit: TrajectoryFit, pivot: PlanPoint): Seed {
  const [x, z] = relative(pivot, fit.plan.yaw);
  return { x: x + fit.plan.tx, z: z + fit.plan.tz, yaw: fit.plan.yaw, score: fit.score };
}

export function fitTrajectory(
  map: TrajectoryMap,
  { views, path, prior, global, hint }: TrajectoryInput,
): TrajectoryFit[] {
  const pivot = views[0]?.pose;
  if (!pivot) return [];
  const travel = prepare(pivot, views, path);
  const quick: Travel = {
    pivot,
    rays: sample(travel.rays, REFINE_RAYS),
    path: sample(travel.path, REFINE_PATH),
  };
  const starts = global ? globalSeeds(map, travel) : [];
  const near = hint ? hintSeeds(map, travel, hint) : [];
  for (const plan of prior) {
    const candidates = seedsAround(plan, pivot).map((seed) => ({
      ...seed,
      score: scoreSeed(map, quick, seed).score,
    }));
    starts.push(...separated(candidates, 3));
  }
  const rough = (seeds: readonly Seed[]) =>
    seeds.map((seed) => seedOf(refine(map, quick, seed), pivot));
  const fits = [
    ...separated(rough(starts), FULL_SCORED).map((seed) => refine(map, travel, seed)),
    ...separated(rough(near), HINT_SCORED).map((seed) => settle(map, travel, seed)),
  ].sort((a, b) => b.score - a.score);
  const [best] = fits;
  if (!global || !best) return fits;
  const screened = roomTwins(map, seedOf(best, pivot))
    .map((seed) => ({ ...seed, score: scoreSeed(map, quick, seed).score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, TWINS_SCORED)
    .map((seed) => seedOf(settle(map, quick, seed), pivot));
  const kept = separated(screened, TWINS_SCORED).map((seed) => refine(map, travel, seed));
  return [...fits, ...kept].sort((a, b) => b.score - a.score);
}
