import { COUNTER_DESK } from '@my-home/shared';
import { LACQUER, wood } from '../../cabinet';
import { box, colorParam, plank } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const PANEL = 0.04;
const TOP = 0.03;
const LEDGE = 0.3;
const SIDE = 0.03;

export default definePiece({
  id: 'furniture.reception-counter',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const front = colorParam(values, 'color');
    const top = wood(colorParam(values, 'topColor'));
    const desk = COUNTER_DESK - TOP;
    const behind = d - PANEL;
    return [
      box([0, (h - TOP) / 2, d / 2 - PANEL / 2], [w, h - TOP, PANEL], front, 'body', LACQUER),
      plank([0, h - TOP / 2, d / 2 - LEDGE / 2], [w, TOP, LEDGE], top.color, 'board', top.material),
      plank(
        [0, COUNTER_DESK - TOP / 2, -d / 2 + behind / 2],
        [w, TOP, behind],
        top.color,
        'board',
        top.material,
      ),
      ...[-1, 1].map((side) =>
        box(
          [side * (w / 2 - SIDE / 2), desk / 2, -d / 2 + behind / 2],
          [SIDE, desk, behind],
          front,
          'body',
          LACQUER,
        ),
      ),
    ];
  },
  dimensions: furnitureDimensions,
});
