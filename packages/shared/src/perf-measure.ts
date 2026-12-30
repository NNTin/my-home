import { z } from 'zod';

export const KEPT_PERF_VERSION = 1;

export const PERF_TIERS = ['fast', 'beautiful'] as const;
export const PERF_PATHS = ['first', 'house', 'walk'] as const;
export const PERF_FAST_WHAT_IFS = [
  'shadows-off',
  'lamps-2',
  'lamps-0',
  'ratio-1',
  'scale-0.75',
  'fxaa-off',
  'environment-off',
  'grading-off',
  'surface-noise-off',
  'room-reflections-off',
  'probe-off',
  'lamps-baked',
] as const;
const BEAUTIFUL_ONLY = ['shadow-pcss-off', 'bloom-off'] as const;
export const PERF_BEAUTIFUL_WHAT_IFS = [...BEAUTIFUL_ONLY, 'lamps-baked'] as const;
export const PERF_WHAT_IFS = [...PERF_FAST_WHAT_IFS, ...BEAUTIFUL_ONLY] as const;

const Run = z.object({
  tier: z.enum(PERF_TIERS),
  path: z.enum(PERF_PATHS),
  whatIf: z.enum(PERF_WHAT_IFS).exactOptional(),
  afterSoak: z.boolean().exactOptional(),
  frameMs: z.array(z.number()),
  gpuMs: z.array(z.number()),
  switchMs: z.number().exactOptional(),
  switchLinks: z.number().exactOptional(),
  drawCalls: z.number(),
  triangles: z.number(),
  pointLights: z.number(),
  shadowLights: z.number(),
  pixelRatio: z.number(),
});

const Upload = z.object({ size: z.string(), ms: z.number() });

const Boot = z.object({
  tier: z.enum(PERF_TIERS),
  walk: z.boolean(),
  firstFrameMs: z.number().exactOptional(),
  settledMs: z.number().exactOptional(),
  compileMs: z.number().exactOptional(),
  compileRuns: z.number(),
  programs: z.number(),
  textures: z.number(),
  uploads: z.object({ count: z.number(), ms: z.number(), slowest: z.array(Upload) }),
  reflections: z
    .object({ count: z.number(), ms: z.number(), slowestMs: z.number() })
    .exactOptional(),
  probes: z.object({ count: z.number(), ms: z.number(), slowestMs: z.number() }).exactOptional(),
  heapBytes: z.number().exactOptional(),
});

const LongFrame = z.object({ ms: z.number(), blockingMs: z.number(), script: z.string() });

export const KeptPerf = z.object({
  v: z.literal(KEPT_PERF_VERSION),
  value: z.object({
    runs: z.array(Run),
    boots: z.array(Boot),
    longFrames: z.object({
      supported: z.boolean(),
      count: z.number(),
      ms: z.number(),
      longest: z.array(LongFrame),
    }),
  }),
});

export type PerfRun = z.infer<typeof Run>;
export type PerfBoot = z.infer<typeof Boot>;
export type PerfLongFrame = z.infer<typeof LongFrame>;
export type PerfKept = z.infer<typeof KeptPerf>['value'];
export type PerfTier = (typeof PERF_TIERS)[number];
export type PerfPath = (typeof PERF_PATHS)[number];
export type PerfWhatIf = (typeof PERF_WHAT_IFS)[number];
