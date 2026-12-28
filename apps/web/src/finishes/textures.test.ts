import { deviceTextureFiles, finishes, TEXTURE_SIZES, type DeviceClass } from '@my-home/shared';
import { NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { finishMaterials, FinishMaterials, PLACEHOLDERS, releaseOtherDevices } from './materials';
import { TextureHttpError } from './textureErrors';
import { ANISOTROPY, FinishTextures, type TextureEvent } from './textures';
import { textureUrl } from './urls';

const textured = finishes.finishes.filter((f) => f.texture);

async function ticks(count = 8) {
  for (let i = 0; i < count; i++) await Promise.resolve();
}

function fake(device: DeviceClass) {
  const requests: string[] = [];
  const waiting = new Map<string, { resolve(t: Texture): void; reject(e: Error): void }>();
  const textures = new FinishTextures(
    device,
    (url) =>
      new Promise((resolve, reject) => {
        requests.push(url);
        waiting.set(url, { resolve, reject });
      }),
    (path) => `/assets/${path}`,
    1000,
  );
  const events: TextureEvent[] = [];
  textures.subscribe((e) => events.push(e));
  return {
    textures,
    requests,
    events,
    arrive: async (path: string) => {
      const texture = new Texture();
      waiting.get(`/assets/${path}`)!.resolve(texture);
      await ticks();
      return texture;
    },
    fail: async (path: string) => {
      waiting.get(`/assets/${path}`)!.reject(new Error('404'));
      await ticks();
    },
  };
}

afterEach(() => vi.useRealTimers());

describe('the texture loader', () => {
  it('a phone requests the 512 px colour and normal maps of each set, and never a 1024 px file', () => {
    const { textures, requests } = fake('phone');
    for (const finish of finishes.finishes) textures.request(finish.id);
    expect(requests).toHaveLength(27);
    expect(requests.every((url) => url.endsWith('-512.webp'))).toBe(true);
    expect(requests.some((url) => url.includes('1024') || url.includes('roughness'))).toBe(false);
    expect(new Set(requests).size).toBe(requests.length);
  });

  it('a desktop requests the 1024 px maps with the roughness maps, and never a 512 px file', () => {
    const { textures, requests } = fake('desktop');
    for (const finish of finishes.finishes) textures.request(finish.id);
    expect(requests).toHaveLength(34);
    expect(requests.every((url) => url.endsWith('-1024.webp'))).toBe(true);
    expect(requests.some((url) => url.includes('512'))).toBe(false);
    expect(requests.filter((url) => url.includes('roughness'))).toHaveLength(7);
  });

  it.each(['phone', 'desktop'] as const)(
    'a %s requests exactly one size of every set',
    (device) => {
      const { textures, requests } = fake(device);
      for (const finish of textured) textures.request(finish.id);
      for (const finish of textured) {
        const own = requests.filter((url) => url.startsWith(`/assets/${finish.texture!.id}/`));
        expect(own, finish.id).toEqual(
          deviceTextureFiles(finish, device).map((f) => `/assets/${f.path}`),
        );
        expect(new Set(own.map((url) => /-(\d+)\.webp$/.exec(url)![1])).size, finish.id).toBe(1);
      }
    },
  );

  it('asks once however often a finish is drawn, and only when it is drawn', () => {
    const { textures, requests } = fake('phone');
    expect(requests).toEqual([]);
    textures.request('grass.lawn');
    textures.request('grass.lawn');
    expect(requests).toEqual([
      '/assets/grass-lawn/color-512.webp',
      '/assets/grass-lawn/normal-512.webp',
    ]);
  });

  it('asks for nothing for a plain finish, a part’s finish or an unknown one', () => {
    const { textures, requests } = fake('desktop');
    for (const id of ['paint.plain', 'floor.neutral', 'shell.neutral', 'part', 'wood.gone']) {
      textures.request(id);
    }
    expect(requests).toEqual([]);
    expect(textures.pending).toBe(0);
  });

  it('sets a file up to repeat every `tileSize` metres, in its colour space: sRGB colour, linear relief and roughness', async () => {
    const { textures, arrive, events } = fake('desktop');
    textures.request('tile.oak-look');
    expect(textures.pending).toBe(3);
    const color = await arrive('tile-oak-look/color-1024.webp');
    const normal = await arrive('tile-oak-look/normal-1024.webp');
    expect(textures.counts()).toEqual({ loaded: 2, failed: 0, pending: 1 });
    const roughness = await arrive('tile-oak-look/roughness-1024.webp');
    expect(color.colorSpace).toBe(SRGBColorSpace);
    expect(normal.colorSpace).toBe(NoColorSpace);
    expect(roughness.colorSpace).toBe(NoColorSpace);
    for (const texture of [color, normal, roughness]) {
      expect(texture.wrapS).toBe(RepeatWrapping);
      expect(texture.wrapT).toBe(RepeatWrapping);
      expect(texture.repeat.x).toBeCloseTo(1 / 1.807, 12);
      expect(texture.repeat.y).toBeCloseTo(-1 / 1.828, 12);
    }
    expect(textures.maps('tile.oak-look')).toEqual({ color, normal, roughness });
    expect(events.map((e) => 'map' in e && e.map)).toEqual(['color', 'normal', 'roughness']);
    expect(textures.counts()).toEqual({ loaded: 3, failed: 0, pending: 0 });
  });

  it('filters every file at 8× anisotropy on a desktop and 4× on a phone', async () => {
    expect(ANISOTROPY).toEqual({ desktop: 8, phone: 4 });
    for (const device of ['desktop', 'phone'] as const) {
      const { textures, arrive } = fake(device);
      textures.request('tile.oak-look');
      const size = TEXTURE_SIZES[device];
      const color = await arrive(`tile-oak-look/color-${size}.webp`);
      const normal = await arrive(`tile-oak-look/normal-${size}.webp`);
      expect([color.anisotropy, normal.anisotropy], device).toEqual([
        ANISOTROPY[device],
        ANISOTROPY[device],
      ]);
    }
  });

  it('repeats a finish with a tile height at its own size up the wall', async () => {
    const { textures, arrive } = fake('phone');
    textures.request('tile.light-20x50');
    const color = await arrive('tile-light-60/color-512.webp');
    expect(color.repeat.x).toBeCloseTo(1 / 2, 12);
    expect(color.repeat.y).toBeCloseTo(-1 / 0.8, 12);
  });

  it('fetches a file two finishes share once: the second draws the same image at its own repeat and counts no file', async () => {
    const { textures, requests, arrive } = fake('phone');
    textures.request('tile.light-60');
    textures.request('tile.light-20x50');
    expect(requests).toEqual([
      '/assets/tile-light-60/color-512.webp',
      '/assets/tile-light-60/normal-512.webp',
    ]);
    expect(textures.pending).toBe(4);
    const color = await arrive('tile-light-60/color-512.webp');
    await arrive('tile-light-60/normal-512.webp');
    const [square, flat] = [textures.maps('tile.light-60'), textures.maps('tile.light-20x50')];
    expect(square.color).toBe(color);
    expect(flat.color).not.toBe(color);
    expect(flat.color?.source).toBe(color.source);
    expect(flat.color?.version).toBeGreaterThan(0);
    expect(square.color?.repeat.toArray()).toEqual([1 / 2.4, -1 / 2.4]);
    expect(flat.color?.repeat.toArray()).toEqual([1 / 2, -1 / 0.8]);
    expect(flat.normal?.colorSpace).toBe(NoColorSpace);
    expect(textures.counts()).toEqual({ loaded: 2, failed: 0, pending: 0 });
  });

  it('a shared file that fails is reported for both finishes and counted once', async () => {
    const { textures, fail, events } = fake('phone');
    textures.request('tile.light-20x50');
    textures.request('tile.light-60');
    await fail('tile-light-60/color-512.webp');
    expect(events.map((e) => 'finish' in e && [e.finish, e.texture])).toEqual([
      ['tile.light-20x50', undefined],
      ['tile.light-60', undefined],
    ]);
    expect(textures.counts()).toEqual({ loaded: 0, failed: 1, pending: 2 });
  });

  it('a file that fails is reported without a texture, and the others still arrive', async () => {
    const { textures, arrive, fail, events } = fake('phone');
    textures.request('grass.lawn');
    await fail('grass-lawn/color-512.webp');
    const normal = await arrive('grass-lawn/normal-512.webp');
    expect(events).toEqual([
      { finish: 'grass.lawn', map: 'color' },
      { finish: 'grass.lawn', map: 'normal', texture: normal },
    ]);
    expect(textures.maps('grass.lawn')).toEqual({ normal });
    expect(textures.counts()).toEqual({ loaded: 1, failed: 1, pending: 0 });
    textures.request('grass.lawn');
    expect(textures.pending).toBe(0);
  });

  it('a file that never answers counts as failed after the time limit', async () => {
    vi.useFakeTimers();
    const { textures, events } = fake('phone');
    textures.request('soil.plain');
    await vi.advanceTimersByTimeAsync(1001);
    expect(events).toEqual([
      { finish: 'soil.plain', map: 'color' },
      { finish: 'soil.plain', map: 'normal' },
    ]);
    expect(textures.pending).toBe(0);
  });

  it('knows a hashed URL for every file of the library', () => {
    for (const finish of textured) {
      for (const device of ['phone', 'desktop'] as const) {
        for (const file of deviceTextureFiles(finish, device)) {
          expect(textureUrl(file.path), file.path).toMatch(/\.webp$/);
        }
      }
    }
    expect(textureUrl('grass-lawn/color-2048.webp')).toBeUndefined();
  });

  it('a web test that would fetch a texture fails instead of loading it', async () => {
    const real = new FinishTextures('phone');
    const events: TextureEvent[] = [];
    real.subscribe((e) => events.push(e));
    const fetched = vi.spyOn(globalThis, 'fetch');
    real.request('grass.lawn');
    await vi.waitFor(() => expect(real.pending).toBe(0));
    expect(events.map((e) => e.texture)).toEqual([undefined, undefined]);
    expect(fetched).not.toHaveBeenCalled();
    fetched.mockRestore();
  });
});

describe('the materials of finishes', () => {
  const make = (device: DeviceClass) => {
    const loader = fake(device);
    return { ...loader, materials: new FinishMaterials(loader.textures) };
  };

  it('a textured finish holds a 1 x 1 placeholder in every map slot until its files arrive', () => {
    const { materials } = make('desktop');
    const material = materials.material('tile.oak-look');
    expect(material.map).toBe(PLACEHOLDERS.color);
    expect(material.normalMap).toBe(PLACEHOLDERS.normal);
    expect(material.roughnessMap).toBe(PLACEHOLDERS.roughness);
    for (const placeholder of Object.values(PLACEHOLDERS)) {
      const image = placeholder.image as { width: number; height: number };
      expect([image.width, image.height]).toEqual([1, 1]);
    }
    expect(material.vertexColors).toBe(true);
  });

  it('an arriving file swaps the texture and nothing a shader program depends on', async () => {
    const { materials, textures, arrive } = make('desktop');
    const single = materials.material('tile.oak-look');
    const double = materials.material('tile.oak-look', { doubleSided: true });
    expect(double).not.toBe(single);
    textures.request('tile.oak-look');
    const versions = [single.version, double.version];
    const color = await arrive('tile-oak-look/color-1024.webp');
    const roughness = await arrive('tile-oak-look/roughness-1024.webp');
    for (const material of [single, double]) {
      expect(material.map).toBe(color);
      expect(material.roughnessMap).toBe(roughness);
      expect(material.normalMap).toBe(PLACEHOLDERS.normal);
    }
    expect([single.version, double.version]).toEqual(versions);
  });

  it('a failed file leaves the finish on its tint: the placeholder stays', async () => {
    const { materials, textures, fail } = make('phone');
    const material = materials.material('grass.lawn');
    textures.request('grass.lawn');
    await fail('grass-lawn/color-512.webp');
    await fail('grass-lawn/normal-512.webp');
    expect(material.map).toBe(PLACEHOLDERS.color);
    expect(material.normalMap).toBe(PLACEHOLDERS.normal);
  });

  it('every textured finish of a device has the same slots, whatever maps its set has', () => {
    for (const device of ['phone', 'desktop'] as const) {
      const { materials } = make(device);
      for (const finish of textured) {
        const material = materials.material(finish.id);
        expect(material.map, finish.id).not.toBeNull();
        expect(material.normalMap, finish.id).not.toBeNull();
        expect(material.roughnessMap !== null, `${finish.id} on a ${device}`).toBe(
          device === 'desktop',
        );
      }
    }
  });

  it('a relief-only finish keeps the white placeholder as its colour', async () => {
    const { materials, textures, arrive } = make('phone');
    const material = materials.material('render.facade');
    textures.request('render.facade');
    const normal = await arrive('render-facade/normal-512.webp');
    expect(material.normalMap).toBe(normal);
    expect(material.map).toBe(PLACEHOLDERS.color);
  });

  it('a plain finish has no map, and the roughness and metalness of its definition', () => {
    const { materials } = make('desktop');
    const paint = materials.material('paint.plain');
    expect([paint.map, paint.normalMap, paint.roughnessMap]).toEqual([null, null, null]);
    expect(paint.roughness).toBe(finishes.get('paint.plain')?.roughness);
    expect(materials.material('metal.brushed').metalness).toBe(1);
  });

  it('is one material per finish and way of drawing, made with the files already here', async () => {
    const { materials, textures, arrive } = make('phone');
    textures.request('soil.plain');
    const color = await arrive('soil-plain/color-512.webp');
    const material = materials.material('soil.plain');
    expect(material.map).toBe(color);
    expect(materials.material('soil.plain')).toBe(material);
    const glass = materials.material('paint.plain', { transparent: true, depthWrite: false });
    expect(glass.transparent).toBe(true);
    expect(glass.depthWrite).toBe(false);
    expect(glass).not.toBe(materials.material('paint.plain'));
  });

  it('frees the other device class when the layout changes, and a file that arrives after', async () => {
    const { materials, textures, arrive } = make('desktop');
    const material = materials.material('tile.oak-look');
    textures.request('tile.oak-look');
    const color = await arrive('tile-oak-look/color-1024.webp');
    const freed: string[] = [];
    color.addEventListener('dispose', () => freed.push('color'));
    material.addEventListener('dispose', () => freed.push('material'));
    materials.dispose();
    expect(freed.sort()).toEqual(['color', 'material']);
    const late = await arrive('tile-oak-look/normal-1024.webp');
    expect(textures.maps('tile.oak-look')).toEqual({});
    expect(material.normalMap).toBe(PLACEHOLDERS.normal);
    expect(late.version).toBe(0);

    const phone = finishMaterials('phone');
    const desktop = finishMaterials('desktop');
    releaseOtherDevices('phone');
    expect(finishMaterials('phone')).toBe(phone);
    expect(finishMaterials('desktop')).not.toBe(desktop);
    expect(finishMaterials('desktop').material('grass.lawn').map).toBe(PLACEHOLDERS.color);
  });

  it('is one set per device class for the visit', () => {
    expect(finishMaterials('phone')).toBe(finishMaterials('phone'));
    expect(finishMaterials('phone')).not.toBe(finishMaterials('desktop'));
    expect(finishMaterials('desktop').device).toBe('desktop');
  });
});

describe('a texture whose first request fails on the way', () => {
  function flaky(error: () => Error, times: number) {
    const urls: string[] = [];
    const tries = new Map<string, number>();
    const textures = new FinishTextures(
      'phone',
      (url) => {
        urls.push(url);
        const tried = (tries.get(url) ?? 0) + 1;
        tries.set(url, tried);
        return tried <= times ? Promise.reject(error()) : Promise.resolve(new Texture());
      },
      (path) => `/assets/${path}`,
      1000,
      undefined,
      undefined,
      [5, 5],
    );
    return { textures, urls };
  }

  const settled = async (textures: FinishTextures) => {
    for (let i = 0; i < 20 && textures.pending > 0; i++) await vi.advanceTimersByTimeAsync(5);
  };

  it('is asked again after a network error and arrives', async () => {
    vi.useFakeTimers();
    const { textures, urls } = flaky(() => new TypeError('Failed to fetch'), 1);
    textures.request('soil.plain');
    await settled(textures);
    expect(textures.counts()).toEqual({ loaded: 2, failed: 0, pending: 0 });
    expect(urls.length).toBe(4);
  });

  it('is asked again after a server error, twice at most', async () => {
    vi.useFakeTimers();
    const busy = () => new TextureHttpError('/assets/x', 503);
    const twice = flaky(busy, 2);
    twice.textures.request('soil.plain');
    await settled(twice.textures);
    expect(twice.textures.counts()).toEqual({ loaded: 2, failed: 0, pending: 0 });
    const down = flaky(busy, 3);
    down.textures.request('soil.plain');
    await settled(down.textures);
    expect(down.textures.counts()).toEqual({ loaded: 0, failed: 2, pending: 0 });
    expect(down.urls.length).toBe(6);
  });

  it('is not asked again when the file is missing', async () => {
    vi.useFakeTimers();
    const { textures, urls } = flaky(() => new TextureHttpError('/assets/x', 404), 1);
    textures.request('soil.plain');
    await settled(textures);
    expect(textures.counts()).toEqual({ loaded: 0, failed: 2, pending: 0 });
    expect(urls.length).toBe(2);
  });
});

describe('textures handed over one at a time, at the pace of their uploads', () => {
  const paced = (device: DeviceClass) => {
    const loader = fake(device);
    const uploaded: Texture[] = [];
    const waiting = vi.fn();
    const unpaced = loader.textures.pace({ waiting, upload: (texture) => uploaded.push(texture) });
    return { ...loader, uploaded, waiting, unpaced };
  };

  it('holds what arrives until the pacer takes it, and the view waits for it', async () => {
    const { textures, arrive, events, waiting } = paced('phone');
    textures.request('grass.lawn');
    await arrive('grass-lawn/color-512.webp');
    expect(waiting).toHaveBeenCalledOnce();
    expect(events).toEqual([]);
    expect(textures.maps('grass.lawn')).toEqual({});
    expect(textures.counts()).toEqual({ loaded: 0, failed: 0, pending: 2 });
  });

  it('uploads one texture a turn, with the failures that came before it', async () => {
    const { textures, arrive, fail, events, uploaded } = paced('desktop');
    textures.request('tile.oak-look');
    await fail('tile-oak-look/color-1024.webp');
    const normal = await arrive('tile-oak-look/normal-1024.webp');
    const roughness = await arrive('tile-oak-look/roughness-1024.webp');
    expect(textures.handOverNext()).toBe(true);
    expect(uploaded).toEqual([normal]);
    expect(events).toEqual([
      { finish: 'tile.oak-look', map: 'color' },
      { finish: 'tile.oak-look', map: 'normal', texture: normal },
    ]);
    expect(textures.maps('tile.oak-look')).toEqual({ normal });
    expect(textures.counts()).toEqual({ loaded: 1, failed: 1, pending: 1 });
    expect(textures.handOverNext()).toBe(false);
    expect(uploaded).toEqual([normal, roughness]);
    expect(textures.counts()).toEqual({ loaded: 2, failed: 1, pending: 0 });
    expect(textures.handOverNext()).toBe(false);
    expect(uploaded).toHaveLength(2);
  });

  it('hands over failures alone without an upload, so a frame never waits for a file that failed', async () => {
    const { textures, fail, events, uploaded } = paced('phone');
    textures.request('grass.lawn');
    await fail('grass-lawn/color-512.webp');
    await fail('grass-lawn/normal-512.webp');
    expect(textures.handOverNext()).toBe(false);
    expect(uploaded).toEqual([]);
    expect(events).toHaveLength(2);
    expect(textures.pending).toBe(0);
  });

  it('hands a file two finishes share to each in its own turn, the second the same image', async () => {
    const { textures, arrive, uploaded } = paced('phone');
    textures.request('tile.light-60');
    textures.request('tile.light-20x50');
    const color = await arrive('tile-light-60/color-512.webp');
    textures.handOverNext();
    expect(uploaded).toEqual([color]);
    expect(textures.maps('tile.light-20x50')).toEqual({});
    textures.handOverNext();
    expect(uploaded[1]?.source).toBe(color.source);
    expect(textures.maps('tile.light-20x50').color).toBe(uploaded[1]);
  });

  it('hands everything over at once when its pacer stops, and later files as they arrive', async () => {
    const { textures, arrive, events, uploaded, unpaced } = paced('phone');
    textures.request('grass.lawn');
    await arrive('grass-lawn/color-512.webp');
    await arrive('grass-lawn/normal-512.webp');
    unpaced();
    expect(events).toHaveLength(2);
    expect(uploaded).toEqual([]);
    expect(textures.pending).toBe(0);
    textures.request('soil.plain');
    const color = await arrive('soil-plain/color-512.webp');
    expect(textures.maps('soil.plain')).toEqual({ color });
  });

  it('asks the pacer that takes over for a turn, and the end of the old one hands nothing over', async () => {
    const { textures, arrive, events, unpaced } = paced('phone');
    textures.request('grass.lawn');
    await arrive('grass-lawn/color-512.webp');
    const waiting = vi.fn();
    textures.pace({ waiting, upload: () => undefined });
    expect(waiting).toHaveBeenCalledOnce();
    unpaced();
    expect(events).toEqual([]);
    textures.handOverNext();
    expect(events).toHaveLength(1);
  });

  it('frees a texture still waiting for its turn when the set is freed', async () => {
    const { textures, arrive, events } = paced('desktop');
    textures.request('tile.oak-look');
    const color = await arrive('tile-oak-look/color-1024.webp');
    const freed = vi.fn();
    color.addEventListener('dispose', freed);
    textures.dispose();
    expect(freed).toHaveBeenCalledOnce();
    expect(textures.handOverNext()).toBe(false);
    expect(events).toEqual([]);
  });
});
