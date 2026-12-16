import { SkinnedMesh, SRGBColorSpace, Texture, TextureLoader } from 'three';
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
  const fetchGlb = vi.fn(async () => new Response(new ArrayBuffer(8)));
  vi.stubGlobal('fetch', fetchGlb);
  const coat = new Texture<HTMLImageElement>();
  const paint = vi.spyOn(TextureLoader.prototype, 'loadAsync').mockResolvedValue(coat);
  const [pepper, chili] = await Promise.all([loadModel('cat.pepper'), loadModel('cat.chili')]);
  expect(fetchGlb).toHaveBeenCalledTimes(1);
  expect(fetchGlb).toHaveBeenCalledWith(expect.stringMatching(/chili\.glb$/));
  expect(paint).toHaveBeenCalledWith(expect.stringMatching(/pepper-coat\.webp$/));
  expect(pepper.texture).toBe(coat);
  expect(coat.flipY).toBe(false);
  expect(coat.colorSpace).toBe(SRGBColorSpace);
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
