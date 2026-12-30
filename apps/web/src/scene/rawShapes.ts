import { Matrix3, Matrix4, type BufferGeometry } from 'three';
import { CYLINDER_SEGMENTS, type Matrix } from '../builder/drawList';
import type { Vec3 } from '../geom/types';

export interface RawShape {
  vertices: number;
  index: ArrayLike<number> | undefined;
  uv?: ArrayLike<number>;
  write(position: Float32Array, normal: Float32Array, at: number): void;
}

export const at = (values: ArrayLike<number>, i: number) => values[i] as number;

type Axis = 0 | 1 | 2;
type Face = readonly [u: Axis, v: Axis, w: Axis, udir: number, vdir: number, wdir: number];

const BOX_FACES: readonly Face[] = [
  [2, 1, 0, -1, -1, 1],
  [2, 1, 0, 1, -1, -1],
  [0, 2, 1, 1, 1, 1],
  [0, 2, 1, 1, -1, -1],
  [0, 1, 2, 1, -1, 1],
  [0, 1, 2, -1, -1, -1],
];
const BOX_VERTICES = 24;
const BOX_INDEX = Uint8Array.from(
  BOX_FACES.flatMap((_, face) => [0, 2, 1, 2, 3, 1].map((corner) => face * 4 + corner)),
);

export function rawBox(size: Vec3): RawShape {
  return {
    vertices: BOX_VERTICES,
    index: BOX_INDEX,
    write(position, normal, start) {
      let k = start * 3;
      for (const [u, v, w, udir, vdir, wdir] of BOX_FACES) {
        const width = size[u];
        const height = size[v];
        const depth = wdir < 0 ? -size[w] : size[w];
        for (let iy = 0; iy < 2; iy++) {
          const y = iy * height - height / 2;
          for (let ix = 0; ix < 2; ix++) {
            const x = ix * width - width / 2;
            position[k + u] = x * udir;
            position[k + v] = y * vdir;
            position[k + w] = depth / 2;
            normal[k + u] = 0;
            normal[k + v] = 0;
            normal[k + w] = depth > 0 ? 1 : -1;
            k += 3;
          }
        }
      }
    },
  };
}

const RIM = CYLINDER_SEGMENTS + 1;
const SIN: number[] = [];
const COS: number[] = [];
for (let x = 0; x < RIM; x++) {
  const theta = (x / CYLINDER_SEGMENTS) * (Math.PI * 2) + 0;
  SIN.push(Math.sin(theta));
  COS.push(Math.cos(theta));
}
const CAP_VERTICES = CYLINDER_SEGMENTS + RIM;
const CYLINDER_VERTICES = RIM * 2 + CAP_VERTICES * 2;

function cylinderIndex() {
  const index: number[] = [];
  for (let x = 0; x < CYLINDER_SEGMENTS; x++) {
    index.push(x, RIM + x, x + 1, RIM + x, RIM + x + 1, x + 1);
  }
  for (const top of [true, false]) {
    const centre = RIM * 2 + (top ? 0 : CAP_VERTICES);
    const rim = centre + CYLINDER_SEGMENTS;
    for (let x = 0; x < CYLINDER_SEGMENTS; x++) {
      if (top) index.push(rim + x, rim + x + 1, centre + x);
      else index.push(rim + x + 1, rim + x, centre + x);
    }
  }
  return Uint16Array.from(index);
}
const CYLINDER_INDEX = cylinderIndex();

export function rawCylinder(radius: number, height: number): RawShape | undefined {
  if (!(radius > 0)) return undefined;
  return {
    vertices: CYLINDER_VERTICES,
    index: CYLINDER_INDEX,
    write(position, normal, start) {
      const halfHeight = height / 2;
      const slope = (radius - radius) / height;
      let k = start * 3;
      const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
        position[k] = x;
        position[k + 1] = y;
        position[k + 2] = z;
        normal[k] = nx;
        normal[k + 1] = ny;
        normal[k + 2] = nz;
        k += 3;
      };
      for (let row = 0; row < 2; row++) {
        const ring = row * (radius - radius) + radius;
        for (let x = 0; x < RIM; x++) {
          const sin = at(SIN, x);
          const cos = at(COS, x);
          const scale = 1 / (Math.sqrt(sin * sin + slope * slope + cos * cos) || 1);
          put(
            ring * sin,
            -row * height + halfHeight,
            ring * cos,
            sin * scale,
            slope * scale,
            cos * scale,
          );
        }
      }
      for (const sign of [1, -1]) {
        for (let x = 0; x < CYLINDER_SEGMENTS; x++) put(0, halfHeight * sign, 0, 0, sign, 0);
        for (let x = 0; x < RIM; x++) {
          put(radius * at(SIN, x), halfHeight * sign, radius * at(COS, x), 0, sign, 0);
        }
      }
    },
  };
}

export function rawGeometry(geometry: BufferGeometry, ownUv = false): RawShape {
  const from = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  const uv = ownUv ? geometry.getAttribute('uv')?.array : undefined;
  return {
    vertices: from.count,
    index: geometry.index?.array,
    ...(uv && { uv }),
    write(position, normal, start) {
      position.set(from.array, start * 3);
      normal.set(normals.array, start * 3);
      geometry.dispose();
    },
  };
}

const matrix = new Matrix4();
const normalMatrix = new Matrix3();

export function placeVertices(
  position: Float32Array,
  normal: Float32Array,
  start: number,
  count: number,
  placed: Matrix,
) {
  const e = matrix.fromArray(placed).elements;
  const n = normalMatrix.getNormalMatrix(matrix).elements;
  const [e0, e1, e2, e3, e4, e5, e6, e7, e8, e9, e10, e11, e12, e13, e14, e15] = e;
  const [n0, n1, n2, n3, n4, n5, n6, n7, n8] = n;
  for (let k = start * 3; k < (start + count) * 3; k += 3) {
    const x = at(position, k);
    const y = at(position, k + 1);
    const z = at(position, k + 2);
    const w = 1 / (e3 * x + e7 * y + e11 * z + e15);
    position[k] = (e0 * x + e4 * y + e8 * z + e12) * w;
    position[k + 1] = (e1 * x + e5 * y + e9 * z + e13) * w;
    position[k + 2] = (e2 * x + e6 * y + e10 * z + e14) * w;
    const a = at(normal, k);
    const b = at(normal, k + 1);
    const c = at(normal, k + 2);
    const nx = n0 * a + n3 * b + n6 * c;
    const ny = n1 * a + n4 * b + n7 * c;
    const nz = n2 * a + n5 * b + n8 * c;
    const scale = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    normal[k] = nx * scale;
    normal[k + 1] = ny * scale;
    normal[k + 2] = nz * scale;
  }
}
