import { LACQUER, METAL } from '../../cabinet';
import { box, colorParam, cylinder, numberParam, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const CASTOR = 0.06;
const FRONT = 0.012;
const BAR = 0.012;
const GAP = 0.004;
const LID = 0.03;

export default definePiece({
  id: 'furniture.tool-cabinet',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const drawers = Math.max(1, Math.round(numberParam(values, 'drawers')));
    const body = d - FRONT - BAR;
    const face = -d / 2 + body;
    const parts: Part[] = [
      box(
        [0, (CASTOR + h - LID) / 2, -d / 2 + body / 2],
        [w, h - LID - CASTOR, body],
        color,
        'body',
        LACQUER,
      ),
      box([0, h - LID / 2, 0], [w, LID, d], shade(color, -0.4), 'board', LACQUER),
    ];
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        parts.push({
          ...cylinder(
            [sx * (w / 2 - 0.05), CASTOR / 2, sz * (body / 2 - 0.05) - FRONT],
            CASTOR,
            CASTOR,
            '#2b2b2b',
            'detail',
          ),
          material: LACQUER,
        });
    const tall = (h - LID - CASTOR - 0.02) / drawers;
    for (let i = 0; i < drawers; i++) {
      const y = CASTOR + 0.02 + tall * (i + 0.5);
      parts.push(
        box([0, y, face + FRONT / 2], [w - 0.03, tall - GAP, FRONT], color, 'leaf', LACQUER),
        box(
          [0, y + tall / 2 - 0.03, face + FRONT + BAR / 2],
          [w * 0.6, 0.015, BAR],
          '#c8ccd0',
          'handle',
          METAL,
        ),
      );
    }
    return parts;
  },
  dimensions: furnitureDimensions,
});
