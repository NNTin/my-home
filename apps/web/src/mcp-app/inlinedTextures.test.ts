import { ARTWORK_IDS, deviceTextureFiles, finishes } from '@my-home/shared';
import type { Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { FinishTextures } from '../finishes/textures';
import { artworkUrl, bytesOf, inlinedFile, offersTexture, textureUrl } from './inlinedTextures';

const FLOORS = ['tile.oak-look', 'tile.light-60', 'concrete.screed'];

describe("the viewer's inlined textures", () => {
  it('holds the colour map of the three floor finishes, at 512 pixels, inside the code', () => {
    for (const id of FLOORS) {
      const files = deviceTextureFiles(finishes.get(id)!, 'desktop');
      const colour = files.find((file) => file.map === 'color')!;
      expect(offersTexture(colour.path), colour.path).toBe(true);
      expect(textureUrl(colour.path)).toMatch(/^data:image\/webp;base64,/);
      for (const file of files.filter((f) => f.map !== 'color')) {
        expect(offersTexture(file.path), file.path).toBe(false);
      }
    }
  });

  it('answers the 512 pixel file for every size a device asks for', () => {
    expect(inlinedFile('tile-oak-look/color-1024.webp')).toBe('tile-oak-look/color-512.webp');
    expect(textureUrl('tile-oak-look/color-1024.webp')).toBe(
      textureUrl('tile-oak-look/color-512.webp'),
    );
  });

  it('offers a finish that draws the files of one of the three: the wall tile of the bath room', () => {
    const tile = finishes.get('tile.light-20x50');
    if (!tile) throw new Error('the library has no 20 x 50 tile');
    expect(tile.texture?.sharedWith).toBe('tile.light-60');
    expect(deviceTextureFiles(tile, 'phone').map((file) => offersTexture(file.path))).toEqual([
      true,
      false,
    ]);
  });

  it('offers no other finish: a wall and a piece of furniture keep their tint', () => {
    const others = finishes.finishes.filter(
      (f) => f.tileSize && !FLOORS.includes(f.texture?.sharedWith ?? f.id),
    );
    expect(others.length).toBeGreaterThan(3);
    for (const finish of others) {
      for (const file of deviceTextureFiles(finish, 'phone')) {
        expect(offersTexture(file.path), file.path).toBe(false);
      }
    }
  });

  it("holds no picture's artwork: it is made from the owner's photo, and a picture keeps its colours", () => {
    for (const id of ARTWORK_IDS) {
      for (const size of [512, 1024]) expect(artworkUrl(`${id}-${size}.webp`)).toBeUndefined();
    }
  });

  it('decodes a data URL to the bytes of a WebP', () => {
    const bytes = bytesOf(textureUrl('tile-light-60/color-512.webp')!);
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...bytes.subarray(8, 12))).toBe('WEBP');
  });
});

describe('a texture that is not offered (FinishTextures)', () => {
  it('is not asked for and not counted as failed', async () => {
    const load = vi.fn((_url: string) => Promise.reject<Texture>(new Error('not here')));
    const textures = new FinishTextures(
      'desktop',
      load,
      (path) => `data:${path}`,
      1000,
      () => Promise.resolve(undefined),
      (path) => path.includes('/color-'),
    );
    textures.request('tile.oak-look');
    await vi.waitFor(() => expect(textures.pending).toBe(0));
    expect(load.mock.calls.map(([url]) => url)).toEqual(['data:tile-oak-look/color-1024.webp']);
    expect(textures.counts()).toEqual({ loaded: 0, failed: 1, pending: 0 });
    const none = new FinishTextures('desktop', load, undefined, 1000, undefined, () => false);
    none.request('tile.oak-look');
    expect(none.counts()).toEqual({ loaded: 0, failed: 0, pending: 0 });
  });
});
