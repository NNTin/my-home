import { BOARD, carcass, clamp, FRONT_GAP, handle, LACQUER, wood } from '../../cabinet';
import { box, colorParam, numberParam } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const FOOT = 0.02;
const BACK_PANEL = 0.008;
const HANDLE_LENGTH = 0.28;
const HANDLE_DROP = 0.11;

export default definePiece({
  id: 'furniture.tv-lowboard',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const oak = wood(colorParam(values, 'color'));
    const mirror = values.baySide === 'right' ? -1 : 1;
    const bay = clamp(numberParam(values, 'bay'), 0.2, w - 0.4);
    const face = d / 2 - BOARD;
    const parts: Part[] = carcass(w, FOOT, h, -d / 2, face, oak.color, oak.material);
    const board = (center: Part['center'], size: Part['size']) =>
      box([mirror * center[0], center[1], center[2]], size, oak.color, 'board', oak.material);
    const inside = h - FOOT - 2 * BOARD;
    const divider = -w / 2 + bay;
    const back = -d / 2 + BACK_PANEL;
    const middle = (back + face) / 2;
    const deep = face - back;
    parts.push(
      board([divider + BOARD / 2, FOOT + BOARD + inside / 2, middle], [BOARD, inside, deep]),
      board(
        [(-w / 2 + BOARD + divider) / 2, FOOT + BOARD + inside / 2, middle],
        [divider - (-w / 2 + BOARD), BOARD, deep],
      ),
    );
    const flapFrom = divider + BOARD + FRONT_GAP;
    const flapTo = w / 2 - FRONT_GAP / 2;
    const flap = flapTo - flapFrom;
    parts.push(
      box(
        [mirror * (flapFrom + flap / 2), FOOT + (h - FOOT) / 2, face + BOARD / 2],
        [flap, h - FOOT - FRONT_GAP, BOARD],
        oak.color,
        'leaf',
        oak.material,
      ),
      handle(
        mirror * (flapFrom + flap / 2),
        h - HANDLE_DROP,
        d / 2,
        Math.min(HANDLE_LENGTH, flap - 0.1),
        colorParam(values, 'handleColor'),
      ),
    );
    for (const x of [-w / 2 + 0.05, 0, w / 2 - 0.05])
      for (const z of [-d / 2 + 0.05, d / 2 - 0.05])
        parts.push(box([x, FOOT / 2, z], [0.04, FOOT, 0.04], '#1a1a1a', 'detail', LACQUER));
    return parts;
  },
  dimensions: furnitureDimensions,
});
