import { angleDiff, normalizeAngle } from '@my-home/shared';
import { distanceAt } from './field';
import { toHome, type PlanTransform } from './frame';
import type { PlanPoint } from './match';
import { checkTrajectory, type TrajectoryFit, type TrajectoryInput } from './trajectory-fit';
import { trajectoryRoom, type TrajectoryMap } from './trajectory-map';
import {
  separation,
  trackingBreak,
  WalkingViews,
  type WalkingPose,
  type WalkingView,
} from './trajectory-views';
import { WalkAlignment, type AlignmentAdjustment } from './walk-alignment';
import { WalkRooms, type RoomReason } from './walk-rooms';

const START_TRAVEL_M = 2.2;
const CONFIRM_TRAVEL_M = 0.55;
const POSITION_SPREAD_M = 1.15;
const TURN_SPREAD_RAD = Math.PI / 10;
const SCORE_MARGIN = 0.085;
const SEARCH_INTERVAL_MS = 2_400;
const INITIAL_INTERVAL_MS = 1_650;
const GLOBAL_INTERVAL_MS = 14_000;
const MAX_WITHOUT_VERIFICATION_MS = 10_000;

export type TrackingStatus = 'pending' | 'position' | 'tracking' | 'lost';

export interface TrackedPose extends PlanPoint {
  yaw: number | null;
  room: string | null;
  lastRoom?: string;
  roomReason?: RoomReason;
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
  adjustment?: AlignmentAdjustment;
  verification?:
    'later views' | 'independent views' | 'needs later views' | 'retained on later views';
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
  private readonly alignment = new WalkAlignment();
  private readonly rooms: WalkRooms;
  private lastSearch = -Infinity;
  private lastGlobal = -Infinity;
  private latest: WalkingPose | undefined;
  private provisional: Proposal | null = null;
  private trusted: Proposal | null = null;
  private hypotheses: PlanTransform[] = [];
  private failed = 0;
  private generation = 0;
  private trackingStatus: TrackingStatus = 'pending';
  private locatedBefore = false;

  constructor(readonly map: TrajectoryMap) {
    this.rooms = new WalkRooms(map);
  }

  get status(): TrackingStatus {
    return this.trackingStatus;
  }

  get plan(): PlanTransform | null {
    return this.trusted?.status === 'tracking' && this.latest
      ? this.alignment.at(this.latest.t)
      : null;
  }

  reset() {
    this.generation++;
    this.scan.clear();
    this.alignment.clear();
    this.rooms.clear();
    this.lastSearch = this.lastGlobal = -Infinity;
    this.latest = undefined;
    this.provisional = this.trusted = null;
    this.hypotheses = [];
    this.failed = 0;
    this.trackingStatus = 'lost';
  }

