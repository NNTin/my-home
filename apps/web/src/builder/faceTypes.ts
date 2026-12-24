import type { ResolvedFinish } from '@my-home/shared';
import type { Vec3 } from '../geom/types';

export type WallFacePart = 'front' | 'back' | 'top' | 'end' | 'reveal';

export interface WallFaceShape {
  id: string;
  part: WallFacePart;
  roomId?: string;
  openingId?: string;
  finish: ResolvedFinish;
  outline: Vec3[];
  holes: Vec3[][];
}

export interface WallCut {
  id: string;
  from: number;
  to: number;
  bottom: number;
  top: number;
}

export interface FaceBand {
  height: number;
  finish: ResolvedFinish;
}

export interface FaceRun {
  from: number;
  to: number;
  roomId?: string;
  finish: ResolvedFinish;
  above?: FaceBand;
}
