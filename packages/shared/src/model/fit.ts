import { distanceToOutline, insideOutline, type Polygon } from './home-model';
import { formatCm } from '../catalog/format';
import type { ParamValues } from '../catalog/params';
import type { CatalogType } from '../catalog/types';
import {
  chamfer,
  convexHull,
  ellipse,
  quarterRound,
  rectangle,
  transform,
  type Vec2,
} from './plan-maths';

const EPS = 1e-6;
const FIT_TOLERANCE_M = 1e-3;

const numberOf = (values: ParamValues, key: string): number | undefined => {
  const value = values[key];
  return typeof value === 'number' ? value : undefined;
};

export function openingFitIssues(
  type: CatalogType,
  values: ParamValues,
  hole: { width: number; height: number },
): string[] {
  const issues: string[] = [];
  for (const [key, spec] of Object.entries(type.params)) {
    if (spec.type !== 'count' || !spec.each) continue;
    const n = numberOf(values, key) ?? spec.default;
    const needed = n * spec.each.minWidth;
    if (needed > hole.width + EPS) {
      const what = `${n} ${n === 1 ? spec.each.one : spec.each.other}`;
      issues.push(
        `${what} ${n === 1 ? 'needs' : 'need'} at least ${formatCm(needed)}, the opening is ${formatCm(hole.width)}`,
      );
    }
  }
  return issues;
}

export const seatOf = (values: ParamValues): number | undefined => numberOf(values, 'seat');

export const cornerSide = (values: ParamValues): 1 | -1 => (values.corner === 'right' ? 1 : -1);

export function furnitureSize(values: ParamValues): {
  width: number;
  depth: number;
  height: number;
} {
  const diameter = numberOf(values, 'diameter');
  return {
    width: numberOf(values, 'width') ?? diameter ?? 0,
    depth: numberOf(values, 'depth') ?? numberOf(values, 'length') ?? diameter ?? 0,
    height: numberOf(values, 'height') ?? diameter ?? 0,
  };
}

export function footprintsOf(
  type: Pick<CatalogType, 'footprint' | 'plan'>,
  values: ParamValues,
): Vec2[][] {
  if (type.plan) {
    return type
      .plan(values)
      .map((piece) =>
        transform(rectangle(piece.width, piece.depth), piece.center, piece.rotationY),
      );
  }
  const { width, depth } = furnitureSize(values);
  if (type.footprint === 'ellipse') return [ellipse(width, depth)];
  if (type.footprint === 'corner') return [quarterRound(width, depth, cornerSide(values))];
  if (type.footprint === 'chamfer') return [chamfer(width, depth, cornerSide(values))];
  return [rectangle(width, depth)];
}

export function footprintOf(
  type: Pick<CatalogType, 'footprint' | 'plan'>,
  values: ParamValues,
): Vec2[] {
  const pieces = footprintsOf(type, values);
  return pieces.length === 1 ? pieces[0]! : convexHull(pieces.flat());
}

function strictlyInside(x: number, z: number, polygon: [number, number][]): boolean {
  let inside = false;
  let distance = Infinity;
  polygon.forEach(([ax, az], i) => {
    const [bx, bz] = polygon[(i + 1) % polygon.length]!;
    if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) inside = !inside;
    const [dx, dz] = [bx - ax, bz - az];
    const length2 = dx * dx + dz * dz;
    const t = length2 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / length2)) : 0;
    distance = Math.min(distance, Math.hypot(x - ax - t * dx, z - az - t * dz));
  });
  return inside && distance > FIT_TOLERANCE_M;
}

export function furnitureFitIssues(
  type: CatalogType,
  values: ParamValues,
  at: { x: number; z: number; rotationY: number },
  room?: { outline: Polygon },
): string[] {
  if (!room) return [];
  const [c, s] = [Math.cos(at.rotationY), Math.sin(at.rotationY)];
  const footprint = footprintOf(type, values).map(([x, z]): [number, number] => [
    at.x + x * c + z * s,
    at.z - x * s + z * c,
  ]);
  const outside = footprint.some(
    ([px, pz]) =>
      !insideOutline(px, pz, room.outline) &&
      distanceToOutline(px, pz, room.outline) > FIT_TOLERANCE_M,
  );
  const poking = room.outline.some((p) => strictlyInside(p.x.value, p.z.value, footprint));
  if (!outside && !poking) return [];
  const { width, depth } = furnitureSize(values);
  return [
    `The ${type.name.toLowerCase()} (${formatCm(width)} × ${formatCm(depth)}) reaches outside the room`,
  ];
}
