import {
  type CustomTexture,
  type StoreTexture,
  finishes,
  GeneratedImageId,
  measuredRoughness,
  resolveFinish,
} from '@my-home/shared';
import {
  ClampToEdgeWrapping,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  type MeshStandardMaterial,
} from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { batchKey, partItems, type DrawItem } from '../builder/drawList';
import { box, textured } from '../catalog/parts';
import { batches } from '../scene/batches';
import { FinishMaterials, PLACEHOLDERS } from './materials';
import { surfaceUniforms } from './surface';
import { FinishTextures, textureFailed, type TextureEvent } from './textures';

const OAK: StoreTexture = { imageId: 'ai-11111111-1111-4111-8111-111111111111', metres: 0.6 };
const WEAVE = { imageId: 'ai-22222222-2222-4222-8222-222222222222', metres: 0.25 } as const;
const PRINT: CustomTexture = { artwork: 'living-room-print' };

type Answer = { resolve(t: Texture | undefined): void; reject(e: Error): void };

function make(device: 'phone' | 'desktop' = 'desktop') {
  const asked: { imageId: string; size: number }[] = [];
  const files = new Map<string, { resolve(t: Texture): void }>();
  const customs = new Map<string, Answer>();
  const textures = new FinishTextures(
    device,
    (url) => new Promise((resolve) => files.set(url, { resolve })),
    (path) => `/assets/${path}`,
    1000,
    (imageId, size) =>
      new Promise((resolve, reject) => {
        asked.push({ imageId, size });
        customs.set(imageId, { resolve, reject });
      }),
    undefined,
    undefined,
    undefined,
    () => true,
  );
  const events: TextureEvent[] = [];
  textures.subscribe((e) => events.push(e));
  const settle = async () => {
    await Promise.resolve();
    await Promise.resolve();
  };
  return {
    textures,
    materials: new FinishMaterials(textures),
    asked,
    events,
    arrive: async (custom: StoreTexture) => {
      const texture = new Texture();
      customs.get(custom.imageId)!.resolve(texture);
      await settle();
      return texture;
    },
    unavailable: async (custom: StoreTexture) => {
      customs.get(custom.imageId)!.resolve(undefined);
      await settle();
    },
    fail: async (custom: StoreTexture) => {
      customs.get(custom.imageId)!.reject(new Error('offline'));
      await settle();
    },
    file: async (path: string) => {
      const texture = new Texture();
      files.get(`/assets/${path}`)!.resolve(texture);
      await settle();
      return texture;
    },
  };
}

afterEach(() => vi.useRealTimers());

