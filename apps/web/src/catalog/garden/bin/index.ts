import { LACQUER } from '../../cabinet';
import { box, colorParam, extrude, rod, shade } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const WHEEL = 0.2;
const GRIP = 0.03;
const LID = 0.04;
const TAPER = 0.05;
const AXLE = 0.025;

export default definePiece({
  id: 'garden.bin',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const wheel = colorParam(values, 'wheelColor');
    const top = h - LID;
    const axle = -d / 2 + WHEEL / 2;
    const [front, back] = [d / 2 - 0.02, axle - 0.02];
    const side: [number, number][] = [
      [back + TAPER, 0.04],
      [front - TAPER, 0.04],
      [front, top],
      [back, top],
    ];
    return [
      extrude([0, 0, 0], side, w - 0.02, color, 'body', -Math.PI / 2, LACQUER),
      box([0, top + LID / 2, 0.01], [w, LID, d - 0.02], shade(color, 0.08), 'detail', LACQUER),
      box(
        [0, top - GRIP / 2, back - GRIP / 2],
        [w - 0.06, GRIP, GRIP],
        shade(color, -0.2),
        'handle',
        LACQUER,
      ),
      box([0, WHEEL / 2, axle], [w - 0.04, AXLE, AXLE], shade(wheel, 0.2), 'detail', LACQUER),
      ...[-1, 1].map((side) =>
        rod([(side * (w - 0.08)) / 2, WHEEL / 2, axle], WHEEL, 0.06, wheel, 'detail', 'x', LACQUER),
      ),
    ];
  },
  dimensions: furnitureDimensions,
});
