import type { ParamValues } from '@my-home/shared';
import { GLASS, LACQUER } from '../../cabinet';
import { box, colorParam, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const PANEL = { depth: 0.04, bezel: 0.008, ratio: 9 / 16 };
const FACE = 0.001;
const LIFT = 0.045;
const BASE = 0.012;
const FOOT = { width: 0.04, height: 0.02, at: 0.36 };
const NECK = { width: 0.05, depth: 0.03, grip: 0.1 };

function panelHeight(values: ParamValues): number {
  const { width, height } = sizeOf(values);
  if (values.support === 'bracket') return height;
  return Math.min(width * PANEL.ratio + 2 * PANEL.bezel, height - LIFT);
}

export default definePiece({
  id: 'furniture.screen',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const dark = shade(color, -0.25);
    const tall = panelHeight(values);
    const bottom = h - tall;
    const front = values.support === 'bracket' ? d / 2 : PANEL.depth / 2;
    const back = front - PANEL.depth;
    const panel: Part[] = [
      box(
        [0, h - tall / 2, (back + front - FACE) / 2],
        [w, tall, PANEL.depth - FACE],
        color,
        'body',
        LACQUER,
      ),
      box(
        [0, h - tall / 2, front - FACE / 2],
        [w - 2 * PANEL.bezel, tall - 2 * PANEL.bezel, FACE],
        colorParam(values, 'screenColor'),
        'glass',
        GLASS,
      ),
    ];
    if (values.support === 'bracket') {
      const plate = Math.min(0.3, w * 0.5, tall * 0.6);
      return [
        box(
          [0, h - tall / 2, (back - d / 2) / 2],
          [plate, plate, back + d / 2],
          dark,
          'detail',
          LACQUER,
        ),
        ...panel,
      ];
    }
    if (values.support === 'feet')
      return [
        ...[-1, 1].flatMap((side) => [
          box(
            [side * FOOT.at * w, FOOT.height / 2, 0],
            [FOOT.width, FOOT.height, d],
            dark,
            'detail',
            LACQUER,
          ),
          box(
            [side * FOOT.at * w, (FOOT.height + bottom) / 2, 0],
            [FOOT.width, bottom - FOOT.height, PANEL.depth],
            dark,
            'detail',
            LACQUER,
          ),
        ]),
        ...panel,
      ];
    const grip = Math.min(NECK.grip, tall / 2);
    return [
      box(
        [0, BASE / 2, 0],
        [Math.min(w, Math.max(0.2, w * 0.4)), BASE, d],
        dark,
        'detail',
        LACQUER,
      ),
      box(
        [0, (BASE + bottom + grip) / 2, back - NECK.depth / 2],
        [NECK.width, bottom + grip - BASE, NECK.depth],
        dark,
        'detail',
        LACQUER,
      ),
      ...panel,
    ];
  },
  dimensions: furnitureDimensions,
});
