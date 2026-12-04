import type { ParamValues } from '@my-home/shared';
import { BOARD, clamp, handle, LACQUER, wood } from '../../cabinet';
import { box, colorParam, numberParam } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';
import { GAP, glassDoor, ledStrip, STRIP, stripLight } from '../work-room';

const PLINTH = 0.06;
const WORKTOP = 0.03;
const OVERHANG = 0.04;
const TOP = 0.02;
const BACK = 0.008;
const OUTER_DRAWER = 0.185;
const CENTRE_DRAWERS = 0.654;
const RAIL = 0.035;
const HANDLE = 0.12;

function layout(values: ParamValues) {
  const { width: w, depth: d, height: h } = sizeOf(values);
  const top = clamp(numberParam(values, 'worktop'), PLINTH + 0.3, h - 0.3);
  const upperDepth = clamp(numberParam(values, 'upperDepth'), 0.1, d - OVERHANG - 0.05);
  const upperBottom = clamp(h - numberParam(values, 'upperHeight'), top + 0.15, h - TOP - 0.15);
  return { w, d, h, top, under: top - WORKTOP, upperDepth, upperBottom };
}

export default definePiece({
  id: 'furniture.hutch',
  parts: (values) => {
    const { w, d, h, top, under, upperDepth: ud, upperBottom } = layout(values);
    const white = colorParam(values, 'color');
    const oak = wood(colorParam(values, 'woodColor'));
    const brass = colorParam(values, 'handleColor');
    const light = colorParam(values, 'lightColor');
    const back = -d / 2;
    const front = d / 2 - OVERHANG;
    const body = front - back;
    const panel = (center: Part['center'], size: Part['size'], role: Part['role'] = 'body') =>
      box(center, size, white, role, LACQUER);
    const timber = (center: Part['center'], size: Part['size']) =>
      box(center, size, oak.color, 'board', oak.material);

    const inner = w - 2 * BOARD;
    const bay = (inner - 2 * BOARD) / 3;
    const bayX = [-1, 0, 1].map((i) => i * (bay + BOARD));
    const floor = PLINTH + BOARD;
    const tall = under - floor;
    const parts: Part[] = [
      panel([-w / 2 + BOARD / 2, under / 2, (back + front) / 2], [BOARD, under, body]),
      panel([w / 2 - BOARD / 2, under / 2, (back + front) / 2], [BOARD, under, body]),
      panel([0, PLINTH + BOARD / 2, (back + front) / 2], [inner, BOARD, body]),
      panel([0, PLINTH / 2, front - 0.03 - BOARD / 2], [inner, PLINTH, BOARD], 'board'),
      panel([0, (floor + under) / 2, back + BACK / 2], [inner, tall, BACK], 'board'),
      timber([0, under + WORKTOP / 2, 0], [w, WORKTOP, d]),
    ];
    for (const side of [-1, 1])
      parts.push(
        panel(
          [side * (bay / 2 + BOARD / 2), (floor + under) / 2, (back + BACK + front) / 2],
          [BOARD, tall, body - BACK],
          'board',
        ),
      );

    const face = front;
    const leaf = (x: number, from: number, to: number) =>
      box([x, (from + to) / 2, face - BOARD / 2], [bay, to - from, BOARD], white, 'leaf', LACQUER);
    const pull = (x: number, y: number, upright = false) =>
      handle(x, y, face, HANDLE, brass, upright, LACQUER);
    const drawerTop = floor + tall * OUTER_DRAWER;
    const glass = colorParam(values, 'glassColor');
    for (const side of [-1, 1]) {
      const x = bayX[side + 1]!;
      parts.push(
        leaf(x, floor, drawerTop - GAP / 2),
        pull(x, (floor + drawerTop) / 2),
        panel(
          [x, drawerTop, (back + BACK + face - BOARD) / 2],
          [bay, BOARD, body - BACK - BOARD],
          'board',
        ),
        panel([x, (drawerTop + under) / 2, back + BACK + 0.1], [bay, BOARD, 0.2], 'board'),
        ...glassDoor(
          [x, (drawerTop + GAP / 2 + under) / 2],
          [bay, under - drawerTop - GAP / 2],
          face,
          { color: white, rail: RAIL },
          glass,
        ),
        pull(x - side * (bay / 2 - 0.035), (drawerTop + under) / 2, true),
      );
    }
    const open = floor + tall * CENTRE_DRAWERS;
    const drawer = (open - floor - GAP) / 2;
    for (let i = 0; i < 2; i++) {
      const from = floor + i * (drawer + GAP);
      parts.push(leaf(0, from, from + drawer), pull(0, from + drawer * 0.6));
    }
    parts.push(
      panel([0, open + BOARD / 2, (back + BACK + face) / 2], [bay, BOARD, body - BACK], 'board'),
      panel(
        [0, (open + BOARD + under) / 2, (back + BACK + face) / 2],
        [bay, BOARD, body - BACK],
        'board',
      ),
    );

    const upper = h - TOP - top;
    const uz = back + ud / 2;
    parts.push(
      panel([-w / 2 + BOARD / 2, top + upper / 2, uz], [BOARD, upper, ud]),
      panel([w / 2 - BOARD / 2, top + upper / 2, uz], [BOARD, upper, ud]),
      timber([0, h - TOP / 2, uz], [w, TOP, ud]),
      timber([0, top + upper / 2, back + BACK / 2], [inner, upper, BACK]),
      panel([0, upperBottom + BOARD / 2, uz + BACK / 2], [inner, BOARD, ud - BACK], 'board'),
    );
    const cabinet = h - TOP - upperBottom - BOARD;
    const cy = upperBottom + BOARD + cabinet / 2;
    const uface = back + ud;
    for (const side of [-1, 1]) {
      parts.push(
        panel(
          [side * (bay / 2 + BOARD / 2), cy, uz + BACK / 2],
          [BOARD, cabinet, ud - BACK],
          'board',
        ),
        panel([bayX[side + 1]!, cy, uz + BACK / 2], [bay, BOARD, ud - BACK], 'board'),
      );
    }
    parts.push(
      box([0, cy, uface - BOARD / 2], [bay, cabinet - GAP, BOARD], white, 'leaf', LACQUER),
      handle(-bay / 2 + 0.03, cy, uface, Math.min(HANDLE, cabinet * 0.5), brass, true, LACQUER),
      ledStrip([0, upperBottom - STRIP.height / 2, uface - 0.02], inner, light),
    );
    return parts;
  },
  emits: (values) => {
    const { d, upperBottom, upperDepth } = layout(values);
    return [
      stripLight(
        [0, upperBottom - 0.05, -d / 2 + upperDepth - 0.03],
        colorParam(values, 'lightColor'),
      ),
    ];
  },
  dimensions: furnitureDimensions,
});
