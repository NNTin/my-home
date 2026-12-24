import { chamfer, cornerSide } from '@my-home/shared';
import { LACQUER } from '../../cabinet';
import { colorParam, upright } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

export default definePiece({
  id: 'bath.corner-panel',
  parts: (values) => {
    const { width, depth, height } = sizeOf(values);
    return [
      upright(
        chamfer(width, depth, cornerSide(values)),
        0,
        height,
        colorParam(values, 'color'),
        'body',
        LACQUER,
      ),
    ];
  },
  dimensions: furnitureDimensions,
});
