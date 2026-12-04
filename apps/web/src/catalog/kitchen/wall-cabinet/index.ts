import { BOARD, doors, fittingParts, FRONT_GAP, handle, LACQUER } from '../../cabinet';
import { box, colorParam, numberParam } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const MIN_OPEN = 0.06;
const MIN_DOORS = 0.15;
const BACK = 0.008;

function layout(values: Parameters<typeof sizeOf>[0]) {
  const { height: h } = sizeOf(values);
  const band = Math.min(Math.max(0, numberParam(values, 'band')), h - MIN_DOORS);
  const wanted = Math.max(0, numberParam(values, 'shelf'));
  const room = h - band - MIN_DOORS;
  const shelf = wanted >= MIN_OPEN && room >= MIN_OPEN ? Math.min(wanted, room) : 0;
  return { shelf, doorsTop: band >= 2 * FRONT_GAP ? h - band : h };
}

export default definePiece({
  id: 'kitchen.wall-cabinet',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const count = fittingParts(numberParam(values, 'doors'), w, 0.2);
    const style = String(values.frontStyle);
    const carcass = colorParam(values, 'carcassColor');
    const front = colorParam(values, 'frontColor');
    const handleColor = colorParam(values, 'handleColor');
    const { shelf, doorsTop } = layout(values);
    const parts: Part[] = [
      box([0, (shelf + h) / 2, -BOARD / 2], [w, h - shelf, d - BOARD], carcass, 'body', LACQUER),
    ];
    if (shelf > 0)
      parts.push(
        box([-w / 2 + BOARD / 2, shelf / 2, 0], [BOARD, shelf, d], carcass, 'body', LACQUER),
        box([w / 2 - BOARD / 2, shelf / 2, 0], [BOARD, shelf, d], carcass, 'body', LACQUER),
        box([0, BOARD / 2, 0], [w - 2 * BOARD, BOARD, d], carcass, 'body', LACQUER),
        box(
          [0, (shelf + BOARD) / 2, -d / 2 + BACK / 2],
          [w - 2 * BOARD, shelf - BOARD, BACK],
          carcass,
          'body',
          LACQUER,
        ),
      );
    if (doorsTop < h)
      parts.push(
        box(
          [0, (doorsTop + h) / 2, d / 2 - BOARD / 2],
          [w - FRONT_GAP, h - doorsTop - FRONT_GAP, BOARD],
          carcass,
          'leaf',
          LACQUER,
        ),
      );
    parts.push(
      ...doors(
        count,
        w,
        shelf,
        doorsTop,
        d / 2,
        front,
        style === 'handle'
          ? { color: handleColor, y: Math.min(shelf + 0.1, doorsTop - 0.07), length: 0.12 }
          : undefined,
        LACQUER,
      ),
    );
    if (style === 'bottom-bar') {
      const dw = w / count;
      for (let i = 0; i < count; i++)
        parts.push(
          handle(
            -w / 2 + dw * (i + 0.5),
            shelf + 0.04,
            d / 2,
            Math.min(0.32, dw * 0.5),
            handleColor,
          ),
        );
    }
    return parts;
  },
  dimensions: furnitureDimensions,
});
