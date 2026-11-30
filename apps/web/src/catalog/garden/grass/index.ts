import type { Vec2 } from '../../../geom/types';
import { colorParam, cylinder, extrude, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { roundDimensions, sizeOf } from '../../furniture/size';
import { jitter } from '../random';

const BLADES = 24;
const BLADE = 0.004;

const blade = (length: number): Vec2[] => [
  [-0.02, 0],
  [0.02, 0],
  [0.003, length],
  [-0.003, length],
];

export default definePiece({
  id: 'garden.grass',
  parts: (values) => {
    const { width: w, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const parts: Part[] = [
      cylinder([0, h * 0.08, 0], w * 0.4, h * 0.16, shade(color, -0.25), 'body'),
    ];
    for (let i = 0; i < BLADES; i++) {
      const turn = ((i + jitter(i) * 0.5) / BLADES) * 6 * Math.PI;
      const out = i === 0 ? 0 : 0.25 + 0.75 * jitter(i + 30);
      const tip: Vec2 = [(w / 2) * out, h * (1 - 0.45 * out * (0.6 + 0.4 * jitter(i + 60)))];
      const lean = Math.atan2(tip[0], tip[1]);
      const length = Math.hypot(tip[0], tip[1]);
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const reach = (Math.sin(lean) * length) / 2;
      parts.push({
        ...extrude([0, 0, 0], blade(length), BLADE, shade(color, (i % 4) * 0.05 - 0.05), 'detail'),
        rotationX: lean,
        rotationY: turn,
        center: [
          s * reach,
          (Math.cos(lean) * length) / 2 + (BLADE / 2) * Math.sin(lean),
          c * reach,
        ],
      });
    }
    return parts;
  },
  dimensions: roundDimensions,
});
