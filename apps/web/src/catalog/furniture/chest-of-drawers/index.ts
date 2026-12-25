import { BOARD, FRONT_GAP, GLASS, LACQUER } from '../../cabinet';
import { box, colorParam, numberParam, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const BASE = 0.08;
const RAIL = 0.045;
const PANE_SET_BACK = 0.004;
const PULL = { width: 0.14, height: 0.016, reach: 0.02 };

export default definePiece({
  id: 'furniture.chest-of-drawers',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const glass = colorParam(values, 'glassColor');
    const count = Math.max(1, Math.round(numberParam(values, 'drawers')));
    const frosted = values.fronts !== 'solid';
    const face = d / 2;
    const body = d - BOARD;
    const [bottom, top] = [BASE, h - BOARD];
    const each = (top - bottom) / count;
    const front = (center: Part['center'], size: Part['size'], tone = color) =>
      box(center, size, tone, 'leaf', LACQUER);
    const parts: Part[] = [
      box([0, top / 2, -BOARD / 2], [w, top, body], shade(color, -0.06), 'body', LACQUER),
      box([0, h - BOARD / 2, 0], [w, BOARD, d], color, 'board', LACQUER),
    ];
    for (let i = 0; i < count; i++) {
      const y = bottom + each * (i + 0.5);
      const [fw, fh] = [w - FRONT_GAP, each - FRONT_GAP];
      const z = face - BOARD / 2;
      const rail = Math.min(RAIL, fw / 4, fh / 4);
      if (frosted) {
        parts.push(
          front([0, y + fh / 2 - rail / 2, z], [fw, rail, BOARD]),
          front([0, y - fh / 2 + rail / 2, z], [fw, rail, BOARD]),
          ...[-1, 1].map((side) =>
            front([side * (fw / 2 - rail / 2), y, z], [rail, fh - 2 * rail, BOARD]),
          ),
          box(
            [0, y, z - PANE_SET_BACK / 2],
            [fw - 2 * rail, fh - 2 * rail, BOARD - PANE_SET_BACK],
            glass,
            'glass',
            GLASS,
          ),
        );
      } else {
        parts.push(front([0, y, z], [fw, fh, BOARD]));
      }
      const pull = Math.min(PULL.height, rail / 2);
      parts.push(
        front(
          [0, y + fh / 2 - rail / 2, face + PULL.reach / 2],
          [Math.min(PULL.width, fw / 2), pull, PULL.reach],
          shade(color, -0.1),
        ),
      );
    }
    return parts;
  },
  dimensions: furnitureDimensions,
});