describe('a texture from the image store', () => {
  it('is asked for only once the store says it serves the image, and never when it does not', async () => {
    const asked: string[] = [];
    const answers = new Map<string, (served: boolean) => void>();
    const textures = new FinishTextures(
      'desktop',
      () => Promise.resolve(new Texture()),
      (path) => `/assets/${path}`,
      1000,
      (imageId) => {
        asked.push(imageId);
        return new Promise(() => undefined);
      },
      undefined,
      undefined,
      undefined,
      (imageId) => new Promise<boolean>((resolve) => answers.set(imageId, resolve)),
    );
    textures.requestCustom(OAK);
    textures.requestCustom(WEAVE);
    expect(asked).toEqual([]);
    expect(textures.pending).toBe(0);
    answers.get(WEAVE.imageId)?.(false);
    answers.get(OAK.imageId)?.(true);
    await vi.waitFor(() => expect(asked).toEqual([OAK.imageId]));
    expect(textures.pending).toBe(1);
    textures.requestCustom(WEAVE);
    expect(asked).toEqual([OAK.imageId]);
  });

  it('is asked for once a newer list names it, after the store did not serve it yet', () => {
    const asked: string[] = [];
    const served = new Set<string>();
    const lists = new Set<() => void>();
    const textures = new FinishTextures(
      'desktop',
      () => Promise.resolve(new Texture()),
      (path) => `/assets/${path}`,
      1000,
      (imageId) => {
        asked.push(imageId);
        return new Promise(() => undefined);
      },
      undefined,
      undefined,
      undefined,
      (imageId) => served.has(imageId),
      (listener) => {
        lists.add(listener);
        return () => lists.delete(listener);
      },
    );
    textures.requestCustom(OAK);
    expect(asked).toEqual([]);
    served.add(OAK.imageId);
    for (const list of lists) list();
    expect(asked).toEqual([OAK.imageId]);
    expect(textures.pending).toBe(1);
    textures.dispose();
    expect(lists.size).toBe(0);
  });

  it('is asked for once per image, at the size of the device', () => {
    const phone = make('phone');
    phone.textures.requestCustom(OAK);
    phone.textures.requestCustom(OAK);
    expect(phone.asked).toEqual([{ imageId: OAK.imageId, size: 512 }]);
    expect(phone.textures.pending).toBe(1);
    const desktop = make('desktop');
    desktop.textures.requestCustom(OAK);
    expect(desktop.asked).toEqual([{ imageId: OAK.imageId, size: 1024 }]);
  });

  it('repeats every `metres`, as a colour', async () => {
    const { textures, arrive } = make();
    textures.requestCustom(OAK);
    expect(textures.custom(OAK)).toBeUndefined();
    const texture = await arrive(OAK);
    expect(textures.custom(OAK)).toBe(texture);
    expect(texture.wrapS).toBe(RepeatWrapping);
    expect(texture.wrapT).toBe(RepeatWrapping);
    expect(texture.repeat.x).toBeCloseTo(1 / 0.6, 12);
    expect(texture.repeat.y).toBeCloseTo(-1 / 0.6, 12);
    expect(texture.colorSpace).toBe(SRGBColorSpace);
    expect(texture.anisotropy).toBe(8);
    expect(textures.counts()).toEqual({ loaded: 1, failed: 0, pending: 0 });
  });

  it('a committed artwork comes from its file at the size of the device, never from the store, drawn once and upright', async () => {
    const loaded: string[] = [];
    const custom: string[] = [];
    const artwork = (device: 'phone' | 'desktop', files: string[]) =>
      new FinishTextures(
        device,
        async (url) => {
          loaded.push(url);
          return new Texture();
        },
        (path) => `/assets/${path}`,
        1000,
        async (imageId) => {
          custom.push(imageId);
          return undefined;
        },
        () => true,
        [],
        (file) => (files.includes(file) ? `/assets/artworks/${file}` : undefined),
      );
    const desktop = artwork('desktop', ['living-room-print-1024.webp']);
    desktop.requestCustom(PRINT);
    await vi.waitFor(() => expect(desktop.custom(PRINT)).toBeDefined());
    const texture = desktop.custom(PRINT);
    expect(texture).toBeInstanceOf(Texture);
    expect([texture?.wrapS, texture?.wrapT]).toEqual([ClampToEdgeWrapping, ClampToEdgeWrapping]);
    expect([texture?.repeat.x, texture?.repeat.y]).toEqual([1, -1]);
    expect([texture?.offset.x, texture?.offset.y]).toEqual([0, 1]);
    expect(texture?.colorSpace).toBe(SRGBColorSpace);
    expect(loaded).toEqual(['/assets/artworks/living-room-print-1024.webp']);
    expect(custom).toEqual([]);
    const phone = artwork('phone', ['living-room-print-512.webp']);
    phone.requestCustom(PRINT);
    await vi.waitFor(() => expect(phone.counts().pending).toBe(0));
    expect(loaded.at(-1)).toBe('/assets/artworks/living-room-print-512.webp');

    const without = artwork('desktop', []);
    without.requestCustom(PRINT);
    await vi.waitFor(() => expect(without.counts().pending).toBe(0));
    expect(without.custom(PRINT)).toBeUndefined();
    expect(without.counts()).toEqual({ loaded: 0, failed: 0, pending: 0 });
    expect(custom).toEqual([]);
  });

  it('that the store does not serve is no failure: missing or in the trash there', async () => {
    const { textures, unavailable, events } = make();
    textures.requestCustom(OAK);
    await unavailable(OAK);
    expect(events).toHaveLength(1);
    expect(textureFailed(events[0]!)).toBe(false);
    expect(textures.custom(OAK)).toBeUndefined();
    expect(textures.counts()).toEqual({ loaded: 0, failed: 0, pending: 0 });
  });

  it('that cannot be fetched is a failure like a finish file', async () => {
    const { textures, fail, events } = make();
    textures.requestCustom(OAK);
    await fail(OAK);
    expect(textureFailed(events[0]!)).toBe(true);
    expect(textures.counts()).toEqual({ loaded: 0, failed: 1, pending: 0 });
  });

  it('that takes too long is given up', async () => {
    vi.useFakeTimers();
    const { textures } = make();
    textures.requestCustom(OAK);
    await vi.advanceTimersByTimeAsync(1001);
    expect(textures.counts()).toEqual({ loaded: 0, failed: 1, pending: 0 });
  });
});

