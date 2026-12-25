import { CHAIR_SEAT as SEAT } from '@my-home/shared';
import type { Vec2, Vec3 } from '../../../geom/types';
import { FABRIC, METAL, wood } from '../../cabinet';
import type { ParamValues } from '@my-home/shared';
import {
  arc,
  box,
  colorParam,
  cylinder,
  endUnder,
  extrude,
  rod,
  shade,
  slab,
  strip,
  tilted,
  upright,
} from '../../parts';
import type { Part, PartMaterial } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const LEG = 0.036;
const RAKE = 0.045;
const FRAME = '#1d1d1f';
const SHELL = {
  cushion: 0.09,
  wall: 0.035,
  wing: 0.07,
  leg: 0.022,
  seam: 0.004,
  lean: (10 * Math.PI) / 180,
  shoulders: 0.4,
  waist: 0.35,
  wrap: 0.16,
  legsForward: 0.03,
};
const ROUND = { base: 0.04, cushion: 0.05, back: 0.4, pad: 0.05, tube: 0.022, hub: 0.035 };
const BAR = 0.012;

const of = (part: Part, material: PartMaterial): Part => ({ ...part, material });

function legs(
  origin: Vec3,
  [x, z]: Vec2,
  gauge: number,
  material: PartMaterial,
  outline: (reach: number) => Vec2[],
  foot?: (at: Vec3, top: number) => Part,
): Part[] {
  const drawn = outline(Math.hypot(x, z));
  const low = Math.min(...drawn.map((point) => point[1]));
  return [-1, 1].flatMap((sx) =>
    [-1, 1].flatMap((sz) => [
      extrude(origin, drawn, gauge, FRAME, 'post', Math.atan2(-sz * z, sx * x), material),
      ...(foot ? [foot([origin[0] + sx * x, low / 2, origin[2] + sz * z], low)] : []),
    ]),
  );
}

function shell(values: ParamValues): Part[] {
  const { width: w, depth: d, height: h } = sizeOf(values);
  const color = colorParam(values, 'color');
  const { wall, leg, seam, wrap } = SHELL;
  const under = SEAT - SHELL.cushion;
  const [sin, cos] = [Math.sin(SHELL.lean), Math.cos(SHELL.lean)];
  const bend = (across: number, inset: number, from = 0, to = Math.PI): Vec2[] =>
    arc([0, 0], 1, from, to, 12).map(([c, s]): Vec2 => [
      (across / 2 - inset) * c,
      inset + (wrap - inset) * (1 - s),
    ]);
  const open = 0.1 * Math.PI;
  const back = strip(bend(SHELL.shoulders / Math.cos(open), wall / 2, open, Math.PI - open), wall);
  const length = (h - under - Math.max(...back.map((p) => p[1])) * sin) / cos;
  const foot = -d / 2 + seam * cos + length * sin;
  const band = (outline: Vec2[], from: number, to: number): Part => {
    const out = (Math.min(...outline.map((p) => p[1])) + Math.max(...outline.map((p) => p[1]))) / 2;
    const along = (from + to) / 2;
    return tilted(
      extrude(
        [0, under + along * cos + out * sin, foot + out * cos - along * sin],
        outline.map(([x, z]): Vec2 => [x, z - out]),
        to - from,
        color,
        'body',
        0,
        FABRIC,
      ),
      Math.PI / 2 - SHELL.lean,
    );
  };
  const waist = (SEAT + SHELL.wing - under) / cos;
  const feet: Vec2 = [w / 2, d / 2 - SHELL.legsForward];
  for (let i = 0; i < 4; i++) {
    const [x, z] = [feet[0], feet[1]];
    const past = ((leg / 2) * (x + z)) / Math.hypot(x, z);
    [feet[0], feet[1]] = [w / 2 - past, d / 2 - SHELL.legsForward - past];
  }
  return [
    upright(
      [
        [w / 2 - wall, d / 2],
        ...bend(SHELL.waist, wall / 2).map(([x, z]): Vec2 => [x, foot + z]),
        [-w / 2 + wall, d / 2],
      ],
      under,
      SEAT,
      color,
      'body',
      FABRIC,
    ),
    band(strip(bend(SHELL.waist, wall / 2), wall), 0, waist),
    band(back, waist, length),
    tilted(
      box(
        [
          0,
          under + (length / 2) * cos - (seam / 2) * sin,
          foot - (seam / 2) * cos - (length / 2) * sin,
        ],
        [0.008, length, seam],
        shade(color, -0.35),
        'detail',
        FABRIC,
      ),
      -SHELL.lean,
    ),
    ...legs([0, 0, SHELL.legsForward], feet, leg, METAL, (reach) => [
      [reach * 0.5 - leg / 2, under],
      [reach * 0.5 + leg / 2, under],
      [reach + leg / 2, 0],
      [reach - leg / 2, 0],
    ]),
  ];
}

function round(values: ParamValues): Part[] {
  const { width: w, depth: d, height: h } = sizeOf(values);
  const color = colorParam(values, 'color');
  const { tube, pad } = ROUND;
  const across = Math.min(w, d - pad);
  const middle = pad / 2;
  const under = SEAT - ROUND.cushion - ROUND.base;
  const back = Math.min(ROUND.back, w, h - SEAT - 0.02);
  const [backY, backZ] = [h - back / 2, -d / 2 + pad];
  const reach = Math.min(w / 2, d / 2 - middle) - 2 * tube;
  return [
    of(
      cylinder([0, under + ROUND.base / 2, middle], across - 0.04, ROUND.base, color, 'body'),
      FABRIC,
    ),
    of(
      cylinder(
        [0, SEAT - ROUND.cushion / 2, middle],
        across,
        ROUND.cushion,
        shade(color, 0.3),
        'body',
      ),
      FABRIC,
    ),
    rod([0, backY, backZ - pad / 2], back, pad, color, 'body', 'z', FABRIC),
    box(
      [0, under - BAR / 2, (backZ - BAR + middle) / 2],
      [0.04, BAR, middle - backZ + BAR],
      FRAME,
      'body',
      METAL,
    ),
    box(
      [0, (under - BAR + backY) / 2, backZ - BAR / 2],
      [0.04, backY - under + BAR, BAR],
      FRAME,
      'body',
      METAL,
    ),
    ...legs(
      [0, 0, middle],
      [reach, reach],
      tube,
      METAL,
      (r) =>
        strip(
          [
            [ROUND.hub, under],
            [ROUND.hub + 0.04, under * 0.55],
            [r * 0.62, under * 0.22],
            [r, tube],
          ],
          tube,
        ),
      (at, top) => of(cylinder(at, 0.034, top, FRAME, 'detail'), METAL),
    ),
  ];
}

export default definePiece({
  id: 'furniture.chair',
  parts: (values) => {
    if (values.style === 'shell') return shell(values);
    if (values.style === 'round') return round(values);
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
