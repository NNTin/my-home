import type { MeasuredRoughness } from '../types';

export const measuredRoughness: Readonly<Record<string, MeasuredRoughness>> = {
  'asphalt-plain': { mean: 0.661, base: 0.631, perLuminance: 0.486 },
  'concrete-screed': { mean: 0.541, base: 0.774, perLuminance: -2.465 },
  'paving-concrete-slab': { mean: 0.863, base: 0.858, perLuminance: 0.023 },
  'roof-clay-tile': { mean: 0.916, base: 0.949, perLuminance: -0.255 },
  'tile-light-60': { mean: 0.055, base: 1.208, perLuminance: -1.219 },
  'tile-oak-look': { mean: 0.531, base: 0.593, perLuminance: -0.253 },
  'wood-veneer': { mean: 0.531, base: 1.188, perLuminance: -2.798 },
};
