import { GLASS, LACQUER } from '../../cabinet';
import { box, colorParam, rod, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const FEET = { height: 0.025, size: 0.03 };
const PANE = 0.004;
const FANS = 3;

export default definePiece({
  id: 'furniture.pc-tower',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const side = values.glassSide === 'none' ? 0 : values.glassSide === 'right' ? 1 : -1;
    const tall = h - FEET.height;
    const y = FEET.height + tall / 2;
    const wide = w - (side ? PANE : 0);
    const parts: Part[] = [-1, 1].flatMap((sx) =>
      [-1, 1].map((sz) =>
        box(
          [sx * (w / 2 - FEET.size / 2), FEET.height / 2, sz * (d / 2 - FEET.size / 2)],
          [FEET.size, FEET.height, FEET.size],
          shade(color, -0.4),
          'detail',
          LACQUER,
        ),
      ),
    );
    parts.push(
      box([(-side * PANE) / 2, y, -PANE / 2], [wide, tall, d - PANE], color, 'body', LACQUER),
    );
    if (side)
      parts.push(
        box(
          [side * (w / 2 - PANE / 2), y, -PANE / 2],
          [PANE, tall, d - PANE],
          colorParam(values, 'glassColor'),
          'glass',
          GLASS,
        ),
      );
    const fan = Math.min(w - 0.06, (tall - 0.06) / FANS - 0.012);
    const face = d / 2 - PANE;
    for (let i = 0; i < FANS; i++) {
      const at = h - 0.03 - fan / 2 - i * (fan + 0.012);
      parts.push(
        rod(
          [0, at, face + 0.0015],
          fan,
          0.003,
          colorParam(values, 'fanColor'),
          'detail',
          'z',
          LACQUER,
        ),
        rod([0, at, face + PANE / 2], fan * 0.4, PANE, shade(color, -0.3), 'detail', 'z', LACQUER),
      );
    }
    return parts;
  },
  dimensions: furnitureDimensions,
});
