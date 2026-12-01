import { z } from 'zod';

export const ACCESS_STATUS_PATH = '/api/access/status';

export const IDLE_AFTER_MS = 10 * 60 * 1000;

export const AccessStatus = z.strictObject({
  connections: z.number().int().nonnegative(),
  lastAccessAt: z.iso.datetime({ offset: true }).nullable(),
  recent: z.boolean(),
});
export type AccessStatus = z.infer<typeof AccessStatus>;
