import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  MeshBasicMaterial,
  RepeatWrapping,
  SkinnedMesh,
  SRGBColorSpace,
  TextureLoader,
} from 'three';
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js';
import { afterEach, expect, it, vi } from 'vitest';
import { testModel } from '../test/models';
import { createInstance } from './instance';
import { FAR_HOOKS, farDetailOf } from '../graphics/farDetail';
import {
  embeddedCoat,
  FAR_PREFIX,
  foldFarMeshes,
  forgetModels,
  loadModel,
  PHONE_COAT,
} from './load';

vi.mock('three/addons/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {
    setMeshoptDecoder() {
      return this;
    }
    register() {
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
  const [pepper, chili] = await Promise.all([
    loadModel('cat.pepper', 'desktop'),
    loadModel('cat.chili', 'desktop'),
  ]);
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
  await expect(loadModel('cat.pepper', 'desktop')).rejects.toThrow(/pepper-coat.*answered 404/);
  expect(decode).not.toHaveBeenCalled();
});

const PHONE_DECODE = {
  colorSpaceConversion: 'none',
  premultiplyAlpha: 'none',
  resizeWidth: PHONE_COAT,
  resizeHeight: PHONE_COAT,
  resizeQuality: 'high',
};

it('decodes a phone’s coat at 1024 × 1024, and keeps a desktop’s apart', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(new ArrayBuffer(8))),
  );
  const decode = vi.fn(async (_blob: Blob, _options: ImageBitmapOptions) => ({ width: 4 }));
  vi.stubGlobal('createImageBitmap', decode);
  const phone = await loadModel('cat.pepper', 'phone');
  expect(decode.mock.calls.map(([, options]) => options)).toEqual([PHONE_DECODE]);
  const desktop = await loadModel('cat.pepper', 'desktop');
  expect(desktop.texture).not.toBe(phone.texture);
  expect(decode.mock.calls[1]?.[1]).not.toHaveProperty('resizeWidth');
});

function parser(images: { bufferView?: number; mimeType?: string; name?: string }[]) {
  const views = [new ArrayBuffer(12)];
  return {
    json: {
      textures: [{ extensions: { EXT_texture_webp: { source: 0 } } }, { source: 1 }],
      images,
    },
    getDependency: vi.fn(async (_type: string, index: number) => views[index]),
  } satisfies Pick<GLTFParser, 'json' | 'getDependency'>;
}

it('decodes the coat inside a GLB off the main thread, at the phone’s size', async () => {
  const bitmap = { width: 4, height: 4 };
  const decode = vi.fn(async (_blob: Blob, _options: ImageBitmapOptions) => bitmap);
  vi.stubGlobal('createImageBitmap', decode);
  const glb = parser([{ bufferView: 0, mimeType: 'image/webp', name: 'cat.chili' }, {}]);
  const plugin = embeddedCoat('phone')(glb);
  expect(plugin.name).toBe('EXT_texture_webp');
  const texture = await plugin.loadTexture?.(0);
  expect(glb.getDependency).toHaveBeenCalledWith('bufferView', 0);
  expect(decode.mock.calls[0]?.[0]).toMatchObject({ size: 12, type: 'image/webp' });
  expect(decode.mock.calls[0]?.[1]).toEqual(PHONE_DECODE);
  expect(texture).toMatchObject({
    image: bitmap,
    name: 'cat.chili',
    flipY: false,
    colorSpace: SRGBColorSpace,
    wrapS: RepeatWrapping,
    wrapT: RepeatWrapping,
  });
  expect(plugin.loadTexture?.(1)).toBeNull();
});

it('keeps a phone’s texture at its own size when it is no larger than the phone’s coat', async () => {
  const decode = vi.fn(async (_blob: Blob, _options: ImageBitmapOptions) => ({ width: 32 }));
  vi.stubGlobal('createImageBitmap', decode);
  const glb = parser([{ bufferView: 0, mimeType: 'image/webp', name: 'person.ada' }]);
  await embeddedCoat('phone', 32)(glb).loadTexture?.(0);
  await embeddedCoat('phone', PHONE_COAT)(glb).loadTexture?.(0);
  await embeddedCoat('phone', 2048)(glb).loadTexture?.(0);
  expect(decode.mock.calls.map(([, options]) => 'resizeWidth' in options)).toEqual([
    false,
    false,
    true,
  ]);
});

it('folds a far mesh into the index of its pose, keeps one skinned mesh per pose, and an instance draws it when small', () => {
  const { scene, clips, material } = testModel();
  const pose = scene.getObjectByName('pose_stand') as SkinnedMesh;
  const vertices = pose.geometry.getAttribute('position').count;
  const index = new BufferAttribute(new Uint16Array([0, 1, 2]), 1);
  const light = new Mesh(new BufferGeometry().setIndex(index), new MeshBasicMaterial());
  light.name = `${FAR_PREFIX}stand`;
  light.userData = { farError: 0.003 };
  const stray = new Mesh(new BufferGeometry().setIndex([0, 1, 2]));
  stray.name = `${FAR_PREFIX}gone`;
  stray.userData = { farError: 0.003 };
  scene.add(light, stray);
  foldFarMeshes(scene);
  expect(scene.getObjectByName(`${FAR_PREFIX}stand`)).toBeUndefined();
  expect(scene.getObjectByName(`${FAR_PREFIX}gone`)).toBeUndefined();
  expect(scene.getObjectByName('pose_stand')).toBe(pose);
  expect(farDetailOf(pose.geometry)).toEqual({ index, error: 0.003, triangles: 1 });
  expect(pose.geometry.getAttribute('position').count).toBe(vertices);
  const sit = scene.getObjectByName('pose_sit') as SkinnedMesh;
  expect(farDetailOf(sit.geometry)).toBeUndefined();

  const instance = createInstance({ row: testModel().row, scene, clips, material });
  const drawn = instance.root.getObjectByName('pose_stand') as SkinnedMesh;
  expect(drawn.onBeforeRender).toBe(FAR_HOOKS.onBeforeRender);
  expect(drawn.onAfterRender).toBe(FAR_HOOKS.onAfterRender);
});
