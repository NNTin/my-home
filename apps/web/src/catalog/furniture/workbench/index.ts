import { LACQUER, METAL, wood } from '../../cabinet';
import { box, colorParam, plank } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';
import { PEGBOARD } from '@my-home/shared';

const TOP = 0.04;
const LEG = 0.05;
const APRON = 0.08;
const SHELF = { y: 0.15, board: 0.018 };
const BOARD = 0.018;
const TOOLS = [
  { at: 0.12, size: [0.03, 0.22, 0.02], color: '#b8322a' },
  { at: 0.24, size: [0.05, 0.16, 0.015], color: '#8a8f96' },
  { at: 0.36, size: [0.025, 0.26, 0.02], color: '#e0a030' },
  { at: 0.62, size: [0.12, 0.04, 0.03], color: '#8a8f96' },
  { at: 0.8, size: [0.03, 0.2, 0.02], color: '#2f5d8a' },
] as const;

function pegboard(w: number, d: number, h: number, color: string): Part[] {
  const back = -d / 2;
  const parts: Part[] = [
    box([0, h + PEGBOARD / 2, back + BOARD / 2], [w, PEGBOARD, BOARD], color, 'board', LACQUER),
  ];
  for (const tool of TOOLS) {
    const [tw, th, td] = tool.size;
    parts.push(
      box(
        [-w / 2 + tool.at * w, h + PEGBOARD * 0.55, back + BOARD + td / 2],
        [tw, th, td],
        tool.color,
        'detail',
        METAL,
      ),
    );
  }
  return parts;
}

export default definePiece({
  id: 'furniture.workbench',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const top = wood(colorParam(values, 'color'));
    const frame = colorParam(values, 'frameColor');
    const under = h - TOP;
    const parts: Part[] = [
      plank([0, h - TOP / 2, 0], [w, TOP, d], top.color, 'board', top.material),
      box(
        [0, SHELF.y + SHELF.board / 2, 0],
        [w - 2 * LEG, SHELF.board, d - 0.06],
        top.color,
        'board',
        top.material,
      ),
    ];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1])
        parts.push(
          box(
            [sx * (w / 2 - LEG / 2), under / 2, sz * (d / 2 - LEG / 2)],
            [LEG, under, LEG],
            frame,
            'body',
            METAL,
          ),
        );
      parts.push(
        box(
          [0, under - APRON / 2, sx * (d / 2 - LEG / 2)],
          [w - 2 * LEG, APRON, 0.03],
          frame,
          'body',
          METAL,
        ),
      );
    }
    if (values.pegboard !== 'none')
      parts.push(...pegboard(w, d, h, colorParam(values, 'boardColor')));
    return parts;
  },
  dimensions: furnitureDimensions,
});
