import type { FloorPlan, PlanRoom } from './floor-plan';
import { pointInPolygon, type Vec2 } from './plan-maths';

export const INSIDE_TOLERANCE = 0.01;

export function planRoomAt(plan: FloorPlan, point: Vec2): PlanRoom | undefined {
  return plan.rooms.find((r) => pointInPolygon(point, r.outline, INSIDE_TOLERANCE));
}

export function allowedArea(plan: FloorPlan, center: Vec2, outdoor = false): Vec2[][] {
  if (outdoor) return plan.outdoor;
  if (plan.rooms.length === 0) return [plan.footprint];
  const room = planRoomAt(plan, center);
  if (!room) return plan.rooms.map((r) => r.outline);
  return plan.rooms.filter((r) => r.apartmentId === room.apartmentId).map((r) => r.outline);
}

export function isInside(area: Vec2[][], polygon: Vec2[]): boolean {
  const samples = polygon.flatMap((p, i) => {
    const q = polygon[(i + 1) % polygon.length]!;
    return [p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as Vec2];
  });
  return samples.every((s) => area.some((a) => pointInPolygon(s, a, INSIDE_TOLERANCE)));
}
