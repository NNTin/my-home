import { z } from 'zod';

export const Uuid = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
export const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);
export const Count = z.number().int().min(0).max(1_000_000_000);
export const Millis = z.number().finite().min(0).max(3_600_000);
export const Pixels = z.number().int().min(1).max(32_768);

export const NATIVE_ERRORS = [
  'unsupported',
  'invalid-request',
  'not-authorized',
  'permission-denied',
  'permission-blocked',
  'cancelled',
  'busy',
  'camera-unavailable',
  'storage-full',
  'integrity-failed',
  'expired-operation',
  'channel-lost',
  'stale-model',
  'tracking-lost',
] as const;
export const NativeErrorCode = z.enum(NATIVE_ERRORS);
export type NativeErrorCode = z.infer<typeof NativeErrorCode>;
