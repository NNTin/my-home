import { cornerSide } from '@my-home/shared';
import type { Vec2 } from '../../../geom/types';
import { clamp, LACQUER } from '../../cabinet';
import { arc, box, colorParam, cylinder, numberParam, rod, strip, upright } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';
import { CERAMIC, WHITE } from '../sanitary';

const APRON = 0.02;
const LIP = 0.03;
const MIXER = { neck: 0.05, body: 0.05, length: 0.2, spout: 0.1, edge: 0.12 };
const HAND = { gauge: 0.022, length: 0.2, head: 0.085, toCorner: 0.03 };
const HOLDER = { toCorner: 0.5, edge: 0.15, size: [0.03, 0.06, 0.04] as const };

function mixer(values: Parameters<typeof sizeOf>[0], corner: Vec2, wall: 1 | -1): Part[] {
  const on = String(values.mixer);
  if (on !== 'back' && on !== 'side') return [];
  const { width: w, depth: d, height: h } = sizeOf(values);
  const metal = colorParam(values, 'metalColor');
  const back = on === 'back';
  const at = clamp(numberParam(values, 'mixerFrom'), 0.25, (back ? w : d) - MIXER.edge);
  const y = h + numberParam(values, 'mixerAbove');
  const point = (along: number, out: number, height: number): Part['center'] =>
    back
      ? [corner[0] - wall * along, height, corner[1] + out]
      : [corner[0] - wall * out, height, corner[1] + along];
  const size = (along: number, high: number, out: number): Part['size'] =>
    back ? [along, high, out] : [out, high, along];
  const [alongWall, fromWall] = back ? (['x', 'z'] as const) : (['z', 'x'] as const);
  const chrome = (part: Part): Part => ({ ...part, material: LACQUER });
  const axis = MIXER.neck + MIXER.body / 2 - 0.005;
  const hand = y + MIXER.body / 2 + HAND.gauge / 2;
  const held = at - HAND.toCorner;
  const holder = at - HOLDER.toCorner;
  return [
    box(point(at, MIXER.neck / 2, y), size(0.15, 0.04, MIXER.neck), metal, 'detail', LACQUER),
    rod(point(at, axis, y), MIXER.body, MIXER.length, metal, 'detail', alongWall, LACQUER),
    rod(
      point(at, axis + MIXER.body / 2 + MIXER.spout / 2, y - 0.005),
      0.024,
      MIXER.spout,
      metal,
      'detail',
      fromWall,
      LACQUER,
    ),
    rod(point(held, axis, hand), HAND.gauge, HAND.length, metal, 'detail', alongWall, LACQUER),
    chrome(
      cylinder(
        point(held - HAND.length / 2 - HAND.head / 2 + 0.02, axis, hand),
        HAND.head,
        0.025,
        metal,
        'detail',
      ),
    ),
    ...(holder >= HOLDER.edge
      ? [
          box(
            point(holder, HOLDER.size[2] / 2, y),
            size(HOLDER.size[0], HOLDER.size[1], HOLDER.size[2]),
            metal,
            'detail',
            LACQUER,
          ),
        ]
      : []),
  ];
}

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
      ...mixer(values, corner, wall),
    ];
  },
  dimensions: furnitureDimensions,
});
