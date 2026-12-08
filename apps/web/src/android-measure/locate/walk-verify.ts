import { angleDiff } from '@my-home/shared';
import type { Work } from './trajectory-types';
import { project, type Proposal } from './trajectory-decision';
import { checkTrajectory } from './trajectory-fit';
import type { TrajectoryMap } from './trajectory-map';
import {
  separation,
  type WalkingPose,
  type WalkingView,
  type WalkingViews,
} from './trajectory-views';
import { turnCovered } from './walk-anchor';

const START_TRAVEL_M = 1.2;
const START_VIEWS = 5;
const HINT_START_VIEWS = 4;
const HINT_START_TRAVEL_M = 0.6;
const HINT_START_TURN_RAD = (2 * Math.PI) / 3;

export function searchReady(
  scan: WalkingViews,
  recent: WalkingPose,
  settled: boolean,
  hinting: boolean,
): boolean {
  const travel = scan.path.reduce((most, pose) => Math.max(most, separation(recent, pose)), 0);
  if (scan.views.length >= START_VIEWS && (settled || travel >= START_TRAVEL_M)) return true;
  return (
    hinting &&
    scan.views.length >= HINT_START_VIEWS &&
    (travel >= HINT_START_TRAVEL_M || turnCovered(scan.views) >= HINT_START_TURN_RAD)
  );
}

export function verifyCorrection(
  map: TrajectoryMap,
  seen: readonly WalkingView[],
  previous: Proposal | null,
  next: Proposal,
  work: Work,
  at: WalkingPose,
) {
  if (!previous) return 'later views';
  const a = project(previous.fit.plan, at);
  const b = project(next.fit.plan, at);
  if (
    separation(a, b) <= 0.35 &&
    Math.abs(angleDiff(next.fit.plan.yaw, previous.fit.plan.yaw)) <= 0.1
  )
    return 'later views';
  const fitEnd = work.input.views.at(-1)?.pose.t ?? next.pose.t;
  const views = seen.filter(({ pose }) => pose.t > fitEnd).slice(-3);
  if (views.length < 2) return 'needs later views';
  const path = views.map(({ pose }) => pose);
  const recent = checkTrajectory(map, next.fit.plan, views, path);
  const prior = checkTrajectory(map, previous.fit.plan, views, path);
  return recent && prior && recent.depth >= 0.2 && recent.score >= prior.score + 0.025
    ? 'independent views'
    : 'needs later views';
}
