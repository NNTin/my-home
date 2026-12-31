import { FABRIC, LACQUER } from '../../cabinet';
import { box, colorParam, lowPoly, numberParam, roundedBox, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece, type PieceModule } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const LEG = 0.045;
const ARM = 0.13;
const BACK = 0.2;
const WING = 0.1;

const parts: PieceModule['parts'] = (values) => {
  const { width: w, depth: d, height: h } = sizeOf(values);
  const color = colorParam(values, 'color');
  const wood = colorParam(values, 'legColor');
  const stool = values.style === 'stool';
  const seat = Math.min(numberParam(values, 'seat'), stool ? h : h * 0.6);
  const foot = Math.min(0.16, seat * 0.4);
  const soft = (center: Part['center'], size: Part['size'], tone = color) =>
    roundedBox(center, size, 0.04, tone, 'body', FABRIC);
  const parts: Part[] = [];
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      parts.push(
        box(
          [x * (w / 2 - LEG / 2), foot / 2, z * (d / 2 - LEG / 2)],
          [LEG, foot, LEG],
          wood,
          'detail',
          LACQUER,
        ),
      );
    }
  }
  if (stool) {
    parts.push(soft([0, (foot + h) / 2, 0], [w, h - foot, d]));
    return parts;
  }
  const arm = Math.min(ARM, w / 5);
  const back = Math.min(BACK, d / 3);
  const armTop = seat + (h - seat) * 0.33;
  const base = foot + (seat - foot) * 0.55;
  const inner = w - 2 * arm;
  const wing = Math.min(WING, arm);
  const wingDepth = Math.min(0.24, (d - back) / 2);
  parts.push(
    soft([0, (foot + base) / 2, 0], [w, base - foot, d], shade(color, -0.08)),
    soft([0, (base + seat) / 2, back / 2], [inner, seat - base, d - back], shade(color, 0.04)),
    ...[-1, 1].map((side) =>
      soft(
        [side * (w / 2 - arm / 2), (base + armTop) / 2, back / 2],
        [arm, armTop - base, d - back],
      ),
    ),
    soft([0, (base + h) / 2, -d / 2 + back / 2], [w, h - base, back]),
    ...[-1, 1].map((side) =>
      soft(
        [side * (w / 2 - wing / 2), (armTop + h) / 2, -d / 2 + back + wingDepth / 2],
        [wing, h - armTop, wingDepth],
        shade(color, -0.04),
      ),
    ),
  );
  return parts;
};

const SHADOW: PieceModule['shadow'] = (values, ctx) => lowPoly(parts(values, ctx));

export default definePiece({
  id: 'furniture.armchair',
  parts,
  shadow: SHADOW,
  dimensions: furnitureDimensions,
});