const tint = (material: MeshStandardMaterial) => surfaceUniforms(material)?.surfaceVertexTint.value;

const programInputs = (material: MeshStandardMaterial) => ({
  version: material.version,
  key: material.customProgramCacheKey(),
  vertexColors: material.vertexColors,
  transparent: material.transparent,
  side: material.side,
  defines: { ...material.defines },
  maps: [material.map, material.normalMap, material.roughnessMap, material.emissiveMap].map(
    (map) => map !== null,
  ),
});

describe('a material with a texture from the image store', () => {
  it('keeps its shader program when the texture arrives: the same inputs, no recompile asked for', async () => {
    for (const finish of ['paint.plain', 'tile.oak-look']) {
      const { materials, textures, arrive } = make();
      const material = materials.material(finish, undefined, undefined, OAK);
      const before = programInputs(material);
      textures.requestCustom(OAK);
      await arrive(OAK);
      expect(programInputs(material), finish).toEqual(before);
      expect(tint(material), finish).toBe(0);
    }
  });

  it('shows the finish until the texture arrives, then the texture untinted', async () => {
    const { materials, textures, arrive, file } = make();
    const material = materials.material('tile.oak-look', undefined, undefined, OAK);
    textures.request('tile.oak-look');
    textures.requestCustom(OAK);
    const color = await file('tile-oak-look/color-1024.webp');
    expect(material.map).toBe(color);
    expect(tint(material)).toBe(1);
    const texture = await arrive(OAK);
    expect(material.map).toBe(texture);
    expect(material.normalMap).toBe(PLACEHOLDERS.normal);
    expect(material.roughnessMap).toBe(PLACEHOLDERS.roughness);
    expect(tint(material)).toBe(0);
    await file('tile-oak-look/normal-1024.webp');
    expect(material.map).toBe(texture);
    expect(material.normalMap).toBe(PLACEHOLDERS.normal);
  });

  it('draws the roughness its set measures on average, on a phone and a desktop alike', async () => {
    const oak = finishes.get('tile.oak-look');
    const mean = measuredRoughness['tile-oak-look']?.mean;
    if (!oak || mean === undefined) throw new Error('the library has the oak-look floor');
    for (const device of ['phone', 'desktop'] as const) {
      const { materials, textures, arrive } = make(device);
      const material = materials.material('tile.oak-look', undefined, undefined, OAK);
      textures.requestCustom(OAK);
      await arrive(OAK);
      expect(material.roughness, device).toBeCloseTo(oak.roughness * mean, 12);
      expect(surfaceUniforms(material)?.surfaceRoughness.value.toArray(), device).toEqual([
        1, 0, 1,
      ]);
    }
  });

  it('leaves the same finish without the texture alone', async () => {
    const { materials, textures, arrive } = make();
    const plain = materials.material('tile.oak-look');
    const custom = materials.material('tile.oak-look', undefined, undefined, OAK);
    const other = materials.material('tile.oak-look', undefined, undefined, WEAVE);
    expect(new Set([plain, custom, other]).size).toBe(3);
    textures.requestCustom(OAK);
    const texture = await arrive(OAK);
    expect(custom.map).toBe(texture);
    expect(plain.map).toBe(PLACEHOLDERS.color);
    expect(tint(plain)).toBe(1);
    expect(other.map).toBe(PLACEHOLDERS.color);
  });

  it('keeps the finish when the store does not serve the texture', async () => {
    const { materials, textures, unavailable, file } = make();
    const material = materials.material('tile.oak-look', undefined, undefined, OAK);
    textures.request('tile.oak-look');
    textures.requestCustom(OAK);
    await unavailable(OAK);
    const color = await file('tile-oak-look/color-1024.webp');
    expect(material.map).toBe(color);
    expect(tint(material)).toBe(1);
  });

  it('gives a plain finish a map to put the texture in', async () => {
    const { materials, textures, arrive } = make();
    const material = materials.material('paint.plain', undefined, undefined, OAK);
    expect(material.map).toBe(PLACEHOLDERS.color);
    expect(material.normalMap).toBeNull();
    textures.requestCustom(OAK);
    const texture = await arrive(OAK);
    expect(material.map).toBe(texture);
    expect(material.normalMap).toBeNull();
  });

  it('is made with a texture that is already here', async () => {
    const { materials, textures, arrive } = make();
    textures.requestCustom(OAK);
    const texture = await arrive(OAK);
    const material = materials.material('paint.plain', undefined, undefined, OAK);
    expect(material.map).toBe(texture);
    expect(tint(material)).toBe(0);
  });

  it('keeps the vertex colours of a see-through material: they hold its opacity', async () => {
    const { materials, textures, arrive } = make();
    const glass = materials.material('paint.plain', { transparent: true }, undefined, OAK);
    textures.requestCustom(OAK);
    const texture = await arrive(OAK);
    expect(glass.map).toBe(texture);
    expect(tint(glass)).toBe(1);
  });
});

