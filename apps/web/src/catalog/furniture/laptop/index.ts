import { GLASS, LACQUER } from '../../cabinet';
import { box, colorParam, leaningBack, shade } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const BASE = 0.018;
const LID = 0.008;
const LEAN = 0.25;
const BEZEL = 0.012;

export default definePiece({
  id: 'furniture.laptop',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const length = (h - BASE - LID * Math.sin(LEAN)) / Math.cos(LEAN);
    return [
      box([0, BASE / 2, 0], [w, BASE, d], color, 'body', LACQUER),
      box(
        [0, BASE + 0.001, d / 2 - d * 0.3],
        [w - 0.04, 0.002, d * 0.4],
        shade(color, -0.5),
        'detail',
        LACQUER,
      ),
      leaningBack(box([0, 0, 0], [w, length, LID], color, 'body', LACQUER), LEAN, h, -d / 2),
      leaningBack(
        box(
          [0, 0, 0],
          [w - 2 * BEZEL, length - BEZEL, LID],
          colorParam(values, 'screenColor'),
          'glass',
          GLASS,
        ),
        LEAN,
        h - BEZEL,
        -d / 2 + 0.003,
      ),
    ];
  },
  dimensions: furnitureDimensions,
});
