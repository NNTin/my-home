import { angleDiff } from '@my-home/shared';
import type { TrackedPose, TrackingDecision, TrackingStatus } from './trajectory-types';
import type { PlanTransform } from './frame';
import type { TrajectoryFit } from './trajectory-fit';
import {
  plausible,
  positionDiffers,
  project,
  TURN_SPREAD_RAD,
  type Proposal,
} from './trajectory-decision';
import type { TrajectoryMap } from './trajectory-map';
import type { WalkingPose } from './trajectory-views';
import { hintAgrees, type StartHint } from './walk-anchor';
import type { AlignmentAdjustment } from './walk-alignment';

const DROP_AFTER = 3;
const DROP_BEATEN = 2;
const FLOOR_EVERY = 2;
const FLOOR_EVERY_SETTLED = 5;
const SETTLED_REFINED = 4;
const SETTLED_PASSED = 2;
const RIVAL_MARGIN = 0.4;

export type StartVerdict = (
  { kind: 'hold' } | { kind: 'drop' } | { kind: 'refined'; fit: TrajectoryFit; settled: boolean }
) & { margin: number | undefined };

export const startProposal = ({ plan, pose }: StartHint): Proposal => ({
  fit: { plan, score: 0, depth: 0, outside: 0, conflicts: 0, crossings: 0 },
  alternatives: [],
  pose,
  status: 'start',
});

export const startDecision = (
  t: number,
  status: TrackingStatus,
  best?: TrajectoryFit,
  position: TrackedPose | null = null,
  adjustment?: AlignmentAdjustment,
  margin?: number,
): TrackingDecision => ({
  t,
  status,
  best,
  margin,
  position,
  ...(adjustment && { adjustment, verification: 'the start refined' as const }),
});

function marginOver(
  map: TrajectoryMap,
  fits: readonly TrajectoryFit[],
  best: TrajectoryFit,
  capture: WalkingPose,
) {
  const at = project(best.plan, capture);
  const rival = fits.find((fit) => positionDiffers(map, at, project(fit.plan, capture)));
  return best.score - (rival?.score ?? 0);
}

const moves = (map: TrajectoryMap, from: PlanTransform, to: PlanTransform, at: WalkingPose) =>
  positionDiffers(map, project(from, at), project(to, at)) ||
  Math.abs(angleDiff(from.yaw, to.yaw)) > TURN_SPREAD_RAD;

export class WalkStart {
  private previous: TrajectoryFit | null = null;
  private bad = 0;
  private beaten = 0;
  private searches = 0;
  private refined = 0;
  private passed = 0;

  constructor(readonly hint: StartHint) {}

  get settled(): boolean {
    return this.refined >= SETTLED_REFINED && this.passed >= SETTLED_PASSED;
  }

  wantsFloor(): boolean {
    return ++this.searches % (this.settled ? FLOOR_EVERY_SETTLED : FLOOR_EVERY) === 0;
  }

  private rivalled(fits: readonly TrajectoryFit[], best: TrajectoryFit | undefined) {
    const rival = fits.find((fit) => plausible(fit) && !hintAgrees(this.hint, fit.plan));
    return rival !== undefined && rival.score >= (best?.score ?? 0) + RIVAL_MARGIN;
  }

  judge(
    map: TrajectoryMap,
    fits: readonly TrajectoryFit[],
    capture: WalkingPose,
    floor: boolean,
    current: PlanTransform | null,
  ): StartVerdict {
    const best = fits.find((fit) => plausible(fit) && hintAgrees(this.hint, fit.plan));
    const previous = this.previous;
    this.previous = best ?? null;
    this.bad = best ? 0 : this.bad + 1;
    if (floor) this.beaten = this.rivalled(fits, best) ? this.beaten + 1 : 0;
    if (floor) this.passed = this.beaten ? 0 : this.passed + 1;
    const margin = best && marginOver(map, fits, best, capture);
    if (this.bad >= DROP_AFTER || this.beaten >= DROP_BEATEN) return { kind: 'drop', margin };
    const agrees =
      best &&
      previous &&
      !positionDiffers(map, project(previous.plan, capture), project(best.plan, capture)) &&
      Math.abs(angleDiff(previous.plan.yaw, best.plan.yaw)) <= TURN_SPREAD_RAD;
    if (!agrees || !best) return { kind: 'hold', margin };
    this.refined++;
    const settled = this.settled && !!current && !moves(map, current, best.plan, capture);
    return { kind: 'refined', fit: best, settled, margin };
  }
}
