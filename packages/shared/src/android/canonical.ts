import { z } from 'zod';

const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sorted((value as Record<string, unknown>)[key])]),
  );
};

export const canonicalJson = (value: unknown): string => JSON.stringify(sorted(value));

export type SignedValue =
  number | string | boolean | null | SignedValue[] | { [key: string]: SignedValue };

export const SignedValue: z.ZodType<SignedValue> = z.lazy(() =>
  z.union([
    z.number().int(),
    z.string(),
    z.boolean(),
    z.null(),
    z.array(SignedValue),
    z.record(z.string(), SignedValue),
  ]),
);
