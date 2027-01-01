import { z } from 'zod';

export const KEPT_PERF_VERSION = 1;
export const MEASURED_PERF_VERSION = 1;

export const PERF_TIERS = ['fast', 'beautiful'] as const;
export const PERF_PATHS = ['first', 'house', 'walk'] as const;
export const PERF_SCALE_WHAT_IFS = ['scale-0.5', 'moving-scale-1'] as const;
export const PERF_FAST_WHAT_IFS = [
  'shadows-off',
  'lamps-2',
  'lamps-0',
  'ratio-1',
  ...PERF_SCALE_WHAT_IFS,
  'fxaa-off',
  'environment-off',
  'grading-off',
  'surface-noise-off',
  'room-reflections-off',
  'probe-off',
  'lamps-baked',
] as const;
const BEAUTIFUL_ONLY = ['shadow-pcss-off', 'bloom-off'] as const;
export const PERF_BEAUTIFUL_WHAT_IFS = [
  ...BEAUTIFUL_ONLY,
  'lamps-baked',
  ...PERF_SCALE_WHAT_IFS,
] as const;
export const PERF_WHAT_IFS = [...PERF_FAST_WHAT_IFS, ...BEAUTIFUL_ONLY] as const;
export const PERF_SCENES = [
  'fast-first',
  'fast-house',
  'fast-walk',
  'beautiful-first',
  'beautiful-house',
  'beautiful-walk',
  'what-ifs',
  'walk-what-ifs',
  'soak',
] as const;

export const PERF_GROUPS = [
  'shell',
  'furniture',
  'openings',
  'outdoors',
  'models',
  'tufts',
  'other',
] as const;

const Drawn = z.object({ drawCalls: z.number(), triangles: z.number() });

const Shadows = z.object({
  drawCalls: z.number(),
  triangles: z.number(),
  maps: z.number(),
  mostDrawCalls: z.number(),
  mostTriangles: z.number(),
});

const Run = z.object({
  tier: z.enum(PERF_TIERS),
  path: z.enum(PERF_PATHS),
  whatIf: z.enum(PERF_WHAT_IFS).exactOptional(),
  afterSoak: z.boolean().exactOptional(),
  frameMs: z.array(z.number()),
  gpuMs: z.array(z.number()),
  switchMs: z.number().exactOptional(),
  switchLinks: z.number().exactOptional(),
  bake: z.object({ count: z.number(), ms: z.number(), slowestMs: z.number() }).exactOptional(),
  drawCalls: z.number(),
  triangles: z.number(),
  pointLights: z.number(),
  shadowLights: z.number(),
  pixelRatio: z.number(),
  view: Drawn.exactOptional(),
  shadows: Shadows.exactOptional(),
  groups: z.record(z.enum(PERF_GROUPS), z.number()).exactOptional(),
  overdraw: z.number().exactOptional(),
  lateLinks: z.array(z.string()).exactOptional(),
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

const Kept = z.object({
  runs: z.array(Run),
  boots: z.array(Boot),
  longFrames: z.object({
    supported: z.boolean(),
    count: z.number(),
    ms: z.number(),
    longest: z.array(LongFrame),
  }),
});

export const KeptPerf = z.object({ v: z.literal(KEPT_PERF_VERSION), value: Kept });

const Context = z.object({
  commit: z.string().exactOptional(),
  time: z.iso.datetime(),
  device: z.string(),
  gpu: z.string().exactOptional(),
  viewport: z.object({ width: z.number(), height: z.number() }),
  devicePixelRatio: z.number(),
  graphics: z.string(),
  timerQuery: z.boolean(),
  runSeconds: z.number(),
  soakSeconds: z.number(),
});

export const MeasuredPerf = z.object({
  v: z.literal(MEASURED_PERF_VERSION),
  scenes: z.array(z.enum(PERF_SCENES)).exactOptional(),
  context: Context,
  kept: Kept,
});

export type PerfShadows = z.infer<typeof Shadows>;
export type PerfDrawn = z.infer<typeof Drawn>;
export type PerfGroup = (typeof PERF_GROUPS)[number];
export type PerfRun = z.infer<typeof Run>;
export type PerfBoot = z.infer<typeof Boot>;
export type PerfLongFrame = z.infer<typeof LongFrame>;
export type PerfKept = z.infer<typeof Kept>;
export type PerfMeasured = z.infer<typeof MeasuredPerf>;
export type PerfScene = (typeof PERF_SCENES)[number];
export type PerfTier = (typeof PERF_TIERS)[number];
export type PerfPath = (typeof PERF_PATHS)[number];
export type PerfWhatIf = (typeof PERF_WHAT_IFS)[number];
