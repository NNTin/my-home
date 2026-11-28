import type { Point, Polygon } from '@my-home/shared';
import type { Vec2 } from './types';

export const EPS = 1e-6;

export const toVec2 = (p: Point): Vec2 => [p.x.value, p.z.value];
export const toOutline = (polygon: Polygon): Vec2[] => polygon.map(toVec2);

export const rotationFor = (dx: number, dz: number) => Math.atan2(-dz, dx);
