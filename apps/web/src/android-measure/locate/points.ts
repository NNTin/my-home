import { Matrix4, Vector3, Vector4 } from 'three';

export const BAND_LOW_M = 0.3;
export const BAND_HIGH_M = 2;
export const RANGE_NEAR_M = 0.5;
export const RANGE_FAR_M = 5;
export const THIN_CELL_M = 0.05;
export const SAMPLE_STEP = 3;

export interface XrPoint {
  x: number;
  y: number;
  z: number;
}

export interface DepthSampler {
  width: number;
  height: number;
  depthAt(u: number, v: number): number | null;
}

export interface DepthPicture {
  width: number;
  height: number;
  rawValueToMeters: number;
  normDepthBufferFromNormView: ArrayLike<number>;
  values: ArrayLike<number>;
}

export function depthPicture(picture: DepthPicture): DepthSampler {
  const { width, height, values, rawValueToMeters } = picture;
  const m = Array.from(picture.normDepthBufferFromNormView);
  const at = (index: number) => m[index] ?? 0;
  return {
    width,
    height,
    depthAt(u, v) {
      const w = at(3) * u + at(7) * v + at(15);
      const x = (at(0) * u + at(4) * v + at(12)) / w;
      const y = (at(1) * u + at(5) * v + at(13)) / w;
      const col = Math.floor(x * width);
      const row = Math.floor(y * height);
      if (col < 0 || row < 0 || col >= width || row >= height) return null;
      const metres = (values[row * width + col] ?? 0) * rawValueToMeters;
      return metres > 0 ? metres : null;
    },
  };
}

export interface PointLimits {
  bandLowM: number;
  bandHighM: number;
  rangeNearM: number;
  rangeFarM: number;
}

const LIMITS: PointLimits = {
  bandLowM: BAND_LOW_M,
  bandHighM: BAND_HIGH_M,
  rangeNearM: RANGE_NEAR_M,
  rangeFarM: RANGE_FAR_M,
};

export function wallPoints(
  depth: DepthSampler,
  projection: ArrayLike<number>,
  transform: ArrayLike<number>,
  floorY: number,
  step = SAMPLE_STEP,
  limits: PointLimits = LIMITS,
  visit?: (point: XrPoint, u: number) => void,
): XrPoint[] {
  const inverse = new Matrix4().fromArray(Array.from(projection)).invert();
  const pose = new Matrix4().fromArray(Array.from(transform));
  const points: XrPoint[] = [];
  const near = new Vector4();
  const local = new Vector3();
  for (let row = 0; row < depth.height; row += step)
    for (let col = 0; col < depth.width; col += step) {
      const u = (col + 0.5) / depth.width;
      const v = (row + 0.5) / depth.height;
      const metres = depth.depthAt(u, v);
      if (metres === null || !Number.isFinite(metres) || metres <= 0) continue;
      near.set(2 * u - 1, 1 - 2 * v, -1, 1).applyMatrix4(inverse);
      local.set(near.x / near.w, near.y / near.w, near.z / near.w);
      local.multiplyScalar(metres / -local.z);
      const range = local.length();
      if (range < limits.rangeNearM || range > limits.rangeFarM) continue;
      local.applyMatrix4(pose);
      const above = local.y - floorY;
      if (above < limits.bandLowM || above > limits.bandHighM) continue;
      const point = { x: local.x, y: local.y, z: local.z };
      if (visit) visit(point, u);
      else points.push(point);
    }
  return points;
}

export function thin<T extends { x: number; z: number }>(points: readonly T[], cell = THIN_CELL_M) {
  const seen = new Set<string>();
  const kept: T[] = [];
  for (const point of points) {
    const key = `${Math.round(point.x / cell)}:${Math.round(point.z / cell)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(point);
  }
  return kept;
}
