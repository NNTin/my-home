import { box, colorParam, dimension, lathe, numberParam, shade } from '../../parts';
import { definePiece } from '../../types';
import { roundDimensions, sizeOf } from '../../furniture/size';

const LEG = 0.03;
const LEGS_AT = 0.4;
const DIP = 0.02;
const RAISED = 0.45;

export default definePiece({
  id: 'garden.fire-bowl',
  parts: (values) => {
    const { width: w, height: h } = sizeOf(values);
    const legs = numberParam(values, 'legs');
    const color = colorParam(values, 'color');
    const r = w / 2;
    const bottom = h * RAISED;
    const bowl = lathe(
      [0, 0, 0],
      [
        [0, bottom],
        [r / 2, bottom + DIP],
        [r, h],
      ],
      color,
      'body',
    );
    const reach = r * LEGS_AT;
    const top = bottom + DIP;
    return [
      bowl,
      ...Array.from({ length: legs }, (_, i) => {
        const a = (2 * Math.PI * i) / legs;
        return box(
          [reach * Math.cos(a), top / 2, reach * Math.sin(a)],
          [LEG, top, LEG],
          shade(color, -0.2),
          'post',
        );
      }),
    ];
  },
  dimensions: (values) => {
    const { width: w, height: h } = sizeOf(values);
    return [
      dimension([-w / 2, h, 0], [w / 2, h, 0], w, 'Diameter'),
      ...roundDimensions(values).filter((line) => line.name === 'Height'),
    ];
  },
});
