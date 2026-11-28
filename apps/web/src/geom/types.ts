export type Vec3 = [number, number, number];
export type Vec2 = [number, number];

export interface Box {
  center: Vec3;
  size: Vec3;
  rotationY: number;
}
