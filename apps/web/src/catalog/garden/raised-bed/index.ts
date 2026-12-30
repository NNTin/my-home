import { wood } from '../../cabinet';
import { box, colorParam, dimension, numberParam, plank, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { sizeOf } from '../../furniture/size';

const LEG = 0.05;
const BOARD = 0.02;
const BED = 0.25;
const SOIL_DROP = 0.03;
const SHELF = 0.02;
const SHELF_AT = 0.12;

export default definePiece({
  id: 'garden.raised-bed',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const plant = numberParam(values, 'plantHeight');
    const { color, material } = wood(colorParam(values, 'color'));
    const legs = shade(color, -0.1);
    const bed = Math.min(BED, h / 2);
    const bottom = h - bed;
    const parts: Part[] = [];
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        parts.push(
          box(
            [x * (w / 2 - LEG / 2), h / 2, z * (d / 2 - LEG / 2)],
            [LEG, h, LEG],
            legs,
            'post',
            material,
          ),
        );
    for (const z of [-1, 1])
      parts.push(
        plank(
          [0, bottom + bed / 2, z * (d / 2 - BOARD / 2)],
          [w - 2 * LEG, bed, BOARD],
          color,
          'panel',
          material,
        ),
      );
    for (const x of [-1, 1])
      parts.push(
        box(
          [x * (w / 2 - BOARD / 2), bottom + bed / 2, 0],
          [BOARD, bed, d - 2 * LEG],
          color,
          'panel',
          material,
        ),
      );
    const soil = bed - SOIL_DROP;
    parts.push(
      box(
        [0, bottom + soil / 2, 0],
        [w - 2 * BOARD, soil, d - 2 * BOARD],
        shade(color, -0.55),
        'detail',
        material,
      ),
      plank(
        [0, SHELF_AT + SHELF / 2, 0],
        [w - 2 * LEG, SHELF, d - 2 * LEG],
        color,
        'frame',
        material,
      ),
    );
    if (plant > 0) {
      parts.push(
        box(
          [0, bottom + soil + plant / 2, 0],
          [w - 2 * BOARD - 0.04, plant, d - 2 * BOARD - 0.04],
          colorParam(values, 'plantColor'),
          'body',
        ),
      );
    }
    return parts;
  },
  dimensions: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const plant = numberParam(values, 'plantHeight');
    return [
      dimension([-w / 2, 0, d / 2], [w / 2, 0, d / 2], w, 'Width'),
      dimension([w / 2, 0, -d / 2], [w / 2, 0, d / 2], d, 'Depth'),
      dimension([w / 2, 0, d / 2], [w / 2, h, d / 2], h, 'Height'),
      dimension([0, h - SOIL_DROP, 0], [0, h - SOIL_DROP + plant, 0], plant, 'Plant height'),
    ];
  },
});
