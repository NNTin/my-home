import { describe, expect, it } from 'vitest';
import {
  ARTWORK_IDS,
  ARTWORKS,
  basicOverridesSchema,
  catalog,
  effectiveParams,
  GENERATED_IMAGE_ID,
  isArtworkId,
  type CatalogType,
} from '../index';

const type = (id: string): CatalogType => {
  const t = catalog.get(id);
  if (!t) throw new Error(`no type ${id}`);
  return t;
};

describe("a picture's committed artwork", () => {
  it('is named by the picture as a choice, none by default', () => {
    const art = type('decor.wall-art');
    expect(effectiveParams(art).values.artwork).toBe('none');
    expect(basicOverridesSchema(art).parse({ artwork: 'living-room-print' })).toEqual({
      artwork: 'living-room-print',
    });
    expect(basicOverridesSchema(art).safeParse({ artwork: 'another-print' }).success).toBe(false);
  });

  it('is never an image of the store: the picture takes no store texture', () => {
    const art = type('decor.wall-art');
    expect(art.texture).toBeUndefined();
    const store = { textureImageId: 'ai-11111111-1111-4111-8111-111111111111' };
    expect(basicOverridesSchema(art).safeParse(store).success).toBe(false);
    expect(effectiveParams(art, store).ignored).toEqual(['textureImageId']);
  });

  it('lists each artwork with the generated image it was made from and its shape', () => {
    expect(ARTWORK_IDS).toEqual([
      'living-room-print',
      'living-room-pair-south',
      'living-room-pair-north',
    ]);
    for (const id of ARTWORK_IDS) {
      const artwork = ARTWORKS[id];
      expect(artwork.imageId).toMatch(GENERATED_IMAGE_ID);
      expect(artwork.width).toBeGreaterThan(0);
      expect(artwork.height).toBeGreaterThan(0);
      expect(isArtworkId(id)).toBe(true);
    }
    expect(isArtworkId('none')).toBe(false);
    expect(isArtworkId('toString')).toBe(false);
  });
});
