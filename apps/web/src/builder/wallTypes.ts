import type { ResolvedFinish, Wall } from '@my-home/shared';
import type { Box, Vec2, Vec3 } from '../geom/types';
import type { UvFrame } from './types';
import type { WallFaceShape } from './wallFaces';

export interface WallSegment extends Box {
  id: string;
  wallId: string;
  levelId: string;
  apartmentId?: string;
  kind: Wall['kind'];
  outline?: Vec2[];
}

export interface WallFace extends WallFaceShape {
  wallId: string;
  levelId: string;
  apartmentId?: string;
  center: Vec3;
  rotationY: number;
  uv: UvFrame;
}

export interface WallCuts {
  tops: ReadonlyMap<string, number>;
  finish: ResolvedFinish;
}
