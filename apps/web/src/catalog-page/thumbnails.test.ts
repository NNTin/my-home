import { Blob as NodeBlob } from 'node:buffer';
import { catalog, defaultParams } from '@my-home/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { box } from '../catalog/parts';
import { pass, fakeTime } from '../test/time';
import { partBatches } from '../scene/PartsMesh';
import { previewParts, thumbnailParts } from './preview';
import { cacheStorageStore, memoryStore } from './thumbnail-cache';
import { createThumbnails, hashParts, thumbnailKey, typeThumbnailParts } from './thumbnail-keys';
import { createThumbnailer } from './thumbnails';

fakeTime();

vi.mock('./renderThumbnail', () => ({ renderThumbnail: vi.fn(), THUMBNAIL_SIZE: 256 }));

const bed = catalog.get('furniture.bed')!;

describe('thumbnail cache key', () => {
  it('is thumb:<typeId>:<hash of the parts>', () => {
    const parts = previewParts(bed);
    expect(thumbnailKey(bed.id, parts)).toMatch(/^thumb:furniture\.bed:[0-9a-f]{8}$/);
    expect(thumbnailKey(bed.id, previewParts(bed))).toBe(thumbnailKey(bed.id, parts));
  });

  it('changes when the parts change', () => {
    const parts = previewParts(bed);
    const wider = previewParts(bed, { ...defaultParams(bed), width: 1.8 });
    expect(hashParts(wider)).not.toBe(hashParts(parts));
    const recoloured = parts.map((p, i) => (i === 0 ? { ...p, color: '#000000' } : p));
    expect(hashParts(recoloured)).not.toBe(hashParts(parts));
    const tilted = parts.map((p, k) => (k === 0 ? { ...p, rotationX: 0.2 } : p));
    expect(hashParts(tilted)).not.toBe(hashParts(parts));
    expect(hashParts(tilted.map((p, k) => (k === 0 ? { ...p, rotationX: 0.3 } : p)))).not.toBe(
      hashParts(tilted),
    );
  });

  it('every type has parts to draw', () => {
    for (const type of catalog.types) expect(previewParts(type).length, type.id).toBeGreaterThan(0);
  });
});

describe('createThumbnails', () => {
  const parts = [box([0, 0.5, 0], [1, 1, 1], '#ffffff', 'body')];
  const other = [box([0, 0.5, 0], [2, 1, 1], '#ffffff', 'body')];
  const partsOf = (typeId: string) => Promise.resolve(typeId === 'b.x' ? other : parts);

  it('renders one at a time, and answers a design it has kept from the store', async () => {
    let running = 0;
    let most = 0;
    const render = vi.fn(async () => {
      most = Math.max(most, ++running);
      await pass(5);
      running--;
      return new Blob(['x'], { type: 'image/png' });
    });
    const store = memoryStore();
    const put = vi.spyOn(store, 'put');
    const thumbs = createThumbnails({ store, partsOf, render });
    await Promise.all([thumbs.get('a.x'), thumbs.get('b.x')]);
    expect(most).toBe(1);
    expect(render).toHaveBeenCalledTimes(2);
    expect(put.mock.calls.map(([key]) => key)).toEqual([
      thumbnailKey('a.x', parts),
      thumbnailKey('b.x', other),
    ]);

    const again = createThumbnails({ store, partsOf, render });
    expect(await (await again.get('a.x')).text()).toBe('x');
    expect(render).toHaveBeenCalledTimes(2);
  });

  it('carries on after a failed render', async () => {
    const render = vi
      .fn()
      .mockRejectedValueOnce(new Error('no WebGL'))
      .mockResolvedValue(new Blob(['x']));
    const thumbs = createThumbnails({ store: memoryStore(), partsOf, render });
    await expect(thumbs.get('a.x')).rejects.toThrow('no WebGL');
    await expect(thumbs.get('b.x')).resolves.toBeInstanceOf(Blob);
  });

  it('fails for a type the catalogue does not have, and renders nothing', async () => {
    const render = vi.fn();
    const thumbs = createThumbnails({
      store: memoryStore(),
      partsOf: (typeId) => Promise.resolve(typeThumbnailParts(typeId)),
      render,
    });
    await expect(thumbs.get('furniture.throne')).rejects.toThrow('furniture.throne');
    expect(render).not.toHaveBeenCalled();
  });
});

describe('createThumbnailer', () => {
  it('asks for each type once, and gives every card of it the same picture', async () => {
    const thumbnail = vi.fn((typeId: string) => Promise.resolve(new Blob([typeId])));
    let n = 0;
    const thumbs = createThumbnailer({ thumbnail, toUrl: () => `blob:${++n}` });
    const urls = await Promise.all([thumbs.get('a.x'), thumbs.get('b.x'), thumbs.get('a.x')]);
    expect(urls).toEqual(['blob:1', 'blob:2', 'blob:1']);
    expect(thumbnail.mock.calls).toEqual([['a.x'], ['b.x']]);
  });
});

