import type { Part } from '../catalog/types';
import type { Vec2, Vec3 } from '../geom/types';

export interface Travel {
  end: number;
  open: Vec3;
  closed: Vec3;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function alongRod(pointer: Vec2, open: Vec2, closed: Vec2): number {
  const [dx, dy] = [closed[0] - open[0], closed[1] - open[1]];
  const length = dx * dx + dy * dy;
  if (length < 1e-9) return 0;
  return ((pointer[0] - open[0]) * dx + (pointer[1] - open[1]) * dy) / length;
}

export const closedAt = (pointer: Vec2, open: Vec2, closed: Vec2): number =>
  clamp01(alongRod(pointer, open, closed));

export const slidTo = (along: number, grabbed: number): number => clamp01(along + grabbed);

const fronts = (panels: readonly Part[]) => panels.filter((_, i) => i % 2 === 0);

const edges = (part: Part): [number, number] => [
  part.center[0] - part.size[0] / 2,
  part.center[0] + part.size[0] / 2,
];

export function travelsOf(open: readonly Part[], closed: readonly Part[]): Travel[] {
  const shut = fronts(closed);
  return fronts(open).flatMap((part, i) => {
    const other = shut[i];
    if (!other) return [];
    const [a0, b0] = edges(part);
    const [a1, b1] = edges(other);
    const leadingLow = Math.abs(a1 - a0) > Math.abs(b1 - b0);
    const top = part.center[1] + part.size[1] / 2;
    const z = part.center[2];
    return [
      {
        end: leadingLow ? b0 : a0,
        open: [leadingLow ? a0 : b0, top, z],
        closed: [leadingLow ? a1 : b1, top, z],
      },
    ];
  });
}

export function travelNear(x: number, travels: readonly Travel[], closed: number): number {
  let best = 0;
  let distance = Infinity;
  travels.forEach(({ end, open, closed: shut }, i) => {
    const lead = open[0] + (shut[0] - open[0]) * closed;
    const [low, high] = [Math.min(end, lead), Math.max(end, lead)];
    const away = x < low ? low - x : x > high ? x - high : 0;
    if (away < distance) [best, distance] = [i, away];
  });
  return best;
}

export function pressPoint(travel: Travel, front: Part): Vec3 {
  const low = front.center[0] - front.size[0] / 2;
  const high = front.center[0] + front.size[0] / 2;
  const lead = Math.abs(low - travel.end) > Math.abs(high - travel.end) ? low : high;
  return [lead + (travel.end - lead) / 4, front.center[1], front.center[2]];
}
