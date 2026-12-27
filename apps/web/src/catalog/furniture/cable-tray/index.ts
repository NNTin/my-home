import { METAL } from '../../cabinet';
import { box, colorParam } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const RAIL = 0.012;
const RUNG = { width: 0.025, height: 0.012, pitch: 0.25 };

export default definePiece({
  id: 'furniture.cable-tray',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const rungs = Math.max(2, Math.floor(w / RUNG.pitch) + 1);
    const pitch = (w - RUNG.width) / (rungs - 1);
    const parts: Part[] = [-1, 1].map((side) =>
      box([0, h / 2, side * (d / 2 - RAIL / 2)], [w, h, RAIL], color, 'frame', METAL),
    );
    for (let i = 0; i < rungs; i++)
      parts.push(
        box(
          [-w / 2 + RUNG.width / 2 + i * pitch, RUNG.height / 2, 0],
          [RUNG.width, RUNG.height, d - 2 * RAIL],
          color,
          'detail',
          METAL,
        ),
      );
    return parts;
  },
  dimensions: furnitureDimensions,
});
