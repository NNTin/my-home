import { z } from 'zod';
import { FinishId } from '../finishes/types';
import { type Dimension, type DimensionSource, WallId } from '../model/dimensions';
import type { FinishUse } from '../model/finish-use';
import type { WallFaceFinish } from '../model/wall-faces';

export const ViewerFinish = z.strictObject({
  finish: FinishId,
  tint: z
    .string()
    .regex(/^#[0-9a-f]{6}$/)
    .optional(),
  rotation: z.union([z.literal(0), z.literal(90)]).optional(),
});
export type ViewerFinish = z.infer<typeof ViewerFinish>;

export const ViewerWallFace = z.strictObject({
  wallId: WallId,
  from: z.number().nonnegative().optional(),
  to: z.number().positive().optional(),
  finish: ViewerFinish,
  upTo: z.number().positive().optional(),
  above: ViewerFinish.optional(),
});
export type ViewerWallFace = z.infer<typeof ViewerWallFace>;

const look = (use: FinishUse): ViewerFinish => ({
  finish: use.finish,
  ...(use.tint !== undefined && { tint: use.tint }),
  ...(use.rotation !== undefined && { rotation: use.rotation }),
});

export const finishOf = (use: FinishUse | undefined): ViewerFinish | undefined => use && look(use);

export const faceOf = (face: WallFaceFinish): ViewerWallFace => ({
  wallId: face.wallId,
  ...(face.from && { from: face.from.value }),
  ...(face.to && { to: face.to.value }),
  finish: look(face.finish),
  ...(face.upTo && { upTo: face.upTo.value }),
  ...(face.above && { above: look(face.above) }),
});

export const finishUse = (
  source: DimensionSource,
  finish: ViewerFinish | undefined,
): FinishUse | undefined => finish && { ...finish, source };

export function faceUse(source: DimensionSource, face: ViewerWallFace): WallFaceFinish {
  const metres = (value: number): Dimension => ({ value, source });
  return {
    wallId: face.wallId,
    ...(face.from !== undefined && { from: metres(face.from) }),
    ...(face.to !== undefined && { to: metres(face.to) }),
    finish: { ...face.finish, source },
    ...(face.upTo !== undefined && { upTo: metres(face.upTo) }),
    ...(face.above && { above: { ...face.above, source } }),
  };
}
