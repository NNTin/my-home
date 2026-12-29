import type { Vec3 } from '../geom/types';
import { dot, minus, type BakeOpening } from './bakeOpenings';

export const PATCH = 0.2;

export interface SkyPatch {
  at: Vec3;
  normal: Vec3;
  area: number;
}

export function skyPatches(windows: readonly BakeOpening[]): SkyPatch[] {
  return windows.flatMap(({ center, right, up, normal, width, height }) => {
    const across = Math.max(1, Math.ceil(width / PATCH - 1e-6));
    const down = Math.max(1, Math.ceil(height / PATCH - 1e-6));
    const area = (width / across) * (height / down);
    return Array.from({ length: across * down }, (_, k): SkyPatch => {
      const u = ((k % across) + 0.5) / across - 0.5;
      const v = (Math.floor(k / across) + 0.5) / down - 0.5;
      const along = (axis: 0 | 1 | 2) =>
        center[axis] + right[axis] * u * width + up[axis] * v * height;
      const at: Vec3 = [along(0), along(1), along(2)];
      return { at, normal, area };
    });
  });
}

export interface SkyAt {
  light: number;
  toSky: Vec3;
}

export function skyAt({ at, normal, area }: SkyPatch, p: Vec3, near: number): SkyAt {
  const [dx, dy, dz] = minus(at, p);
  const distance = Math.hypot(dx, dy, dz) || 1e-6;
  const toSky: Vec3 = [dx / distance, dy / distance, dz / distance];
  const facing = -dot(normal, toSky);
  if (facing <= 0) return { light: 0, toSky };
  return { light: (area * facing) / Math.max(distance * distance, near * near), toSky };
}

export function addSkyNode(
  volume: Float32Array,
  base: number,
  patches: readonly SkyPatch[],
  p: Vec3,
  near: number,
): void {
  for (const patch of patches) {
    const { light, toSky } = skyAt(patch, p, near);
    if (light <= 0) continue;
    volume[base] = (volume[base] ?? 0) + light / 4;
    toSky.forEach((d, axis) => {
      volume[base + 1 + axis] = (volume[base + 1 + axis] ?? 0) + (light * d) / 2;
    });
  }
}

export function skyOnPlane(
  patches: readonly SkyPatch[],
  p: Vec3,
  near: number,
  ceiling: boolean,
): number {
  let sum = 0;
  for (const patch of patches) {
    const { light, toSky } = skyAt(patch, p, near);
    const up = ceiling ? -toSky[1] : toSky[1];
    if (light > 0 && up > 0) sum += light * up;
  }
  return sum;
}
