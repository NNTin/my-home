import { LACQUER } from '../../cabinet';
import { box, colorParam, dimension, numberParam } from '../../parts';
import { definePiece } from '../../types';

const FRAME = 0.05;
const CLADDING = '#4a4d50';

export default definePiece({
  id: 'window.roof',
  parts: (values, ctx) => {
    const { width: w, height: l } = ctx;
    const t = numberParam(values, 'thickness');
    const f = Math.min(FRAME, w / 4, l / 4);
    return [
      ...[-1, 1].flatMap((side) => [
        box([(side * (w - f)) / 2, 0.005, 0], [f, t + 0.01, l], CLADDING, 'frame', LACQUER),
        box([0, 0.005, (side * (l - f)) / 2], [w - 2 * f, t + 0.01, f], CLADDING, 'frame', LACQUER),
      ]),
      box([0, 0, 0], [w - 2 * f, t, l - 2 * f], colorParam(values, 'glassColor'), 'glass', {
        metalness: numberParam(values, 'metalness'),
        roughness: numberParam(values, 'roughness'),
        receiveShadow: false,
      }),
    ];
  },
  dimensions: (_values, { width: w, height: l }) => [
    dimension([-w / 2, 0, l / 2], [w / 2, 0, l / 2], w, 'Width'),
    dimension([w / 2, 0, -l / 2], [w / 2, 0, l / 2], l, 'Length'),
  ],
});
