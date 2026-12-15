import type { Box } from './types';

export interface Rgba {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

export function cropPixels(image: Rgba, [x, y, width, height]: Box): Rgba {
  const left = Math.min(image.width - 1, Math.max(0, Math.floor(x * image.width)));
  const top = Math.min(image.height - 1, Math.max(0, Math.floor(y * image.height)));
  const wide = Math.max(1, Math.min(image.width - left, Math.ceil(width * image.width)));
  const high = Math.max(1, Math.min(image.height - top, Math.ceil(height * image.height)));
  const data = new Uint8ClampedArray(wide * high * 4);
  for (let row = 0; row < high; row++) {
    const from = ((top + row) * image.width + left) * 4;
    data.set(image.data.subarray(from, from + wide * 4), row * wide * 4);
  }
  return { width: wide, height: high, data };
}

export function normalised(rgba: Uint8ClampedArray, size: number): Float32Array {
  const plane = size * size;
  const out = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++)
    for (let c = 0; c < 3; c++)
      out[c * plane + i] = ((rgba[i * 4 + c] ?? 0) / 255 - (MEAN[c] ?? 0)) / (STD[c] ?? 1);
  return out;
}

export function shareAbove(values: ArrayLike<number>, threshold: number, count = values.length) {
  let inside = 0;
  for (let i = 0; i < count; i++) if ((values[i] ?? 0) > threshold) inside++;
  return count ? inside / count : 0;
}

export function centralBox(share = 0.4): Box {
  return [(1 - share) / 2, (1 - share) / 2, share, share];
}
