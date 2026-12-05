import { angleDiff, normalizeAngle } from '@my-home/shared';
import { distanceAt } from './field';
import { toHome, type PlanTransform } from './frame';
import type { PlanPoint } from './match';
import { checkTrajectory, type TrajectoryFit, type TrajectoryInput } from './trajectory-fit';
import { resolvedRoom, trajectoryRoom, type TrajectoryMap } from './trajectory-map';
import { separation, WalkingViews, type WalkingPose, type WalkingView } from './trajectory-views';

const START_TRAVEL_M = 2.8;
const CONFIRM_TRAVEL_M = 0.55;
const POSITION_SPREAD_M = 1.15;
const TURN_SPREAD_RAD = Math.PI / 10;
const SCORE_MARGIN = 0.085;
const SEARCH_INTERVAL_MS = 2_400;
const GLOBAL_INTERVAL_MS = 8_000;
const MAX_WITHOUT_VERIFICATION_MS = 10_000;

export type TrackingStatus = 'pending' | 'position' | 'tracking' | 'lost';

export interface TrackedPose extends PlanPoint {
  yaw: number | null;
  room: string | null;
  status: 'position' | 'tracking';
}

interface Proposal {
  fit: TrajectoryFit;
  alternatives: TrajectoryFit[];
  pose: WalkingPose;
  status: 'position' | 'tracking';
}

interface Work {
  input: TrajectoryInput;
  capture: WalkingPose;
  withheld: WalkingView[];
  tail: WalkingPose[];
  generation: number;
}

export interface TrackingDecision {
  t: number;
  status: TrackingStatus;
  best: TrajectoryFit | undefined;
  margin: number | undefined;
  position: TrackedPose | null;
}

const project = (plan: PlanTransform, pose: WalkingPose) => toHome(plan, pose.x, 0, pose.z);

function plausible(fit: TrajectoryFit): boolean {
  return fit.depth >= 0.4 && fit.outside <= 0.13 && fit.conflicts <= 0.4 && fit.score >= 0.1;
}

function positionDiffers(map: TrajectoryMap, a: PlanPoint, b: PlanPoint) {
  return (
    separation(a, b) > POSITION_SPREAD_M ||
    (separation(a, b) > 0.55 && trajectoryRoom(map, a) !== trajectoryRoom(map, b))
  );
}

