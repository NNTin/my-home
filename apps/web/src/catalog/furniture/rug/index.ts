import { FABRIC } from '../../cabinet';
import { colorParam, numberParam, slab, textured } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

export default definePiece({
  id: 'furniture.rug',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const border = Math.min(numberParam(values, 'borderWidth'), Math.min(w, d) / 5);
    return [
      slab(
        [0, (h * 0.8) / 2, 0],
        [w, h * 0.8, d],
        0.02,
        colorParam(values, 'borderColor'),
        'body',
        FABRIC,
      ),
      slab(
        [0, h / 2, 0],
        [w - 2 * border, h, d - 2 * border],
        0.01,
        colorParam(values, 'color'),
        'body',
        textured(FABRIC, values),
      ),
    ];
  },
  dimensions: furnitureDimensions,
});
