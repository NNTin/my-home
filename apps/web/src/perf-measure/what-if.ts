import type { PerfWhatIf } from '@my-home/shared/perf-measure';
import type { LightsAsked } from '../scene/frameControl';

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
