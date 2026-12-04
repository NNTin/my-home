import { COFFEE_TABLES, rotate } from '@my-home/shared';
import { GLASS, LACQUER } from '../../cabinet';
import { box, colorParam, numberParam, slab } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const LEG = 0.022;
const RAIL = 0.02;
const GLASS_TOP = 0.006;
const SHELF = 0.012;

interface Table {
  width: number;
  depth: number;
  height: number;
  shelf: boolean;
}

function table(
  { width: w, depth: d, height: h, shelf }: Table,
  frame: string,
  glass: string,
  board: string,
): Part[] {
  const parts: Part[] = [];
  const [x, z] = [w / 2 - LEG / 2, d / 2 - LEG / 2];
  const legTop = h - GLASS_TOP;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      parts.push(box([sx * x, legTop / 2, sz * z], [LEG, legTop, LEG], frame, 'frame', LACQUER));
  const ring = (y: number) => {
    for (const s of [-1, 1])
      parts.push(
        box([0, y, s * z], [w - 2 * LEG, RAIL, LEG], frame, 'frame', LACQUER),
        box([s * x, y, 0], [LEG, RAIL, d - 2 * LEG], frame, 'frame', LACQUER),
      );
  };
  ring(legTop - RAIL / 2);
  if (shelf) {
    ring(COFFEE_TABLES.shelf - RAIL / 2);
    parts.push(
      box(
        [0, COFFEE_TABLES.shelf + SHELF / 2, 0],
        [w - 2 * LEG, SHELF, d - 2 * LEG],
        board,
        'board',
        LACQUER,
      ),
    );
  }
  parts.push(
    slab([0, h - GLASS_TOP / 2, 0], [w, GLASS_TOP, d], 0.004, glass, 'glass', {
      ...GLASS,
      transparent: true,
      opacity: 0.45,
    }),
  );
  return parts;
}

export default definePiece({
  id: 'furniture.coffee-table-pair',
  parts: (values) => {
    const { width, depth, height } = sizeOf(values);
    const frame = colorParam(values, 'color');
    const glass = colorParam(values, 'glassColor');
    const board = colorParam(values, 'shelfColor');
    const long = table({ width, depth, height, shelf: true }, frame, glass, board);
    const turn = (numberParam(values, 'sideTurn') * Math.PI) / 180;
    const [ox, oz] = [numberParam(values, 'sideX'), numberParam(values, 'sideZ')];
    const square = table(
      {
        width: numberParam(values, 'sideWidth'),
        depth: numberParam(values, 'sideDepth'),
        height: numberParam(values, 'sideHeight'),
        shelf: false,
      },
      frame,
      glass,
      board,
    ).map((part): Part => {
      const [x, z] = rotate([part.center[0], part.center[2]], turn);
      return {
        ...part,
        center: [ox + x, part.center[1], oz + z],
        rotationY: part.rotationY + turn,
        loose: true,
      };
    });
    const glassFirst = (p: Part) => (p.role === 'glass' ? 1 : 0);
    return [...long, ...square].sort((a, b) => glassFirst(a) - glassFirst(b));
  },
  dimensions: furnitureDimensions,
});
