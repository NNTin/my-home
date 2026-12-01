import type { ParamValues } from '@my-home/shared';
import { LACQUER } from '../../cabinet';
import { colorParam, cylinder, dimension, lathe } from '../../parts';
import { definePiece } from '../../types';
import { sizeOf } from '../../furniture/size';

const GLOW = { warm: '#fff0dc', neutral: '#fff9f1', daylight: '#f1f6ff' } as const;
const kindOf = (values: ParamValues) =>
  (String(values.light) in GLOW ? String(values.light) : 'warm') as keyof typeof GLOW;

const CANDELA = 180;
const RANGE = 7;
const EMITTER_DROP = 0.3;
const BASE = 0.02;

export default definePiece({
  id: 'fixture.ceiling-light',
  parts: (values) => {
    const { width: D, height } = sizeOf(values);
    const R = D / 2;
    return [
      {
        ...cylinder([0, -BASE / 2, 0], D * 0.86, BASE, colorParam(values, 'baseColor'), 'body'),
        material: LACQUER,
      },
      lathe(
        [0, 0, 0],
        [
          [0, -height],
          [R * 0.55, -height],
          [R * 0.9, -height * 0.72],
          [R, -height * 0.45],
          [R, -BASE],
          [R, -BASE],
          [0, -BASE],
        ],
        colorParam(values, 'shadeColor'),
        'glass',
        LACQUER,
      ),
    ];
  },
  emits: (values) => [
    {
      position: [0, -EMITTER_DROP, 0],
      color: GLOW[kindOf(values)],
      intensity: CANDELA,
      range: RANGE,
    },
  ],
  dimensions: (values) => {
    const { width: D, height } = sizeOf(values);
    return [
      dimension([-D / 2, -BASE, 0], [D / 2, -BASE, 0], D, 'Diameter'),
      dimension([0, 0, 0], [0, -height, 0], height, 'Height'),
    ];
  },
});
