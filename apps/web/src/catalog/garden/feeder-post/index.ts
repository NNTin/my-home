import { wood } from '../../cabinet';
import { box, colorParam, cylinder, dimension, numberParam } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { sizeOf } from '../../furniture/size';

const POST = 0.07;
const BAR = 0.05;
const TUB_HIGH = 0.35;
const CORD = 0.006;
const CORD_LONG = 0.2;
const FEEDER: [number, number, number] = [0.12, 0.16, 0.12];

export default definePiece({
  id: 'garden.feeder-post',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const feeders = numberParam(values, 'feeders');
    const { color, material } = wood(colorParam(values, 'color'));
    const tub = Math.min(TUB_HIGH, h / 4);
    const parts: Part[] = [
      cylinder([0, tub / 2, 0], d, tub, colorParam(values, 'tubColor'), 'body'),
      box([0, (h - BAR) / 2, 0], [POST, h - BAR, POST], color, 'post', material),
      box([0, h - BAR / 2, 0], [w, BAR, BAR], color, 'frame', material),
    ];
    const hang = h - BAR - CORD_LONG;
    for (const side of [-1, 1].slice(0, feeders)) {
      const x = (side * w) / 3;
      parts.push(
        box([x, hang + CORD_LONG / 2, 0], [CORD, CORD_LONG, CORD], '#2b2b2b', 'detail'),
        box([x, hang - FEEDER[1] / 2, 0], FEEDER, colorParam(values, 'feederColor'), 'detail'),
      );
    }
    return parts;
  },
  dimensions: (values) => {
    const { width: w, height: h } = sizeOf(values);
    return [
      dimension([-w / 2, h, BAR / 2], [w / 2, h, BAR / 2], w, 'Crossbar'),
      dimension([POST / 2, 0, BAR / 2], [POST / 2, h, BAR / 2], h, 'Height'),
    ];
  },
});
