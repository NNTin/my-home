import type { ParamValues } from '@my-home/shared';
import { LACQUER } from '../../cabinet';
import { colorParam, cylinder, dimension, lathe, numberParam, shade } from '../../parts';
import { definePiece } from '../../types';
import { sizeOf } from '../../furniture/size';

const LIGHT = { warm: '#ffe4b5', neutral: '#fff8ec', daylight: '#eef5ff' } as const;
const GLOW = { warm: '#fff0dc', neutral: '#fff9f1', daylight: '#f1f6ff' } as const;
const kindOf = (values: ParamValues) =>
  (String(values.light) in LIGHT ? String(values.light) : 'warm') as keyof typeof LIGHT;

const CANDELA = 65;
const RANGE = 6;
const EMITTER_DROP = 0.25;

export default definePiece({
  id: 'fixture.downlight',
  parts: (values) => {
    const { width: D, height: housing } = sizeOf(values);
    const trim = numberParam(values, 'trim');
    const color = colorParam(values, 'trimColor');
    const light = LIGHT[kindOf(values)];
    const [R, inner] = [D / 2, D * 0.36];
    const lens = -Math.min(trim, 0.002);
    return [
      {
        ...cylinder([0, housing / 2, 0], D * 0.8, housing, shade(color, -0.55), 'body'),
        material: LACQUER,
      },
      lathe(
        [0, 0, 0],
        [
          [inner, lens],
          [inner + (trim + lens), -trim],
          [R - trim / 3, -trim],
          [R, (-trim * 2) / 3],
          [R, 0],
          [inner, 0],
          [inner, lens],
        ],
        color,
        'frame',
        LACQUER,
      ),
      { ...cylinder([0, lens - 0.0005, 0], inner * 2, 0.001, light, 'glass'), material: LACQUER },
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
    const { width: D, height: housing } = sizeOf(values);
    const trim = numberParam(values, 'trim');
    return [
      dimension([-D / 2, -trim, D / 2], [D / 2, -trim, D / 2], D, 'Diameter'),
      dimension([D / 2, 0, 0], [D / 2, housing, 0], housing, 'Housing depth'),
    ];
  },
});