function decideFit(map: TrajectoryMap, fits: readonly TrajectoryFit[], pose: WalkingPose) {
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

function maxTravel(path: readonly WalkingPose[], capture: WalkingPose) {
  return path.reduce((longest, pose) => Math.max(longest, separation(capture, pose)), 0);
}

export class TrajectoryTracker {
  private readonly scan = new WalkingViews();
  private lastSearch = -Infinity;
  private lastGlobal = -Infinity;
  private latest: WalkingPose | undefined;
  private provisional: Proposal | null = null;
  private trusted: Proposal | null = null;
  private hypotheses: PlanTransform[] = [];
  private failed = 0;
  private generation = 0;
  private trackingStatus: TrackingStatus = 'pending';

  constructor(readonly map: TrajectoryMap) {}

  get status(): TrackingStatus {
    return this.trackingStatus;
  }

  get plan(): PlanTransform | null {
    return this.trusted?.status === 'tracking' ? this.trusted.fit.plan : null;
  }

  reset() {
    this.generation++;
    this.scan.clear();
    this.lastSearch = this.lastGlobal = -Infinity;
    this.latest = undefined;
    this.provisional = this.trusted = null;
    this.hypotheses = [];
    this.failed = 0;
    this.trackingStatus = 'lost';
  }

  step(pose: WalkingPose) {
    const previous = this.latest;
    if (previous) {
      const gap = pose.t - previous.t;
      if (gap > 2_500 || (gap <= 250 && separation(previous, pose) > 1.3)) this.reset();
    }
    if (this.trusted && pose.t - this.trusted.pose.t > MAX_WITHOUT_VERIFICATION_MS) this.reset();
    this.latest = pose;
    this.scan.step(pose);
  }

  wantsDepth(pose: WalkingPose) {
    return this.scan.wantsDepth(pose);
  }

  observe(view: WalkingView) {
    this.scan.observe(view);
  }

  takeWork(): Work | null {
    const recent = this.scan.views.at(-1)?.pose;
    if (!recent || recent.t - this.lastSearch < SEARCH_INTERVAL_MS) return null;
    if (this.scan.views.length < 6 || maxTravel(this.scan.path, recent) < START_TRAVEL_M)
      return null;
    const global = !this.trusted || recent.t - this.lastGlobal >= GLOBAL_INTERVAL_MS;
    this.lastSearch = recent.t;
    if (global) this.lastGlobal = recent.t;
    const recentViews = [...this.scan.views];
    const path = [...this.scan.path];
    const withheld = recentViews.slice(-2);
    return {
      generation: this.generation,
      capture: recent,
      withheld,
      tail: path.filter((point) => point.t >= (withheld[0]?.pose.t ?? recent.t)),
      input: { views: recentViews, path, prior: this.hypotheses, global },
    };
  }

  private confirm(next: Proposal, work: Work): boolean {
    const previous = this.trusted ?? this.provisional;
    if (!previous) return false;
    const diff = (capture: WalkingPose) =>
      positionDiffers(
        this.map,
        project(previous.fit.plan, capture),
        project(next.fit.plan, capture),
      );
    if (diff(previous.pose) || diff(next.pose)) return false;
    if (!this.trusted && separation(previous.pose, next.pose) < CONFIRM_TRAVEL_M) return false;
    const check = checkTrajectory(this.map, previous.fit.plan, work.withheld, work.tail);
    return !!check && check.depth >= 0.2 && check.conflicts <= 0.58 && check.outside <= 0.28;
  }

  private confirmHeading(next: Proposal): Proposal {
    const previous = this.trusted ?? this.provisional;
    if (
      !previous ||
      Math.abs(angleDiff(previous.fit.plan.yaw, next.fit.plan.yaw)) <= TURN_SPREAD_RAD
    )
      return next;
    return { ...next, status: 'position', alternatives: [...next.alternatives, previous.fit] };
  }

  complete(work: Work, fits: readonly TrajectoryFit[]): TrackingDecision {
    const { capture } = work;
    if (
      work.generation !== this.generation ||
      (this.latest?.t ?? capture.t) - capture.t > MAX_WITHOUT_VERIFICATION_MS
    )
      return {
        t: capture.t,
        status: this.status,
        best: undefined,
        margin: undefined,
        position: null,
      };
    const { proposal, margin } = decideFit(this.map, fits, capture);
    this.hypotheses = fits.slice(0, 4).map(({ plan }) => plan);
    if (proposal && this.confirm(proposal, work)) {
      this.trusted = this.confirmHeading(proposal);
      this.trackingStatus = this.trusted.status;
      this.failed = 0;
    } else if (this.trusted) {
      this.failed++;
      if (this.failed >= 2 || !this.position(capture)) {
        this.trusted = null;
        this.trackingStatus = 'lost';
      }
    }
    this.provisional = proposal;
    return {
      t: capture.t,
      status: this.status,
      best: fits[0],
      margin,
      position: this.position(capture),
    };
  }

  position(pose: WalkingPose): TrackedPose | null {
    const trusted = this.trusted;
    if (!trusted) return null;
    const point = project(trusted.fit.plan, pose);
    if (distanceAt(this.map.floor, point.x, point.z) > 0.45) return null;
    if (
      trusted.alternatives.some(({ plan }) => positionDiffers(this.map, point, project(plan, pose)))
    )
      return null;
    const room = resolvedRoom(this.map, point);
    const agrees = trusted.alternatives.every(
      ({ plan }) => resolvedRoom(this.map, project(plan, pose)) === room,
    );
    return {
      x: point.x,
      z: point.z,
      yaw: trusted.status === 'tracking' ? normalizeAngle(pose.yaw + trusted.fit.plan.yaw) : null,
      room: agrees ? (this.map.names[room] ?? null) : null,
      status: trusted.status,
    };
  }
}
