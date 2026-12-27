import { BOARD_THICKNESS, LED, ROUTER, routerShelfLayout, SHELF_POST } from '@my-home/shared';
import { LACQUER } from '../../cabinet';
import { box, colorParam, cylinder } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { led } from '../infrastructure';
import { furnitureDimensions, sizeOf } from '../size';

const ANTENNA = 0.008;

export default definePiece({
  id: 'furniture.router-shelf',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const body = colorParam(values, 'routerColor');
    const light = colorParam(values, 'ledColor');
    const { boards, routers, size, antenna } = routerShelfLayout(values);
    const parts: Part[] = [];
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        parts.push(
          box(
            [sx * (w / 2 - SHELF_POST / 2), h / 2, sz * (d / 2 - SHELF_POST / 2)],
            [SHELF_POST, h, SHELF_POST],
            color,
            'post',
            LACQUER,
          ),
        );
    for (const y of [...boards, h - BOARD_THICKNESS / 2])
      parts.push(box([0, y, 0], [w - 2 * SHELF_POST, BOARD_THICKNESS, d], color, 'board', LACQUER));
    for (const r of routers) {
      const top = r.y + ROUTER.height / 2;
      parts.push(
        box([r.x, r.y, 0], [size, ROUTER.height, ROUTER.depth], body, 'body', LACQUER),
        led(
          r.x - size / 4,
          r.y - ROUTER.height / 2 + LED.size / 2,
          ROUTER.depth / 2 + LED.depth / 2,
          light,
        ),
        ...(antenna > 0 ? [-1, 1] : []).map((side): Part => ({
          ...cylinder(
            [r.x + side * (size / 2 - 0.01), top + antenna / 2, -ROUTER.depth / 2 + 0.02],
            ANTENNA,
            antenna,
            '#2b2b2b',
            'detail',
          ),
          material: LACQUER,
        })),
      );
    }
    return parts;
  },
  dimensions: furnitureDimensions,
});
