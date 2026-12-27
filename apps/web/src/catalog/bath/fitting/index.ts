import { LACQUER } from '../../cabinet';
import { colorParam, cylinder } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const PLATE = 0.008;
const PEG = 0.35;

const facingOut = (
  center: Part['center'],
  across: number,
  high: number,
  deep: number,
  color: string,
  role: Part['role'],
): Part => ({
  ...cylinder(center, across, deep, color, role, high),
  rotationX: Math.PI / 2,
  material: LACQUER,
});

export default definePiece({
  id: 'bath.fitting',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const metal = colorParam(values, 'color');
    if (String(values.kind) !== 'hook') return [facingOut([0, h / 2, 0], w, h, d, metal, 'body')];
    const plate = Math.min(PLATE, d / 3);
    const across = Math.min(w, h);
    const peg = Math.min(across * PEG, d / 2);
    return [
      facingOut([0, h / 2, -d / 2 + plate / 2], w, h, plate, metal, 'body'),
      facingOut([0, h / 2, plate / 2], peg, peg, d - plate, metal, 'detail'),
      {
        ...cylinder([0, h / 2 + across / 4, d / 2 - peg / 2], peg, across / 2, metal, 'detail'),
        material: LACQUER,
      },
    ];
  },
  dimensions: furnitureDimensions,
});
