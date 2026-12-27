import { rackLayout } from '@my-home/shared';
import { colorParam } from '../../parts';
import { definePiece } from '../../types';
import { blanks, ledOf, plate, rackFrame } from '../infrastructure';
import { furnitureDimensions, sizeOf } from '../size';

export default definePiece({
  id: 'furniture.server-rack',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const server = colorParam(values, 'serverColor');
    const light = colorParam(values, 'ledColor');
    const { units, slots, filled } = rackLayout(values);
    return [
      ...rackFrame(w, d, h, color),
      ...blanks(w, d, h, 1, 1, color),
      ...slots.flatMap((slot) => [plate(w, d, slot, server), ledOf(w, d, slot, light)]),
      ...blanks(w, d, h, filled + 1, units, color),
    ];
  },
  dimensions: furnitureDimensions,
});
