import type { ParamValues } from '@my-home/shared';
import type { PartMaterial } from '../types';

export const CERAMIC: PartMaterial = { finish: 'ceramic.white' };
export const WHITE = '#ffffff';

export const wallSide = (values: ParamValues) => (String(values.corner) === 'right' ? 1 : -1);
