import { LACQUER } from '../../cabinet';
import { colorParam, cylinder, rod, shade } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const ROSETTE = 0.012;
const BODY = 0.03;
const KNOB = 0.036;
const KNOB_DEPTH = 0.02;
const OUTLET = 0.02;
const DOT = '#2f55a4';
const DOT_DEPTH = 0.002;

export default definePiece({
  id: 'fixture.outdoor-tap',
  parts: (values) => {
    const { width: w, height: h, depth: d } = sizeOf(values);
    const chrome = colorParam(values, 'color');
    const knob = colorParam(values, 'knobColor');
    const axis = h - w / 2;
    const back = -d / 2;
    const bodyEnd = d / 2 - KNOB_DEPTH;
    const bodyFrom = back + ROSETTE;
    const spout = (bodyFrom + bodyEnd) / 2;
    return [
      rod([0, axis, back + ROSETTE / 2], w, ROSETTE, chrome, 'body', 'z', LACQUER),
      rod(
        [0, axis, (bodyFrom + bodyEnd) / 2],
        BODY,
        bodyEnd - bodyFrom,
        chrome,
        'body',
        'z',
        LACQUER,
      ),
      rod(
        [0, axis, bodyEnd + (KNOB_DEPTH - DOT_DEPTH) / 2],
        KNOB,
        KNOB_DEPTH - DOT_DEPTH,
        knob,
        'detail',
        'z',
        LACQUER,
      ),
      rod([0, axis, d / 2 - DOT_DEPTH / 2], KNOB / 3, DOT_DEPTH, DOT, 'detail', 'z', LACQUER),
      {
        ...cylinder([0, axis / 2, spout], OUTLET, axis, shade(chrome, -0.08), 'body'),
        material: LACQUER,
      },
    ];
  },
  dimensions: furnitureDimensions,
});
