export const PHASES = [
  { phase: 'baseline', seconds: 20 },
  { phase: 'detector-worker', seconds: 20 },
  { phase: 'detector-main', seconds: 20 },
  { phase: 'mask', seconds: 25 },
  { phase: 'edgetam', seconds: 35 },
] as const;

export type PhaseName = (typeof PHASES)[number]['phase'];

export const PHASE_LABEL: Record<PhaseName, string> = {
  baseline: 'no object models',
  'detector-worker': 'detector in a worker',
  'detector-main': 'detector on the main thread',
  mask: 'detector in a worker, masks from MagicTouch',
  edgetam: 'detector in a worker, masks from EdgeTAM',
};

export const DETECT_EVERY = 6;
export const DETECT_OFFSET = 3;
export const MASK_EVERY_MS = 1000;
export const EDGETAM_EVERY_MS = 2000;
export const READBACK_SHORT_PX = 320;
export const TOTAL_S = PHASES.reduce((sum, { seconds }) => sum + seconds, 0);

export interface Step {
  index: number;
  phase: PhaseName;
  leftS: number;
}

export function phaseAt(elapsedMs: number): Step | null {
  let from = 0;
  for (const [index, { phase, seconds }] of PHASES.entries()) {
    const to = from + seconds * 1000;
    if (elapsedMs < to) return { index, phase, leftS: Math.ceil((to - elapsedMs) / 1000) };
    from = to;
  }
  return null;
}

export const detectsNow = (frame: number): boolean => frame % DETECT_EVERY === DETECT_OFFSET;

export function detectorOf(phase: PhaseName): 'worker' | 'main' | null {
  if (phase === 'baseline') return null;
  return phase === 'detector-main' ? 'main' : 'worker';
}
