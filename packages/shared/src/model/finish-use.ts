import { z } from 'zod';
import { GeneratedImageId, TextureMetres } from '../finishes/custom-texture';
import { FinishId } from '../finishes/types';
import { DimensionSource, Id } from './dimensions';

export const Name = z.string().min(1).max(200);

export const FinishUse = z
  .strictObject({
    finish: FinishId,
    tint: z
      .string()
      .regex(/^#[0-9a-f]{6}$/, 'Colours are written as #rrggbb, lower case')
      .optional(),
    rotation: z.union([z.literal(0), z.literal(90)]).optional(),
    textureImageId: GeneratedImageId.optional(),
    textureMetres: TextureMetres.optional(),
    source: DimensionSource,
    photos: z.array(Id).max(50).optional(),
    note: z.string().max(500).optional(),
  })
  .meta({
    id: 'FinishUse',
    description:
      'A finish of the library chosen for a surface. "textureImageId" names an approved generated texture of the image store that the viewer loads over it, "textureMetres" the metres one tile covers.',
  });
export type FinishUse = z.infer<typeof FinishUse>;
