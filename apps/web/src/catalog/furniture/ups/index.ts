import { LED, upsLayout } from '@my-home/shared';
import { LACQUER } from '../../cabinet';
import { box, colorParam } from '../../parts';
import { definePiece } from '../../types';
import { glowing, led, SCREEN_GLOW } from '../infrastructure';
import { furnitureDimensions, sizeOf } from '../size';

const BODY_GAP = 0.02;
const FRONT = BODY_GAP - LED.depth;

export default definePiece({
  id: 'furniture.ups',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const module = colorParam(values, 'moduleColor');
    const light = colorParam(values, 'ledColor');
    const { display, modules } = upsLayout(values);
    const face = d / 2 - BODY_GAP;
    return [
      box([0, h / 2, -BODY_GAP / 2], [w, h, d - BODY_GAP], color, 'body', LACQUER),
      box(
        [0, display.y, face + FRONT / 2],
        [display.width, display.height, FRONT],
        '#7fd3ff',
        'glass',
        glowing(SCREEN_GLOW),
      ),
      ...modules.flatMap((m) => [
        box([0, m.y, face + FRONT / 2], [w - 0.06, m.height, FRONT], module, 'panel', LACQUER),
        led(-w / 2 + 0.05, m.y, d / 2 - LED.depth / 2, light),
      ]),
    ];
  },
  dimensions: furnitureDimensions,
});
