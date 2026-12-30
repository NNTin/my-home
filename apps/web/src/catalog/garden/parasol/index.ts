import { PARASOL_BASE } from '@my-home/shared';
import { box, colorParam, dimension, lathe } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { sizeOf } from '../../furniture/size';

const BAR = 0.1;
const BAR_HIGH = 0.06;
const SLAB = 0.45;
const SLAB_THICK = 0.05;
const MAST = 0.08;
const ARM = 0.07;
const HANGER = 0.04;
const HANGER_LONG = 0.12;
const CLOSED_WIDE = 0.3;
const OPEN_DROP = 0.4;
const SLAB_AT = MAST / 2 + SLAB / 2;

function shapeOf(width: number, depth: number, height: number) {
  const mast = -width / 2 + PARASOL_BASE / 2;
  const across = Math.min(depth, width - PARASOL_BASE / 2 - MAST / 2);
  const centre = width / 2 - across / 2;
  const top = height - ARM - HANGER_LONG;
  return { mast, across, centre, top };
}

function canopyOf(open: boolean, centre: number, top: number, depth: number, color: string): Part {
  const r = depth / 2;
  const profile: [number, number][] = open
    ? [
        [0, top - OPEN_DROP],
        [r, top - OPEN_DROP],
        [0, top],
      ]
    : [
        [0, top - Math.min(r, top - 0.3)],
        [CLOSED_WIDE / 2, top - 0.15],
        [0, top],
      ];
  return lathe([centre, 0, 0], profile, color, 'body');
}

export default definePiece({
  id: 'garden.parasol',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const open = values.canopy === 'open';
    const frame = colorParam(values, 'frameColor');
    const slab = colorParam(values, 'slabColor');
    const { mast, across, centre, top } = shapeOf(w, d, h);
    const parts: Part[] = [
      box([mast, BAR_HIGH / 2, 0], [PARASOL_BASE, BAR_HIGH, BAR], frame, 'frame'),
      box([mast, BAR_HIGH / 2, 0], [BAR, BAR_HIGH, PARASOL_BASE], frame, 'frame'),
      box([mast, (h - ARM) / 2 + BAR_HIGH / 2, 0], [MAST, h - ARM - BAR_HIGH, MAST], frame, 'post'),
      box(
        [(mast + centre) / 2, h - ARM / 2, 0],
        [centre - mast + HANGER, ARM, ARM],
        frame,
        'frame',
      ),
      box([centre, top + HANGER_LONG / 2, 0], [HANGER, HANGER_LONG, HANGER], frame, 'detail'),
      canopyOf(open, centre, top, across, colorParam(values, 'color')),
    ];
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        parts.push(
          box(
            [mast + x * SLAB_AT, BAR_HIGH + SLAB_THICK / 2, z * SLAB_AT],
            [SLAB, SLAB_THICK, SLAB],
            slab,
            'panel',
          ),
        );
    return parts;
  },
  dimensions: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const { mast } = shapeOf(w, d, h);
    return [
      dimension([-w / 2, 0, BAR / 2], [-w / 2 + PARASOL_BASE, 0, BAR / 2], PARASOL_BASE, 'Base'),
      dimension([mast + MAST / 2, 0, 0], [mast + MAST / 2, h - ARM, 0], h - ARM, 'Mast'),
    ];
  },
});
