import { FABRIC } from '../../cabinet';
import { box, colorParam } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const EDGE = 0.015;

export default definePiece({
  id: 'furniture.scratching-mat',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const edge = colorParam(values, 'borderColor');
    const band = (y: number) => box([0, y, 0], [w, EDGE, d], edge, 'detail', FABRIC);
    const stile = (x: number) =>
      box([x, h / 2, 0], [EDGE, h - 2 * EDGE, d], edge, 'detail', FABRIC);
    return [
      band(EDGE / 2),
      box(
        [0, h / 2, 0],
        [w - 2 * EDGE, h - 2 * EDGE, d],
        colorParam(values, 'color'),
        'panel',
        FABRIC,
      ),
      stile(-w / 2 + EDGE / 2),
      stile(w / 2 - EDGE / 2),
      band(h - EDGE / 2),
    ];
  },
  dimensions: furnitureDimensions,
});
