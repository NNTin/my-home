import { BOARD, wood } from '../../cabinet';
import { box, colorParam } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const SLAT = 0.012;
const SLAT_WIDTH = 0.035;
const PITCH = 0.05;
const STRAP = 0.03;
const STRAP_DEPTH = 0.012;
const CRADLE = 0.3;
const HOOK = 0.012;

export default definePiece({
  id: 'furniture.radiator-bed',
  parts: (values) => {
    const { width: w, depth: reach, height: h } = sizeOf(values);
    const { color, material } = wood(colorParam(values, 'color'));
    const d = Math.min(CRADLE, reach - 0.05);
    const front = reach / 2 - d / 2;
    const side = Math.min(0.14, h * 0.5);
    const inner = w - 2 * BOARD;
    const slats = Math.max(2, Math.floor((d - SLAT_WIDTH) / PITCH) + 1);
    const step = (d - SLAT_WIDTH) / (slats - 1);
    const sides = [-1, 1].map((s) =>
      box([s * (w / 2 - BOARD / 2), side / 2, front], [BOARD, side, d], color, 'board', material),
    );
    const cradle = Array.from({ length: slats }, (_, i) =>
      box(
        [0, SLAT / 2, front - d / 2 + SLAT_WIDTH / 2 + i * step],
        [inner, SLAT, SLAT_WIDTH],
        color,
        'board',
        material,
      ),
    );
    const back = front - d / 2;
    const strapX = (s: number) => s * (w / 2 - BOARD - STRAP / 2 - 0.02);
    const straps: Part[] = [-1, 1].flatMap((s) => [
      box(
        [strapX(s), (SLAT + h) / 2, back + STRAP_DEPTH / 2],
        [STRAP, h - SLAT, STRAP_DEPTH],
        color,
        'post',
        material,
      ),
      box(
        [strapX(s), h - HOOK / 2, (back - reach / 2) / 2],
        [STRAP, HOOK, back + reach / 2],
        color,
        'post',
        material,
      ),
    ]);
    return [...sides, ...cradle, ...straps];
  },
  dimensions: furnitureDimensions,
});
