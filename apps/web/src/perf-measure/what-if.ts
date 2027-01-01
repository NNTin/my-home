import type { PerfWhatIf } from '@my-home/shared/perf-measure';
import type { LightsAsked } from '../scene/frameControl';
import { MOVING_SCALE } from '../scene/outputSwitches';

const LIGHTS: Partial<Record<PerfWhatIf, LightsAsked>> = {
  'shadows-off': { shadows: false },
  'lamps-2': { lamps: 2 },
  'lamps-0': { lamps: 0 },
  'environment-off': { environmentLight: false },
  'probe-off': { indirectLight: 'studio' },
  'shadow-pcss-off': { contactHardening: false },
  'lamps-baked': { lampLight: 'baked', shadowLamps: 0 },
};

export const lightsAsked = (whatIf: PerfWhatIf | undefined): LightsAsked | undefined =>
  whatIf === undefined ? undefined : LIGHTS[whatIf];

export interface ScalesAsked {
  scale: number;
  movingScale: number;
}

const SCALES: Partial<Record<PerfWhatIf, ScalesAsked>> = {
  'scale-0.5': { scale: 0.5, movingScale: 1 },
  'moving-scale-1': { scale: 1, movingScale: 1 },
};

export const scalesAsked = (whatIf: PerfWhatIf | undefined): ScalesAsked =>
  (whatIf === undefined ? undefined : SCALES[whatIf]) ?? { scale: 1, movingScale: MOVING_SCALE };
