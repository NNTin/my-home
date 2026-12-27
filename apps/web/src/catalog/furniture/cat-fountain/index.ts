import { LACQUER, METAL } from '../../cabinet';
import { box, colorParam, roundedBox } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const LID = 0.008;
const SKIN = 0.004;
const PUMP = 0.035;

export default definePiece({
  id: 'furniture.cat-fountain',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const pump = Math.min(PUMP, h * 0.3);
    const tank = h - LID - pump;
    const light = Math.min(0.04, tank * 0.4, w * 0.3);
    return [
      roundedBox(
        [0, tank / 2, -SKIN / 2],
        [w, tank, d - SKIN],
        0.015,
        colorParam(values, 'color'),
        'body',
        LACQUER,
      ),
      box(
        [0, tank + LID / 2, -SKIN / 2],
        [w, LID, d - SKIN],
        colorParam(values, 'lidColor'),
        'panel',
        METAL,
      ),
      box(
        [0, tank + LID + pump / 2, -d / 4],
        [Math.min(PUMP, w * 0.3), pump, Math.min(PUMP, d * 0.3)],
        '#1c1d20',
        'detail',
        LACQUER,
      ),
      box(
        [0, tank * 0.45, d / 2 - SKIN],
        [light, light, SKIN * 2],
        colorParam(values, 'lightColor'),
        'detail',
        LACQUER,
      ),
    ];
  },
  dimensions: furnitureDimensions,
});
