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

const hasProtoKey = (value: unknown): boolean =>
  value !== null &&
  typeof value === 'object' &&
  (Object.hasOwn(value, '__proto__') || Object.values(value).some(hasProtoKey));

export const WithoutProtoKey = z.custom<Record<string, unknown>>((value) => !hasProtoKey(value), {
  message: 'a key "__proto__" is never signed',
});

export type SignedValue =
  number | string | boolean | null | SignedValue[] | { [key: string]: SignedValue };

export const SignedValue: z.ZodType<SignedValue> = z
  .lazy(() =>
    z.union([
      z.number().int(),
      z.string(),
      z.boolean(),
      z.null(),
      z.array(SignedValue),
      z.record(z.string(), SignedValue),
    ]),
  )
  .meta({
    id: 'SignedValue',
    description:
      'A value the Android context may sign: a safe integer, a string, a boolean, null, or a list or object of these.',
  });

export const AndroidCapabilities = z.intersection(
  WithoutProtoKey,
  z
    .object({
      signedContext: z.literal(1).optional(),
      captureIdempotency: z.literal(1).optional(),
      photoCaptureMetadata: z.literal(1).optional(),
      photoRollProjection: z.literal(1).optional(),
      placementCommandIdempotency: z.literal(1).optional(),
    })
    .catchall(SignedValue),
);
