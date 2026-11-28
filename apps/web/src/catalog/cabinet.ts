import type { Vec2 } from '../geom/types';
import { box, extrude, shade, strip, veneerTint } from './parts';
import type { Part, PartMaterial } from './types';

export const LACQUER: PartMaterial = { finish: 'plastic.matt' };
export const METAL: PartMaterial = { finish: 'metal.brushed' };

export const GLASS: PartMaterial = { finish: 'glass.clear' };

export const FABRIC: PartMaterial = { finish: 'fabric.weave' };

export function wood(color: string): { color: string; material: PartMaterial } {
  const stain = veneerTint(color);
  return stain
    ? { color: stain, material: { finish: 'wood.veneer' } }
    : { color, material: LACQUER };
}

export const BOARD = 0.018;
export const FRONT_GAP = 0.003;

export const clamp = (value: number, min: number, max: number) =>
  min > max ? (min + max) / 2 : Math.min(max, Math.max(min, value));

export const alongRun = (at: number, size: number, width: number) =>
  clamp(at, size / 2, width - size / 2) - width / 2;

export const fittingParts = (wanted: number, width: number, min: number) =>
  Math.max(1, Math.min(Math.round(wanted), Math.floor(width / min)));

export function carcass(
  w: number,
  bottom: number,
  top: number,
  back: number,
  front: number,
  color: string,
  material?: PartMaterial,
): Part[] {
  const h = top - bottom;
  const d = front - back;
  const z = (front + back) / 2;
  const board = (center: Part['center'], size: Part['size'], tone = color) =>
    box(center, size, tone, 'body', material);
  return [
    board([-w / 2 + BOARD / 2, bottom + h / 2, z], [BOARD, h, d]),
    board([w / 2 - BOARD / 2, bottom + h / 2, z], [BOARD, h, d]),
    board([0, top - BOARD / 2, z], [w - 2 * BOARD, BOARD, d]),
    board([0, bottom + BOARD / 2, z], [w - 2 * BOARD, BOARD, d]),
    board([0, bottom + h / 2, back + 0.004], [w - 2 * BOARD, h, 0.008], shade(color, -0.08)),
  ];
}

const HANDLE = { reach: 0.03, gauge: 0.007, width: 0.011 };

const handleOutline = (length: number): Vec2[] => {
  const [end, out] = [length / 2 - HANDLE.gauge / 2, HANDLE.reach - HANDLE.gauge / 2];
  return strip(
    [
      [-end, 0],
      [-end, out],
      [end, out],
      [end, 0],
    ],
    HANDLE.gauge,
  );
};

export function handle(
  x: number,
  y: number,
  face: number,
  length: number,
  color: string,
  upright = false,
  material = METAL,
): Part {
  const outline = handleOutline(length);
  if (upright)
    return extrude(
      [x, y, face],
      outline.map(([along, out]): Vec2 => [out, along]),
      HANDLE.width,
      color,
      'handle',
      -Math.PI / 2,
      material,
    );
  return {
    ...extrude(
      [x, y - HANDLE.reach / 2, face + HANDLE.reach / 2],
      outline,
      HANDLE.width,
      color,
      'handle',
      0,
      material,
    ),
    rotationX: Math.PI / 2,
  };
}

export function doors(
  count: number,
  width: number,
  bottom: number,
  top: number,
  face: number,
  color: string,
  bar?: { color: string; y: number; length: number },
  material?: PartMaterial,
): Part[] {
  const dw = width / count;
  const parts: Part[] = [];
  for (let i = 0; i < count; i++) {
    const cx = -width / 2 + dw * (i + 0.5);
    parts.push(
      box(
        [cx, (bottom + top) / 2, face - BOARD / 2],
        [dw - FRONT_GAP, top - bottom - FRONT_GAP, BOARD],
        color,
        'leaf',
        material,
      ),
    );
    if (bar) {
      const side = count === 1 ? -1 : count % 2 ? (i < count / 2 ? 1 : -1) : i % 2 ? -1 : 1;
      const x = cx + side * (dw / 2 - 0.04);
      parts.push(handle(x, bar.y, face, bar.length, bar.color, true));
    }
  }
  return parts;
}
