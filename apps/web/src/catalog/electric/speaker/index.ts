import { LACQUER } from '../../cabinet';
import { box, colorParam, rod, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const PLATE = 0.015;
const CONE = 0.004;

export default definePiece({
  id: 'electric.speaker',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const cone = shade(color, -0.35);
    if (values.style === 'satellite') {
      const tall = h - PLATE;
      const front = (d * 0.85) / 2;
      const driver = Math.min(w * 0.6, tall * 0.3);
      return [
        box([0, PLATE / 2, 0], [w, PLATE, d], shade(color, 0.15), 'detail', LACQUER),
        box([0, PLATE + tall / 2, 0], [w * 0.85, tall, d * 0.85], color, 'body', LACQUER),
        ...[0.45, 0.78].map((at) =>
          rod([0, PLATE + tall * at, front], driver, CONE, cone, 'detail', 'z', LACQUER),
        ),
      ];
    }
    const face = d / 2;
    const driver = Math.min(w, h) * 0.7;
    const parts: Part[] = [
      box([0, h / 2, -CONE / 2], [w, h, d - CONE], color, 'body', LACQUER),
      rod([0, h * 0.6, face - CONE / 2], driver, CONE, cone, 'detail', 'z', LACQUER),
      rod([0, h * 0.18, face - CONE / 2], Math.min(w, h) * 0.2, CONE, '#050505', 'detail', 'z'),
    ];
    return parts;
  },
  dimensions: furnitureDimensions,
});
