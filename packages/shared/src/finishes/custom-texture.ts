import { z } from 'zod';

export const GENERATED_IMAGE_ID =
  /^ai-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const GeneratedImageId = z
  .string()
  .regex(GENERATED_IMAGE_ID, 'Use "ai-<uuid>"')
  .brand<'GeneratedImageId'>();
export type GeneratedImageId = z.infer<typeof GeneratedImageId>;

export const TEXTURE_METRES = { min: 0.05, max: 20 } as const;
export const TextureMetres = z.number().min(TEXTURE_METRES.min).max(TEXTURE_METRES.max);

export const TEXTURE_IMAGE_ID_KEY = 'textureImageId';
export const TEXTURE_METRES_KEY = 'textureMetres';

export interface StoreTexture {
  imageId: string;
  metres: number;
}

export interface ArtworkTexture {
  artwork: string;
}

export type CustomTexture = StoreTexture | ArtworkTexture;

export const isArtworkTexture = (texture: CustomTexture): texture is ArtworkTexture =>
  'artwork' in texture;

export const customTextureKey = (texture: CustomTexture) =>
  isArtworkTexture(texture) ? `artwork:${texture.artwork}` : `${texture.imageId}@${texture.metres}`;

export const TEXTURE_PAIR_MESSAGE = `"${TEXTURE_IMAGE_ID_KEY}" and "${TEXTURE_METRES_KEY}" go together: the image and the metres one tile covers`;

export function customTextureOf(values: {
  [TEXTURE_IMAGE_ID_KEY]?: unknown;
  [TEXTURE_METRES_KEY]?: unknown;
}): StoreTexture | undefined {
  const imageId = GeneratedImageId.safeParse(values[TEXTURE_IMAGE_ID_KEY]);
  const metres = TextureMetres.safeParse(values[TEXTURE_METRES_KEY]);
  return imageId.success && metres.success
    ? { imageId: imageId.data, metres: metres.data }
    : undefined;
}
