import { wood } from '../../cabinet';
import { box, colorParam, leaningBack, numberParam, plank, shade, tilted } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const SLAT = 0.025;
const LEG = 0.06;
const LEAN = 0.2;
const RAIL = 0.06;
const STAY = 0.03;
const GAP = 0.015;

export default definePiece({
  id: 'garden.bench',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const seat = Math.min(numberParam(values, 'seat'), h - 0.2);
    const { color, material } = wood(colorParam(values, 'color'));
    const legs = shade(color, -0.15);
    const back = h - seat;
    const [sin, cos] = [Math.sin(LEAN), Math.cos(LEAN)];
    const post = (back + SLAT + RAIL / 2 - STAY * sin) / cos;
    const rear = -d / 2 + post * sin + STAY * cos;
    const parts: Part[] = [];
    for (const sx of [-1, 1]) {
      const x = sx * (w / 2 - LEG);
      parts.push(
        box(
          [x, (seat - SLAT) / 2, d / 2 - LEG / 2],
          [LEG, seat - SLAT, LEG],
          legs,
          'frame',
          material,
        ),
        box([x, (seat - SLAT) / 2, rear], [LEG, seat - SLAT, LEG], legs, 'frame', material),
        box(
          [x, seat - SLAT - RAIL / 2, (d / 2 + rear - LEG) / 2],
          [LEG * 0.6, RAIL, d / 2 - rear],
          legs,
          'frame',
          material,
        ),
        leaningBack(
          box([x, 0, 0], [LEG * 0.6, post, STAY], legs, 'frame', material),
          LEAN,
          h,
          -d / 2,
        ),
      );
    }
    const slats = 4;
    const from = rear - LEG / 2;
    const pitch = (d / 2 - from) / slats;
    for (let i = 0; i < slats; i++) {
      const z = from + pitch * (i + 1) - (pitch - GAP) / 2;
      parts.push(plank([0, seat - SLAT / 2, z], [w, SLAT, pitch - GAP], color, 'body', material));
    }
    const face = -d / 2 + STAY * cos;
    for (let i = 0; i < 3; i++) {
      const down = 0.06 + ((back - 0.14) * (i + 0.5)) / 3;
      parts.push(
        tilted(
          box(
            [
              0,
              h - STAY * sin - down * cos + (SLAT / 2) * sin,
              face + down * sin + (SLAT / 2) * cos,
            ],
            [w, 0.08, SLAT],
            color,
            'body',
            material,
          ),
          -LEAN,
        ),
      );
    }
    return parts;
  },
  dimensions: furnitureDimensions,
});
