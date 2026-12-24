import { GLASS, LACQUER } from '../../cabinet';
import { box, colorParam, rod, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const BASE = 0.05;
const BODY = 0.72;
const PANE = 0.004;
const SPOOL = { diameter: 0.19, width: 0.065, gap: 0.024 };

export default definePiece({
  id: 'furniture.printer-3d',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const glass = colorParam(values, 'glassColor');
    const body = BODY * h;
    const frame = Math.min(0.035, w * 0.08);
    const door = { bottom: BASE + frame, top: body - 2 * frame };
    const parts: Part[] = [
      box([0, BASE / 2, 0], [w, BASE, d], shade(color, -0.3), 'body', LACQUER),
      box([0, (BASE + body) / 2, -PANE / 2], [w, body - BASE, d - PANE], color, 'body', LACQUER),
      box(
        [0, (door.bottom + door.top) / 2, d / 2 - PANE / 2],
        [w - 2 * frame, door.top - door.bottom, PANE],
        glass,
        'glass',
        GLASS,
      ),
      box(
        [w / 2 - frame - 0.04, body - 1.6 * frame, d / 2 - PANE / 2],
        [0.08, 0.8 * frame, PANE],
        shade(glass, 0.5),
        'detail',
        GLASS,
      ),
      box([0, (body + h) / 2, 0], [w, h - body, d], glass, 'glass', GLASS),
    ];
    const side = values.spools === 'none' ? 0 : values.spools === 'left' ? -1 : 1;
    if (!side) return parts;
    const round = Math.min(SPOOL.diameter, (d - 0.04 - SPOOL.gap) / 2, body - BASE - 0.04);
    for (const end of [-1, 1])
      parts.push(
        rod(
          [
            side * (w / 2 + SPOOL.width / 2),
            BASE + (body - BASE) * 0.55,
            (end * (round + SPOOL.gap)) / 2,
          ],
          round,
          SPOOL.width,
          colorParam(values, 'spoolColor'),
          'detail',
          'x',
          LACQUER,
        ),
      );
    return parts;
  },
  dimensions: furnitureDimensions,
});
