import { LACQUER } from '../../cabinet';
import { box, colorParam, dimension, rod, shade } from '../../parts';
import { definePiece, type DimensionLine, type Part } from '../../types';
import { sizeOf } from '../../furniture/size';

const PROUD = 0.003;
const ROCKER = 0.055;
const INSERT = 0.05;

export default definePiece({
  id: 'electric.wall-fitting',
  parts: (values) => {
    const { width: w, height: h, depth: d } = sizeOf(values);
    const color = colorParam(values, 'color');
    const front = d / 2 - PROUD / 2;
    const plate = box([0, h / 2, -PROUD / 2], [w, h, d - PROUD], color, 'body', LACQUER);
    if (values.fitting === 'switch') {
      const side = Math.min(ROCKER, w - 0.02);
      return [
        plate,
        box([0, h / 2, front], [side, side, PROUD], shade(color, -0.04), 'detail', LACQUER),
      ];
    }
    const count = values.fitting === 'double' ? 2 : 1;
    const cell = w / count;
    const insert = Math.min(INSERT, cell - 0.02, h - 0.02);
    const inserts: Part[] = Array.from({ length: count }, (_, i) =>
      rod(
        [-w / 2 + cell * (i + 0.5), h / 2, front],
        insert,
        PROUD,
        shade(color, -0.12),
        'detail',
        'z',
        LACQUER,
      ),
    );
    return [plate, ...inserts];
  },
  dimensions: (values): DimensionLine[] => {
    const { width: w, height: h, depth: d } = sizeOf(values);
    return [
      dimension([-w / 2, 0, -d / 2], [w / 2, 0, -d / 2], w, 'Width'),
      dimension([w / 2, 0, -d / 2], [w / 2, h, -d / 2], h, 'Height'),
    ];
  },
});
