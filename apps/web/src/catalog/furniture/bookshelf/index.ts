import { BOARD, LACQUER, wood } from '../../cabinet';
import { box, colorParam, numberParam } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const PLINTH = 0.06;
const BACK = 0.008;
const CLEAR = 0.03;
const SPINES = ['#7a2e2e', '#2f4f6f', '#c9a227', '#3f6b4a', '#d8d2c4', '#5a3d6b'];
const GROUPS = [
  { from: 0.02, to: 0.3, tall: 1 },
  { from: 0.33, to: 0.55, tall: 0.8 },
  { from: 0.6, to: 0.9, tall: 0.9 },
];

function books(x: number, inner: number, y: number, room: number, d: number, row: number) {
  const fit = room - CLEAR;
  if (fit < 0.05) return [];
  const deep = d - BACK - 0.05;
  return GROUPS.map((group, i) => {
    const wide = (group.to - group.from) * inner;
    const tall = fit * group.tall;
    return box(
      [
        x - inner / 2 + ((group.from + group.to) / 2) * inner,
        y + tall / 2,
        -d / 2 + BACK + deep / 2,
      ],
      [wide, tall, deep],
      SPINES[(row * 2 + i) % SPINES.length] ?? '#7a2e2e',
      'detail',
      LACQUER,
    );
  });
}

export default definePiece({
  id: 'furniture.bookshelf',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const frame = wood(colorParam(values, 'color'));
    const shelves = Math.max(1, Math.round(numberParam(values, 'shelves')));
    const inner = w - 2 * BOARD;
    const board = (center: Part['center'], size: Part['size'], role: Part['role'] = 'board') =>
      box(center, size, frame.color, role, frame.material);
    const parts: Part[] = [
      ...[-1, 1].map((side) =>
        board([side * (w / 2 - BOARD / 2), h / 2, 0], [BOARD, h, d], 'body'),
      ),
      board([0, h / 2, -d / 2 + BACK / 2], [inner, h, BACK], 'body'),
      board([0, PLINTH / 2, d / 2 - 0.03 - BOARD / 2], [inner, PLINTH, BOARD], 'body'),
    ];
    const pitch = (h - PLINTH - BOARD) / shelves;
    for (let i = 0; i <= shelves; i++) {
      const y = PLINTH + pitch * i;
      parts.push(board([0, y + BOARD / 2, BACK / 2], [inner, BOARD, d - BACK]));
      if (i < shelves) parts.push(...books(0, inner, y + BOARD, pitch - BOARD, d, i));
    }
    return parts;
  },
  dimensions: furnitureDimensions,
});
