import { BOARD, LACQUER, wood } from '../../cabinet';
import { box, colorParam, numberParam, plank, rod } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const POST = 0.03;
const WHEEL = POST;
const MOUNT = 0.012;
const RAIL = 0.04;
const STRINGER = 0.025;
const SLAT = { width: 0.03, thickness: 0.01, pitch: 0.045 };
const LOWEST = 0.06;
const TOP_SHELF = 0.12;

export default definePiece({
  id: 'bath.trolley',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const timber = wood(colorParam(values, 'color'));
    const caster = colorParam(values, 'casterColor');
    const base = WHEEL + MOUNT;
    const parts: Part[] = [];
    const board = (center: Part['center'], size: Part['size'], role: Part['role'] = 'board') =>
      parts.push(box(center, size, timber.color, role, timber.material));
    const across = (y: number, z: number, height: number) =>
      parts.push(
        plank([0, y, z], [w - 2 * POST, height, BOARD], timber.color, 'board', timber.material),
      );
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = sx * (w / 2 - POST / 2);
        const z = sz * (d / 2 - POST / 2);
        parts.push(
          { ...rod([x, WHEEL / 2, z], WHEEL, 0.018, caster, 'detail', 'x'), material: LACQUER },
          box([x, WHEEL + MOUNT / 2, z], [POST, MOUNT, POST], caster, 'detail', LACQUER),
        );
        board([x, (base + h) / 2, z], [POST, h - base, POST], 'body');
      }
    for (const sz of [-1, 1]) across(h - RAIL / 2, sz * (d / 2 - BOARD / 2), RAIL);
    for (const sx of [-1, 1])
      board([sx * (w / 2 - BOARD / 2), h - RAIL / 2, 0], [BOARD, RAIL, d - 2 * POST]);
    const count = Math.max(2, Math.round(numberParam(values, 'shelves')));
    const low = base + LOWEST;
    const high = Math.max(low, h - TOP_SHELF);
    const inner = w - 2 * POST;
    const slats = Math.max(2, Math.floor(inner / SLAT.pitch));
    const gap = (inner - slats * SLAT.width) / (slats - 1);
    for (let i = 0; i < count; i++) {
      const top = low + ((high - low) * i) / (count - 1);
      const under = top - SLAT.thickness;
      for (const sz of [-1, 1]) across(under - STRINGER / 2, sz * (d / 2 - BOARD / 2), STRINGER);
      for (let s = 0; s < slats; s++)
        board(
          [-inner / 2 + SLAT.width / 2 + s * (SLAT.width + gap), top - SLAT.thickness / 2, 0],
          [SLAT.width, SLAT.thickness, d - 2 * 0.004],
        );
    }
    return parts;
  },
  dimensions: furnitureDimensions,
});
