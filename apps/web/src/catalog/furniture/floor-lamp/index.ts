import type { Vec2 } from '../../../geom/types';
import { LACQUER } from '../../cabinet';
import { colorParam, cylinder, lathe, rod, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { roundDimensions, sizeOf } from '../size';

const FOOT = 0.025;
const POLE = 0.022;
const DOME = 0.17;
const TUBE = 0.014;
const INSIDE = '#f2efe6';

export default definePiece({
  id: 'furniture.floor-lamp',
  parts: (values) => {
    const { width: across, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const plain = (part: Part): Part => ({ ...part, material: LACQUER });
    const foot = plain(cylinder([0, FOOT / 2, 0], across, FOOT, color, 'body'));
    if (values.head === 'ring') {
      const y = h - TUBE;
      const radius = across / 2 - TUBE;
      const ring: Vec2[] = Array.from({ length: 9 }, (_, i) => {
        const turn = (2 * Math.PI * (i % 8)) / 8;
        return [radius + TUBE * Math.cos(turn), TUBE * Math.sin(turn)];
      });
      return [
        foot,
        plain(cylinder([0, (FOOT + h) / 2, 0], POLE, h - FOOT, color, 'body')),
        rod([radius / 2, y, 0], POLE * 0.8, radius, color, 'detail', 'x', LACQUER),
        lathe([0, y, 0], ring, shade(color, 0.05), 'detail', LACQUER),
      ];
    }
    const lip = 0.004;
    const under = h - lip - DOME;
    return [
      foot,
      plain(cylinder([0, (FOOT + under) / 2, 0], POLE, under - FOOT, color, 'body')),
      lathe(
        [0, under, 0],
        [
          [0, 0],
          [0.035, 0],
          [0.035, 0],
          [across * 0.36, DOME * 0.45],
          [across / 2, DOME],
          [across / 2, DOME],
          [0, DOME],
        ],
        color,
        'detail',
        LACQUER,
      ),
      plain(cylinder([0, h - lip / 2, 0], across - 0.02, lip, INSIDE, 'detail')),
    ];
  },
  dimensions: roundDimensions,
});
