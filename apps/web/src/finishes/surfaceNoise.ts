import { randomFrom } from '@my-home/shared';
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RedFormat,
  RepeatWrapping,
  UnsignedByteType,
} from 'three';

export const SURFACE_NOISE = {
  size: 256,
  metres: 4,
  amplitude: 0.08,
  tint: 0.12,
  cells: [4, 8, 16, 32],
} as const;

const smooth = (t: number) => t * t * (3 - 2 * t);

function octave(size: number, cells: number, random: () => number): Float32Array {
  const lattice = Float32Array.from({ length: cells * cells }, () => random());
  const at = (x: number, y: number) => lattice[(y % cells) * cells + (x % cells)] ?? 0;
  const step = size / cells;
  const layer = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    const row = Math.floor(y / step);
    const down = smooth(y / step - row);
    for (let x = 0; x < size; x += 1) {
      const column = Math.floor(x / step);
      const across = smooth(x / step - column);
      const top = at(column, row) + (at(column + 1, row) - at(column, row)) * across;
      const bottom = at(column, row + 1) + (at(column + 1, row + 1) - at(column, row + 1)) * across;
      layer[y * size + x] = top + (bottom - top) * down;
    }
  }
  return layer;
}

export function surfaceNoiseData(size: number = SURFACE_NOISE.size): Uint8Array {
  const random = randomFrom('surface-noise');
  const sum = new Float32Array(size * size);
  SURFACE_NOISE.cells.forEach((cells, i) => {
    const layer = octave(size, cells, random);
    for (let p = 0; p < sum.length; p += 1) sum[p] = (sum[p] ?? 0) + (layer[p] ?? 0) / 2 ** i;
  });
  const mean = sum.reduce((total, value) => total + value, 0) / sum.length;
  const most = sum.reduce((top, value) => Math.max(top, Math.abs(value - mean)), 0) || 1;
  return Uint8Array.from(sum, (value) => Math.round(127.5 + (127.5 * (value - mean)) / most));
}

let noise: DataTexture | undefined;

export function surfaceNoiseTexture(): DataTexture {
  if (noise) return noise;
  const { size } = SURFACE_NOISE;
  const texture = new DataTexture(surfaceNoiseData(size), size, size, RedFormat, UnsignedByteType);
  texture.name = 'surface noise';
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = NoColorSpace;
  texture.needsUpdate = true;
  noise = texture;
  return texture;
}
