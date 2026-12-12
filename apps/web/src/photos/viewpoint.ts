import { PhotoViewpoint, type Photo } from '@my-home/shared';
import { useMemo } from 'react';
import { aspectOf, fovHOf } from './frustum';

export function useViewpoint(viewed: Pick<Photo, 'pose' | 'poseRoll' | 'image'> | undefined) {
  const key =
    viewed &&
    JSON.stringify({
      pose: viewed.pose,
      roll: viewed.poseRoll,
      fovH: fovHOf(viewed),
      aspect: aspectOf(viewed),
    });
  return useMemo(
    () => (key === undefined ? undefined : PhotoViewpoint.parse(JSON.parse(key))),
    [key],
  );
}
