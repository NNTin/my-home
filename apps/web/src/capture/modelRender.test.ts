import type { GeneratedImage } from '@my-home/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GeneratedImagesApi } from '../api';
import { shotOf, type RenderModel } from '../photos/modelRender';
import { testGeneratedImage, testPhoto } from '../test/fixtures';
import { deployedCommit, keepModelRender } from './modelRender';

const photo = testPhoto({
  pose: { position: { x: 1.5, y: 0.4, z: -0.75 }, yaw: 0.6, pitch: -0.2, fovH: 1.1 },
});
const stored: GeneratedImage = testGeneratedImage({ kind: 'model-render', generator: 'my-home' });

describe('keeping the model render of a photo', () => {
  afterEach(() => vi.unstubAllGlobals());

  it("renders from the photo's shot and uploads the picture with the photo's id and pose", async () => {
    const picture = new Blob(['jpeg']);
    const render = vi.fn<RenderModel>(async () => picture);
    const upload = vi.fn<GeneratedImagesApi['upload']>(async () => stored);
    const kept = await keepModelRender({
      homeId: 'mock-home',
      photo,
      render,
      api: { upload },
      commit: async () => 'abc1234',
      supersedesId: stored.id,
    });
    expect(kept).toBe(stored);
    expect(render).toHaveBeenCalledWith(shotOf(photo));
    const [homeId, meta, image] = upload.mock.calls[0] ?? [];
    expect(homeId).toBe('mock-home');
    expect(image).toBe(picture);
    expect(meta).toMatchObject({
      kind: 'model-render',
      supersedesId: stored.id,
      params: { photoId: photo.id, pose: photo.pose, commit: 'abc1234' },
    });
  });

  it('uploads nothing when the render fails', async () => {
    const upload = vi.fn<GeneratedImagesApi['upload']>();
    await expect(
      keepModelRender({
        homeId: 'mock-home',
        photo,
        render: () => Promise.reject(new Error('context lost')),
        api: { upload },
        commit: async () => null,
      }),
    ).rejects.toThrow('context lost');
    expect(upload).not.toHaveBeenCalled();
  });

  it('reads the deployed commit, and goes without it when the api does not say', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ status: 'ok', uptime: 1, commit: 'abc1234' })),
    );
    expect(await deployedCommit()).toBe('abc1234');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('offline'))),
    );
    expect(await deployedCommit()).toBeNull();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ nothing: true })),
    );
    expect(await deployedCommit()).toBeNull();
  });
});
