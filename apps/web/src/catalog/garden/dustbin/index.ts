import { LACQUER } from '../../cabinet';
import { box, colorParam, cylinder, dimension, shade } from '../../parts';
import { definePiece } from '../../types';
import { roundDimensions, sizeOf } from '../../furniture/size';

const HANDLE = 0.025;
const RIM = 0.012;
const LID = 0.04;

function shapeOf(width: number, height: number) {
  const outer = width / 2;
  const body = height - LID;
  const handleY = body - 0.08;
  return { outer, body, handleY, radius: outer - HANDLE };
}

export default definePiece({
  id: 'garden.dustbin',
  parts: (values) => {
    const { width: w, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const metal = shade(color, -0.15);
    const { outer, body, handleY, radius } = shapeOf(w, h);
    return [
      { ...cylinder([0, body / 2, 0], 2 * radius, body, color, 'body'), material: LACQUER },
      {
        ...cylinder([0, body + LID / 2, 0], 2 * (radius + RIM), LID, shade(color, 0.06), 'detail'),
        material: LACQUER,
      },
      ...[-1, 1].map((side) =>
        box(
          [side * (outer - HANDLE / 2), handleY, 0],
          [HANDLE, 0.03, 0.1],
          metal,
          'handle',
          LACQUER,
        ),
      ),
    ];
  },
  dimensions: (values) => {
    const { width: w, height: h } = sizeOf(values);
    const { handleY } = shapeOf(w, h);
    return [
      dimension([-w / 2, handleY, 0], [w / 2, handleY, 0], w, 'Diameter'),
      ...roundDimensions(values).filter((line) => line.name === 'Height'),
    ];
  },
});
