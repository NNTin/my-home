import { FURNITURE_HEIGHT, type PlanWall } from './floor-plan';
import { boundsOf, convexOverlap, type Vec2 } from './plan-maths';

export const COLLISION_TOLERANCE = 0.005;

export interface PlacedFootprint {
  id: string;
  polygon: Vec2[];
  parts?: Vec2[][];
  bottom?: number;
  top?: number;
}

export const overlapInHeight = (
  a: PlacedFootprint,
  b: PlacedFootprint,
  tolerance = COLLISION_TOLERANCE,
) =>
  Math.min(a.top ?? Infinity, b.top ?? Infinity) - Math.max(a.bottom ?? 0, b.bottom ?? 0) >
  tolerance;

function wallSolids(wall: PlanWall, item: PlacedFootprint): Vec2[][] {
  const bottom = item.bottom ?? 0;
  if (bottom === 0 || !wall.spans) return wall.solids;
  return wall.spans
    .filter((s) => s.bottom < bottom + FURNITURE_HEIGHT && s.top > bottom)
    .map((s) => s.polygon);
}

const partsOf = (item: PlacedFootprint) => item.parts ?? [item.polygon];

export const footprintsOverlap = (
  a: PlacedFootprint,
  b: PlacedFootprint | Vec2[],
  tolerance?: number,
) => {
  const others = Array.isArray(b) ? [b] : partsOf(b);
  return partsOf(a).some((p) => others.some((q) => convexOverlap(p, q, tolerance)));
};

export interface Collision {
  itemIds: string[];
  wallIds: string[];
}

export const wallsHit = (
  item: PlacedFootprint,
  walls: PlanWall[],
  tolerance = COLLISION_TOLERANCE,
): string[] =>
  walls
    .filter((wall) =>
      wallSolids(wall, item).some((solid) => footprintsOverlap(item, solid, tolerance)),
    )
    .map((wall) => wall.id);

export function findCollisions(
  items: PlacedFootprint[],
  walls: PlanWall[],
  tolerance = COLLISION_TOLERANCE,
  only?: ReadonlySet<string>,
): Map<string, Collision> {
  const result = new Map<string, Collision>();
  const entry = (id: string) => {
    let c = result.get(id);
    if (!c) result.set(id, (c = { itemIds: [], wallIds: [] }));
    return c;
  };
  const sorted = items
    .map((item) => ({ ...item, bounds: boundsOf(item.polygon) }))
    .sort((a, b) => a.bounds.min[0] - b.bounds.min[0]);

  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]!;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j]!;
      if (b.bounds.min[0] >= a.bounds.max[0] - tolerance) break;
      if (only && !only.has(a.id) && !only.has(b.id)) continue;
      if (overlapInHeight(a, b, tolerance) && footprintsOverlap(a, b, tolerance)) {
        entry(a.id).itemIds.push(b.id);
        entry(b.id).itemIds.push(a.id);
      }
    }
    if (only && !only.has(a.id)) continue;
    const hit = wallsHit(a, walls, tolerance);
    if (hit.length > 0) entry(a.id).wallIds.push(...hit);
  }
  return result;
}
