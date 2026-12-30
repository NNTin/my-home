import type { Part } from '../../catalog/types';
import type { Vec3 } from '../../geom/types';

export type Span = [number, number];
export type Bounds = [Span, Span, Span];

export const AXES: readonly Vec3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

export const AXIS_NAMES = ['x', 'y', 'z'] as const;

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function inPartFrame(part: Part, [x, y, z]: Vec3): Vec3 {
  const [a, b] = [Math.cos(part.rotationX ?? 0), Math.sin(part.rotationX ?? 0)];
  const [c, d] = [Math.cos(part.rotationY), Math.sin(part.rotationY)];
  return [c * x - d * z, d * b * x + a * y + c * b * z, a * d * x - b * y + a * c * z];
}

export function reach(part: Part, along: Vec3): Span {
  const [ux, uy, uz] = inPartFrame(part, along);
  const at = dot(part.center, along);
  const [hx, hy, hz] = [part.size[0] / 2, part.size[1] / 2, part.size[2] / 2];
  switch (part.shape) {
    case 'box': {
      const half = hx * Math.abs(ux) + hy * Math.abs(uy) + hz * Math.abs(uz);
      return [at - half, at + half];
    }
    case 'roundedBox': {
      const r = part.radius;
      const half =
        (hx - r) * Math.abs(ux) +
        (hy - r) * Math.abs(uy) +
        (hz - r) * Math.abs(uz) +
        r * Math.hypot(ux, uy, uz);
      return [at - half, at + half];
    }
    case 'cylinder': {
      const half = Math.hypot(hx * ux, hz * uz) + hy * Math.abs(uy);
      return [at - half, at + half];
    }
    case 'extrude': {
      const flat = part.profile.map(([px, py]) => px * ux + py * uy);
      const half = hz * Math.abs(uz);
      return [at + Math.min(...flat) - half, at + Math.max(...flat) + half];
    }
    case 'sheet': {
      const flat = part.points.map(([px, py, pz]) => px * ux + py * uy + pz * uz);
      return [at + Math.min(...flat), at + Math.max(...flat)];
    }
    case 'lathe': {
      const round = Math.hypot(ux, uz);
      return [
        at + Math.min(...part.profile.map(([r, y]) => y * uy - r * round)),
        at + Math.max(...part.profile.map(([r, y]) => y * uy + r * round)),
      ];
    }
  }
}

export const boundsOf = (part: Part): Bounds =>
  AXES.map((axis) => reach(part, axis)) as unknown as Bounds;

export function around(all: readonly Bounds[]): Bounds {
  return AXES.map((_, i): Span => [
    Math.min(...all.map((b) => b[i]![0])),
    Math.max(...all.map((b) => b[i]![1])),
  ]) as unknown as Bounds;
}
