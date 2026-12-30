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

export type TextureFit = 'tile' | 'whole';

export interface CustomTexture {
  imageId: string;
  metres?: number;
}

export const customTextureKey = (texture: CustomTexture) =>
  texture.metres === undefined ? texture.imageId : `${texture.imageId}@${texture.metres}`;

export const TEXTURE_PAIR_MESSAGE = `"${TEXTURE_IMAGE_ID_KEY}" and "${TEXTURE_METRES_KEY}" go together: the image and the metres one tile covers`;

export const TEXTURE_WHOLE_MESSAGE = `"${TEXTURE_METRES_KEY}" is for a texture that tiles: this type draws its image once over the whole surface, so it takes "${TEXTURE_IMAGE_ID_KEY}" alone`;

export function customTextureOf(
  values: {
    [TEXTURE_IMAGE_ID_KEY]?: unknown;
    [TEXTURE_METRES_KEY]?: unknown;
  },
  fit: TextureFit = 'tile',
): CustomTexture | undefined {
  const imageId = GeneratedImageId.safeParse(values[TEXTURE_IMAGE_ID_KEY]);
  if (fit === 'whole') return imageId.success ? { imageId: imageId.data } : undefined;
  const metres = TextureMetres.safeParse(values[TEXTURE_METRES_KEY]);
  return imageId.success && metres.success
    ? { imageId: imageId.data, metres: metres.data }
    : undefined;
}
