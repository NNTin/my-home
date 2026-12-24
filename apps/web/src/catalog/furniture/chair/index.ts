import { CHAIR_SEAT as SEAT } from '@my-home/shared';
import type { Vec2 } from '../../../geom/types';
import { FABRIC, METAL, wood } from '../../cabinet';
import type { ParamValues } from '@my-home/shared';
import {
  box,
  colorParam,
  cylinder,
  endUnder,
  extrude,
  rod,
  roundedBox,
  shade,
  slab,
  strip,
  tilted,
} from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const LEG = 0.036;
const RAKE = 0.045;
const SWIVEL = { spokes: 5, castor: 0.04, column: 0.05, cushion: 0.07, back: 0.36, pad: 0.05 };
const FRAME = '#1d1d1f';

function office(values: ParamValues): Part[] {
  const { width: w, depth: d, height: h } = sizeOf(values);
  const color = colorParam(values, 'color');
  const metal = (part: Part): Part => ({ ...part, material: METAL });
  const reach = Math.min(w, d) / 2 - SWIVEL.castor / 2;
  const arm = 0.025;
  const hub = SWIVEL.castor + arm / 2;
  const parts: Part[] = [];
  for (let i = 0; i < SWIVEL.spokes; i++) {
    const turn = (2 * Math.PI * i) / SWIVEL.spokes;
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
    parts.push(
      {
        ...box(
          [(reach / 2) * sin, hub, (reach / 2) * cos],
          [0.03, arm, reach],
          FRAME,
          'body',
          METAL,
        ),
        rotationY: turn,
      },
      metal(
        cylinder(
          [reach * sin, SWIVEL.castor / 2, reach * cos],
          SWIVEL.castor,
          SWIVEL.castor,
          FRAME,
          'detail',
        ),
      ),
    );
  }
  const under = SEAT - SWIVEL.cushion;
  const gauge = 0.015;
  const backY = h - SWIVEL.back / 2;
  const backZ = -d / 2 + SWIVEL.pad / 2;
  parts.push(
    metal(
      cylinder(
        [0, (SWIVEL.castor + under) / 2, 0],
        SWIVEL.column,
        under - SWIVEL.castor,
        FRAME,
        'body',
      ),
    ),
    roundedBox(
      [0, SEAT - SWIVEL.cushion / 2, SWIVEL.pad / 2 + 0.01],
      [w, SWIVEL.cushion, d - SWIVEL.pad - 0.02],
      SWIVEL.cushion / 2,
      color,
      'body',
      FABRIC,
    ),
    box([0, under - gauge / 2, backZ / 2], [0.05, gauge, -backZ + gauge], FRAME, 'body', METAL),
    box(
      [0, (under - gauge + backY) / 2, backZ],
      [0.05, backY - under + gauge, gauge],
      FRAME,
      'body',
      METAL,
    ),
    rod([0, backY, backZ], SWIVEL.back, SWIVEL.pad, color, 'body', 'z', FABRIC),
  );
  return parts;
}

export default definePiece({
  id: 'furniture.chair',
  parts: (values) => {
    if (values.style === 'office') return office(values);
    const { width: w, depth: d, height: h } = sizeOf(values);
    const { color, material } = wood(colorParam(values, 'color'));
    const frame = shade(color, -0.2);
    const [x, front, rear] = [w / 2 - LEG / 2, d / 2 - LEG / 2, -d / 2 + RAKE + LEG / 2];
    const lean = Math.atan2(RAKE, h - SEAT);
    const post: Vec2[] = [
      [rear, 0],
      [rear, SEAT],
      [rear - RAKE, endUnder(h, SEAT, RAKE, LEG)],
    ];
    const parts: Part[] = [];
    for (const side of [-1, 1]) {
      parts.push(
        extrude([side * x, 0, 0], strip(post, LEG), LEG, frame, 'body', -Math.PI / 2, material),
        box([side * x, (SEAT - 0.02) / 2, front], [LEG, SEAT - 0.02, LEG], frame, 'body', material),
        box(
          [side * x, SEAT - 0.045, (front + rear) / 2],
          [0.02, 0.05, front - rear],
          frame,
          'body',
          material,
        ),
      );
    }
    parts.push(
      box([0, SEAT - 0.045, front], [2 * x, 0.05, 0.02], frame, 'body', material),
      slab(
        [0, SEAT - 0.01, (d / 2 + rear - LEG / 2) / 2],
        [w, 0.02, d / 2 - rear + LEG / 2],
        0.03,
        color,
        'body',
        material,
      ),
      ...[0.45, 0.85].map((up) =>
        tilted(
          box(
            [0, SEAT + (h - SEAT) * up, rear - RAKE * up],
            [2 * x - LEG, up > 0.5 ? 0.09 : 0.05, 0.018],
            color,
            'body',
            material,
          ),
          -lean,
        ),
      ),
    );
    return parts;
  },
  dimensions: furnitureDimensions,
});
