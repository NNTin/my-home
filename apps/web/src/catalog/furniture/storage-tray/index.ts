import { trayCells } from '@my-home/shared';
import type { Vec3 } from '../../../geom/types';
import { LACQUER } from '../../cabinet';
import { box, colorParam } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

export default definePiece({
  id: 'furniture.storage-tray',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const [inside] = trayCells(values);
    const bottom = inside?.floor ?? 0;
    const sides = (w - (inside?.width ?? w)) / 2;
    const ends = (d - (inside?.depth ?? d)) / 2;
    const wall = (center: Vec3, size: Vec3) => box(center, size, color, 'body', LACQUER);
    return [
      wall([0, bottom / 2, 0], [w, bottom, d]),
      wall([-w / 2 + sides / 2, h / 2, 0], [sides, h, d]),
      wall([w / 2 - sides / 2, h / 2, 0], [sides, h, d]),
      wall([0, h / 2, -d / 2 + ends / 2], [w - 2 * sides, h, ends]),
      wall([0, h / 2, d / 2 - ends / 2], [w - 2 * sides, h, ends]),
    ];
  },
  dimensions: furnitureDimensions,
});
