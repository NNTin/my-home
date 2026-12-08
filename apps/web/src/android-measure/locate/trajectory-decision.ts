import { angleDiff } from '@my-home/shared';
import { toHome, type PlanTransform } from './frame';
import type { PlanPoint } from './match';
import type { TrajectoryFit } from './trajectory-fit';
import { trajectoryRoom, type TrajectoryMap } from './trajectory-map';
import { separation, type WalkingPose } from './trajectory-views';

const POSITION_SPREAD_M = 1.15;
export const TURN_SPREAD_RAD = Math.PI / 10;
const SCORE_MARGIN = 0.085;

export interface Proposal {
  fit: TrajectoryFit;
  alternatives: TrajectoryFit[];
  pose: WalkingPose;
  status: 'start' | 'position' | 'tracking';
}

export const project = (plan: PlanTransform, pose: WalkingPose) => toHome(plan, pose.x, 0, pose.z);

export function plausible(fit: TrajectoryFit): boolean {
  return fit.depth >= 0.4 && fit.outside <= 0.13 && fit.conflicts <= 0.4 && fit.score >= 0.1;
}

export function positionDiffers(map: TrajectoryMap, a: PlanPoint, b: PlanPoint) {
  return (
    separation(a, b) > POSITION_SPREAD_M ||
    (separation(a, b) > 0.55 && trajectoryRoom(map, a) !== trajectoryRoom(map, b))
  );
}

export function decideFit(map: TrajectoryMap, fits: readonly TrajectoryFit[], pose: WalkingPose) {
  const [fit] = fits;
  if (!fit || !plausible(fit)) return { proposal: null, margin: undefined };
  const at = project(fit.plan, pose);
  const positionRival = fits.find((other) => positionDiffers(map, at, project(other.plan, pose)));
  const margin = fit.score - (positionRival?.score ?? 0);
  if (margin < SCORE_MARGIN) return { proposal: null, margin };
  const alternatives = fits.filter((other) => other.score >= fit.score - SCORE_MARGIN);
  const headingAmbiguous = alternatives.some(
    ({ plan }) => Math.abs(angleDiff(plan.yaw, fit.plan.yaw)) > TURN_SPREAD_RAD,
  );
  const status = headingAmbiguous ? 'position' : 'tracking';
  return { proposal: { fit, pose, alternatives, status } satisfies Proposal, margin };
}
