import { z } from 'zod';

export const OpeningType = z.enum(['door', 'window', 'french-door', 'garage-door']);
export type OpeningType = z.infer<typeof OpeningType>;
