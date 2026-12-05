import type { ParamValues } from '@my-home/shared';
import { BOARD, handle, LACQUER, METAL, wood } from '../../cabinet';
import { box, colorParam, numberParam, plank, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const TOP = 0.03;
const PEDESTAL = 0.4;

function sitStand(values: ParamValues, worktop: Part): Part[] {
  const { width, depth, height } = sizeOf(values);
  const color = colorParam(values, 'baseColor');
  const under = height - TOP;
  const foot = 0.035;
  const parts: Part[] = [worktop];
  for (const side of [-1, 1]) {
    const x = side * (width / 2 - 0.13);
    parts.push(
      box([x, foot / 2, 0], [0.075, foot, depth - 0.08], color, 'body', METAL),
      box([x, foot + 0.15, 0], [0.075, 0.3, 0.075], color, 'body', METAL),
      box([x, (under + foot) / 2, 0], [0.06, under - foot, 0.06], color, 'body', METAL),
      box([x, under - 0.018, 0], [0.1, 0.036, depth - 0.17], color, 'body', METAL),
    );
  }
  const screen = Math.min(numberParam(values, 'screenWidth'), width - 0.11);
  if (screen < 0.1) return parts;
  const x = width / 2 - 0.055 - screen / 2;
  const z = -depth / 2 + 0.014;
  parts.push(box([x, height + 0.17, z], [screen, 0.32, 0.02], '#f0efea', 'board', LACQUER));
  for (const side of [-1, 1]) {
    parts.push(
      box(
        [x + side * (screen / 2 - 0.035), height, z + 0.01],
        [0.026, 0.081, 0.035],
        color,
        'detail',
        METAL,
      ),
    );
  }
  return parts;
}

export default definePiece({
  id: 'furniture.desk',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const { color, material } = wood(colorParam(values, 'color'));
    const worktop = plank([0, h - TOP / 2, 0], [w, TOP, d], color, 'board', material);
    if (values.base === 'sit-stand') return sitStand(values, worktop);
    const dark = shade(color, -0.25);
    const under = h - TOP;
    const parts: Part[] = [
      worktop,
      ...[-1, 1].map((side) =>
        box(
          [side * (w / 2 - BOARD / 2 - 0.01), under / 2, 0],
          [BOARD, under, d - 0.04],
          dark,
          'body',
          material,
        ),
      ),
      box(
        [0, under - 0.18, -d / 2 + 0.05],
        [w - 0.02 - 2 * BOARD, 0.36, BOARD],
        dark,
        'body',
        material,
      ),
    ];
    if (w - PEDESTAL >= 0.75) {
      const x = w / 2 - 0.01 - BOARD - PEDESTAL / 2;
      const [bottom, face] = [0.08, d / 2 - 0.03];
      const drawer = (under - bottom) / 3;
      parts.push(
        box(
          [x, (bottom + under) / 2, -BOARD / 2 - 0.01],
          [PEDESTAL, under - bottom, d - 0.04 - BOARD],
          dark,
          'body',
          material,
        ),
      );
      for (let i = 0; i < 3; i++) {
        const y = bottom + drawer * (i + 0.5);
        parts.push(
          box(
            [x, y, face - BOARD / 2],
            [PEDESTAL - 0.004, drawer - 0.004, BOARD],
            color,
            'leaf',
            material,
          ),
          handle(x, y + drawer / 2 - 0.045, face, 0.16, shade(color, -0.7)),
        );
      }
    }
    return parts;
  },
  dimensions: furnitureDimensions,
});
