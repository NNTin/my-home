import { z } from 'zod';
import { Millis, Pixels } from './primitives';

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

export const MAX_DETECT_JPEG_CHARS = 128 * 1024;

export const VisionDetectParams = z.strictObject({
  jpeg: z
    .string()
    .min(4)
    .max(MAX_DETECT_JPEG_CHARS)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
export type VisionDetectParams = z.infer<typeof VisionDetectParams>;

export const VisionDetected = z.strictObject({
  imageWidthPx: Pixels,
  imageHeightPx: Pixels,
  objects: z.array(VisionStreamObject).max(5),
  decodeMs: Millis,
  detectMs: Millis,
});
export type VisionDetected = z.infer<typeof VisionDetected>;

export const VisionReleaseParams = z.strictObject({});
export const VisionReleased = z.strictObject({ released: z.boolean() });
