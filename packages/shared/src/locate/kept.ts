import { z } from 'zod';

export const LOCATE_KEPT_VERSION = 3;

export const StoredLocates = z.object({
  v: z.literal(LOCATE_KEPT_VERSION),
  outcomes: z.array(z.unknown()),
});

export const StoredLocatePending = z.object({
  v: z.literal(LOCATE_KEPT_VERSION),
  startedAt: z.string(),
  depth: z.enum(['default', 'raw']),
});

export const KEPT_WALKS_VERSION = 1;

const FeatureReading = z.object({
  key: z.string(),
  kind: z.enum(['face', 'jamb']),
  wallId: z.string(),
  openingId: z.string().exactOptional(),
  side: z.union([z.literal(1), z.literal(-1)]),
  exterior: z.boolean(),
  offsetM: z.number(),
  spreadM: z.number(),
  views: z.number(),
  coverageM: z.number(),
  separationM: z.number(),
});

const PassReading = z.object({
  walk: z.string(),
  index: z.number(),
  fromMs: z.number(),
  toMs: z.number(),
  views: z.number(),
  shiftM: z.number(),
  turn: z.number(),
  noiseM: z.number().nullable(),
  usable: z.boolean(),
  reason: z.string().nullable(),
  features: z.array(FeatureReading),
});

const KeptWalks = z.object({
  revision: z.string(),
  walks: z.array(z.object({ walk: z.string(), passes: z.array(PassReading) })),
});

const CurrentKeptWalks = z.object({ v: z.literal(KEPT_WALKS_VERSION), value: KeptWalks });

export const StoredKeptWalks = z.union([
  CurrentKeptWalks,
  KeptWalks.transform((value): z.infer<typeof CurrentKeptWalks> => ({
    v: KEPT_WALKS_VERSION,
    value,
  })),
]);
