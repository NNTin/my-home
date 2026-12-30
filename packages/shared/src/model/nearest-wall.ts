import type { PlanWall } from './floor-plan';
import { distanceToSegment, pointInPolygon, segmentRectangle, type Vec2 } from './plan-maths';

export function distanceToOutline(point: Vec2, outline: Vec2[]): number {
  let distance = Infinity;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length] ?? a;
    distance = Math.min(distance, distanceToSegment(point, a, b));
  });
  return distance;
}

export function nearestWall(
  walls: PlanWall[],
  point: Vec2,
): { id: string; distance: number } | undefined {
  let best: { id: string; distance: number } | undefined;
  for (const wall of walls) {
    const solid = segmentRectangle(wall.start, wall.end, wall.thickness);
    const distance = pointInPolygon(point, solid) ? 0 : distanceToOutline(point, solid);
    if (!best || distance < best.distance) best = { id: wall.id, distance };
  }
  return best;
}
