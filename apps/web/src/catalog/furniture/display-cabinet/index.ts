import type { ParamValues } from '@my-home/shared';
import { BOARD, FRONT_GAP, LACQUER, carcass, handle, wood } from '../../cabinet';
import { box, colorParam, plank, under } from '../../parts';
import { definePiece, type Part } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';
import { glassDoor, ledStrip, stripLight } from '../work-room';

const DARK = '#282725';
const GLASS = '#dae2db';
const DOORS = { panel: 0.48, stile: 0.04, knob: 0.02 };

interface Bay {
  x: number;
  bottom: number;
  width: number;
  height: number;
  shelves: number;
}

const SIDE: Record<string, number | undefined> = { 'glazed-left': -1, 'glazed-right': 1 };

function layout(values: ParamValues): Bay[] {
  const { width, height } = sizeOf(values);
  const lower = (values.layout === 'glazed-doors' ? DOORS.panel : 0.34) * height;
  const side = SIDE[String(values.layout)];
  if (side) {
    const narrow = 0.28 * width;
    return [
      { x: (side * (width - narrow)) / 2, bottom: 0, width: narrow, height, shelves: 2 },
      { x: (-side * narrow) / 2, bottom: 0, width: width - narrow, height, shelves: 0 },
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

const OPEN = {
  column: 1 / 3,
  plinth: 0.035,
  drawers: 0.305,
  lower: 0.31,
  band: 0.395,
  shelves: [0.6, 0.8],
  handle: 0.13,
} as const;

function framed(values: ParamValues, rail: number) {
  if (values.frames !== 'body') return { color: DARK, rail, material: LACQUER };
  return { ...wood(colorParam(values, 'color')), rail };
}

function glazedBesideOpen(values: ParamValues): Part[] {
  const { width, height, depth } = sizeOf(values);
  const { color, material } = wood(colorParam(values, 'color'));
  const light = colorParam(values, 'lightColor');
  const face = depth / 2;
  const front = face - BOARD;
  const plinth = OPEN.plinth * height;
  const drawers = OPEN.drawers * height;
  const lower = OPEN.lower * height;
  const band = OPEN.band * height;
  const divider = width / 2 - OPEN.column * width;
  const glazed = { from: -width / 2 + BOARD, to: divider - BOARD / 2 };
  const open = { from: divider + BOARD / 2, to: width / 2 - BOARD };
  const middle = (bay: { from: number; to: number }) => (bay.from + bay.to) / 2;
  const deep = front + face - 0.008;
  const board = (bay: { from: number; to: number }, y: number, inset = 0) =>
    box(
      [middle(bay), y, (front - face + 0.008 - inset) / 2],
      [bay.to - bay.from, BOARD, deep - inset],
      color,
      'board',
      material,
    );
  const leaf = (x: number, bottom: number, top: number, wide: number) =>
    plank(
      [x, (bottom + top) / 2, face - BOARD / 2],
      [wide - FRONT_GAP, top - bottom - FRONT_GAP, BOARD],
      color,
      'leaf',
      material,
    );
  const pull = (x: number, y: number, upright = false) =>
    handle(x, y, face, Math.min(OPEN.handle, height * 0.08), DARK, upright, LACQUER);
  const parts: Part[] = [
    box([0, plinth / 2, -0.01], [width, plinth, depth - 0.02], color, 'body', material),
    ...carcass(width, plinth, height, -face, front, color, material),
    box(
      [divider, (plinth + height) / 2, (front - face + 0.008) / 2],
      [BOARD, height - plinth - 2 * BOARD, deep],
      color,
      'body',
      material,
    ),
    board(glazed, lower - BOARD / 2),
    board(glazed, band - BOARD / 2),
    board(open, drawers + BOARD / 2),
    board(open, band - BOARD / 2),
  ];
  const lit = [...OPEN.shelves.map((at) => at * height), height - BOARD / 2];
  lit.forEach((y, i) => {
    const shelf = i < OPEN.shelves.length;
    if (shelf) parts.push(board(glazed, y, BOARD), board(open, y));
    if (values.light === 'off') return;
    const strip = ledStrip(
      [middle(glazed), y, face - 0.045 - BOARD],
      glazed.to - glazed.from - 2 * BOARD,
      light,
    );
    parts.push(under(shelf ? y - BOARD / 2 : height - BOARD, strip));
  });

  const half = (divider + width / 2) / 2;
  const [left, right] = [-width / 2 + half / 2, divider - half / 2];
  const column = width / 2 - (OPEN.column * width) / 2;
  const span = OPEN.column * width;
  const drawer = (drawers - plinth) / 3;
  for (const x of [left, right]) parts.push(leaf(x, plinth, lower, half));
  parts.push(
    pull(divider - half - 0.04, (plinth + lower) / 2, true),
    pull(divider - half + 0.04, (plinth + lower) / 2, true),
    leaf(-width / 2 + half, lower, band, 2 * half),
    pull(-width / 2 + half, (lower + band) / 2),
  );
  for (let i = 0; i < 3; i++) {
    const bottom = plinth + drawer * i;
    parts.push(leaf(column, bottom, bottom + drawer, span), pull(column, bottom + drawer / 2));
  }
  for (const x of [left, right])
    parts.push(
      ...glassDoor(
        [x, (band + height) / 2],
        [half - FRONT_GAP, height - band - FRONT_GAP],
        face,
        framed(values, 0.018),
        GLASS,
      ),
    );
  return parts;
}

export default definePiece({
  id: 'furniture.display-cabinet',
  parts: (values) => {
    if (values.layout === 'glazed-open') return glazedBesideOpen(values);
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
        } else if (values.layout === 'glazed-right') {
          body.push(handle(x, top - 0.075, face, width * 0.65, DARK));
        } else if (values.layout === 'glazed-lower') {
          body.push(handle(x - width / 2 + 0.04, y, face, 0.1, DARK, true));
        } else if (values.layout === 'glazed-doors') {
          const { knob, stile } = DOORS;
          body.push(
            box(
              [x - (Math.sign(x) * (width - stile)) / 2, top - knob, face + knob / 2],
              [knob, knob, knob],
              color,
              'handle',
              material,
            ),
          );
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
        body.push(board);
        if (values.light !== 'off')
          body.push(under(board, ledStrip([x, shelfY, face - 0.045], width - 4 * BOARD, light)));
      }
      body.push(
        ...glassDoor(
          [x, y],
          [...door],
          face,
          framed(values, values.layout === 'glazed-doors' ? DOORS.stile : 0.018),
          GLASS,
        ),
      );
      return body;
    });
  },
  emits: (values) => {
    if (values.light === 'off') return [];
    const { width, depth } = sizeOf(values);
    const color = colorParam(values, 'lightColor');
    if (values.layout === 'glazed-open') {
      const { height } = sizeOf(values);
      const band = OPEN.band * height;
      return [
        {
          ...stripLight(
            [(-OPEN.column * width) / 2, band + (height - band) * 0.65, depth / 2 - 0.045 - BOARD],
            color,
          ),
          intensity: 3,
          range: Math.min(width + 0.7, 1.4),
        },
      ];
    }
    const glazed = layout(values).find(({ shelves }) => shelves > 0);
    if (!glazed) return [];
    const x = SIDE[String(values.layout)] ? glazed.x : 0;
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
