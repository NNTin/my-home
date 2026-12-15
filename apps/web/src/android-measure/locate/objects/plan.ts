export const PHASES = [
  { phase: 'baseline', seconds: 10 },
  { phase: 'detector-worker', seconds: 12 },
  { phase: 'detector-main', seconds: 12 },
  { phase: 'mask', seconds: 16 },
  { phase: 'edgetam', seconds: 20 },
  { phase: 'baseline-again', seconds: 10 },
] as const;

export type PhaseName = (typeof PHASES)[number]['phase'];

export const PHASE_LABEL: Record<PhaseName, string> = {
  baseline: 'no object models',
  'detector-worker': 'detector in a worker',
  'detector-main': 'detector on the main thread',
  mask: 'detector in a worker, masks from MagicTouch',
  edgetam: 'detector in a worker, masks from EdgeTAM',
  'baseline-again': 'no object models, again',
};

export const DETECT_EVERY = 6;
export const DETECT_OFFSET = 3;
export const MASK_EVERY_MS = 1000;
export const EDGETAM_EVERY_MS = 2000;
export const READBACK_SHORT_PX = 320;
export const SETTLE_MS = 45_000;
export const STEADY_MS = 5_000;
export const EARLIEST_MS = 10_000;
export const TOTAL_S = PHASES.reduce((sum, { seconds }) => sum + seconds, 0);

export interface Step {
  index: number;
  phase: PhaseName;
  leftS: number;
  totalLeftS: number;
}

export function phaseAt(elapsedMs: number): Step | null {
  let from = 0;
  for (const [index, { phase, seconds }] of PHASES.entries()) {
    const to = from + seconds * 1000;
    if (elapsedMs < to) {
      const left = (ms: number) => Math.ceil((ms - elapsedMs) / 1000);
      return { index, phase, leftS: left(to), totalLeftS: left(TOTAL_S * 1000) };
    }
    from = to;
  }
  return null;
}

export const detectsNow = (frame: number): boolean => frame % DETECT_EVERY === DETECT_OFFSET;

export function detectorOf(phase: PhaseName): 'worker' | 'main' | null {
  if (phase === 'baseline' || phase === 'baseline-again') return null;
  return phase === 'detector-main' ? 'main' : 'worker';
}
