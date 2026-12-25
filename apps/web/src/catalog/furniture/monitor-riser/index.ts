import { BOARD, METAL, wood } from '../../cabinet';
import { box, colorParam, plank } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const FRAME = { bar: 0.012, inset: 0.03 };

export default definePiece({
  id: 'furniture.monitor-riser',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const { color, material } = wood(colorParam(values, 'color'));
    const legs = colorParam(values, 'legColor');
    const under = h - BOARD;
    const { bar } = FRAME;
    const parts: Part[] = [plank([0, h - BOARD / 2, 0], [w, BOARD, d], color, 'board', material)];
    for (const side of [-1, 1]) {
      const x = side * (w / 2 - FRAME.inset - bar / 2);
      parts.push(box([x, bar / 2, 0], [bar, bar, d], legs, 'detail', METAL));
      for (const end of [-1, 1])
        parts.push(
          box(
            [x, (bar + under) / 2, end * (d / 2 - bar / 2)],
            [bar, under - bar, bar],
            legs,
            'detail',
            METAL,
          ),
        );
    }
    return parts;
  },
  dimensions: furnitureDimensions,
});
