import { applyCorrection, type Correction } from './frame';
import type { Segment } from './map';
import { INLIER_M, type PlanPoint } from './match';
import type { ReplayPoint } from './replay';

const END_CLEARANCE_M = 0.1;
const AMBIGUOUS_M = 0.035;
const MIN_COVERAGE_M = 0.4;
const MIN_POINTS = 6;
const MAX_SPREAD_M = 0.1;

interface Face {
  segment: Segment;
  index: number;
  length: number;
  x: number;
  z: number;
}

export interface Projection {
  face: Face;
  along: number;
  offset: number;
}

export interface ObservedPoint {
  before: PlanPoint;
  fitted: PlanPoint;
  match: Projection | null;
}

export interface Residual {
  segment: Segment;
  index: number;
  points: number;
  coverage: number;
  offset: number;
  spread: number;
  supported: boolean;
}

export const isOffset = (row: Residual) => row.supported && Math.abs(row.offset) >= INLIER_M;

const signedDistance = (face: Face, point: PlanPoint) =>
  (point.z - face.segment.az) * face.x - (point.x - face.segment.ax) * face.z;

function project(face: Face, point: PlanPoint): Projection {
  const { ax, az } = face.segment;
  return {
    face,
    along: (point.x - ax) * face.x + (point.z - az) * face.z,
    offset: signedDistance(face, point),
  };
}

function prepare(segments: readonly Segment[], levelId: string | undefined): Face[] {
  return segments.flatMap((segment, index) => {
    if (levelId && segment.levelId && segment.levelId !== levelId) return [];
    const dx = segment.bx - segment.ax;
    const dz = segment.bz - segment.az;
    const length = Math.hypot(dx, dz);
    return length > 0 ? [{ segment, index, length, x: dx / length, z: dz / length }] : [];
  });
}

function associate(
  faces: readonly Face[],
  point: PlanPoint,
  origin: PlanPoint | undefined,
  reach: number,
): Projection | null {
  let nearest: Projection | null = null;
  let distance = Infinity;
  let runnerUp = Infinity;
  for (const face of faces) {
    if (origin && face.segment.face && signedDistance(face, origin) * face.segment.face < 0)
      continue;
    const candidate = project(face, point);
    const pastEnd = Math.max(0, -candidate.along, candidate.along - face.length);
    const gap = Math.hypot(candidate.offset, pastEnd);
    if (gap < distance) {
      runnerUp = distance;
      distance = gap;
      nearest = candidate;
    } else runnerUp = Math.min(runnerUp, gap);
  }
  if (!nearest || distance > reach || runnerUp - distance < AMBIGUOUS_M) return null;
  if (nearest.along < END_CLEARANCE_M || nearest.along > nearest.face.length - END_CLEARANCE_M)
    return null;
  return nearest;
}

export function fitPoints(
  points: readonly ReplayPoint[],
  segments: readonly Segment[],
  correction: Correction | null,
  reach: number,
  levelId: string | undefined,
): ObservedPoint[] {
  const faces = prepare(segments, levelId);
  return points.map((point) => {
    if (!correction) return { before: point, fitted: point, match: null };
    const fitted = applyCorrection(correction, point.x, point.z);
    const origin = point.origin && applyCorrection(correction, point.origin.x, point.origin.z);
    return { before: point, fitted, match: associate(faces, fitted, origin, reach) };
  });
}

function quantile(values: readonly number[], p: number): number {
  const at = (values.length - 1) * p;
  const low = values[Math.floor(at)];
  const high = values[Math.ceil(at)];
  if (low === undefined || high === undefined) throw new Error('empty residual distribution');
  return low + (high - low) * (at % 1);
}

function summarize(matches: readonly Projection[]): Residual {
  const [first] = matches;
  if (!first) throw new Error('a surface needs at least one match');
  const { face } = first;
  const sorted = matches.map(({ offset }) => offset).sort((a, b) => a - b);
  const occupied = new Set(matches.map(({ along }) => Math.floor(along / END_CLEARANCE_M)));
  const coverage = occupied.size * END_CLEARANCE_M;
  const spread = quantile(sorted, 0.75) - quantile(sorted, 0.25);
  return {
    segment: face.segment,
    index: face.index,
    points: matches.length,
    coverage,
    offset: quantile(sorted, 0.5),
    spread,
    supported: matches.length >= MIN_POINTS && coverage >= MIN_COVERAGE_M && spread <= MAX_SPREAD_M,
  };
}

export function residuals(points: readonly ObservedPoint[]): Residual[] {
  const groups = new Map<number, Projection[]>();
  for (const { match } of points) {
    if (!match) continue;
    const group = groups.get(match.face.index) ?? [];
    group.push(match);
    groups.set(match.face.index, group);
  }
  return [...groups.values()].map(summarize).sort((a, b) => b.points - a.points);
}

export function hasCrossingSupport(rows: readonly Residual[]): boolean {
  const angles = rows
    .filter((row) => row.supported)
    .map(({ segment }) => Math.atan2(segment.bz - segment.az, segment.bx - segment.ax));
  return angles.some((angle) => angles.some((other) => Math.abs(Math.sin(angle - other)) >= 0.5));
}
