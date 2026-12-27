import { z } from 'zod';

const Timestamp = z.iso.datetime({ offset: true });

export const PhotoPosition = z.strictObject({ x: z.number(), y: z.number(), z: z.number() });
export type PhotoPosition = z.infer<typeof PhotoPosition>;

export const PhotoPose = z.strictObject({
  position: PhotoPosition,
  yaw: z.number(),
  pitch: z
    .number()
    .min(-Math.PI / 2)
    .max(Math.PI / 2),
  fovH: z.number().positive().lt(Math.PI).optional(),
});
export type PhotoPose = z.infer<typeof PhotoPose>;

export function poseDirection(pose: Pick<PhotoPose, 'yaw' | 'pitch'>): PhotoPosition {
  const horizontal = Math.cos(pose.pitch);
  return {
    x: -Math.sin(pose.yaw) * horizontal,
    y: Math.sin(pose.pitch),
    z: -Math.cos(pose.yaw) * horizontal,
  };
}

export const PhotoSensors = z.object({
  source: z.enum(['sensor', 'manual']),
  alpha: z.number().nullable().optional(),
  beta: z.number().nullable().optional(),
  gamma: z.number().nullable().optional(),
  absolute: z.boolean().optional(),
  compassHeading: z.number().optional(),
  compassAccuracy: z.number().optional(),
  screenAngle: z.number().optional(),
  tilt: z.boolean().optional(),
  magneticBearing: z.number().optional(),
  declination: z.number().optional(),
  calibrationOffset: z.number().optional(),
  trueBearing: z.number().optional(),
  yaw: z.number().optional(),
  pitch: z.number().optional(),
  roll: z.number().optional(),
  capturedAt: Timestamp.optional(),
});
export type PhotoSensors = z.infer<typeof PhotoSensors>;
