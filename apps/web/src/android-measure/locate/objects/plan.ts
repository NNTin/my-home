export const STEPS = [
  { phase: 'baseline', seconds: 20 },
  { phase: 'cpu-int8', seconds: 25 },
  { phase: 'cpu-float16', seconds: 25 },
  { phase: 'gpu-float16', seconds: 25 },
  { phase: 'native', seconds: 25 },
  { phase: 'rest', seconds: 15 },
] as const;

export type PhaseName = (typeof STEPS)[number]['phase'];
export type WorkerVariant = 'cpu-int8' | 'cpu-float16' | 'gpu-float16';
export type Variant = WorkerVariant | 'native';

export const PHASE_LABEL: Record<PhaseName, string> = {
  baseline: 'no object model',
  'cpu-int8': 'worker, CPU, 8-bit model',
  'cpu-float16': 'worker, CPU',
  'gpu-float16': 'worker, GPU',
  native: 'the app, ML Kit',
  rest: 'no object model, again',
};

export const WORKER_VARIANTS: Record<
  WorkerVariant,
  { model: 'detector' | 'detectorInt8'; delegate: 'CPU' | 'GPU' }
> = {
  'cpu-int8': { model: 'detectorInt8', delegate: 'CPU' },
  'cpu-float16': { model: 'detector', delegate: 'CPU' },
  'gpu-float16': { model: 'detector', delegate: 'GPU' },
};

export const DETECT_EVERY = 6;
export const DETECT_OFFSET = 3;
export const READBACK_SHORT_PX = 320;
export const HOME_WAIT_MS = 30_000;
export const LOAD_MOST_MS = 30_000;
export const JPEG_QUALITY = 0.7;
export const RUN_S = STEPS.reduce((sum, { seconds }) => sum + seconds, 0);

export function variantOf(phase: PhaseName): Variant | null {
  return phase === 'baseline' || phase === 'rest' ? null : phase;
}

export const isWorkerVariant = (variant: Variant): variant is WorkerVariant => variant !== 'native';

export const detectsNow = (frame: number): boolean => frame % DETECT_EVERY === DETECT_OFFSET;

export interface Step {
  index: number;
  phase: PhaseName;
  state: 'loading' | 'running';
  leftS: number | null;
}
