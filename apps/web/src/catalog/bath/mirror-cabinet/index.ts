import { BOARD, doors, fittingParts, GLASS, LACQUER } from '../../cabinet';
import { box, colorParam, numberParam } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

export default definePiece({
  id: 'bath.mirror-cabinet',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const count = fittingParts(numberParam(values, 'doors'), w, 0.2);
    return [
      box([0, h / 2, -BOARD / 2], [w, h, d - BOARD], colorParam(values, 'color'), 'body', LACQUER),
      ...doors(count, w, 0, h, d / 2, colorParam(values, 'mirrorColor'), undefined, GLASS),
    ];
  },
  dimensions: furnitureDimensions,
});
