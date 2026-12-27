import { chamfer, cornerSide } from '@my-home/shared';
import { LACQUER } from '../../cabinet';
import { colorParam, upright } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';
import { fromTheFloor, LARGE_TILE } from '../sanitary';

export default definePiece({
  id: 'bath.corner-panel',
  parts: (values) => {
    const { width, depth, height } = sizeOf(values);
    const tiled = String(values.tiles) === 'joints';
    const face = Math.hypot(width, depth);
    const along = cornerSide(values) * width;
    return [
      {
        ...upright(
          chamfer(width, depth, cornerSide(values)),
          0,
          height,
          colorParam(values, 'color'),
          'body',
          tiled ? LARGE_TILE : LACQUER,
        ),
        ...(tiled && {
          uv: fromTheFloor([-along / 2, 0, -depth / 2], [along / face, 0, depth / face]),
        }),
      },
    ];
  },
  dimensions: furnitureDimensions,
});
