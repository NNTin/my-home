import { RACK, rackFront, RACK_UNIT, storageLayout } from '@my-home/shared';
import { LACQUER } from '../../cabinet';
import { box, colorParam } from '../../parts';
import { definePiece } from '../../types';
import { blanks, ledOf, plate, rackFrame, row } from '../infrastructure';
import { furnitureDimensions, sizeOf } from '../size';

const BAYS = 12;
const BAY_DEPTH = 0.004;

export default definePiece({
  id: 'furniture.storage-array',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const drive = colorParam(values, 'driveColor');
    const light = colorParam(values, 'ledColor');
    const { units, enclosures } = storageLayout(values);
    const from = -w / 2 + RACK.side + 0.06;
    const to = w / 2 - RACK.side - 0.02;
    const pitch = (to - from) / BAYS;
    const top = 1 + enclosures.reduce((n, e) => n + e.size, 0);
    return [
      ...rackFrame(w, d, h, color),
      ...blanks(w, d, h, 1, 1, color),
      ...enclosures.flatMap((e) => [
        plate(w, d, e, color),
        ledOf(w, d, e, light),
        ...row(BAYS, from, to, (x) =>
          box(
            [x, e.y, rackFront(d) + BAY_DEPTH / 2],
            [pitch * 0.85, e.size * RACK_UNIT * 0.7, BAY_DEPTH],
            drive,
            'detail',
            LACQUER,
          ),
        ),
      ]),
      ...blanks(w, d, h, top + 1, units, color),
    ];
  },
  dimensions: furnitureDimensions,
});
