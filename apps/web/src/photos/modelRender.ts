import type { CreateGeneratedImageMeta, GeneratedImage, Photo, PhotoPose } from '@my-home/shared';
import type { Tier } from '../quality/governor';
import { aspectOf, fovHOf } from './frustum';

export interface ModelShot {
  pose: PhotoPose;
  roll: number;
  fovH: number;
  aspect: number;
  width: number;
  height: number;
}

export type RenderModel = (shot: ModelShot) => Promise<Blob>;

export type ShotPhoto = Pick<Photo, 'id' | 'pose' | 'poseRoll' | 'image'>;

export const RENDER_TIER: Tier = 'fast';

const SHORT_EDGE = 1080;
const LONGEST_EDGE = 2560;

export function renderSize(image: { width: number; height: number }) {
  const short = Math.min(image.width, image.height);
  const long = Math.max(image.width, image.height);
  const scale = Math.min(SHORT_EDGE / short, LONGEST_EDGE / long);
  return {
    width: Math.max(1, Math.round(image.width * scale)),
    height: Math.max(1, Math.round(image.height * scale)),
  };
}

export const shotOf = (photo: Omit<ShotPhoto, 'id'>): ModelShot => ({
  pose: photo.pose,
  roll: photo.poseRoll,
  fovH: fovHOf(photo),
  aspect: aspectOf(photo),
  ...renderSize(photo.image),
});

export const modelRenderMeta = (
  photo: ShotPhoto,
  shot: ModelShot,
  commit: string | null,
  supersedesId?: GeneratedImage['id'],
): CreateGeneratedImageMeta => ({
  kind: 'model-render',
  generator: 'my-home',
  sources: [{ kind: 'photo', id: photo.id, role: 'reference' }],
  params: {
    photoId: photo.id,
    pose: photo.pose,
    roll: shot.roll,
    fovH: shot.fovH,
    viewport: `${shot.width}x${shot.height}`,
    commit,
    tier: RENDER_TIER,
  },
  ...(supersedesId && { supersedesId }),
});
