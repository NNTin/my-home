import { cabinetLayout, RACK, rackFront, RACK_UNIT } from '@my-home/shared';
import { LACQUER } from '../../cabinet';
import { box, colorParam } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { blanks, ledOf, plate, rackFrame, row } from '../infrastructure';
import { furnitureDimensions, sizeOf } from '../size';

const PORT = { width: 0.012, height: 0.01, depth: 0.004 };
const PORTS = { switch: 12, patch: 12, router: 4 } as const;

export default definePiece({
  id: 'furniture.network-cabinet',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const device = colorParam(values, 'deviceColor');
    const light = colorParam(values, 'ledColor');
    const { units, devices } = cabinetLayout(values);
    const from = -w / 2 + RACK.side + 0.07;
    const to = w / 2 - RACK.side - 0.02;
    const face = rackFront(d) + PORT.depth / 2;
    const ports = (y: number, count: number): Part[] =>
      row(count, from, to, (x) =>
        box([x, y, face], [PORT.width, PORT.height, PORT.depth], '#14171a', 'detail', LACQUER),
      );
    const used = devices.reduce((n, item) => n + item.size, 0);
    return [
      ...rackFrame(w, d, h, color),
      ...devices.flatMap((item) => [
        plate(w, d, item, device),
        ...(item.kind === 'patch' ? [] : [ledOf(w, d, item, light)]),
        ...ports(item.y + RACK_UNIT * 0.15, PORTS[item.kind]),
        ...(item.kind === 'router' ? [] : ports(item.y - RACK_UNIT * 0.15, PORTS[item.kind])),
      ]),
      ...blanks(w, d, h, 1, units - used, color),
    ];
  },
  dimensions: furnitureDimensions,
});
