import type { DistanceField } from './field';
import { toHome, type Correction, type PlanTransform } from './frame';
import type { Segment } from './map';
import {
  STRICT,
  coarseToFine,
  corrects,
  margin,
  refine,
  search,
  shareOf,
  type Candidate,
  type PlanPoint,
  type SearchWindow,
} from './match';
import type { LocateParams } from './params';
import { thin, wallPoints, type DepthSampler } from './points';

export type PointBuffer = Map<string, PlanPoint>;

export function planPointsFrom(
  depth: DepthSampler,
  projection: ArrayLike<number>,
  viewMatrix: ArrayLike<number>,
  floorX: number,
  t: PlanTransform,
  params: LocateParams,
): PlanPoint[] {
  const points = wallPoints(depth, projection, viewMatrix, floorX, params.sampleStep, params);
  return thin(
    points.map((q) => {
      const { x, z } = toHome(t, q.x, q.y, q.z);
      return { x, z };
    }),
    params.thinCellM,
  );
}

export function addPoints<T extends PlanPoint>(
  buffer: Map<string, T>,
  points: readonly T[],
  params: Pick<LocateParams, 'bufferMost' | 'thinCellM'>,
) {
  for (const p of points) {
    if (buffer.size >= params.bufferMost) break;
    const key = `${Math.round(p.x / params.thinCellM)}:${Math.round(p.z / params.thinCellM)}`;
    if (!buffer.has(key)) buffer.set(key, p);
  }
}

export const fixSearch = (
  field: DistanceField,
  scored: readonly Segment[],
  points: readonly PlanPoint[],
  params: LocateParams,
) =>
  coarseToFine(
    field,
    scored,
    points,
    params.fixWindow,
    params.scoring,
    params.fineWindow,
    params.fineAround,
  );

export const checkSearch = (
  field: DistanceField,
  scored: readonly Segment[],
  points: readonly PlanPoint[],
  wide: boolean,
  params: LocateParams,
) =>
  wide
    ? fixSearch(field, scored, points, params)
    : search(field, scored, points, params.checkWindow, params.scoring);

export type FixOutcome = 'accepted' | 'position only' | 'no pose' | 'low matching' | 'small margin';

export interface FixJudgement {
  refined: Correction | null;
  share: number;
  strict: number | null;
  margin: number;
  positionMargin?: number;
  outcome: FixOutcome;
}

export function judgeFix(
  field: DistanceField,
  scored: readonly Segment[],
  points: readonly PlanPoint[],
  candidates: readonly Candidate[],
  params: LocateParams,
): FixJudgement {
  const best = candidates[0];
  const refined = best ? refine(field, scored, points, best, 8, params.scoring.zero) : null;
  const moved = refined ? corrects(refined, points) : [];
  const share = refined ? shareOf(field, scored, moved, params.scoring) : 0;
  const strict = refined ? shareOf(field, scored, moved, STRICT) : null;
  const gap = margin(candidates, params.distinctM, params.distinctRad);
  const outcome: FixOutcome = !refined
    ? 'no pose'
    : share < params.fixShare
      ? 'low matching'
      : gap < params.fixMargin
        ? 'small margin'
        : 'accepted';
  return { refined, share, strict, margin: gap, outcome };
}

export type CheckOutcome = 'accepted' | 'low matching' | 'outside the window';

export interface CheckJudgement {
  refined: Correction | null;
  share: number;
  outcome: CheckOutcome;
}

export function judgeCheck(
  field: DistanceField,
  scored: readonly Segment[],
  points: readonly PlanPoint[],
  candidates: readonly Candidate[],
  window: SearchWindow,
  params: LocateParams,
): CheckJudgement {
  const best = candidates[0];
  const refined = best ? refine(field, scored, points, best, 8, params.scoring.zero) : null;
  const share = refined ? shareOf(field, scored, corrects(refined, points), params.scoring) : 0;
  if (!refined || share < params.checkShare) return { refined, share, outcome: 'low matching' };
  if (
    Math.hypot(refined.dx, refined.dz) > window.reach + 0.05 ||
    Math.abs(refined.dyaw) > window.turn + 0.01
  )
    return { refined, share, outcome: 'outside the window' };
  return { refined, share, outcome: 'accepted' };
}
