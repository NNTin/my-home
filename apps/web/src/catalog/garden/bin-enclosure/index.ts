import { wood } from '../../cabinet';
import { box, colorParam, numberParam, plank, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const POST = 0.06;
const SLAT = 0.02;
const LID = 0.03;
const FOOT = 0.04;
const PITCH = 0.125;
const GAP = 0.025;
const LID_BOARD = 0.12;
const RAIL = 0.06;

export default definePiece({
  id: 'garden.bin-enclosure',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const bays = Math.max(1, Math.round(numberParam(values, 'bays')));
    const { color, material } = wood(colorParam(values, 'color'));
    const posts = shade(color, -0.1);
    const top = h - LID;
    const slats = top - RAIL;
    const rows = Math.max(1, Math.round((slats - FOOT) / PITCH));
    const pitch = (slats - FOOT) / rows;
    const board = pitch - GAP;
    const bay = w / bays;
    const parts: Part[] = [];
    for (let i = 0; i <= bays; i++) {
      const x = Math.min(w / 2 - POST / 2, Math.max(-w / 2 + POST / 2, -w / 2 + i * bay));
      for (const z of [d / 2 - POST / 2, -d / 2 + POST / 2]) {
        parts.push(box([x, top / 2, z], [POST, top, POST], posts, 'post', material));
      }
    }
    const row = (y: number, height: number, role: Part['role']) => {
      for (let i = 0; i < bays; i++) {
        const from = i === 0 ? -w / 2 + POST : -w / 2 + i * bay + POST / 2;
        const to = i === bays - 1 ? w / 2 - POST : -w / 2 + (i + 1) * bay - POST / 2;
        const size: [number, number, number] = [to - from, height, SLAT];
        const at = (from + to) / 2;
        parts.push(plank([at, y, d / 2 - SLAT / 2], size, color, role, material));
        parts.push(plank([at, y, -d / 2 + SLAT / 2], size, color, role, material));
      }
      for (const sx of [-1, 1]) {
        parts.push(
          box([sx * (w / 2 - SLAT / 2), y, 0], [SLAT, height, d - 2 * POST], color, role, material),
        );
      }
    };
    for (let r = 0; r < rows; r++) row(FOOT + r * pitch + board / 2, board, 'panel');
    row(top - RAIL / 2, RAIL, 'frame');
    const lid = shade(color, 0.06);
    for (let i = 0; i < bays; i++) {
      const from = -w / 2 + i * bay;
      const boards = Math.max(1, Math.round(bay / LID_BOARD));
      const each = bay / boards;
      for (let b = 0; b < boards; b++) {
        parts.push(
          box(
            [from + (b + 0.5) * each, top + LID / 2, 0],
            [each - 0.01, LID, d],
            lid,
            'detail',
            material,
          ),
        );
      }
    }
    return parts;
  },
  dimensions: furnitureDimensions,
});
