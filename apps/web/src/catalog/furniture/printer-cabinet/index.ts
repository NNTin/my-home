import type { ParamValues } from '@my-home/shared';
import type { Vec2 } from '../../../geom/types';
import { BOARD, LACQUER, METAL } from '../../cabinet';
import { arc, box, colorParam, cylinder, extrude, rod, roundedBox, shade } from '../../parts';
import type { Part, PieceEmitter } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';
import { GAP, ledStrip, STRIP, stripLight } from '../work-room';

const FEET = 0.09;
const TOP = 0.02;
const BACK = 0.008;
const SET_BACK = 0.01;
const DOORS = 0.655;
const SHELF = 0.755;
const KNOB = { diameter: 0.022, reach: 0.022, height: 0.7 };
const FOOT = { diameter: 0.035, inset: 0.05 };
const ARCH = { inset: 0.035, raise: 0.003 };

const stripOf = (values: ParamValues) =>
  values.strip === 'under' || values.strip === 'none' ? values.strip : 'back';

function archedPanel(width: number, height: number): Vec2[] {
  const r = width / 2;
  return [
    [-r, 0],
    [r, 0],
    [r, height - r],
    ...arc([0, height - r], r, 0, Math.PI, 8).slice(1, -1),
    [-r, height - r],
  ];
}

export default definePiece({
  id: 'furniture.printer-cabinet',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const white = colorParam(values, 'color');
    const brass = colorParam(values, 'knobColor');
    const mirror = values.openSide === 'left' ? -1 : 1;
    const back = -d / 2 + STRIP.depth;
    const face = d / 2 - SET_BACK;
    const under = h - TOP;
    const tall = under - FEET;
    const inner = w - 2 * BOARD;
    const panel = (center: Part['center'], size: Part['size'], role: Part['role'] = 'body') =>
      box([mirror * center[0], center[1], center[2]], size, white, role, LACQUER);
    const parts: Part[] = [
      panel([-w / 2 + BOARD / 2, FEET + tall / 2, (back + face) / 2], [BOARD, tall, face - back]),
      panel([w / 2 - BOARD / 2, FEET + tall / 2, (back + face) / 2], [BOARD, tall, face - back]),
      panel(
        [0, FEET + BOARD / 2, (back + face - BOARD) / 2],
        [inner, BOARD, face - BOARD - back],
        'board',
      ),
      panel([0, FEET + tall / 2, back + BACK / 2], [inner, tall, BACK], 'board'),
      roundedBox([0, h - TOP / 2, 0], [w, TOP, d], 0.006, white, 'body', LACQUER),
    ];
    const divider = -w / 2 + w * DOORS;
    const body = face - back - BACK;
    const mid = (back + BACK + face) / 2;
    parts.push(
      panel([divider, FEET + BOARD + (tall - BOARD) / 2, mid], [BOARD, tall - BOARD, body]),
    );
    const open = { from: divider + BOARD / 2, to: w / 2 - BOARD };
    parts.push(
      panel(
        [(open.from + open.to) / 2, FEET + BOARD + (tall - BOARD) * SHELF, mid],
        [open.to - open.from, BOARD, body],
        'board',
      ),
    );

    const doors = { from: -w / 2 + BOARD, to: divider - BOARD / 2 };
    const leaf = (doors.to - doors.from - GAP) / 2;
    const seam = (doors.from + doors.to) / 2;
    const knobY = FEET + tall * KNOB.height;
    for (const side of [-1, 1]) {
      const x = seam + side * (GAP / 2 + leaf / 2);
      const panelWidth = leaf - 2 * ARCH.inset;
      parts.push(
        panel([x, FEET + tall / 2, face - BOARD / 2], [leaf, tall, BOARD], 'leaf'),
        extrude(
          [mirror * x, FEET + ARCH.inset, face + ARCH.raise / 2],
          archedPanel(panelWidth, tall - 2 * ARCH.inset),
          ARCH.raise,
          shade(white, -0.03),
          'detail',
          0,
          LACQUER,
        ),
        rod(
          [mirror * (seam + side * (GAP / 2 + 0.035)), knobY, face + KNOB.reach / 2],
          KNOB.diameter,
          KNOB.reach,
          brass,
          'handle',
          'z',
          METAL,
        ),
      );
    }
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        parts.push({
          ...cylinder(
            [sx * (w / 2 - FOOT.inset), FEET / 2, sz * (d / 2 - FOOT.inset)],
            FOOT.diameter,
            FEET,
            brass,
            'detail',
          ),
          material: METAL,
        });

    const strip = stripOf(values);
    const light = colorParam(values, 'lightColor');
    if (strip === 'back')
      parts.push(ledStrip([0, under - STRIP.height / 2, -d / 2 + STRIP.depth / 2], inner, light));
    if (strip === 'under')
      parts.push(
        ledStrip(
          [0, FEET - STRIP.height / 2, face - BOARD - 0.03],
          inner - 2 * (FOOT.inset + FOOT.diameter),
          light,
        ),
      );
    return parts;
  },
  emits: (values): PieceEmitter[] => {
    const { depth: d, height: h } = sizeOf(values);
    const light = colorParam(values, 'lightColor');
    const strip = stripOf(values);
    if (strip === 'back') return [stripLight([0, h - TOP - 0.06, -d / 2 + 0.004], light)];
    if (strip === 'under') return [stripLight([0, FEET / 2, 0], light)];
    return [];
  },
  dimensions: furnitureDimensions,
});
