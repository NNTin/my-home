import { LACQUER } from '../../cabinet';
import { box, colorParam, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const LID = 0.05;
const OVERHANG = 0.01;
const PANEL = 0.006;
const PANEL_WIDTH = 0.4;
const PANEL_GAP = 0.03;

export default definePiece({
  id: 'garden.deck-box',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const bodyHeight = h - LID;
    const bodyWidth = w - 2 * OVERHANG;
    const front = d / 2 - OVERHANG;
    const bodyDepth = 2 * front - PANEL;
    const parts: Part[] = [
      box(
        [0, bodyHeight / 2, -PANEL / 2],
        [bodyWidth, bodyHeight, bodyDepth],
        color,
        'body',
        LACQUER,
      ),
      box([0, h - LID / 2, 0], [w, LID, d], shade(color, 0.06), 'detail', LACQUER),
    ];
    const panels = Math.max(1, Math.round(bodyWidth / PANEL_WIDTH));
    const each = bodyWidth / panels;
    const panel = shade(color, -0.12);
    for (let i = 0; i < panels; i++) {
      parts.push(
        box(
          [-bodyWidth / 2 + (i + 0.5) * each, bodyHeight / 2, front - PANEL / 2],
          [each - PANEL_GAP, bodyHeight * 0.6, PANEL],
          panel,
          'panel',
          LACQUER,
        ),
      );
    }
    return parts;
  },
  dimensions: furnitureDimensions,
});
