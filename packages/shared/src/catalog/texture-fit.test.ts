import { describe, expect, it } from 'vitest';
import {
  basicOverridesSchema,
  catalog,
  createCatalog,
  effectiveParams,
  formatIssues,
  type CatalogType,
} from '../index';

const type = (id: string): CatalogType => {
  const t = catalog.get(id);
  if (!t) throw new Error(`no type ${id}`);
  return t;
};

const IMAGE = 'ai-11111111-1111-4111-8111-111111111111';

describe('the fit of a texture from the image store', () => {
  it('is said by the sofas, the rug and the curtains of the windows, which tile, and the picture, drawn whole', () => {
    const taking = catalog.types.filter((t) => t.texture !== undefined);
    expect(taking.map((t) => [t.id, t.textureFit ?? 'tile'])).toEqual([
      ['window.casement', 'tile'],
      ['window.tilt-turn', 'tile'],
      ['furniture.sofa', 'tile'],
      ['furniture.rug', 'tile'],
      ['furniture.corner-sofa', 'tile'],
      ['decor.wall-art', 'whole'],
    ]);
    expect(type('decor.wall-art').texture).toBe('The picture inside the frame');
    expect(type('window.tilt-turn').texture).toBe('The curtains');
  });

  it('whole: a placement takes the image alone and refuses metres', () => {
    const art = type('decor.wall-art');
    expect(basicOverridesSchema(art).parse({ textureImageId: IMAGE })).toEqual({
      textureImageId: IMAGE,
    });
    const { values, ignored } = effectiveParams(art, { textureImageId: IMAGE });
    expect([values.textureImageId, ignored]).toEqual([IMAGE, []]);
    expect(values).not.toHaveProperty('textureMetres');
    const metres = basicOverridesSchema(art).safeParse({
      textureImageId: IMAGE,
      textureMetres: 0.5,
    });
    expect(metres.success).toBe(false);
    expect(metres.error && formatIssues(metres.error)).toEqual([
      {
        path: 'textureMetres',
        message:
          '"textureMetres" is for a texture that tiles: this type draws its image once over the whole surface, so it takes "textureImageId" alone',
      },
    ]);
    expect(effectiveParams(art, { textureImageId: IMAGE, textureMetres: 0.5 })).toMatchObject({
      ignored: ['textureMetres'],
    });
    expect(basicOverridesSchema(art).safeParse({ textureImageId: 'a-photo' }).success).toBe(false);
  });

  it('tile: a placement still needs the image and the metres together', () => {
    const rug = type('furniture.rug');
    expect(basicOverridesSchema(rug).safeParse({ textureImageId: IMAGE }).success).toBe(false);
    expect(
      basicOverridesSchema(rug).safeParse({ textureImageId: IMAGE, textureMetres: 0.4 }).success,
    ).toBe(true);
  });

  it('is refused on a type without a texture', () => {
    expect(() => createCatalog([{ ...type('furniture.bed'), textureFit: 'whole' }])).toThrow(
      /"textureFit" says how the custom texture of "texture" is drawn/,
    );
  });
});
