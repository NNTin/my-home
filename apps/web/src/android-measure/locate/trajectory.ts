import { angleDiff, normalizeAngle } from '@my-home/shared';
import { distanceAt } from './field';
import { IDENTITY, type PlanTransform } from './frame';
import type { PlanPoint } from './match';
import { checkTrajectory, type TrajectoryFit, type TrajectoryInput } from './trajectory-fit';
import {
  decideFit,
  plausible,
  positionDiffers,
  project,
  TURN_SPREAD_RAD,
  type Proposal,
} from './trajectory-decision';
import type { TrajectoryMap } from './trajectory-map';
import {
  separation,
  trackingBreak,
  WalkingViews,
  type WalkingPose,
  type WalkingView,
} from './trajectory-views';
import {
  anchorOnto,
  applyPlan,
  composePlan,
  HINT_RADIUS_M,
  HINT_TURN_RAD,
  hintAgrees,
  invertPlan,
  moveView,
  preferred,
  turnCovered,
  type StartHint,
} from './walk-anchor';
import { WalkAlignment, type AlignmentAdjustment } from './walk-alignment';
import { CameraHeight } from './walk-height';
import { WalkRooms, type RoomReason } from './walk-rooms';

const START_TRAVEL_M = 1.2;
const START_VIEWS = 5;
const HINT_START_VIEWS = 4;
const HINT_START_TRAVEL_M = 0.6;
const HINT_START_TURN_RAD = (2 * Math.PI) / 3;
const CONFIRM_TRAVEL_M = 0.55;
const CONFIRM_TURN_RAD = Math.PI / 3;
const REANCHOR_GAP_MS = 2_500;
const HOLD_MARGIN = 0.09;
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

export interface Work {
  input: TrajectoryInput;
  hinted: boolean;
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
    | 'later views'
    | 'independent views'
    | 'needs later views'
    | 'retained on later views'
    | 'retained on the walk';
}

function maxTravel(path: readonly WalkingPose[], capture: WalkingPose) {
  return path.reduce((longest, pose) => Math.max(longest, separation(capture, pose)), 0);
}

export class TrajectoryTracker {
  private readonly scan = new WalkingViews();
  private readonly alignment = new WalkAlignment();
  private readonly height = new CameraHeight();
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
  private anchor: PlanTransform = IDENTITY;
  private reanchorPending = false;
  private hint: StartHint | null = null;
  private anchors = 0;

  constructor(readonly map: TrajectoryMap) {
    this.rooms = new WalkRooms(map);
  }

  get status(): TrackingStatus {
    return this.trackingStatus;
  }

  get plan(): PlanTransform | null {
    const aligned =
      this.trusted?.status === 'tracking' && this.latest ? this.alignment.at(this.latest.t) : null;
    return aligned ? composePlan(aligned, this.anchor) : null;
  }

  get reanchors(): number {
    return this.anchors;
  }

  get hinting(): boolean {
    return this.hint !== null && !this.locatedBefore;
  }

  setHint(plan: PlanTransform | null, raw: WalkingPose | null) {
    this.hint =
      plan && raw
        ? { plan: composePlan(plan, invertPlan(this.anchor)), pose: applyPlan(this.anchor, raw) }
        : null;
  }

  reanchor() {
    this.reanchorPending = true;
  }

  private loseTrust() {
    this.trusted = null;
    this.alignment.clear();
    this.rooms.clear();
    this.trackingStatus = 'lost';
  }

