import { LED, ledY, RACK, RACK_UNIT, rackFront, rackUnits, type RackSlot } from '@my-home/shared';
import { GLASS, LACQUER, METAL } from '../cabinet';
import { box, shade } from '../parts';
import type { Part, PartMaterial } from '../types';

export const LIT = 1.4;
export const SCREEN_GLOW = 0.35;
export const PLATE = 0.02;

export const glowing = (glow: number): PartMaterial => ({ ...LACQUER, glow, castShadow: false });

export const led = (x: number, y: number, z: number, color: string): Part =>
  box([x, y, z], [LED.size, LED.size, LED.depth], color, 'detail', glowing(LIT));

export const ledOf = (w: number, d: number, slot: RackSlot, color: string): Part =>
  led(-w / 2 + RACK.side + LED.inset, ledY(slot), rackFront(d) + LED.depth / 2, color);

export function rackFrame(w: number, d: number, h: number, color: string): Part[] {
  const ceiling = RACK.plinth + rackUnits(h) * RACK_UNIT;
  const inner = ceiling - RACK.plinth;
  const middle = RACK.plinth + inner / 2;
  return [
    box([0, RACK.plinth / 2, 0], [w, RACK.plinth, d], shade(color, -0.3), 'board', LACQUER),
    box([0, (ceiling + h) / 2, 0], [w, h - ceiling, d], color, 'board', LACQUER),
    ...[-1, 1].map((side) =>
      box(
        [side * (w / 2 - RACK.side / 2), middle, 0],
        [RACK.side, inner, d],
        color,
        'body',
        LACQUER,
      ),
    ),
    box([0, middle, -d / 2 + 0.01], [w - 2 * RACK.side, inner, 0.02], color, 'leaf', LACQUER),
    box([0, middle, d / 2 - 0.01], [w - 2 * RACK.side, inner, 0.01], '#9fb4c4', 'glass', {
      ...GLASS,
      transparent: true,
      opacity: 0.25,
      castShadow: false,
    }),
  ];
}

export function plate(w: number, d: number, slot: RackSlot, color: string): Part {
  return box(
    [0, slot.y, rackFront(d) - PLATE / 2],
    [w - 2 * RACK.side, slot.size * RACK_UNIT, PLATE],
    color,
    'panel',
    METAL,
  );
}

export function blanks(
  w: number,
  d: number,
  h: number,
  from: number,
  to: number,
  color: string,
): Part[] {
  if (to < from) return [];
  const bottom = from <= 1 ? RACK.plinth : RACK.plinth + (from - 1) * RACK_UNIT;
  const top = RACK.plinth + Math.min(to, rackUnits(h)) * RACK_UNIT;
  return [
    box(
      [0, (bottom + top) / 2, rackFront(d) - PLATE / 2],
      [w - 2 * RACK.side, top - bottom, PLATE],
      shade(color, 0.08),
      'panel',
      LACQUER,
    ),
  ];
}

export function row(count: number, from: number, to: number, at: (x: number) => Part): Part[] {
  const pitch = (to - from) / count;
  return Array.from({ length: count }, (_, i) => at(from + (i + 0.5) * pitch));
}
