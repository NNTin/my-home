import { LACQUER } from '../../cabinet';
import { box, colorParam, numberParam } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const ENDS: Record<string, readonly (1 | -1)[]> = { left: [-1], right: [1], both: [-1, 1] };

export default definePiece({
  id: 'bath.ledge',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const top = Math.min(numberParam(values, 'top'), h / 2);
    const topColor = colorParam(values, 'topColor');
    const sides = ENDS[String(values.ends)] ?? [];
    const end = Math.min(top, w / 4);
    const body = w - sides.length * end;
    const shift = (sides.reduce((sum: number, side) => sum - side, 0) * end) / 2;
    return [
      box(
        [shift, (h - top) / 2, 0],
        [body, h - top, d],
        colorParam(values, 'color'),
        'body',
        LACQUER,
      ),
      box([0, h - top / 2, 0], [w, top, d], topColor, 'detail', LACQUER),
      ...sides.map((side) =>
        box(
          [(side * (w - end)) / 2, (h - top) / 2, 0],
          [end, h - top, d],
          topColor,
          'detail',
          LACQUER,
        ),
      ),
    ];
  },
  dimensions: furnitureDimensions,
});
