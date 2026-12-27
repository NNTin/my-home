import { LACQUER } from '../../cabinet';
import { box, colorParam, cylinder, numberParam, rod } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';
import { fromTheFloor, LARGE_TILE, WALL_TILE, WHITE } from '../sanitary';

const ENDS: Record<string, readonly (1 | -1)[]> = { left: [-1], right: [1], both: [-1, 1] };
const HOLDER = { plate: 0.045, gauge: 0.014, out: 0.06, drop: 0.12, bar: 0.14, roll: 0.11 };
const ROLL = { length: 0.1, at: 0.08 };
const HOLDER_ROOM = { end: 0.025, across: 0.16, under: 0.03, low: 0.35 };

function rollHolder(side: 1 | -1, values: Parameters<typeof sizeOf>[0]): Part[] {
  const { width: w, depth: d, height: h } = sizeOf(values);
  const top = Math.min(numberParam(values, 'top'), h / 2);
  if (h - top < HOLDER_ROOM.low) return [];
  const metal = colorParam(values, 'metalColor');
  const from = Math.min(
    Math.max(numberParam(values, 'holderFrom'), HOLDER_ROOM.end),
    w - HOLDER_ROOM.across,
  );
  const x = side * (w / 2 - from);
  const y = Math.min(numberParam(values, 'holderHeight'), h - top - HOLDER_ROOM.under);
  const face = d / 2;
  const out = face + HOLDER.out;
  const low = y - HOLDER.drop;
  const chrome = (part: Part): Part => ({ ...part, material: LACQUER });
  return [
    rod([x, y, face + 0.006], HOLDER.plate, 0.012, metal, 'detail', 'z', LACQUER),
    rod([x, y, face + HOLDER.out / 2], HOLDER.gauge, HOLDER.out, metal, 'detail', 'z', LACQUER),
    chrome(
      cylinder(
        [x, y - HOLDER.drop / 2, out - HOLDER.gauge / 2],
        HOLDER.gauge,
        HOLDER.drop + HOLDER.gauge,
        metal,
        'detail',
      ),
    ),
    rod(
      [x - (side * HOLDER.bar) / 2, low, out - HOLDER.gauge / 2],
      HOLDER.gauge,
      HOLDER.bar,
      metal,
      'detail',
      'x',
      LACQUER,
    ),
    rod(
      [x - side * ROLL.at, low, out - HOLDER.gauge / 2],
      HOLDER.roll,
      ROLL.length,
      WHITE,
      'detail',
      'x',
      LACQUER,
    ),
  ];
}

export default definePiece({
  id: 'bath.ledge',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const top = Math.min(numberParam(values, 'top'), h / 2);
    const topColor = colorParam(values, 'topColor');
    const sides = ENDS[String(values.ends)] ?? [];
    const end = Math.min(top, w / 4);
    const body = w - sides.length * end;
    const shift = (sides.reduce((sum: number, side) => sum - side, 0) * end) / 2;
    const tiled = String(values.tiles) === 'joints';
    const front = tiled
      ? { material: WALL_TILE, uv: fromTheFloor([-w / 2, 0, 0], [1, 0, 0]) }
      : { material: LACQUER };
    const dark = tiled ? LARGE_TILE : LACQUER;
    const across = tiled ? { uv: fromTheFloor([0, 0, -d / 2], [0, 0, 1]) } : {};
    const holder = ENDS[String(values.holder)]?.[0];
    return [
      {
        ...box([shift, (h - top) / 2, 0], [body, h - top, d], colorParam(values, 'color'), 'body'),
        ...front,
      },
      box([0, h - top / 2, 0], [w, top, d], topColor, 'detail', dark),
      ...sides.map((side) => ({
        ...box(
          [(side * (w - end)) / 2, (h - top) / 2, 0],
          [end, h - top, d],
          topColor,
          'detail',
          dark,
        ),
        ...across,
      })),
      ...(holder ? rollHolder(holder, values) : []),
    ];
  },
  dimensions: furnitureDimensions,
});