describe('cacheStorageStore', () => {
  function stubCaches() {
    const entries = new Map<string, Response>();
    const cache = {
      match: (url: string) => Promise.resolve(entries.get(url)?.clone()),
      put: (url: string, response: Response) => Promise.resolve(void entries.set(url, response)),
      keys: () => Promise.resolve([...entries.keys()].map((url) => new Request(url))),
      delete: (request: Request) => Promise.resolve(entries.delete(request.url)),
    };
    const keys = vi.spyOn(cache, 'keys');
    vi.stubGlobal('caches', { open: () => Promise.resolve(cache) });
    return Object.assign(entries, { listings: () => keys.mock.calls.length });
  }
  const names = (entries: Map<string, Response>) =>
    [...entries.keys()].map((url) => decodeURIComponent(new URL(url).pathname));
  afterEach(() => vi.unstubAllGlobals());
  const blob = new NodeBlob(['png'], { type: 'image/png' }) as unknown as Blob;

  it('keeps one thumbnail per type, and prunes the types no longer in the catalogue', async () => {
    const entries = stubCaches();
    const store = cacheStorageStore();
    await store.put('thumb:furniture.bed:00000001', blob);
    await store.put('thumb:furniture.bed:00000002', blob);
    await store.put('thumb:furniture.throne:00000003', blob);
    await store.put('thumb:window.casement:00000004', blob);
    entries.set(new URL('/__thumbnails/stray', window.location.origin).href, new Response('x'));
    expect(names(entries)).toHaveLength(4);
    await store.prune!(new Set(catalog.types.map((t) => t.id)));
    expect(names(entries)).toEqual([
      '/__thumbnails/thumb:furniture.bed:00000002',
      '/__thumbnails/thumb:window.casement:00000004',
    ]);
    expect((await store.get('thumb:furniture.bed:00000002'))?.size).toBe(3);
  });

  it('lists the cache once, however many thumbnails it puts', async () => {
    const entries = stubCaches();
    const before = cacheStorageStore();
    await before.put('thumb:furniture.bed:00000001', blob);
    await before.put('thumb:furniture.chair:00000001', blob);
    const store = cacheStorageStore();
    const from = entries.listings();
    for (const [n, type] of catalog.types.entries())
      await store.put(`thumb:${type.id}:${String(n).padStart(8, '1')}`, blob);
    await store.put('thumb:furniture.bed:00000009', blob);
    expect(entries.listings() - from).toBe(1);
    expect(names(entries)).toHaveLength(catalog.types.length);
    expect(names(entries)).toContain('/__thumbnails/thumb:furniture.bed:00000009');
    expect(names(entries)).not.toContain('/__thumbnails/thumb:furniture.bed:00000001');
    expect(names(entries)).not.toContain('/__thumbnails/thumb:furniture.chair:00000001');
  });

  it('prunes with a listing of its own, so it sees what another tab has put', async () => {
    const entries = stubCaches();
    const store = cacheStorageStore();
    await store.put('thumb:furniture.bed:00000001', blob);
    entries.set(
      new URL('/__thumbnails/thumb%3Afurniture.throne%3A00000001', window.location.origin).href,
      new Response('x'),
    );
    await store.prune?.(new Set(['furniture.bed']));
    expect(names(entries)).toEqual(['/__thumbnails/thumb:furniture.bed:00000001']);
  });
});

describe('thumbnail parts', () => {
  it('are the preview, a ceiling piece turned over to show its room side to the camera above', () => {
    expect(thumbnailParts(bed)).toEqual(previewParts(bed));
    expect(typeThumbnailParts(bed.id)).toEqual(thumbnailParts(bed));
    const light = catalog.get('fixture.downlight')!;
    const [housing, trim, lens] = previewParts(light);
    const [housingUp, trimUp, lensUp] = thumbnailParts(light);
    expect(housing!.center[1]).toBeGreaterThan(0);
    expect(lens!.center[1]).toBeLessThan(0);
    expect(housingUp!.center[1]).toBeCloseTo(-housing!.center[1]);
    expect(lensUp!.center[1]).toBeGreaterThan(0);
    expect(lensUp!.center[1]).toBeLessThan(trimUp!.center[1] + trimUp!.size[1] / 2);
    expect(lensUp!.size).toEqual(lens!.size);
    expect(trimUp!.center[1]).toBeCloseTo(-trim!.center[1]);
    expect(trimUp!.rotationX).toBe(Math.PI);
    const drawn = partBatches([trimUp!])[0]!.geometry;
    drawn.computeBoundingBox();
    expect(drawn.boundingBox!.min.y).toBeCloseTo(0);
    expect(drawn.boundingBox!.max.y).toBeCloseTo(trim!.size[1]);
  });
});
