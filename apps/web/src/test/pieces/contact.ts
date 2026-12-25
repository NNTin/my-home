import {
  cornerSide,
  isPlacedKind,
  mountingOf,
  type CatalogType,
  type ParamValues,
} from '@my-home/shared';
import type { Part, PieceContext } from '../../catalog/types';
import type { Vec3 } from '../../geom/types';
import { AXES, boundsOf, reach, type Bounds, type Span } from './extent';

export const FAR = 0.05;

const apart = ([aLow, aHigh]: Span, [bLow, bHigh]: Span) => Math.max(aLow - bHigh, bLow - aHigh);

export function ownAxes(part: Part): Vec3[] {
  if (!part.rotationY && !part.rotationX) return [];
  const [a, b] = [Math.cos(part.rotationX ?? 0), Math.sin(part.rotationX ?? 0)];
  const [c, d] = [Math.cos(part.rotationY), Math.sin(part.rotationY)];
  return [
    [c, 0, -d],
    [d * b, a, c * b],
    [a * d, -b, a * c],
  ];
}

export interface Measured {
  part: Part;
  bounds: Bounds;
  axes: Vec3[];
}

export const measured = (parts: readonly Part[]): Measured[] =>
  parts.map((part) => ({ part, bounds: boundsOf(part), axes: ownAxes(part) }));

export const boxesApart = (p: Measured, q: Measured) =>
  Math.max(...AXES.map((_, i) => apart(p.bounds[i]!, q.bounds[i]!)));

const alongOwnAxes = (p: Measured, q: Measured, from: number) =>
  [...p.axes, ...q.axes].reduce(
    (gap, axis) => Math.max(gap, apart(reach(p.part, axis), reach(q.part, axis))),
    from,
  );

export function gapBetween(p: Measured, q: Measured): number {
  const gap = boxesApart(p, q);
  return gap > FAR ? gap : alongOwnAxes(p, q, gap);
}

export function touching(p: Measured, q: Measured, within: number): boolean {
  const gap = boxesApart(p, q);
  return gap <= within && alongOwnAxes(p, q, gap) <= within;
}

export function gapToMount(
  type: CatalogType,
  ctx: PieceContext,
  { bounds }: Measured,
  values: ParamValues = {},
): number {
  const [x, y, z] = bounds;
  const plane = ([low, high]: Span, at: number) => Math.max(low - at, at - high);
  if (isPlacedKind(type)) {
    switch (mountingOf(type)) {
      case 'floor': {
        if (type.snapping?.wall !== 'back') return y[0];
        const sideWall =
          'corner' in type.params
            ? cornerSide(values) > 0
              ? ctx.width / 2 - x[1]
              : x[0] + ctx.width / 2
            : Infinity;
        return Math.min(y[0], z[0] + ctx.wallDepth / 2, sideWall);
      }
      case 'ceiling':
        return plane(y, 0);
      case 'wall':
        return Math.min(z[0] + ctx.wallDepth / 2, type.elevation ? Infinity : y[0]);
    }
  }
  if (type.placement === 'fence') return y[0];
  const [w, h, d] = [ctx.width / 2, ctx.height / 2, ctx.wallDepth / 2];
  if (type.placement === 'roof')
    return Math.min(plane(x, -w), plane(x, w), plane(z, -h), plane(z, h));
  return Math.min(
    plane(x, -w),
    plane(x, w),
    plane(y, -h),
    plane(y, h),
    plane(z, -d),
    plane(z, d),
    ctx.sill === undefined ? Infinity : y[0] + h + ctx.sill,
  );
}
