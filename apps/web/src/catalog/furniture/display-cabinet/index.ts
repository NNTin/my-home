import type { ParamValues } from '@my-home/shared';
import { BOARD, FRONT_GAP, LACQUER, carcass, handle, wood } from '../../cabinet';
import { box, colorParam, plank, under } from '../../parts';
import { definePiece, type Part } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';
import { glassDoor, ledStrip, stripLight } from '../work-room';

const DARK = '#282725';
const GLASS = '#dae2db';

interface Bay {
  x: number;
  bottom: number;
  width: number;
  height: number;
  shelves: number;
}

function layout(values: ParamValues): Bay[] {
  const { width, height } = sizeOf(values);
  const lower = 0.34 * height;
  if (values.layout === 'glazed-left') {
    const narrow = 0.28 * width;
    return [
      { x: (narrow - width) / 2, bottom: 0, width: narrow, height, shelves: 2 },
      { x: narrow / 2, bottom: 0, width: width - narrow, height, shelves: 0 },
    ];
  }
  if (values.layout === 'glazed-lower') {
    return [
      { x: 0, bottom: 0, width, height: lower, shelves: 1 },
      { x: 0, bottom: lower, width, height: height - lower, shelves: 0 },
    ];
  }
  return [-width / 4, width / 4].flatMap((x) => [
    { x, bottom: 0, width: width / 2, height: lower, shelves: 0 },
    { x, bottom: lower, width: width / 2, height: height - lower, shelves: 2 },
  ]);
}

export default definePiece({
  id: 'furniture.display-cabinet',
  parts: (values) => {
    const { depth } = sizeOf(values);
    const { color, material } = wood(colorParam(values, 'color'));
    const light = colorParam(values, 'lightColor');
    const face = depth / 2;
    return layout(values).flatMap(({ x, bottom, width, height, shelves }) => {
      const top = bottom + height;
      const y = bottom + height / 2;
      const body = carcass(width, bottom, top, -face, face - BOARD, color, material).map(
        (part): Part => ({ ...part, center: [part.center[0] + x, part.center[1], part.center[2]] }),
      );
      const door = [width - FRONT_GAP, height - FRONT_GAP] as const;
      if (!shelves) {
        body.push(plank([x, y, face - BOARD / 2], [...door, BOARD], color, 'leaf', material));
        if (values.layout === 'glazed-left') {
          body.push(handle(x, bottom + 0.075, face, width * 0.65, DARK));
        } else if (values.layout === 'glazed-lower') {
          body.push(handle(x - width / 2 + 0.04, y, face, 0.1, DARK, true));
        }
        return body;
      }
      for (let shelf = 1; shelf <= shelves; shelf++) {
        const shelfY = bottom + (height * shelf) / (shelves + 1);
        const board = box(
          [x, shelfY, 0],
          [width - 2 * BOARD, BOARD, depth - 3 * BOARD],
          color,
          'board',
          material,
        );
        body.push(
          board,
          under(board, ledStrip([x, shelfY, face - 0.045], width - 4 * BOARD, light)),
        );
      }
      body.push(
        ...glassDoor(
          [x, y],
          [...door],
          face,
          { color: DARK, rail: 0.018, material: LACQUER },
          GLASS,
        ),
      );
      return body;
    });
  },
  emits: (values) => {
    const { width, depth } = sizeOf(values);
    const color = colorParam(values, 'lightColor');
    const glazed = layout(values).find(({ shelves }) => shelves > 0);
    if (!glazed) return [];
    const x = values.layout === 'glazed-left' ? glazed.x : 0;
    return [
      {
        ...stripLight([x, glazed.bottom + glazed.height * 0.65, depth / 2 - 0.045], color),
        intensity: 3,
        range: Math.min(width + 0.7, 1.4),
      },
    ];
  },
  dimensions: furnitureDimensions,
});
