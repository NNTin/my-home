import { cornerSide } from '@my-home/shared';
import type { Vec2 } from '../../../geom/types';
import { clamp, LACQUER } from '../../cabinet';
import { arc, colorParam, numberParam, strip, upright } from '../../parts';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';
import { CERAMIC, WHITE } from '../sanitary';

const APRON = 0.02;
const LIP = 0.03;

export default definePiece({
  id: 'bath.corner-tub',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const wall = cornerSide(values);
    const rim = numberParam(values, 'rim');
    const floor = Math.max(0.05, h - numberParam(values, 'bowl'));
    const corner: Vec2 = [(wall * w) / 2, -d / 2];
    const front = (inset: number): Vec2[] =>
      arc([0, 0], 1, 0, Math.PI / 2, 12).map(([c, s]) => [
        corner[0] - wall * (w - inset) * c,
        corner[1] + (d - inset) * s,
      ]);
    const along = APRON + rim / 2;
    const round = (inset: number, gauge: number): Vec2[] =>
      strip(front(inset), gauge).map(([x, z]) => [
        clamp(x, -w / 2, w / 2),
        clamp(z, -d / 2, d / 2),
      ]);
    return [
      upright([corner, ...front(along)], floor - 0.02, floor, WHITE, 'body', CERAMIC),
      upright(
        strip(
          [
            [corner[0] - wall * (w - APRON), corner[1] + rim / 2],
            [corner[0] - (wall * rim) / 2, corner[1] + rim / 2],
            [corner[0] - (wall * rim) / 2, corner[1] + d - APRON],
          ],
          rim,
        ),
        0,
        h,
        WHITE,
        'body',
        CERAMIC,
      ),
      upright(round(along, rim), 0, h, WHITE, 'body', CERAMIC),
      upright(
        round(APRON / 2, APRON),
        0,
        h - LIP,
        colorParam(values, 'apronColor'),
        'detail',
        LACQUER,
      ),
    ];
  },
  dimensions: furnitureDimensions,
});
