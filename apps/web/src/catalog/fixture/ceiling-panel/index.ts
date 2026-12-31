import type { ParamValues } from '@my-home/shared';
import { LACQUER } from '../../cabinet';
import { box, colorParam, cylinder, dimension, numberParam } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { luminance, seenLamp } from '../../kelvin';

const KELVIN = { warm: 2700, neutral: 4000, daylight: 5000 } as const;
const kindOf = (values: ParamValues) =>
  (String(values.light) in KELVIN ? String(values.light) : 'neutral') as keyof typeof KELVIN;
const colourOf = (values: ParamValues) => seenLamp(KELVIN[kindOf(values)]);

const CANDELA = 160;
const DIFFUSER_GLOW = 2.5;
const RIM = 0.012;
const DIFFUSER = 0.001;
const RANGE = 7;
const EMITTER_DROP = 0.25;
const DEGREE = Math.PI / 180;
export const PANEL_BEAM = { inner: 45 * DEGREE, outer: 85 * DEGREE, residual: 0.08 } as const;

const round = (values: ParamValues) => values.shape === 'round';

function slab(values: ParamValues, y: number, across: number, thick: number, color: string): Part {
  return round(values)
    ? cylinder([0, y, 0], across, thick, color, 'body')
    : box([0, y, 0], [across, thick, across], color, 'body');
}

export default definePiece({
  id: 'fixture.ceiling-panel',
  parts: (values) => {
    const size = numberParam(values, 'diameter');
    const thick = numberParam(values, 'height');
    const color = colorParam(values, 'color');
    const inner = size - 2 * RIM;
    const body = thick - DIFFUSER;
    return [
      { ...slab(values, -body / 2, size, body, color), material: LACQUER },
      {
        ...slab(values, -thick + DIFFUSER / 2, inner, DIFFUSER, colourOf(values)),
        role: 'glass',
        material: { ...LACQUER, glow: DIFFUSER_GLOW, lamp: true, castShadow: false },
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
        beam: PANEL_BEAM,
      },
    ];
  },
  dimensions: (values) => {
    const size = numberParam(values, 'diameter');
    const thick = numberParam(values, 'height');
    const name = round(values) ? 'Diameter' : 'Side';
    return [
      dimension([-size / 2, -thick, size / 2], [size / 2, -thick, size / 2], size, name),
      dimension([size / 2, -thick, 0], [size / 2, 0, 0], thick, 'Thickness'),
    ];
  },
});
