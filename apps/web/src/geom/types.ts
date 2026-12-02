import type { Vec2 } from '@my-home/shared';

export type { Vec2 };

export type Vec3 = [number, number, number];

export interface Box {
  center: Vec3;
  size: Vec3;
  rotationY: number;
}
