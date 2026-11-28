import { furnitureSize, type ParamValues } from '@my-home/shared';
import { dimension } from '../parts';
import type { DimensionLine } from '../types';

export const sizeOf = furnitureSize;

export function furnitureDimensions(values: ParamValues): DimensionLine[] {
  const { width: w, depth: d, height: h } = furnitureSize(values);
  return [
    dimension([-w / 2, 0, d / 2], [w / 2, 0, d / 2], w, 'Width'),
    dimension([w / 2, 0, d / 2], [w / 2, 0, -d / 2], d, 'length' in values ? 'Length' : 'Depth'),
    dimension([w / 2, 0, -d / 2], [w / 2, h, -d / 2], h, 'Height'),
  ];
}

export function roundDimensions(values: ParamValues): DimensionLine[] {
  const { width: w, height: h } = furnitureSize(values);
  return [
    dimension([-w / 2, 0, w / 2], [w / 2, 0, w / 2], w, 'Diameter'),
    dimension([w / 2, 0, 0], [w / 2, h, 0], h, 'Height'),
  ];
}
