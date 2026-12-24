import { METAL, wood } from '../../cabinet';
import { box, colorParam, plank } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const TOP = 0.03;
const LEG = 0.04;
const INSET = 0.06;
const APRON = 0.07;
const FRAMES = { top: 0.04, flat: 0.06, gauge: 0.012, fromEnd: 0.2, fromEdge: 0.1 };

function corner(w: number, d: number, under: number, color: string): Part[] {
  const [lx, lz] = [w / 2 - INSET - LEG / 2, d / 2 - INSET - LEG / 2];
  const parts: Part[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      parts.push(box([sx * lx, under / 2, sz * lz], [LEG, under, LEG], color, 'post', METAL));
    }
  }
  const y = under - APRON / 2;
  for (const s of [-1, 1]) {
    parts.push(
      box([0, y, s * lz], [2 * lx - LEG, APRON, LEG / 2], color, 'body', METAL),
      box([s * lx, y, 0], [LEG / 2, APRON, 2 * lz - LEG], color, 'body', METAL),
    );
  }
  return parts;
}

function frames(w: number, d: number, under: number, color: string): Part[] {
  const { flat, gauge } = FRAMES;
  const x = w / 2 - Math.min(FRAMES.fromEnd, w / 4);
  const z = d / 2 - FRAMES.fromEdge - gauge / 2;
  const bar = 2 * z - gauge;
  return [-1, 1].flatMap((sx) => [
    ...[-1, 1].map((sz) =>
      box([sx * x, under / 2, sz * z], [flat, under, gauge], color, 'post', METAL),
    ),
    box([sx * x, gauge / 2, 0], [flat, gauge, bar], color, 'body', METAL),
    box([sx * x, under - gauge / 2, 0], [flat, gauge, bar], color, 'body', METAL),
  ]);
}

export default definePiece({
  id: 'furniture.dining-table',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const top = wood(colorParam(values, 'color'));
    const legs = colorParam(values, 'legColor');
    const onFrames = values.legs === 'frames';
    const board = onFrames ? FRAMES.top : TOP;
    return [
      plank([0, h - board / 2, 0], [w, board, d], top.color, 'board', top.material),
      ...(onFrames ? frames : corner)(w, d, h - board, legs),
    ];
  },
  dimensions: furnitureDimensions,
});
