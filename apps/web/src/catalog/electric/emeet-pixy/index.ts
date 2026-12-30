import { LACQUER } from '../../cabinet';
import { box, colorParam } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

export default definePiece({
  id: 'electric.emeet-pixy',
  parts: (values) => {
    const { width: w, height: h, depth: d } = sizeOf(values);
    return [box([0, h / 2, 0], [w, h, d], colorParam(values, 'color'), 'body', LACQUER)];
  },
  dimensions: furnitureDimensions,
});
