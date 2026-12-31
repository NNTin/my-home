import { CORNER_SOFA, cornerSofaLayout } from '@my-home/shared';
import { FABRIC, LACQUER, METAL } from '../../cabinet';
import { box, colorParam, lowPoly, roundedBox, shade, textured } from '../../parts';
import type { Part } from '../../types';
import { definePiece, type PieceModule } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const FOOT = 0.05;
const BACK = 0.24;
const HEADREST = 0.1;
const CUSHION = 0.14;
const SOFT = 0.04;
const SEGMENT = 0.62;
const LEG = 0.03;

type Span = [number, number];

const parts: PieceModule['parts'] = (values) => {
  const { height: h } = sizeOf(values);
  const { w, l, chaise, arm, side, seatDepth, reach, bed } = cornerSofaLayout(values);
  const { seat, armTop, platform } = CORNER_SOFA;
  const color = colorParam(values, 'color');
  const fabric = textured(FABRIC, values);
  const mirror = -side;
  const block = (x: Span, y: Span, z: Span, tone: number, soft = true): Part => {
    const [a, b] = [mirror * x[0], mirror * x[1]];
    const center: Part['center'] = [(a + b) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2];
    const size: Part['size'] = [Math.abs(b - a), y[1] - y[0], z[1] - z[0]];
    return soft
      ? roundedBox(center, size, SOFT, shade(color, tone), 'body', fabric)
      : box(center, size, shade(color, tone), 'body', fabric);
  };
  const [left, right] = [-w / 2, w / 2];
  const [rear, front] = [-l / 2, l / 2];
  const seatFront = rear + seatDepth;
  const backTop = h - HEADREST;
  const base = seat - CUSHION;
  const inner = left + chaise;
  const armInner = right - arm;
  const parts: Part[] = [
    block([left, armInner], [FOOT, backTop], [rear, rear + BACK], -0.1),
    block([left, left + BACK], [FOOT, backTop], [rear + BACK, seatFront], -0.1),
    block([armInner, right], [FOOT, armTop], [rear, seatFront], -0.05),
    block([inner, armInner], [FOOT, base], [rear + BACK, seatFront], -0.25, false),
    block([left + BACK, inner], [FOOT, base], [rear + BACK, seatFront], -0.25, false),
    block([left, inner], [FOOT, base], [seatFront, front], -0.25, false),
    block([inner, armInner], [base, seat], [rear + BACK, seatFront], 0),
    block([left + BACK, inner], [base, seat], [rear + BACK, seatFront], 0),
    block([left, inner], [base, seat], [seatFront, front], 0),
    block([left, inner - 0.01], [backTop, h], [rear, rear + BACK], 0.05),
    block([left, left + BACK], [backTop, h], [rear + BACK + 0.01, seatFront], 0.05),
  ];
  const run = armInner - inner;
  const count = Math.max(1, Math.round(run / SEGMENT));
  const each = run / count;
  for (let i = 0; i < count; i++) {
    const from = inner + each * i;
    parts.push(block([from, from + each - 0.01], [backTop, h], [rear, rear + BACK], 0.05));
  }
  const chrome = colorParam(values, 'footColor');
  const foot = (x: number, z: number) =>
    box([mirror * x, FOOT / 2, z], [0.05, FOOT, 0.05], chrome, 'detail', METAL);
  parts.push(
    foot(left + 0.06, rear + 0.06),
    foot(right - 0.06, rear + 0.06),
    foot(right - 0.06, seatFront - 0.06),
    foot(left + 0.06, front - 0.06),
    foot(inner - 0.06, front - 0.06),
  );
  if (bed) {
    const end = rear + reach;
    const [from, to] = [inner + 0.01, armInner - 0.01];
    parts.push(block([from, to], [platform - CUSHION, platform], [seatFront, end], 0.02));
    for (const x of [from + 0.04, to - 0.04])
      parts.push(
        box(
          [mirror * x, (platform - CUSHION) / 2, end - 0.05],
          [LEG, platform - CUSHION, LEG],
          '#1e1e1e',
          'detail',
          LACQUER,
        ),
      );
  }
  return parts;
};

const SHADOW: PieceModule['shadow'] = (values, ctx) => lowPoly(parts(values, ctx));

export default definePiece({
  id: 'furniture.corner-sofa',
  parts,
  shadow: SHADOW,
  dimensions: furnitureDimensions,
});
