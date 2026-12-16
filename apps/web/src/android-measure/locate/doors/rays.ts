import { Matrix4, Vector3, Vector4 } from 'three';
import { toHome, type PlanTransform } from '../frame';
import type { DepthSampler } from '../points';

export interface DepthFrame {
  projection: ArrayLike<number>;
  transform: ArrayLike<number>;
  floorY: number;
  plan: PlanTransform;
  depth: DepthSampler;
}

export interface Ray {
  x: number;
  z: number;
  height: number;
}

export interface Rays {
  eye: Ray;
  ends: Ray[];
}

export const RAY_COLUMNS = 64;
export const RAY_ROWS = 36;
const NEAREST_M = 0.3;
const FARTHEST_M = 6;

export function raysOf(
  { projection, transform, floorY, plan, depth }: DepthFrame,
  columns = RAY_COLUMNS,
  rows = RAY_ROWS,
): Rays {
  const inverse = new Matrix4().fromArray(Array.from(projection)).invert();
  const pose = new Matrix4().fromArray(Array.from(transform));
  const eye = new Vector3().setFromMatrixPosition(pose);
  const near = new Vector4();
  const local = new Vector3();
  const inHome = ({ x, y, z }: Vector3): Ray => {
    const at = toHome(plan, x, y, z);
    return { x: at.x, z: at.z, height: y - floorY };
  };
  const ends: Ray[] = [];
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const u = (column + 0.5) / columns;
      const v = (row + 0.5) / rows;
      const metres = depth.depthAt(u, v);
      if (metres === null || !Number.isFinite(metres) || metres < NEAREST_M || metres > FARTHEST_M)
        continue;
      near.set(2 * u - 1, 1 - 2 * v, -1, 1).applyMatrix4(inverse);
      local.set(near.x / near.w, near.y / near.w, near.z / near.w);
      local.multiplyScalar(metres / -local.z).applyMatrix4(pose);
      ends.push(inHome(local));
    }
  return { eye: inHome(eye), ends };
}