  step(pose: WalkingPose) {
    if (this.latest && trackingBreak(this.latest, pose)) this.reset();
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
    const interval = this.trusted ? SEARCH_INTERVAL_MS : INITIAL_INTERVAL_MS;
    if (!recent || recent.t - this.lastSearch < interval) return null;
    if (this.scan.views.length < 5 || maxTravel(this.scan.path, recent) < START_TRAVEL_M)
      return null;
    const global =
      !this.trusted || this.failed > 0 || recent.t - this.lastGlobal >= GLOBAL_INTERVAL_MS;
    this.lastSearch = recent.t;
    if (global) this.lastGlobal = recent.t;
    const recentViews = [...this.scan.views];
    const path = [...this.scan.path];
    const withheld = recentViews.slice(-2);
    const fitViews = this.trusted ? recentViews.slice(0, -2) : recentViews;
    const fitEnd = fitViews.at(-1)?.pose.t ?? recent.t;
    return {
      generation: this.generation,
      capture: recent,
      withheld,
      tail: path.filter((point) => point.t >= (withheld[0]?.pose.t ?? recent.t)),
      input: {
        views: fitViews,
        path: path.filter((point) => point.t <= fitEnd),
        prior: this.hypotheses,
        global,
      },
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
    const independent = work.withheld.filter(({ pose }) => pose.t > previous.pose.t);
    const check = checkTrajectory(this.map, previous.fit.plan, independent, work.tail);
    return !!check && check.depth >= 0.2 && check.conflicts <= 0.58 && check.outside <= 0.28;
  }

  private verifyCorrection(next: Proposal, work: Work, at: WalkingPose) {
    const previous = this.trusted;
    if (!previous) return 'later views';
    const a = project(previous.fit.plan, at);
    const b = project(next.fit.plan, at);
    if (
      separation(a, b) <= 0.35 &&
      Math.abs(angleDiff(next.fit.plan.yaw, previous.fit.plan.yaw)) <= 0.1
    )
      return 'later views';
    const fitEnd = work.input.views.at(-1)?.pose.t ?? next.pose.t;
    const views = this.scan.views.filter(({ pose }) => pose.t > fitEnd).slice(-3);
    if (views.length < 2) return 'needs later views';
    const path = views.map(({ pose }) => pose);
    const recent = checkTrajectory(this.map, next.fit.plan, views, path);
    const prior = checkTrajectory(this.map, previous.fit.plan, views, path);
    return recent && prior && recent.depth >= 0.3 && recent.score >= prior.score + 0.025
      ? 'independent views'
      : 'needs later views';
  }

  private accept(proposal: Proposal, at: WalkingPose, now: number) {
    const kind = this.trusted ? 'tracking' : this.locatedBefore ? 'recovery' : 'first fix';
    this.trusted = this.confirmHeading(proposal);
    this.trackingStatus = this.trusted.status;
    this.locatedBefore = true;
    this.failed = 0;
    return this.alignment.accept(this.trusted.fit.plan, at, now, kind);
  }

  private keepTrust(work: Work, challenger: TrajectoryFit | undefined, at: WalkingPose) {
    const trusted = this.trusted;
    if (!trusted) return false;
    const point = project(trusted.fit.plan, at);
    if (distanceAt(this.map.floor, point.x, point.z) > 0.45) return false;
    const views = this.scan.views.filter(({ pose }) => pose.t > trusted.pose.t).slice(-3);
    const from = views[0]?.pose.t ?? work.capture.t;
    const tail = this.scan.path.filter(({ t }) => t >= from);
    const check = checkTrajectory(this.map, trusted.fit.plan, views, tail);
    if (!check || check.depth < 0.3 || check.conflicts > 0.48 || check.outside > 0.2) return false;
    if (challenger && positionDiffers(this.map, point, project(challenger.plan, at))) {
      const competing = checkTrajectory(this.map, challenger.plan, views, tail);
      if (competing && competing.score > check.score + 0.09) return false;
    }
    this.trusted = { ...trusted, pose: views.at(-1)?.pose ?? work.capture };
    this.failed = 0;
    return true;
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

  complete(work: Work, fits: readonly TrajectoryFit[], now = work.capture.t): TrackingDecision {
    const { capture } = work;
    if (
      work.generation !== this.generation ||
      Math.max(now, this.latest?.t ?? capture.t) - capture.t > MAX_WITHOUT_VERIFICATION_MS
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
    if (this.trusted) this.hypotheses.push(this.trusted.fit.plan);
    const at = this.latest ?? capture;
    let adjustment: AlignmentAdjustment | undefined;
    let verification: TrackingDecision['verification'];
    if (proposal && this.confirm(proposal, work)) {
      verification = this.verifyCorrection(proposal, work, at);
      if (verification !== 'needs later views') adjustment = this.accept(proposal, at, now);
      else if (this.trusted) {
        this.trusted = { ...this.trusted, pose: capture };
        this.failed = 0;
      }
    } else if (this.keepTrust(work, fits[0], at)) {
      verification = 'retained on later views';
    } else if (this.trusted) {
      this.failed++;
      if (this.failed >= 2 || !this.position(at)) {
        this.trusted = null;
        this.alignment.clear();
        this.rooms.clear();
        this.trackingStatus = 'lost';
      }
    }
    this.provisional = proposal;
    return {
      t: capture.t,
      status: this.status,
      best: fits[0],
      margin,
      position: this.position(at),
      adjustment,
      verification,
    };
  }

  position(pose: WalkingPose): TrackedPose | null {
    const trusted = this.trusted;
    const aligned = this.alignment.at(pose.t);
    if (!trusted || !aligned) return null;
    const point = project(trusted.fit.plan, pose);
    if (distanceAt(this.map.floor, point.x, point.z) > 0.45) return null;
    const alternatives = trusted.alternatives.map(({ plan }) => project(plan, pose));
    if (alternatives.some((other) => positionDiffers(this.map, point, other))) return null;
    const presented = project(aligned, pose);
    return {
      x: presented.x,
      z: presented.z,
      yaw: trusted.status === 'tracking' ? normalizeAngle(pose.yaw + aligned.yaw) : null,
      ...this.rooms.observe(pose, trusted.fit.plan, point, alternatives),
      status: trusted.status,
    };
  }
}
