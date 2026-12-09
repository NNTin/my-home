import { angleDiff, normalizeAngle, rotate } from '@my-home/shared';
import { toHome, type PlanTransform } from './frame';
import type { TrajectoryFit } from './trajectory-fit';
import { separation, type WalkingPose, type WalkingView } from './trajectory-views';

export const HINT_RADIUS_M = 1.6;
export const HINT_TURN_RAD = (50 * Math.PI) / 180;
export const HINT_OVERRIDE = 0.15;

const project = (plan: PlanTransform, pose: WalkingPose) => toHome(plan, pose.x, 0, pose.z);

export function applyPlan(plan: PlanTransform, pose: WalkingPose): WalkingPose {
  const at = toHome(plan, pose.x, 0, pose.z);
  const placed = { x: at.x, z: at.z, yaw: normalizeAngle(pose.yaw + plan.yaw), t: pose.t };
  return pose.y === undefined ? placed : { ...placed, y: pose.y };
}

export function composePlan(outer: PlanTransform, inner: PlanTransform): PlanTransform {
  const [x, z] = rotate([inner.tx, inner.tz], outer.yaw);
  return {
    yaw: normalizeAngle(outer.yaw + inner.yaw),
    tx: x + outer.tx,
    tz: z + outer.tz,
    ty: outer.ty,
  };
}

export function invertPlan(plan: PlanTransform): PlanTransform {
  const [x, z] = rotate([plan.tx, plan.tz], -plan.yaw);
  return { yaw: normalizeAngle(-plan.yaw), tx: -x, tz: -z, ty: -plan.ty };
}

export function anchorOnto(raw: WalkingPose, target: WalkingPose): PlanTransform {
  const yaw = normalizeAngle(target.yaw - raw.yaw);
  const [x, z] = rotate([raw.x, raw.z], yaw);
  return { yaw, tx: target.x - x, tz: target.z - z, ty: 0 };
}

export const moveView = (plan: PlanTransform, view: WalkingView): WalkingView => ({
  pose: applyPlan(plan, view.pose),
  points: view.points.map((point) => {
    const at = toHome(plan, point.x, 0, point.z);
    return { x: at.x, z: at.z };
  }),
});

export interface StartHint {
  plan: PlanTransform;
  pose: WalkingPose;
}

export function hintAgrees(hint: StartHint, plan: PlanTransform): boolean {
  return (
    separation(project(hint.plan, hint.pose), project(plan, hint.pose)) <= HINT_RADIUS_M &&
    Math.abs(angleDiff(hint.plan.yaw, plan.yaw)) <= HINT_TURN_RAD
  );
}

export function turnCovered(views: readonly WalkingView[]): number {
  const bins = new Set(
    views.map(({ pose }) => Math.floor(((pose.yaw + Math.PI) / (2 * Math.PI)) * 12) % 12),
  );
  return (bins.size * 2 * Math.PI) / 12;
}

export function preferred(
  fits: readonly TrajectoryFit[],
  agrees: ((plan: PlanTransform) => boolean) | null,
): TrajectoryFit[] {
  if (!agrees) return [...fits];
  const agreeing = fits.filter((fit) => agrees(fit.plan));
  const [best] = agreeing;
  const [overall] = fits;
  if (!best || (overall && overall.score > best.score + HINT_OVERRIDE)) return [...fits];
  return agreeing;
}
