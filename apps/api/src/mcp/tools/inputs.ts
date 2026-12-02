import { z } from 'zod';

export const HomeIdInput = z
  .string()
  .min(1)
  .max(64)
  .optional()
  .describe("The home's id. Leave it out for this environment's home.");

export const IdInput = z.string().min(1).max(64).describe('An id that another tool answered.');

export const withHome = <S extends z.ZodRawShape>(filter: z.ZodObject<S>) =>
  z.strictObject({ homeId: HomeIdInput, ...filter.shape });
