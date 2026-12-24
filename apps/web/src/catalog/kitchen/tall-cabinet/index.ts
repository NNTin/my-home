import { BOARD, carcass, GLASS, LACQUER, METAL, handle } from '../../cabinet';
import { box, colorParam, cylinder, numberParam, shade } from '../../parts';
import type { ParamValues } from '@my-home/shared';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../../furniture/size';

const DOOR_FRAME = 0.02;
const ALL_GLASS = { slab: 0.03, pane: 0.006, gap: 0.003, clear: 0.4, knob: 0.016, fromEdge: 0.025 };

function allGlass(values: ParamValues, w: number, d: number, h: number): Part[] {
  const { slab, pane, gap, knob } = ALL_GLASS;
  const body = colorParam(values, 'carcassColor');
  const glass = (center: Part['center'], size: Part['size']) =>
    box(center, size, colorParam(values, 'glassColor'), 'glass', {
      ...GLASS,
      transparent: true,
      opacity: numberParam(values, 'glassOpacity') * ALL_GLASS.clear,
      depthWrite: false,
      castShadow: false,
    });
  const [inner, mid, clear] = [h - 2 * slab, h / 2, w - 2 * pane];
  const shelves = Math.max(0, Math.round(numberParam(values, 'shelves')));
  const door = (clear - gap) / 2;
  const knobX = gap / 2 + ALL_GLASS.fromEdge;
  return [
    box([0, slab / 2, 0], [w, slab, d], body, 'body', LACQUER),
    box([0, h - slab / 2, 0], [w, slab, d], body, 'body', LACQUER),
    ...[-1, 1].map((side) => ({
      ...cylinder([side * knobX, mid, d / 2 + knob / 2], knob, knob, shade(body, 0.5), 'handle'),
      material: METAL,
    })),
    glass([0, mid, -d / 2 + pane / 2], [clear, inner, pane]),
    ...Array.from({ length: shelves }, (_, i) =>
      glass([0, slab + (inner * (i + 1)) / (shelves + 1), 0], [clear, pane, d - 2 * pane]),
    ),
    glass([-w / 2 + pane / 2, mid, 0], [pane, inner, d]),
    glass([w / 2 - pane / 2, mid, 0], [pane, inner, d]),
    ...[-1, 1].map((side) =>
      glass([(side * (gap + door)) / 2, mid, d / 2 - pane / 2], [door, inner, pane]),
    ),
  ];
}

export default definePiece({
  id: 'kitchen.tall-cabinet',
  parts: (values) => {
    const { width: w, depth: d, height: h } = sizeOf(values);
    if (String(values.door) === 'all-glass') return allGlass(values, w, d, h);
    const body = colorParam(values, 'carcassColor');
    const face = d / 2 - BOARD;
    const parts: Part[] = carcass(w, 0, h, -d / 2, face, body, LACQUER);
    const shelves = Math.max(0, Math.round(numberParam(values, 'shelves')));
    for (let i = 1; i <= shelves; i++) {
      parts.push(
        box(
          [0, (h * i) / (shelves + 1), (face - d / 2) / 2],
          [w - 2 * BOARD, BOARD, face + d / 2 - 0.012],
          shade(body, -0.04),
          'board',
          LACQUER,
        ),
      );
    }
    const [dw, dh, z] = [w - 0.003, h - 0.003, d / 2 - BOARD / 2];
    if (String(values.door) === 'glass') {
      const [f, half] = [DOOR_FRAME, DOOR_FRAME / 2];
      const rail = (x: number, y: number, size: [number, number]) =>
        box([x, y, z], [...size, BOARD], body, 'leaf', LACQUER);
      parts.push(
        rail(-dw / 2 + half, h / 2, [f, dh]),
        rail(dw / 2 - half, h / 2, [f, dh]),
        rail(0, h / 2 - dh / 2 + half, [dw - 2 * f, f]),
        rail(0, h / 2 + dh / 2 - half, [dw - 2 * f, f]),
        box(
          [0, h / 2, z],
          [dw - 2 * f, dh - 2 * f, 0.006],
          colorParam(values, 'glassColor'),
          'glass',
          {
            ...GLASS,
            transparent: true,
            opacity: numberParam(values, 'glassOpacity'),
            depthWrite: false,
            castShadow: false,
          },
        ),
      );
    } else {
      const front = colorParam(values, 'frontColor');
      parts.push(
        box([0, h / 2, z], [dw, dh, BOARD], front, 'leaf', LACQUER),
        handle(-w / 2 + 0.04, h / 2, d / 2, 0.3, shade(front, -0.6), true),
      );
    }
    return parts;
  },
  dimensions: furnitureDimensions,
});
