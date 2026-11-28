import { poseDirection, type Photo, type PhotoPose } from '@my-home/shared';
import type { Vec3 } from '../geom/types';
import { DEFAULT_FOCAL_LENGTH_35MM, horizontalFov } from './fieldOfView';

export const aspectOf = (photo: Pick<Photo, 'image'>) => photo.image.width / photo.image.height;

export const fovHOf = (photo: Pick<Photo, 'pose' | 'image'>) =>
  photo.pose.fovH ??
  horizontalFov(photo.image.width, photo.image.height, DEFAULT_FOCAL_LENGTH_35MM);

export const verticalFov = (fovH: number, aspect: number) =>
  2 * Math.atan(Math.tan(fovH / 2) / aspect);

export interface CameraBasis {
  forward: Vec3;
  right: Vec3;
  up: Vec3;
}

export function cameraBasis(pose: Pick<PhotoPose, 'yaw' | 'pitch'>): CameraBasis {
  const f = poseDirection(pose);
  const right: Vec3 = [Math.cos(pose.yaw), 0, -Math.sin(pose.yaw)];
  const forward: Vec3 = [f.x, f.y, f.z];
  const up: Vec3 = [
    right[1] * forward[2] - right[2] * forward[1],
    right[2] * forward[0] - right[0] * forward[2],
    right[0] * forward[1] - right[1] * forward[0],
  ];
  return { forward, right, up };
}

export function frustumCorners(
  pose: PhotoPose,
  fovH: number,
  aspect: number,
  distance: number,
): Vec3[] {
  const { forward, right, up } = cameraBasis(pose);
  const halfWidth = Math.tan(fovH / 2) * distance;
  const halfHeight = halfWidth / aspect;
  const { x, y, z } = pose.position;
  const corner = (h: number, v: number): Vec3 => [
    x + forward[0] * distance + right[0] * halfWidth * h + up[0] * halfHeight * v,
    y + forward[1] * distance + right[1] * halfWidth * h + up[1] * halfHeight * v,
    z + forward[2] * distance + right[2] * halfWidth * h + up[2] * halfHeight * v,
  ];
  return [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)];
}

export function matchingVerticalFov(fovH: number, photoAspect: number, viewAspect: number) {
  return viewAspect >= photoAspect ? verticalFov(fovH, photoAspect) : verticalFov(fovH, viewAspect);
}

export const headingDegrees = (yaw: number) => {
  const degrees = ((-yaw * 180) / Math.PI) % 360;
  return (Math.round(degrees < 0 ? degrees + 360 : degrees) % 360) + 0;
};
