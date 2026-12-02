import {
  add,
  allowedArea,
  centroid,
  INSIDE_TOLERANCE,
  isInside,
  pointInPolygon,
  type FloorPlan,
  type Vec2,
} from '@my-home/shared';

export function constrainMove(
  plan: FloorPlan,
  from: Vec2,
  to: Vec2,
  footprintAt: (p: Vec2) => Vec2[],
  outdoor = false,
): Vec2 {
  const area = allowedArea(plan, from, outdoor);
  const ok = (p: Vec2) => isInside(area, footprintAt(p));
  if (ok(to)) return to;
  const slideX: Vec2 = [to[0], from[1]];
  if (ok(slideX)) return slideX;
  const slideZ: Vec2 = [from[0], to[1]];
  if (ok(slideZ)) return slideZ;
  if (!ok(from) && area.some((a) => pointInPolygon(to, a, INSIDE_TOLERANCE))) return to;
  return from;
}

export function placementPosition(
  plan: FloorPlan,
  roomId: string | undefined,
  fits: (p: Vec2) => boolean,
): Vec2 {
  const room = plan.rooms.find((r) => r.id === roomId);
  const center = centroid(room ? room.outline : plan.footprint);
  const step = 0.25;
  for (let ring = 0; ring <= 12; ring++) {
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        const p = add(center, [i * step, j * step]);
        if (fits(p)) return p;
      }
    }
  }
  return center;
}
