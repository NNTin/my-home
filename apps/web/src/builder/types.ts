import type { Vec2, Vec3 } from '../geom/types';

export interface ProfileSolid {
  center: Vec3;
  rotationY: number;
  depth: number;
  outline: Vec2[];
}

export interface UvFrame {
  origin: Vec3;
  u: Vec3;
  v: Vec3;
}

export interface Gable {
  levelId: string;
  ridgeAxis: 'x' | 'z';
  along: Vec2;
  across: Vec2;
  ridge: number;
  eaveY: number;
  slope: number;
  thickness: number;
  overhang: number;
}
