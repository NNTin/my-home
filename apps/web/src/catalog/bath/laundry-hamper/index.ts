import { LACQUER } from '../../cabinet';
import { box, colorParam, roundedRect, shade, upright } from '../../parts';
import { definePiece, type Part, type PieceModule } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const ROWS = 12;
const LID = 0.027;
const RELIEF = 0.001;
const SHADOW_BANDS = 3;

const parts: PieceModule['parts'] = (values) => {
  const { width, depth, height } = sizeOf(values);
  const color = colorParam(values, 'color');
  const recess = shade(color, -0.5);
  const body = height - LID;
  const band = body / ROWS;
  const radius = Math.min(width, depth) * 0.15;
  const parts: Part[] = [
    upright(roundedRect(width, depth, radius), body, height - 0.0005, color, 'body', LACQUER),
  ];
  for (let row = 0; row < ROWS; row++) {
    const shrink = 0.81 + (0.16 * row) / (ROWS - 1);
    const w = width * shrink;
    const d = depth * shrink;
    const y = (row + 0.5) * band;
    parts.push(
      upright(roundedRect(w, d, radius), row * band, (row + 1) * band, color, 'body', LACQUER),
    );
    for (let column = 0; column < 8; column++) {
      const x = w * ((column + 0.25 + (row % 2) * 0.5) / 8 - 0.5) * 0.76;
      parts.push(box([x, y, d / 2], [w * 0.06, 0.003, RELIEF], recess, 'detail', LACQUER));
    }
    for (const side of [-1, 1]) {
      for (let column = 0; column < 6; column++) {
        const z = d * ((column + 0.25 + (row % 2) * 0.5) / 6 - 0.5) * 0.76;
        parts.push(
          box([(side * w) / 2, y, z], [RELIEF, 0.003, d * 0.08], recess, 'detail', LACQUER),
        );
      }
    }
  }
  parts.push(
    box([0, body - 0.014, depth * 0.486], [width * 0.24, 0.018, RELIEF], recess, 'detail', LACQUER),
  );
  for (let row = -3; row <= 3; row++)
    for (let column = -4; column <= 4; column++) {
      parts.push(
        box(
          [column * width * 0.085, height - 0.0004, row * depth * 0.102],
          [width * 0.019, 0.0008, depth * 0.064],
          recess,
          'detail',
          LACQUER,
        ),
      );
    }
  return parts;
};

const SHADOW: PieceModule['shadow'] = (values) => {
  const { width, depth, height } = sizeOf(values);
  const color = colorParam(values, 'color');
  const body = height - LID;
  const radius = Math.min(width, depth) * 0.15;
  const band = body / SHADOW_BANDS;
  return [
    upright(roundedRect(width, depth, radius), body, height, color, 'body'),
    ...Array.from({ length: SHADOW_BANDS }, (_, b) => {
      const row = ((b + 0.5) * ROWS) / SHADOW_BANDS - 0.5;
      const shrink = 0.81 + (0.16 * row) / (ROWS - 1);
      return upright(
        roundedRect(width * shrink, depth * shrink, radius),
        b * band,
        (b + 1) * band,
        color,
        'body',
      );
    }),
  ];
};

export default definePiece({
  id: 'bath.laundry-hamper',
  parts,
  shadow: SHADOW,
  dimensions: furnitureDimensions,
});
