import { BOARD, LACQUER, wood } from '../../cabinet';
import type { ParamValues } from '@my-home/shared';
import { box, colorParam, rod } from '../../parts';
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
const BEHIND = 0.18;
const OPEN = (2 * Math.PI) / 3;
const RIM = 0.015;
const LIP = 0.05;
const TUBE_PITCH = SLAT_WIDTH + 0.004;

function cradle(values: ParamValues): Part[] {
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
}

function tube(values: ParamValues): Part[] {
  const { width: w, depth: reach, height: h } = sizeOf(values);
  const { color, material } = wood(colorParam(values, 'color'));
  const dark = colorParam(values, 'rimColor');
  const r = Math.min(h, reach - BEHIND) / 2;
  const z = reach / 2 - r;
  const ends = [-1, 1].map((s) =>
    rod([s * (w / 2 - RIM / 2), r, z], 2 * r, RIM, dark, 'board', 'x', LACQUER),
  );
  const wrap = Math.PI * 2 - OPEN;
  const ring = Math.sqrt(r * r - (SLAT_WIDTH / 2) ** 2) - SLAT / 2;
  const inset = SLAT_WIDTH / 2 / ring;
  const slats = Math.max(3, Math.ceil((wrap * ring - SLAT_WIDTH) / TUBE_PITCH) + 1);
  const step = (wrap - 2 * inset) / (slats - 1);
  const tubeSlats = Array.from({ length: slats }, (_, i) => {
    const angle = -wrap / 2 + inset + i * step;
    return {
      ...box(
        [0, r - ring * Math.cos(angle), z + ring * Math.sin(angle)],
        [w - 2 * RIM, SLAT, SLAT_WIDTH],
        color,
        'board',
        material,
      ),
      rotationX: -angle,
    };
  });
  const back = z - r;
  const hookX = (s: number) => s * (w / 2 - RIM - STRAP / 2);
  const hooks: Part[] = [-1, 1].flatMap((s) => [
    box(
      [hookX(s), (r + h) / 2, back - STRAP_DEPTH / 2],
      [STRAP, h - r, STRAP_DEPTH],
      dark,
      'post',
      LACQUER,
    ),
    box(
      [hookX(s), h - HOOK / 2, (back - reach / 2) / 2],
      [STRAP, HOOK, back + reach / 2],
      dark,
      'post',
      LACQUER,
    ),
    box([hookX(s), h - LIP / 2, -reach / 2 + HOOK / 2], [STRAP, LIP, HOOK], dark, 'post', LACQUER),
  ]);
  return [...ends, ...tubeSlats, ...hooks];
}

export default definePiece({
  id: 'furniture.radiator-bed',
  parts: (values) => (values.style === 'tube' ? tube(values) : cradle(values)),
  dimensions: furnitureDimensions,
});
