import type { ParamValues } from '@my-home/shared';
import type { Vec2 } from '../../../geom/types';
import { LACQUER } from '../../cabinet';
import { colorParam, cylinder, dimension, lathe, numberParam } from '../../parts';
import type { DimensionLine, Part } from '../../types';
import { definePiece } from '../../types';
import { sizeOf } from '../size';

const GAP = 0.01;
const WALL = 0.008;
const FLOOR = 0.012;

const bowlProfile = (r: number, h: number): Vec2[] => [
  [0, 0],
  [r * 0.75, 0],
  [r, h],
  [r - WALL, h],
  [r * 0.75 - WALL, FLOOR],
  [0, FLOOR],
];

function bowl(x: number, diameter: number, h: number, values: ParamValues): Part[] {
  const r = diameter / 2;
  return [
    lathe([x, 0, 0], bowlProfile(r, h), colorParam(values, 'color'), 'body', LACQUER),
    {
      ...cylinder(
        [x, FLOOR + (h - FLOOR) * 0.25, 0],
        (r * 0.75 - WALL) * 2 + (r - r * 0.75) * 0.5,
        (h - FLOOR) * 0.5,
        colorParam(values, 'foodColor'),
        'detail',
      ),
      material: LACQUER,
    },
  ];
}

function layout(values: ParamValues) {
  const { width: w, depth: d, height: h } = sizeOf(values);
  const n = Math.max(1, Math.round(numberParam(values, 'bowls')));
  const diameter = Math.min(d, (w - (n - 1) * GAP) / n);
  const step = n > 1 ? (w - diameter) / (n - 1) : 0;
  const first = n > 1 ? -w / 2 + diameter / 2 : 0;
  return { w, h, n, diameter, step, first };
}

function dimensions(values: ParamValues): DimensionLine[] {
  const { w, h, n, diameter, step, first } = layout(values);
  const r = diameter / 2;
  const x = first + (n - 1) * step;
  return [
    ...(n > 1 ? [dimension([-w / 2, h, 0], [w / 2, h, 0], w, 'Width')] : []),
    dimension([x, h, r], [x, h, -r], diameter, 'Bowl diameter'),
    dimension([x, 0, 0], [x, h, 0], h, 'Height'),
  ];
}

export default definePiece({
  id: 'furniture.cat-bowls',
  parts: (values) => {
    const { h, n, diameter, step, first } = layout(values);
    return Array.from({ length: n }, (_, i) => bowl(first + i * step, diameter, h, values)).flat();
  },
  dimensions,
});
