import type { UvFrame } from './types';
import type { Vec3 } from '../geom/types';

export type Matrix = number[];

export const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function transform(
  position: Vec3,
  rotationY = 0,
  rotationX = 0,
  scale: Vec3 = [1, 1, 1],
): Matrix {
  const a = Math.cos(rotationX);
  const b = Math.sin(rotationX);
  const c = Math.cos(rotationY);
  const d = Math.sin(rotationY);
  const [sx, sy, sz] = scale;
  return [
    c * sx,
    0,
    -d * sx,
    0,
    d * b * sy,
    a * sy,
    c * b * sy,
    0,
    a * d * sz,
    -b * sz,
    a * c * sz,
    0,
    position[0],
    position[1],
    position[2],
    1,
  ];
}

export function multiply(a: Matrix, b: Matrix): Matrix {
  const out = new Array<number>(16);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += (a[k * 4 + row] ?? 0) * (b[column * 4 + k] ?? 0);
      out[column * 4 + row] = sum;
    }
  }
  return out;
}

const turned = (m: Matrix, [x, y, z]: Vec3, w: 0 | 1): Vec3 => {
  const at = (i: number) => m[i] ?? 0;
  return [
    at(0) * x + at(4) * y + at(8) * z + at(12) * w,
    at(1) * x + at(5) * y + at(9) * z + at(13) * w,
    at(2) * x + at(6) * y + at(10) * z + at(14) * w,
  ];
};

export const frameIn = (m: Matrix, { origin, u, v }: UvFrame): UvFrame =>
  m === IDENTITY
    ? { origin, u, v }
    : { origin: turned(m, origin, 1), u: turned(m, u, 0), v: turned(m, v, 0) };