  reset() {
    this.generation++;
    this.anchor = IDENTITY;
    this.reanchorPending = false;
    this.hint = null;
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

  get floor(): number | null {
    return this.height.floor;
  }

  get steady(): boolean {
    return this.height.ok;
  }

  step(raw: WalkingPose, floorY?: number) {
    let pose = applyPlan(this.anchor, raw);
    const previous = this.latest;
    if (previous && (this.reanchorPending || trackingBreak(previous, pose))) {
      if (raw.t - previous.t > REANCHOR_GAP_MS || this.height.unsteadyAt(previous.t)) this.reset();
      else {
        this.anchor = anchorOnto(raw, previous);
        this.anchors++;
      }
      this.height.reanchor();
      pose = applyPlan(this.anchor, raw);
    }
    this.reanchorPending = false;
    const steady =
      raw.y === undefined || floorY === undefined || this.height.check(raw.t, raw.y, floorY);
    if (this.trusted && pose.t - this.trusted.pose.t > MAX_WITHOUT_VERIFICATION_MS)
      this.loseTrust();
    this.latest = pose;
    if (steady) this.scan.step(pose);
  }

  wantsDepth(raw: WalkingPose) {
    return this.height.ok && this.scan.wantsDepth(applyPlan(this.anchor, raw));
  }

  observe(view: WalkingView) {
    this.scan.observe(moveView(this.anchor, view));
  }

  takeWork(): Work | null {
    const recent = this.scan.views.at(-1)?.pose;
    const interval = this.trusted ? SEARCH_INTERVAL_MS : INITIAL_INTERVAL_MS;
    if (!recent || recent.t - this.lastSearch < interval) return null;
    const hinting = !this.trusted && this.hinting;
    const travel = maxTravel(this.scan.path, recent);
    const ready =
      (this.scan.views.length >= START_VIEWS &&
        (this.trusted !== null || travel >= START_TRAVEL_M)) ||
      (hinting &&
        this.scan.views.length >= HINT_START_VIEWS &&
        (travel >= HINT_START_TRAVEL_M || turnCovered(this.scan.views) >= HINT_START_TURN_RAD));
    if (!ready) return null;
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
      hinted: hinting,
      capture: recent,
      withheld,
      tail: path.filter((point) => point.t >= (withheld[0]?.pose.t ?? recent.t)),
      input: {
        views: fitViews,
        path: path.filter((point) => point.t <= fitEnd),
        prior: this.hypotheses,
        global,
        ...(hinting && this.hint && { hint: this.hint.plan }),
      },
    };
  }

  private confirm(next: Proposal, work: Work): boolean {
    const previous = this.provisional ?? this.trusted;
    if (!previous) return false;
    const diff = (capture: WalkingPose) =>
      positionDiffers(
        this.map,
        project(previous.fit.plan, capture),
        project(next.fit.plan, capture),
      );
    if (diff(previous.pose) || diff(next.pose)) return false;
    if (
      !this.trusted &&
      separation(previous.pose, next.pose) < CONFIRM_TRAVEL_M &&
      Math.abs(angleDiff(previous.pose.yaw, next.pose.yaw)) < CONFIRM_TURN_RAD
    )
      return false;
    const independent = work.withheld.filter(({ pose }) => pose.t > previous.pose.t);
    const checked = this.trusted ? next.fit.plan : previous.fit.plan;
    const check = checkTrajectory(this.map, checked, independent, work.tail);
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
    return recent && prior && recent.depth >= 0.2 && recent.score >= prior.score + 0.025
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

  private prior(work: Work): ((plan: PlanTransform) => boolean) | null {
    const trusted = this.trusted;
    if (trusted) {
      const at = project(trusted.fit.plan, work.capture);
      return (plan) =>
        separation(at, project(plan, work.capture)) <= HINT_RADIUS_M &&
        Math.abs(angleDiff(plan.yaw, trusted.fit.plan.yaw)) <= HINT_TURN_RAD;
    }
    const hint = work.hinted ? this.hint : null;
    return hint && ((plan) => hintAgrees(hint, plan));
  }

  private holdsUp(fits: readonly TrajectoryFit[], at: WalkingPose, capture: WalkingPose) {
    const trusted = this.trusted;
    const [best] = fits;
    if (!trusted || !best) return false;
    const point = project(trusted.fit.plan, at);
    const same = fits.find(
      (fit) =>
        plausible(fit) &&
        !positionDiffers(this.map, point, project(fit.plan, at)) &&
        Math.abs(angleDiff(fit.plan.yaw, trusted.fit.plan.yaw)) <= TURN_SPREAD_RAD,
    );
    if (!same || same.score < best.score - HOLD_MARGIN) return false;
    this.trusted = { ...trusted, pose: capture };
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
    const { proposal, margin } = decideFit(this.map, preferred(fits, this.prior(work)), capture);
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
    } else if (this.holdsUp(fits, at, capture)) {
      verification = 'retained on the walk';
    } else if (this.trusted) {
      this.failed++;
      if (this.failed >= 2 || !this.locate(at)) this.loseTrust();
    }
    this.provisional = proposal;
    return {
      t: capture.t,
      status: this.status,
      best: fits[0],
      margin,
      position: this.locate(at),
      adjustment,
      verification,
    };
  }

  position(raw: WalkingPose): TrackedPose | null {
    return this.locate(applyPlan(this.anchor, raw));
  }

  private locate(pose: WalkingPose): TrackedPose | null {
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
