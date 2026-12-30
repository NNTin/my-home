import { wood } from '../../cabinet';
import { box, colorParam, numberParam, plank, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const POST = 0.06;
const SLAT = 0.02;
const LID = 0.03;
const FOOT = 0.04;
const PITCH = 0.16;
const GAP = 0.025;

export default definePiece({
  id: 'garden.bin-enclosure',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const bays = Math.max(1, Math.round(numberParam(values, 'bays')));
    const { color, material } = wood(colorParam(values, 'color'));
    const posts = shade(color, -0.1);
    const top = h - LID;
    const rows = Math.max(1, Math.round((top - FOOT) / PITCH));
    const pitch = (top - FOOT) / rows;
    const board = pitch - GAP;
    const bay = w / bays;
    const inner = d - POST - SLAT;
    const parts: Part[] = [];
    for (let i = 0; i <= bays; i++) {
      const x = Math.min(w / 2 - POST / 2, Math.max(-w / 2 + POST / 2, -w / 2 + i * bay));
      parts.push(box([x, top / 2, d / 2 - POST / 2], [POST, top, POST], posts, 'post', material));
    }
    for (const sx of [-1, 1]) {
      parts.push(
        box(
          [sx * (w / 2 - POST / 2), top / 2, -d / 2 + POST / 2],
          [POST, top, POST],
          posts,
          'post',
          material,
        ),
      );
    }
    const front = d / 2 - POST - SLAT / 2;
    for (let r = 0; r < rows; r++) {
      const y = FOOT + r * pitch + board / 2;
      parts.push(plank([0, y, front], [w - 2 * POST, board, SLAT], color, 'panel', material));
    }
    const sideLength = inner - POST;
    const sideZ = (d / 2 - POST - SLAT + (-d / 2 + POST)) / 2;
    for (const sx of [-1, 1]) {
      parts.push(
        box(
          [sx * (w / 2 - SLAT / 2), top / 2, sideZ],
          [SLAT, top, sideLength],
          color,
          'panel',
          material,
        ),
      );
    }
    parts.push(
      plank([0, top / 2, -d / 2 + SLAT / 2], [w - 2 * POST, top, SLAT], color, 'panel', material),
    );
    parts.push(box([0, top + LID / 2, 0], [w, LID, d], shade(color, 0.06), 'detail', material));
    return parts;
  },
  dimensions: furnitureDimensions,
});
