import { pointInPolygon, type Vec2 } from '@my-home/shared';

export interface Surface {
  polygon: Vec2[];
  top: number;
}

export const SNAP_M = 0.2;
const EDGE_M = 0.15;

export function standingHeight(
  surfaces: readonly Surface[],
  x: number,
  z: number,
  measured: number,
): number {
  let best: number | null = null;
  for (const { polygon, top } of surfaces) {
    const off = Math.abs(top - measured);
    if (off > SNAP_M || !pointInPolygon([x, z], polygon, EDGE_M)) continue;
    if (best === null || off < Math.abs(best - measured)) best = top;
  }
  return best ?? measured;
}
