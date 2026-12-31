import type { Part } from '../catalog/types';
import type { Vec2, Vec3 } from '../geom/types';
import type { PlaneSlope } from './buildHome';

export type DrawShape =
  | { kind: 'box'; size: Vec3 }
  | { kind: 'cylinder'; diameter: number; height: number }
  | { kind: 'profile'; outline: Vec2[]; depth: number }
  | { kind: 'roundedBox'; size: Vec3; radius: number }
  | { kind: 'lathe'; profile: Vec2[] }
  | {
      kind: 'prism';
      outline: Vec2[];
      holes: Vec2[][];
      bottom: number;
      top: number;
      slope?: PlaneSlope;
    }
  | { kind: 'surface'; outline: Vec2[]; holes: Vec2[][]; y: number; slope?: PlaneSlope }
  | { kind: 'polygon'; outline: Vec3[]; holes: Vec3[][] }
  | { kind: 'sheet'; columns: number; points: Vec3[]; uvs: Vec2[]; backlight?: number[] };

const latheClosed = (profile: readonly Vec2[]) => {
  const [first, last] = [profile[0], profile.at(-1)];
  if (!first || !last) return false;
  const same = (a: number, b: number) => Math.abs(a - b) < 1e-5;
  return (
    (same(first[0], 0) && same(last[0], 0)) || (same(first[0], last[0]) && same(first[1], last[1]))
  );
};

export function partShape(part: Part): { shape: DrawShape; closed: boolean } {
  const [sx, sy, sz] = part.size;
  switch (part.shape) {
    case 'box':
      return { shape: { kind: 'box', size: part.size }, closed: true };
    case 'cylinder':
      return { shape: { kind: 'cylinder', diameter: sx, height: sy }, closed: true };
    case 'roundedBox':
      return {
        shape: { kind: 'roundedBox', size: part.size, radius: part.radius },
        closed: true,
      };
    case 'extrude':
      return { shape: { kind: 'profile', outline: part.profile, depth: sz }, closed: true };
    case 'lathe':
      return {
        shape: { kind: 'lathe', profile: part.profile },
        closed: latheClosed(part.profile),
      };
    case 'sheet':
      return {
        shape: {
          kind: 'sheet',
          columns: part.columns,
          points: part.points,
          uvs: part.uvs,
          ...(part.backlight && { backlight: part.backlight }),
        },
        closed: false,
      };
  }
}
