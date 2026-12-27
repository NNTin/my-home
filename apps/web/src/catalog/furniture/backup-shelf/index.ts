import { backupLayout, BOARD_THICKNESS, LED, RACK } from '@my-home/shared';
import { METAL } from '../../cabinet';
import { box, colorParam } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { led } from '../infrastructure';
import { furnitureDimensions, sizeOf } from '../size';

const INSET = 0.02;

export default definePiece({
  id: 'furniture.backup-shelf',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const tone = colorParam(values, 'boxColor');
    const light = colorParam(values, 'ledColor');
    const { boards, box: size, boxes } = backupLayout(values);
    const parts: Part[] = [-1, 1].map((side) =>
      box([side * (w / 2 - RACK.side / 2), h / 2, 0], [RACK.side, h, d], color, 'body', METAL),
    );
    for (const y of [...boards, h - BOARD_THICKNESS / 2])
      parts.push(box([0, y, 0], [w - 2 * RACK.side, BOARD_THICKNESS, d], color, 'board', METAL));
    for (const b of boxes)
      parts.push(
        box([b.x, b.y, 0], [size.width, size.height, d - 2 * INSET], tone, 'body', METAL),
        led(b.x, b.y - size.height / 2 + LED.size / 2, d / 2 - INSET + LED.depth / 2, light),
      );
    return parts;
  },
  dimensions: furnitureDimensions,
});
