import type { PerfPath, PerfTier, PerfWhatIf } from '@my-home/shared/perf-measure';

import type { Planned } from './plan';

export const TIER: Record<PerfTier, string> = { fast: 'Fast', beautiful: 'Beautiful' };
export const PATH: Record<PerfPath, string> = {
  first: 'The first view, turning',
  house: 'The whole house, turning',
  walk: 'A walk, forward and turning',
};
export const WHAT_IF: Record<PerfWhatIf, string> = {
  'shadows-off': 'Shadows off',
  'lamps-2': 'Two lamps instead of the pool',
  'lamps-0': 'No lamps',
  'ratio-1': 'Pixel ratio 1',
  'scale-0.5': 'Render scale 0.5',
  'moving-scale-1': 'Moving frames at full size',
  'fxaa-off': 'Antialiasing (FXAA) off',
  'environment-off': 'Environment light off',
  'grading-off': 'Output grading off',
  'shadow-pcss-off': 'Contact hardening off',
  'bloom-off': 'Bloom off',
  'surface-noise-off': 'Surface noise off',
  'room-reflections-off': 'Room reflections off',
  'probe-off': 'Room light probe off',
  'lamps-baked': 'Lamp light baked (Interior)',
  'depth-prepass': 'Depth pre-pass',
};

export const runName = (tier: PerfTier, step: Planned, soakSeconds: number): string =>
  step.kind === 'soak'
    ? `${TIER[tier]}, ${PATH.first.toLowerCase()}, after ${soakSeconds} s of turning without a pause`
    : `${TIER[tier]}, ${PATH[step.path].toLowerCase()}${step.whatIf ? `, what if: ${WHAT_IF[step.whatIf]}` : ''}`;

export const intervals = (times: readonly number[]) =>
  times.slice(1).map((time, i) => time - (times[i] ?? time));
