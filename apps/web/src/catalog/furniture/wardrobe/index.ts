import type { ParamValues } from '@my-home/shared';
import { BOARD, clamp, FRONT_GAP, GLASS, handle, LACQUER, wood } from '../../cabinet';
import { box, colorParam, numberParam, shade } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const PLINTH = 0.06;
const NARROWEST = 0.05;

export function wardrobeDoors(values: ParamValues) {
  const { width: w } = sizeOf(values);
  const count = Math.max(1, Math.round(numberParam(values, 'doors')));
  const mirror = Math.round(numberParam(values, 'mirrorDoor'));
  const hasMirror = mirror >= 1 && mirror <= count;
  const mirrorWidth = hasMirror
    ? count === 1
      ? w
      : clamp(numberParam(values, 'mirrorWidth'), NARROWEST, w - NARROWEST * (count - 1))
    : 0;
  const other = hasMirror ? (w - mirrorWidth) / Math.max(1, count - 1) : w / count;
  let left = -w / 2;
  return Array.from({ length: count }, (_, i) => {
    const isMirror = hasMirror && i === mirror - 1;
    const width = isMirror ? mirrorWidth : other;
    const door = { center: left + width / 2, width, mirror: isMirror };
    left += width;
    return door;
  });
}

export default definePiece({
  id: 'furniture.wardrobe',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const { color: tone, material } = wood(color);
    const dark = shade(color, -0.5);
    const face = d / 2 - 0.004;
    const [bottom, top] = [PLINTH, h - BOARD];
    const leaves = wardrobeDoors(values);
    const bars = values.handles !== 'none';
    const parts: Part[] = [
      box([0, PLINTH / 2, -0.02], [w - 0.02, PLINTH, d - 0.06], dark, 'body', LACQUER),
      box(
        [0, (PLINTH + h - BOARD) / 2, -(BOARD + 0.004) / 2],
        [w, h - BOARD - PLINTH, d - BOARD - 0.004],
        shade(tone, -0.08),
        'body',
        material,
      ),
      box([0, h - BOARD / 2, 0], [w, BOARD, d], tone, 'board', material),
    ];
    leaves.forEach((leaf, i) => {
      parts.push(
        box(
          [leaf.center, (bottom + top) / 2, face - BOARD / 2],
          [leaf.width - FRONT_GAP, top - bottom - FRONT_GAP, BOARD],
          leaf.mirror ? colorParam(values, 'mirrorColor') : tone,
          'leaf',
          leaf.mirror ? GLASS : material,
        ),
      );
      if (!bars) return;
      const count = leaves.length;
      const side = count === 1 ? -1 : count % 2 ? (i < count / 2 ? 1 : -1) : i % 2 ? -1 : 1;
      const inset = Math.min(0.04, leaf.width / 4);
      parts.push(
        handle(leaf.center + side * (leaf.width / 2 - inset), h * 0.52, face, 0.25, dark, true),
      );
    });
    return parts;
  },
  dimensions: furnitureDimensions,
});
