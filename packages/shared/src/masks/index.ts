import { z } from 'zod';

export const MASKS_LIMITS = {
  jpegBytes: 150_000,
  bodyBytes: 210_000,
  leastSidePx: 16,
  mostSidePx: 1024,
  leastApartMs: 500,
} as const;

const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4;
const share = z.number().min(0).max(1);
const side = z.number().int().positive().max(MASKS_LIMITS.mostSidePx);
const boxInside = z
  .tuple([share, share, share, share])
  .refine(([x, y, width, height]) => width > 0 && height > 0 && x + width <= 1 && y + height <= 1, {
    message: 'The box has an area and lies inside the crop',
  });
const modelName = z.string().regex(/^[a-z0-9][a-z0-9.-]{0,63}$/);

export const AppearanceRequest = z.strictObject({
  category: z.literal('pet'),
  box: boxInside,
  jpeg: z.base64().min(4).max(base64Length(MASKS_LIMITS.jpegBytes)),
});
export type AppearanceRequest = z.infer<typeof AppearanceRequest>;

export const AppearanceMask = z.strictObject({
  model: modelName,
  width: side,
  height: side,
  png: z.base64().min(4),
  coverage: share,
  confidence: share,
});
export type AppearanceMask = z.infer<typeof AppearanceMask>;

export const AppearanceVector = z.strictObject({
  model: modelName,
  values: z.array(z.number().min(-1).max(1)).min(1).max(1024),
});
export type AppearanceVector = z.infer<typeof AppearanceVector>;

export const Appearance = z.strictObject({ mask: AppearanceMask, vector: AppearanceVector });
export type Appearance = z.infer<typeof Appearance>;

export const KNOWN_CATS_VERSION = 1;
export const KNOWN_CAT_VECTORS = 20;

export const KnownCat = z.strictObject({
  homeId: z.string().min(1),
  actorId: z.string().min(1).nullable(),
  name: z.string().min(1),
  vectors: z.array(AppearanceVector).min(1).max(KNOWN_CAT_VECTORS),
});
export type KnownCat = z.infer<typeof KnownCat>;

export const StoredKnownCats = z.strictObject({
  v: z.literal(KNOWN_CATS_VERSION),
  value: z.array(KnownCat),
});

export const MASKS_PROBLEMS = ['invalid', 'busy', 'starting', 'failed'] as const;
export const MasksProblem = z.strictObject({
  kind: z.enum(MASKS_PROBLEMS),
  message: z.string().min(1).max(200),
});
export type MasksProblem = z.infer<typeof MasksProblem>;

export const MasksHealth = z.strictObject({ status: z.enum(['ok', 'starting']) });
export type MasksHealth = z.infer<typeof MasksHealth>;

export const MASKS_STATUS_PATH = '/api/masks/status';
export const MasksStatus = z.strictObject({ inference: z.enum(['on', 'off']) });
export type MasksStatus = z.infer<typeof MasksStatus>;
