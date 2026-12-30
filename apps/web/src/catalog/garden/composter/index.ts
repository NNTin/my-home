import { LACQUER } from '../../cabinet';
import { box, colorParam, shade } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const HATCH = 0.015;
const TAPER = 0.03;
const LOWER = 0.5;
const LID = 0.08;

export default definePiece({
  id: 'garden.composter',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const hatch = colorParam(values, 'hatchColor');
    const body = d - HATCH;
    const back = -HATCH / 2;
    const lower = h * LOWER;
    const lid = h * LID;
    const upper = h - lower - lid;
    return [
      box([0, lower / 2, back], [w, lower, body], color, 'body', LACQUER),
      box(
        [0, lower + upper / 2, back],
        [w - 2 * TAPER, upper, body - 2 * TAPER],
        color,
        'body',
        LACQUER,
      ),
      box(
        [0, h - lid / 2, back],
        [w - TAPER, lid, body - TAPER],
        shade(color, 0.08),
        'detail',
        LACQUER,
      ),
      box(
        [0, 0.03 + lower * 0.25, d / 2 - HATCH / 2],
        [w * 0.45, lower * 0.5, HATCH],
        hatch,
        'detail',
        LACQUER,
      ),
    ];
  },
  dimensions: furnitureDimensions,
});
