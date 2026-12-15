import { z } from 'zod';

const Fraction = z.number().finite().min(0).max(1);

export const VisionLabel = z.strictObject({
  index: z.number().int().min(0).max(100_000),
  text: z.string().min(1).max(64),
  confidence: Fraction,
});
export type VisionLabel = z.infer<typeof VisionLabel>;

export const VisionStreamObject = z.strictObject({
  trackingId: z.number().int().nullable(),
  box: z
    .tuple([Fraction, Fraction, Fraction, Fraction])
    .refine(([left, top, right, bottom]) => right > left && bottom > top, {
      message: 'A box has an area',
    }),
  labels: z.array(VisionLabel).max(3),
  words: z.array(VisionLabel).max(3).optional(),
});
export type VisionStreamObject = z.infer<typeof VisionStreamObject>;
