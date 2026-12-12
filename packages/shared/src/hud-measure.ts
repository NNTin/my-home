import { z } from 'zod';

export const KEPT_RUNS_VERSION = 1;

const Run = z.object({
  kind: z.enum(['orbit', 'walk']),
  effects: z.boolean(),
  frameTimes: z.array(z.number()),
  sakugaFrames: z.number(),
  sakugaMs: z.number(),
  fired: z.number(),
});

const Rest = z.object({
  when: z.string(),
  frames: z.number(),
  seconds: z.number(),
  running: z.boolean(),
  unsettled: z.boolean().exactOptional(),
});

export const KeptRuns = z.object({
  v: z.literal(KEPT_RUNS_VERSION),
  value: z.object({ runs: z.array(Run), rests: z.array(Rest) }),
});
