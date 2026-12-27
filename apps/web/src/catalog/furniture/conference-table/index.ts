import { METAL, wood } from '../../cabinet';
import { box, colorParam, plank } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const TOP = 0.04;
const LEG = 0.06;
const FOOT = 0.03;
const BEAM = 0.08;
const INSET = 0.35;

export default definePiece({
  id: 'furniture.conference-table',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const top = wood(colorParam(values, 'color'));
    const legs = colorParam(values, 'legColor');
    const under = h - TOP;
    const x = w / 2 - INSET;
    return [
      plank([0, h - TOP / 2, 0], [w, TOP, d], top.color, 'board', top.material),
      box([0, under - BEAM / 2, 0], [2 * x, BEAM, 0.04], legs, 'body', METAL),
      ...[-1, 1].flatMap((side) => [
        box([side * x, FOOT / 2, 0], [LEG + 0.02, FOOT, d * 0.7], legs, 'body', METAL),
        box([side * x, (FOOT + under) / 2, 0], [LEG, under - FOOT, d * 0.55], legs, 'body', METAL),
      ]),
    ];
  },
  dimensions: furnitureDimensions,
});
