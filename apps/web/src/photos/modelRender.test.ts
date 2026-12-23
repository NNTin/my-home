import { CreateGeneratedImageMeta } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { testPhoto } from '../test/fixtures';
import { modelRenderMeta, RENDER_TIER, renderSize, shotOf } from './modelRender';

const photo = testPhoto({
  pose: { position: { x: 1.5, y: 0.4, z: -0.75 }, yaw: 0.6, pitch: -0.2, fovH: 1.1 },
  poseRoll: 0.05,
  image: { contentType: 'image/webp', width: 1600, height: 1200, byteSize: 1 },
});

describe('the shot of the model for a photo', () => {
  it("is the photo's pose, roll, field of view and shape", () => {
    expect(shotOf(photo)).toEqual({
      pose: photo.pose,
      roll: 0.05,
      fovH: 1.1,
      aspect: 4 / 3,
      width: 1440,
      height: 1080,
    });
  });

  it('assumes the usual lens for a photo that stores no field of view', () => {
    const { position, yaw, pitch } = photo.pose;
    const shot = shotOf({ ...photo, pose: { position, yaw, pitch } });
    expect(shot.fovH).toBeGreaterThan(0.5);
    expect(shot.pose).toEqual({ position, yaw, pitch });
  });

  it('is 1080 on the short edge in the shape of the photo, never above 2560', () => {
    expect(renderSize({ width: 1200, height: 1600 })).toEqual({ width: 1080, height: 1440 });
    expect(renderSize({ width: 640, height: 480 })).toEqual({ width: 1440, height: 1080 });
    expect(renderSize({ width: 4000, height: 1000 })).toEqual({ width: 2560, height: 640 });
  });

  it('is described by the photo, its pose, the viewport, the commit and the fixed tier', () => {
    const meta = modelRenderMeta(photo, shotOf(photo), 'abc1234');
    expect(RENDER_TIER).toBe('fast');
    expect(CreateGeneratedImageMeta.parse(meta)).toMatchObject({
      kind: 'model-render',
      generator: 'my-home',
      sources: [{ kind: 'photo', id: photo.id, role: 'reference' }],
      params: {
        photoId: photo.id,
        pose: photo.pose,
        roll: 0.05,
        fovH: 1.1,
        viewport: '1440x1080',
        commit: 'abc1234',
        tier: 'fast',
      },
    });
    expect(meta).not.toHaveProperty('supersedesId');
  });
});
