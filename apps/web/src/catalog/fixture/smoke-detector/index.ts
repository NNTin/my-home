import { LACQUER } from '../../cabinet';
import { colorParam, cylinder, dimension, numberParam, shade } from '../../parts';
import { definePiece } from '../../types';

const BASE = 0.012;
const VENT = 0.008;
const BUTTON = 0.025;

export default definePiece({
  id: 'fixture.smoke-detector',
  parts: (values) => {
    const D = numberParam(values, 'diameter');
    const h = numberParam(values, 'height');
    const color = colorParam(values, 'color');
    const dome = h - BASE - VENT;
    return [
      { ...cylinder([0, -BASE / 2, 0], D, BASE, color, 'body'), material: LACQUER },
      {
        ...cylinder([0, -BASE - VENT / 2, 0], D * 0.9, VENT, shade(color, -0.25), 'body'),
        material: LACQUER,
      },
      {
        ...cylinder([0, -BASE - VENT - dome / 2, 0], D * 0.82, dome, color, 'body'),
        material: LACQUER,
      },
      {
        ...cylinder([0, -h + 0.001, 0], BUTTON, 0.002, shade(color, -0.12), 'detail'),
        material: LACQUER,
      },
    ];
  },
  dimensions: (values) => {
    const D = numberParam(values, 'diameter');
    const h = numberParam(values, 'height');
    return [
      dimension([-D / 2, -h, D / 2], [D / 2, -h, D / 2], D, 'Diameter'),
      dimension([D / 2, -h, 0], [D / 2, 0, 0], h, 'Thickness'),
    ];
  },
});
