import type { ParamValues } from '@my-home/shared';
import { LACQUER } from '../../cabinet';
import { colorParam, cylinder, dimension, lathe, numberParam, shade } from '../../parts';
import { definePiece } from '../../types';
import { sizeOf } from '../../furniture/size';
import { luminance, seenLamp } from '../../kelvin';

const KELVIN = { warm: 2700, neutral: 3500, daylight: 5000 } as const;
const kindOf = (values: ParamValues) =>
  (String(values.light) in KELVIN ? String(values.light) : 'warm') as keyof typeof KELVIN;
const colourOf = (values: ParamValues) => seenLamp(KELVIN[kindOf(values)]);

const CANDELA = 65;
const LENS_GLOW = 2.5;
const RANGE = 6;
const EMITTER_DROP = 0.25;
const DEGREE = Math.PI / 180;
export const BEAM = { inner: 30 * DEGREE, outer: 70 * DEGREE, residual: 0.05 } as const;

export default definePiece({
  id: 'fixture.downlight',
  parts: (values) => {
    const { width: D, height: housing } = sizeOf(values);
    const trim = numberParam(values, 'trim');
    const color = colorParam(values, 'trimColor');
    const light = colourOf(values);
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
      {
        ...cylinder([0, lens - 0.0005, 0], inner * 2, 0.001, light, 'glass'),
        material: { ...LACQUER, glow: LENS_GLOW, lamp: true, castShadow: false },
      },
    ];
  },
  emits: (values) => {
    const color = colourOf(values);
    return [
      {
        position: [0, -EMITTER_DROP, 0],
        color,
        intensity: CANDELA / luminance(color),
        range: RANGE,
        beam: BEAM,
      },
    ];
  },
  dimensions: (values) => {
    const { width: D, height: housing } = sizeOf(values);
    const trim = numberParam(values, 'trim');
    return [
      dimension([-D / 2, -trim, D / 2], [D / 2, -trim, D / 2], D, 'Diameter'),
      dimension([D / 2, 0, 0], [D / 2, housing, 0], housing, 'Housing depth'),
    ];
  },
});