describe('a drawn thing with a texture from the image store', () => {
  const group = { kind: 'placement', id: 'p' } as const;
  const part = (material: Parameters<typeof box>[4]) =>
    partItems([box([0, 0.5, 0], [1, 1, 1], '#806040', 'body', material)], 'p', group)[0]!;

  it('a part carries it, with or without a finish, and is batched apart with texture coordinates', () => {
    const plain = part(undefined);
    const fabric = part({ finish: 'fabric.weave', texture: WEAVE });
    const bare = part({ texture: WEAVE });
    expect(plain.texture).toBeUndefined();
    expect(fabric).toMatchObject({ finish: 'fabric.weave', texture: WEAVE });
    expect(bare).toMatchObject({ finish: 'part', texture: WEAVE });
    expect(batchKey(bare)).not.toBe(batchKey(plain));
    expect(batchKey(part({ finish: 'fabric.weave' }))).not.toBe(batchKey(fabric));
    const [without, withTexture] = [batches([plain])[0]!, batches([bare])[0]!];
    expect(without.geometry.getAttribute('uv')).toBeUndefined();
    expect(withTexture.geometry.getAttribute('uv')).toBeDefined();
    expect(withTexture.texture).toEqual(WEAVE);
  });

  it('a piece puts the texture of its placement on the parts it covers', () => {
    const values = { textureImageId: WEAVE.imageId, textureMetres: WEAVE.metres };
    expect(textured({ finish: 'fabric.weave' }, values)).toEqual({
      finish: 'fabric.weave',
      texture: WEAVE,
    });
    const fabric = { finish: 'fabric.weave' };
    expect(textured(fabric, {})).toBe(fabric);
    expect(textured(fabric, { textureImageId: WEAVE.imageId })).toBe(fabric);
  });

  it('a surface takes it from its finish use', () => {
    const finish = resolveFinish(
      {
        finish: 'tile.oak-look',
        textureImageId: GeneratedImageId.parse(OAK.imageId),
        textureMetres: OAK.metres,
        source: 'estimated-from-photo',
      },
      { finish: 'floor.neutral' },
    );
    expect(finish.texture).toEqual(OAK);
    const item: DrawItem = {
      id: 'floor',
      group: { kind: 'level', levelId: 'l' },
      shape: { kind: 'box', size: [1, 1, 1] },
      matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      finish: finish.finish,
      tint: finish.tint,
      texture: finish.texture!,
      castShadow: true,
      receiveShadow: true,
      closed: true,
    };
    expect(batches([item])[0]!.texture).toEqual(OAK);
  });
});
