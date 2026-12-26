import { SkinnedMesh, SRGBColorSpace, TextureLoader } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { testModel } from '../test/models';
import { createInstance } from './instance';
import { forgetModels, loadModel } from './load';

vi.mock('three/addons/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {
    setMeshoptDecoder() {
      return this;
    }
    async parseAsync() {
      const { scene, clips } = testModel();
      return { scene, animations: clips };
    }
  },
}));

afterEach(() => {
  forgetModels();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads one rig even when Pepper is requested first and keeps the coats on separate instances', async () => {
  const asked = vi.fn(async (_url: string) => new Response(new ArrayBuffer(8)));
  vi.stubGlobal('fetch', asked);
  const bitmap = { width: 4, height: 4 };
  const decode = vi.fn(async (_blob: Blob, _options: ImageBitmapOptions) => bitmap);
  vi.stubGlobal('createImageBitmap', decode);
  const image = vi.spyOn(TextureLoader.prototype, 'loadAsync');
  const [pepper, chili] = await Promise.all([loadModel('cat.pepper'), loadModel('cat.chili')]);
  expect(asked.mock.calls.map(([url]) => url.replace(/^.*\//, '')).sort()).toEqual([
    expect.stringMatching(/^chili.*\.glb$/),
    expect.stringMatching(/^pepper-coat.*\.webp$/),
  ]);
  expect(decode).toHaveBeenCalledTimes(1);
  expect(decode.mock.calls[0]?.[0]).toMatchObject({ size: 8 });
  expect(decode.mock.calls[0]?.[1]).toEqual({
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  expect(image).not.toHaveBeenCalled();
  const coat = pepper.texture;
  expect(coat?.image).toBe(bitmap);
  expect(coat?.flipY).toBe(false);
  expect(coat?.colorSpace).toBe(SRGBColorSpace);
  expect(pepper.clips).toBe(chili.clips);
  const a = createInstance(pepper).root.getObjectByName('pose_stand');
  const b = createInstance(chili).root.getObjectByName('pose_stand');
  if (!(a instanceof SkinnedMesh && b instanceof SkinnedMesh)) throw new Error('Missing cat');
  expect(a.geometry).toBe(b.geometry);
  expect(a.skeleton).not.toBe(b.skeleton);
  expect(a.material).toBe(pepper.material);
  expect(a.material).toHaveProperty('map', coat);
  expect(b.material).toBe(chili.material);
  expect(b.material).not.toBe(a.material);
});

it('says which coat did not arrive, and decodes nothing', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      /coat/.test(url) ? new Response(null, { status: 404 }) : new Response(new ArrayBuffer(8)),
    ),
  );
  const decode = vi.fn();
  vi.stubGlobal('createImageBitmap', decode);
  await expect(loadModel('cat.pepper')).rejects.toThrow(/pepper-coat.*answered 404/);
  expect(decode).not.toHaveBeenCalled();
});
