import type { Box, Vec3 } from '../geom/types';
import { ROOM_BOUNDS_FADE, type RoomBounds } from '../graphics/roomBounds';

export const SKY_OPENINGS: ReadonlySet<string> = new Set(['window', 'french-door']);
export const DOOR_OPENINGS: ReadonlySet<string> = new Set(['door']);
export const OPENING_REACH = 0.05;

export interface BakeOpening {
  id: string;
  center: Vec3;
  right: Vec3;
  up: Vec3;
  normal: Vec3;
  width: number;
  height: number;
  depth: number;
}

export interface BakeApertures {
  windows: readonly BakeOpening[];
  doors: readonly BakeOpening[];
}

export interface ApertureOpening extends Box {
  id: string;
  type: string;
  wallId: string;
}

export const dot = ([ax, ay, az]: Vec3, [bx, by, bz]: Vec3): number => ax * bx + ay * by + az * bz;

export const minus = ([ax, ay, az]: Vec3, [bx, by, bz]: Vec3): Vec3 => [ax - bx, ay - by, az - bz];

export function bakeOpening({ id, center, size, rotationY }: ApertureOpening): BakeOpening {
  const [c, s] = [Math.cos(rotationY), Math.sin(rotationY)];
  const [width, height, depth] = size;
  return { id, center, right: [c, 0, -s], up: [0, 1, 0], normal: [s, 0, c], width, height, depth };
}

export function sceneApertures(
  openings: readonly ApertureOpening[],
  exterior: ReadonlySet<string>,
): BakeApertures {
  const outside = openings.filter((o) => exterior.has(o.wallId));
  const inside = openings.filter((o) => !exterior.has(o.wallId));
  return {
    windows: outside.filter((o) => SKY_OPENINGS.has(o.type)).map(bakeOpening),
    doors: inside.filter((o) => DOOR_OPENINGS.has(o.type)).map(bakeOpening),
  };
}

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

export function gapTo(p: Vec3, low: Vec3 | RoomBounds['low'], high: Vec3 | RoomBounds['high']) {
  const nearest: Vec3 = [
    clamp(p[0], low[0], high[0]),
    clamp(p[1], low[1], high[1]),
    clamp(p[2], low[2], high[2]),
  ];
  return Math.hypot(...minus(nearest, p));
}

export const touches = (
  opening: BakeOpening,
  low: Vec3 | RoomBounds['low'],
  high: Vec3 | RoomBounds['high'],
): boolean => gapTo(opening.center, low, high) <= opening.depth / 2 + OPENING_REACH;

export function facing(opening: BakeOpening, min: Vec3, max: Vec3): BakeOpening {
  const middle: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  if (dot(minus(middle, opening.center), opening.normal) >= 0) return opening;
  const [nx, ny, nz] = opening.normal;
  const [rx, ry, rz] = opening.right;
  return { ...opening, normal: [-nx, -ny, -nz], right: [-rx, -ry, -rz] };
}

export function aperturesOf<T extends { min: Vec3; max: Vec3 }>(
  box: T,
  { windows, doors }: BakeApertures,
): T & { windows: BakeOpening[]; doors: BakeOpening[] } {
  const near = (list: readonly BakeOpening[]) =>
    list.filter((o) => touches(o, box.min, box.max)).map((o) => facing(o, box.min, box.max));
  return { ...box, windows: near(windows), doors: near(doors) };
}

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

export function throughDoor(door: BakeOpening, from: Vec3, to: Vec3): number {
  const before = dot(minus(from, door.center), door.normal);
  const after = dot(minus(to, door.center), door.normal);
  if (before * after >= 0) return 0;
  const k = before / (before - after);
  const crossing: Vec3 = [
    from[0] + (to[0] - from[0]) * k,
    from[1] + (to[1] - from[1]) * k,
    from[2] + (to[2] - from[2]) * k,
  ];
  const offset = minus(crossing, door.center);
  const edge = Math.max(
    Math.abs(dot(offset, door.right)) - door.width / 2,
    Math.abs(dot(offset, door.up)) - door.height / 2,
  );
  return 1 - smoothstep(-ROOM_BOUNDS_FADE / 2, ROOM_BOUNDS_FADE / 2, edge);
}

export function withApertures<T extends { min: Vec3; max: Vec3 }>(
  boxes: readonly T[],
  apertures: BakeApertures | undefined,
): T[] {
  return apertures ? boxes.map((box) => aperturesOf(box, apertures)) : [...boxes];
}
