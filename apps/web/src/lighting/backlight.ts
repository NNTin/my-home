import { daylitEnvironment, type LightRig } from './rig';
import { STUDIO_IRRADIANCE } from './sky';

export const daylightOnWindow = (rig: Pick<LightRig, 'environment' | 'skyLight'>): number =>
  STUDIO_IRRADIANCE.side * daylitEnvironment(rig) * (rig.skyLight ?? 1);
