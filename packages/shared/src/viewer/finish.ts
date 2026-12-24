import { z } from 'zod';
import { FinishId } from '../finishes/types';

export const ViewerFinish = z.strictObject({
  finish: FinishId,
  tint: z
    .string()
    .regex(/^#[0-9a-f]{6}$/)
    .optional(),
  rotation: z.union([z.literal(0), z.literal(90)]).optional(),
});
export type ViewerFinish = z.infer<typeof ViewerFinish>;
