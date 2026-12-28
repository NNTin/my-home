import { SCREEN_WALL_BEZEL as BEZEL, SCREEN_WALL_DEPTH, screenWallLayout } from '@my-home/shared';
import { LACQUER } from '../../cabinet';
import { box, colorParam } from '../../parts';
import { definePiece } from '../../types';
import { glowing, SCREEN_GLOW } from '../infrastructure';
import { furnitureDimensions, sizeOf } from '../size';

const FACE = 0.002;

export default definePiece({
  id: 'furniture.screen-wall',
  parts: (values) => {
    const { width: w, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const lit = colorParam(values, 'screenColor');
    return [
      box([0, h / 2, -FACE / 2], [w, h, SCREEN_WALL_DEPTH - FACE], color, 'body', LACQUER),
      ...screenWallLayout(values).map((cell) =>
        box(
          [cell.x, cell.y, SCREEN_WALL_DEPTH / 2 - FACE / 2],
          [cell.width - 2 * BEZEL, cell.height - 2 * BEZEL, FACE],
          lit,
          'glass',
          glowing(SCREEN_GLOW),
        ),
      ),
    ];
  },
  dimensions: furnitureDimensions,
});
